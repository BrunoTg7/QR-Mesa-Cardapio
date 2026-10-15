// Cobrança Pix via API + callback OAuth (D19) — Fase 3B da spec S10.
//
// O front só convida a função (supabase.functions.invoke); o token de gateway
// fica em private.payment_secrets e nunca sai daqui (D8). O chamador precisa
// de JWT válido e papel dono/gerente/caixa na mesa — validado com o próprio
// token do usuário (RLS de restaurant_members), depois as escritas usam
// service_role.
//
// Ações POST: "charge" (padrão) e "oauth_status" (D19 — a aba Pagamentos só
// precisa saber SE o client_id/secret existe, nunca o valor).
// GET = callback OAuth do banco (state traz o restaurante); sem credenciais
// emitidas responde integration_not_configured e a UI fica "em homologação".
//
// Deploy: supabase functions deploy pix-charge --no-verify-jwt
// (o GET do OAuth não carrega JWT; a autorização do POST é feita aqui dentro).

import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STAFF_ROLES = ["dono", "gerente", "caixa"];

type BillRow = {
  id: string;
  restaurant_id: string;
  table_id: string;
  scope: "mesa" | "pessoa";
  customer_name: string | null;
  status: string;
};

type SecretsRow = {
  mp_access_token: string | null;
  mp_webhook_secret: string | null;
  itau_client_id: string | null;
  itau_client_secret: string | null;
  inter_client_id: string | null;
  inter_client_secret: string | null;
};

// O chamador é quem tem o papel; a leitura de restaurant_members já passa
// pela policy members_select (só enxerga a própria linha).
async function requireStaff(
  authHeader: string,
  restaurantId: string,
): Promise<{ user: { id: string } } | { status: number; error: string }> {
  const scoped = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const token = authHeader.replace(/^Bearer\s+/i, "");
  const { data: caller, error } = await scoped.auth.getUser(token);
  if (error || !caller.user) return { status: 401, error: "Sessão inválida." };

  const { data: membership } = await scoped
    .from("restaurant_members")
    .select("role")
    .eq("restaurant_id", restaurantId)
    .eq("user_id", caller.user.id)
    .maybeSingle();
  const role = (membership as { role?: string } | null)?.role ?? "";
  if (!STAFF_ROLES.includes(role)) {
    return { status: 403, error: "Sem permissão para receber pagamentos." };
  }
  return { user: { id: caller.user.id } };
}

// Mercado Pago: POST /v1/payments com payment_method_id=pix devolve o BR Code
// pronto em point_of_interaction.transaction_data. Sem access token em
// payment_secrets, não há o que chamar (D8/D19).
async function createMpPix(
  accessToken: string,
  amount: number,
  restaurantId: string,
  billId: string,
): Promise<{ id: string; qrCode: string; qrImage: string | null } | { error: string }> {
  const response = await fetch("https://api.mercadopago.com/v1/payments", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "X-Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify({
      transaction_amount: amount,
      payment_method_id: "pix",
      external_reference: `${restaurantId}:${billId}`,
      notification_url: `${SUPABASE_URL}/functions/v1/payments-webhook`,
    }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    console.error("pix-charge: Mercado Pago recusou", response.status, JSON.stringify(payload));
    return { error: "Falha ao gerar o Pix no gateway." };
  }
  const qrCode = payload?.point_of_interaction?.transaction_data?.qr_code as string | undefined;
  if (!qrCode) {
    console.error("pix-charge: resposta sem qr_code", JSON.stringify(payload));
    return { error: "Gateway não devolveu o código Pix." };
  }
  const qrImage = (payload?.point_of_interaction?.transaction_data?.qr_code_base64 ??
    null) as string | null;
  return { id: String(payload.id), qrCode, qrImage };
}

async function handleCharge(
  admin: SupabaseClient,
  authHeader: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const restaurantId = typeof body.restaurantId === "string" ? body.restaurantId : "";
  const billId = typeof body.billId === "string" ? body.billId : "";
  const amount = typeof body.amount === "number" ? body.amount : 0;
  if (!UUID_RE.test(restaurantId) || !UUID_RE.test(billId))
    return json(400, { error: "Requisição inválida." });
  if (!Number.isFinite(amount) || amount <= 0)
    return json(400, { error: "Valor do pagamento inválido." });

  const caller = await requireStaff(authHeader, restaurantId);
  if ("status" in caller) return json(caller.status, { error: caller.error });

  const { data: bill } = await admin
    .from("bills")
    .select("id, restaurant_id, table_id, scope, customer_name, status")
    .eq("id", billId)
    .eq("restaurant_id", restaurantId)
    .maybeSingle();
  if (!bill) return json(404, { error: "bill_not_found" });
  const billRow = bill as BillRow;
  if (billRow.status === "cancelled") return json(409, { error: "bill_cancelled" });
  if (billRow.status !== "aberta") return json(409, { error: "bill_already_settled" });

  const { data: cfg } = await admin
    .from("restaurant_payment_configs")
    .select("active_integration")
    .eq("restaurant_id", restaurantId)
    .maybeSingle();
  const integration = (cfg as { active_integration?: string } | null)?.active_integration ??
    "static_pix";

  // Pix estático o drawer/PWA geram localmente (Fase 3A); OAuth de banco
  // espera credencial de parceria (D19). Só a API de gateway entra aqui.
  if (integration !== "mercadopago") return json(409, { error: "integration_not_configured" });

  const { data: secretsData } = await admin
    .schema("private").from("payment_secrets")
    .select("mp_access_token, mp_webhook_secret, itau_client_id, itau_client_secret, inter_client_id, inter_client_secret")
    .eq("restaurant_id", restaurantId)
    .maybeSingle();
  const secrets = (secretsData ?? null) as SecretsRow | null;
  if (!secrets?.mp_access_token)
    return json(409, { error: "integration_not_configured" });

  const mp = await createMpPix(secrets.mp_access_token, amount, restaurantId, billId);
  if ("error" in mp) return json(502, { error: mp.error });

  const { data: inserted, error: insertError } = await admin
    .from("payment_transactions")
    .insert({
      restaurant_id: restaurantId,
      bill_id: billId,
      table_id: billRow.table_id,
      scope: billRow.scope,
      customer_name: billRow.customer_name,
      method: "pix",
      status: "pending",
      integration: "mercadopago",
      amount,
      external_id: mp.id,
      qr_payload: mp.qrCode,
      qr_image: mp.qrImage,
      created_by: caller.user.id,
    })
    .select("id")
    .maybeSingle();

  if (insertError) {
    // Recorrência do gateway com o mesmo id: devolve o QR que já existe.
    if (insertError.code === "23505") {
      const { data: existing } = await admin
        .from("payment_transactions")
        .select("id, qr_payload, qr_image")
        .eq("restaurant_id", restaurantId)
        .eq("external_id", mp.id)
        .maybeSingle();
      if (existing) {
        const row = existing as { id: string; qr_payload: string | null; qr_image: string | null };
        return json(200, {
          ok: true,
          transactionId: row.id,
          qrPayload: row.qr_payload,
          qrImage: row.qr_image,
        });
      }
    }
    console.error("pix-charge: insert falhou", insertError.code, insertError.message);
    return json(500, { error: "Falha ao registrar o pagamento." });
  }

  return json(200, {
    ok: true,
    transactionId: (inserted as { id: string }).id,
    qrPayload: mp.qrCode,
    qrImage: mp.qrImage,
  });
}

// D19: só expõe se o par de credenciais EXISTE — o valor nunca viaja pro front.
async function handleOauthStatus(
  admin: SupabaseClient,
  authHeader: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const restaurantId = typeof body.restaurantId === "string" ? body.restaurantId : "";
  if (!UUID_RE.test(restaurantId)) return json(400, { error: "Requisição inválida." });
  const caller = await requireStaff(authHeader, restaurantId);
  if ("status" in caller) return json(caller.status, { error: caller.error });

  const { data } = await admin
    .schema("private").from("payment_secrets")
    .select(
      "mp_access_token, itau_client_id, itau_client_secret, inter_client_id, inter_client_secret",
    )
    .eq("restaurant_id", restaurantId)
    .maybeSingle();
  const secrets = (data ?? null) as Pick<
    SecretsRow,
    "mp_access_token" | "itau_client_id" | "itau_client_secret" | "inter_client_id" | "inter_client_secret"
  > | null;
  return json(200, {
    ok: true,
    itau: Boolean(secrets?.itau_client_id && secrets?.itau_client_secret),
    inter: Boolean(secrets?.inter_client_id && secrets?.inter_client_secret),
    mercadopago: Boolean(secrets?.mp_access_token),
  });
}

// Callback OAuth do banco (D19): sem client_id/secret emitidos não existe
// parceria — 409 e a UI continua "em homologação". Com credenciais, este ponto
// troca o `code` pelo token no endpoint do banco e grava providerAccountId +
// tokenExpiresAt em private.payment_secrets (service_role), nunca no front.
async function handleOauthCallback(admin: SupabaseClient, url: URL): Promise<Response> {
  const provider = url.searchParams.get("provider") ?? "";
  const code = url.searchParams.get("code") ?? "";
  const state = url.searchParams.get("state") ?? "";
  if (!["itau", "inter"].includes(provider) || !code || !state)
    return json(400, { error: "Callback inválido." });

  let restaurantId = "";
  try {
    const b64 = state.replaceAll("-", "+").replaceAll("_", "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    restaurantId = String(JSON.parse(atob(padded)).restaurantId ?? "");
  } catch {
    /* state ilegível → 409 abaixo */
  }
  if (!UUID_RE.test(restaurantId)) return json(400, { error: "Callback inválido." });

  const { data } = await admin
    .schema("private").from("payment_secrets")
    .select(
      "itau_client_id, itau_client_secret, inter_client_id, inter_client_secret",
    )
    .eq("restaurant_id", restaurantId)
    .maybeSingle();
  const secrets = (data ?? null) as Pick<
    SecretsRow,
    "itau_client_id" | "itau_client_secret" | "inter_client_id" | "inter_client_secret"
  > | null;
  const configured =
    provider === "itau"
      ? Boolean(secrets?.itau_client_id && secrets?.itau_client_secret)
      : Boolean(secrets?.inter_client_id && secrets?.inter_client_secret);
  if (!configured) return json(409, { error: "integration_not_configured" });

  // Endpoint de troca de token vem com a documentação da parceria bancária
  // (D19) — enquanto isso, mesmo com credenciais, segue "em homologação".
  console.warn(`pix-charge: callback ${provider} recebido sem endpoint de troca`);
  return json(409, { error: "integration_not_configured" });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (!SUPABASE_URL || !ANON_KEY || !SERVICE_ROLE_KEY)
    return json(500, { error: "Função sem credenciais configuradas." });
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  if (req.method === "GET") return handleOauthCallback(admin, new URL(req.url));
  if (req.method !== "POST") return json(405, { error: "Método não permitido." });

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.replace(/^Bearer\s+/i, ""))
    return json(401, { error: "Não autenticado." });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Requisição inválida." });
  }
  const action = typeof body.action === "string" ? body.action : "charge";

  try {
    if (action === "oauth_status") return await handleOauthStatus(admin, authHeader, body);
    return await handleCharge(admin, authHeader, body);
  } catch (caught) {
    console.error("pix-charge:", caught);
    return json(500, { error: caught instanceof Error ? caught.message : "Falha inesperada." });
  }
});
