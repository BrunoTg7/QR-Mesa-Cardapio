// Webhook da assinatura da plataforma (Mercado Pago preapproval) — Fase 4 do
// plano de produção (T7).
//
// O provedor não manda JWT: a autenticação É a assinatura x-signature
// (HMAC-SHA256 do manifest com o mp_webhook_secret de private.platform_secrets
// — o segredo é o DA PLATAFORMA, não o da loja do S10). Sem assinatura válida
// → 401 + log e NENHUMA assinatura é tocada. Depois da validação, o estado
// autoritativo vem da API do MP (o corpo traz só o id) e o efeito é aplicado
// por uma única RPC: private.register_plan_payment (migração 15).
//
//   - preapproval/authorized → restaurants.status = 'ativo' (+ plano)
//   - preapproval cancelled/paused → 'inadimplente' (se estava ativo)
//   - payment approved (ciclo mensal) → renova/atualiza o histórico
//   - evento repetido → no-op 200 (upsert por mp_preapproval_id/mp_payment_id)
//
// Deploy: supabase functions deploy plans-webhook --no-verify-jwt
// (o POST do Mercado Pago não traz JWT; a autorização é a assinatura acima.)

import { createClient } from "jsr:@supabase/supabase-js@2";
import { timingSafeEqualHex } from "../_shared/signature.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type SecretsRow = { mp_webhook_secret: string | null; mp_access_token: string | null };

type MpPreapproval = {
  id?: string;
  status?: string;
  external_reference?: string | null;
  transaction_amount?: number | null;
  next_payment_date?: string | null;
  metadata?: { plan?: string } | null;
};

type MpPayment = {
  status?: string;
  transaction_amount?: number | null;
  preapproval?: { id?: string } | null;
};

async function hmacHex(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

// Manifesto do MP: "id:<id>;request-id:<x-request-id>;ts:<ts>;" (só inclui o
// request-id quando o header existe), assinado e comparado com v1=.
async function isValidMpSignature(
  secret: string,
  resourceId: string,
  signatureHeader: string,
  requestId: string | null,
): Promise<boolean> {
  const fields: Record<string, string> = {};
  for (const piece of signatureHeader.split(",")) {
    const cut = piece.indexOf("=");
    if (cut > 0) fields[piece.slice(0, cut).trim()] = piece.slice(cut + 1).trim();
  }
  if (!fields.ts || !fields.v1) return false;
  const manifest =
    `id:${resourceId};` + (requestId ? `request-id:${requestId};` : "") + `ts:${fields.ts};`;
  const expected = await hmacHex(secret, manifest);
  // Auditoria 2026-10-29, item 20: comparação à prova de tempo (não ===).
  return timingSafeEqualHex(expected, fields.v1.toLowerCase());
}

const mpGet = (accessToken: string, path: string) =>
  fetch(`https://api.mercadopago.com${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

// Mesmos domínios da 15 (`check (plan in ...)`) — valor que vier de fora e
// não estar aqui vira 'basico' em vez de estourar a constraint.
const planOr = (value: unknown, fallback = "basico"): string =>
  value === "profissional" || value === "basico" ? value : fallback;

const amountOf = (value: unknown): number => {
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : 0;
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Método não permitido." });
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY)
    return json(500, { error: "Função sem credenciais configuradas." });

  const signature = req.headers.get("x-signature") ?? "";
  if (!signature) {
    console.error("plans-webhook: sem header x-signature — recusado");
    return json(401, { error: "Assinatura ausente." });
  }
  const requestId = req.headers.get("x-request-id");

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Evento inválido." });
  }
  const url = new URL(req.url);
  const data = body.data as { id?: unknown } | undefined;
  const resourceId = String(data?.id ?? url.searchParams.get("data.id") ?? "");
  if (!resourceId || resourceId === "undefined")
    return json(400, { error: "Evento sem id." });
  const topic =
    (typeof body.type === "string" ? body.type : "") || url.searchParams.get("type") || "";

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  try {
    const { data: secretsData } = await admin
      .schema("private")
      .from("platform_secrets")
      .select("mp_webhook_secret, mp_access_token")
      .eq("id", true)
      .maybeSingle();
    const secrets = (secretsData ?? null) as SecretsRow | null;
    if (!secrets?.mp_webhook_secret) {
      // Sem segredo configurado não há como validar: 503 deixa o MP reenviar
      // depois de a plataforma preencher private.platform_secrets.
      console.error("plans-webhook: plataforma sem mp_webhook_secret");
      return json(503, { error: "integration_not_configured" });
    }
    if (!(await isValidMpSignature(secrets.mp_webhook_secret, resourceId, signature, requestId))) {
      console.error(`plans-webhook: assinatura inválida para ${resourceId} — recusado`);
      return json(401, { error: "Assinatura inválida." });
    }
    if (!secrets.mp_access_token) {
      console.error("plans-webhook: plataforma sem mp_access_token");
      return json(503, { error: "integration_not_configured" });
    }

    // Estado autoritativo vem do GET: o corpo do webhook traz só o id.
    let preapprovalId = topic === "payment" ? "" : resourceId;
    let status = "pending";
    let amount = 0;
    let periodEnd: string | null = null;

    if (topic === "payment") {
      const response = await mpGet(secrets.mp_access_token, `/v1/payments/${resourceId}`);
      if (!response.ok) {
        console.error(`plans-webhook: GET do pagamento falhou (${response.status})`);
        return json(502, { error: "Falha ao consultar o gateway." });
      }
      const payment = (await response.json()) as MpPayment;
      // Pagamento avulso (não nasceu de uma assinatura) não é nosso assunto.
      if (!payment.preapproval?.id) return json(200, { ok: true, noop: "not_subscription" });
      preapprovalId = String(payment.preapproval.id);
      status = payment.status === "approved" ? "approved" : payment.status === "rejected" || payment.status === "cancelled" ? "rejected" : "pending";
      amount = amountOf(payment.transaction_amount);
    }

    const preapprovalResponse = await mpGet(secrets.mp_access_token, `/preapproval/${preapprovalId}`);
    if (!preapprovalResponse.ok) {
      console.error(`plans-webhook: GET da preapproval falhou (${preapprovalResponse.status})`);
      return json(502, { error: "Falha ao consultar o gateway." });
    }
    const preapproval = (await preapprovalResponse.json()) as MpPreapproval;

    if (topic !== "payment") {
      const mpStatus = (preapproval.status ?? "").toLowerCase();
      status =
        mpStatus === "authorized"
          ? "authorized"
          : mpStatus === "cancelled"
            ? "cancelled"
            : mpStatus === "paused"
              ? "paused"
              : mpStatus === "rejected"
                ? "rejected"
                : mpStatus === "expired"
                  ? "expired"
                  : "pending";
      amount = amountOf(preapproval.transaction_amount);
    }
    periodEnd = preapproval.next_payment_date ?? null;

    const restaurantId = String(preapproval.external_reference ?? "");
    if (!UUID_RE.test(restaurantId)) {
      console.warn(`plans-webhook: preapproval ${preapprovalId} sem external_reference — no-op`);
      return json(200, { ok: true, noop: "no_restaurant" });
    }

    // Plano/valor preferem a linha que o checkout criou; metadata é o fallback.
    const { data: row } = await admin
      .from("subscription_payments")
      .select("plan, amount")
      .eq("mp_preapproval_id", preapprovalId)
      .maybeSingle();
    const plan = planOr((row as { plan?: string } | null)?.plan ?? preapproval.metadata?.plan);
    const finalAmount = amountOf((row as { amount?: number } | null)?.amount ?? amount);

    const { data: result } = await admin.schema("private").rpc("register_plan_payment", {
      p_restaurant_id: restaurantId,
      p_plan: plan,
      p_amount: finalAmount,
      p_status: status,
      p_preapproval_id: preapprovalId,
      p_payment_id: topic === "payment" ? resourceId : null,
      p_period_end: periodEnd,
    });
    if ((result as { ok?: boolean } | null)?.ok === false) {
      console.error("plans-webhook: register_plan_payment", JSON.stringify(result));
      return json(404, { error: (result as { error?: string }).error });
    }
    return json(200, { ok: true, status });
  } catch (caught) {
    console.error("plans-webhook:", caught);
    // 500 faz o provedor reenviar (falha transitória); 200 pararia os retries.
    return json(500, { error: "Falha inesperada no webhook." });
  }
});
