// Webhook do Mercado Pago - Fase 3B da spec S10.
//
// O provedor não manda JWT: a autenticação É a assinatura x-signature
// (HMAC-SHA256 do manifest com mp_webhook_secret de private.payment_secrets).
// Sem assinatura válida → 401 + log e NENHUMA transação é tocada. Depois da
// validação, o estado autoritativo vem de GET /v1/payments (o corpo do
// webhook traz só o id) e vale a regra:
//   - valor pago ≠ valor da transação → rejected + log (amount_mismatch),
//     nunca approved;
//   - aprovado → status approved + private.settle_bill (quita, libera a mesa);
//   - rejeitado/cancelado → rejected;
//   - eventos repetidos → no-op 200 (guarda de status + uq_payment_external).
// Webhook de banco (Itaú/Inter) entra junto com a parceria (D19).
//
// Deploy: supabase functions deploy payments-webhook --no-verify-jwt

import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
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

type TxnRow = {
  id: string;
  restaurant_id: string;
  bill_id: string;
  amount: number;
  status: string;
  external_id: string;
};

type SecretsRow = {
  mp_webhook_secret: string | null;
  mp_access_token: string | null;
};

type MpPayment = {
  status: string;
  transaction_amount: number;
  external_reference?: string;
};

type DeliveryOrderRow = {
  id: string;
  restaurant_id: string;
  total_cents: number;
  payment_status: string;
  status: string;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Estado autoritativo do gateway: o corpo do webhook traz só o id.
async function fetchPayment(
  accessToken: string,
  paymentId: string,
): Promise<MpPayment | null> {
  const response = await fetch(`https://api.mercadopago.com/v1/payments/${paymentId}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  }).catch(() => null);
  if (!response?.ok) {
    console.error("payments-webhook: GET do gateway falhou", response?.status);
    return null;
  }
  return (await response.json().catch(() => null)) as MpPayment | null;
}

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

// Manifesto do MP: "id:<id>;request-id:<x-request-id>;ts:<ts>;" (só inclui
// o request-id quando o header existe), assinado e comparado com v1=.
async function isValidMpSignature(
  secret: string,
  paymentId: string,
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
    `id:${paymentId};` + (requestId ? `request-id:${requestId};` : "") + `ts:${fields.ts};`;
  const expected = await hmacHex(secret, manifest);
  // Auditoria 2026-10-29, item 20: comparação à prova de tempo (não ===).
  return timingSafeEqualHex(expected, fields.v1.toLowerCase());
}

// Fase 3 (item 7): pagamento online de um pedido de delivery/retirada.
//
// O pedido é amarrado ao pagamento pelo `external_reference` da preferência
// (o id do pedido) e a loja é descoberta pela `mp_preference_id` gravada no
// pedido - é ela que diz qual segredo (private.payment_secrets) valida a
// assinatura. Sem assinatura válida → 401 e NADA é tocado.
//
// Valor pago ≠ total do pedido → payment_status='failed' (a loja vê o
// pedido como pendente e resolve na mão). Aprovado → a RPC
// private.delivery_confirm_payment marca pago + confirmado (aí o pedido
// entra na fila da cozinha).
async function handleDeliveryPayment(
  admin: SupabaseClient,
  paymentId: string,
  signature: string,
  requestId: string | null,
  body: Record<string, unknown>,
): Promise<Response> {
  const data = (body.data ?? {}) as { preference_id?: unknown };
  const preferenceId = String(data.preference_id ?? "");

  // 1) Lojas candidatas: pela preferência (o MP manda data.preference_id) ou,
  //    se não vier, pelos pedidos online ainda pendentes.
  const candidateRestaurants: string[] = [];
  if (preferenceId) {
    const { data: rows } = await admin
      .from("delivery_orders")
      .select("restaurant_id")
      .eq("mp_preference_id", preferenceId)
      .limit(5);
    for (const row of rows ?? []) {
      if (!candidateRestaurants.includes(row.restaurant_id))
        candidateRestaurants.push(row.restaurant_id);
    }
  }
  if (!candidateRestaurants.length) {
    const { data: rows } = await admin
      .from("delivery_orders")
      .select("restaurant_id")
      .eq("payment_status", "pending")
      .not("mp_preference_id", "is", null)
      .limit(20);
    for (const row of rows ?? []) {
      if (!candidateRestaurants.includes(row.restaurant_id))
        candidateRestaurants.push(row.restaurant_id);
    }
  }
  if (!candidateRestaurants.length) {
    console.warn(`payments-webhook: transação para ${paymentId} não existe - no-op`);
    return json(200, { ok: true, noop: "unknown" });
  }

  // 2) Assinatura + pedido, loja por loja.
  let order: DeliveryOrderRow | null = null;
  let payment: MpPayment | null = null;
  for (const restaurantId of candidateRestaurants) {
    const { data: row } = await admin
      .schema("private")
      .from("payment_secrets")
      .select("mp_webhook_secret, mp_access_token")
      .eq("restaurant_id", restaurantId)
      .maybeSingle();
    const secrets = (row ?? null) as SecretsRow | null;
    if (!secrets?.mp_webhook_secret || !secrets.mp_access_token) continue;
    if (!(await isValidMpSignature(secrets.mp_webhook_secret, paymentId, signature, requestId)))
      continue;
    const fetched = await fetchPayment(secrets.mp_access_token, paymentId);
    if (!fetched) return json(502, { error: "Falha ao consultar o gateway." });
    const reference = String(fetched.external_reference ?? "");
    if (!UUID_RE.test(reference)) continue;
    const { data: orderRow } = await admin
      .from("delivery_orders")
      .select("id, restaurant_id, total_cents, payment_status, status")
      .eq("id", reference)
      .maybeSingle();
    if (!orderRow) continue;
    order = orderRow as DeliveryOrderRow;
    payment = fetched;
    break;
  }
  if (!order || !payment) {
    console.error(`payments-webhook: assinatura inválida para ${paymentId} - recusado`);
    return json(401, { error: "Assinatura inválida." });
  }

  // 3) Valor pago tem que bater com o total gravado no pedido.
  const paidCents = Math.round(Number(payment.transaction_amount) * 100);
  if (!Number.isFinite(paidCents) || paidCents !== Number(order.total_cents)) {
    console.error(
      `payments-webhook: amount_mismatch pedido=${order.id} esperado=${order.total_cents} recebido=${payment.transaction_amount}`,
    );
    await admin
      .from("delivery_orders")
      .update({ payment_status: "failed" })
      .eq("id", order.id)
      .eq("payment_status", "pending");
    return json(200, { ok: true, status: "rejected" });
  }

  // 4) Aprovado → confirma (a RPC faz a transição; é idempotente).
  if (payment.status === "approved") {
    const { data: confirmed, error } = await admin
      .schema("private")
      .rpc("delivery_confirm_payment", {
        p_order_id: order.id,
        p_payment_id: paymentId,
        p_amount_cents: paidCents,
      });
    if (error) {
      console.error("payments-webhook: delivery_confirm_payment", error.message);
      return json(500, { error: "Falha ao registrar a aprovação." });
    }
    const result = confirmed as { ok?: boolean; error?: string } | null;
    if (result?.ok !== true) {
      console.error("payments-webhook: delivery_confirm_payment recusou", JSON.stringify(result));
      return json(200, { ok: true, status: result?.error ?? "rejected" });
    }
    return json(200, { ok: true, status: "approved" });
  }

  // 5) Rejeitado/cancelado → o pedido continua pendente para a loja resolver.
  if (payment.status === "rejected" || payment.status === "cancelled") {
    await admin
      .from("delivery_orders")
      .update({ payment_status: "failed" })
      .eq("id", order.id)
      .eq("payment_status", "pending");
    return json(200, { ok: true, status: "rejected" });
  }

  // pending/processing/in_process: ainda aguardando - no-op.
  return json(200, { ok: true, status: "pending" });
}

Deno.serve(async (req) => {  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Método não permitido." });
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY)
    return json(500, { error: "Função sem credenciais configuradas." });

  const signature = req.headers.get("x-signature") ?? "";
  if (!signature) {
    console.error("payments-webhook: sem header x-signature - recusado");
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
  const paymentId = String(data?.id ?? url.searchParams.get("data.id") ?? "");
  if (!paymentId || paymentId === "undefined")
    return json(400, { error: "Evento sem id de pagamento." });

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  try {
    // O external_id é o id do MP; o índice único é (restaurant_id, external_id),
    // então testamos a assinatura contra o segredo de cada candidato e
    // aplicamos o evento só no que casar.
    const { data: candidates } = await admin
      .from("payment_transactions")
      .select("id, restaurant_id, bill_id, amount, status, external_id")
      .eq("external_id", paymentId)
      .eq("integration", "mercadopago")
      .limit(5);
    if (!candidates?.length) {
      // Fase 3 (item 7): não é cobrança de conta de mesa - pode ser um
      // pedido de delivery/retirada pago online (checkout hospedado).
      return await handleDeliveryPayment(admin, paymentId, signature, requestId, body);
    }

    let match: TxnRow | null = null;
    let secrets: SecretsRow | null = null;
    for (const candidate of candidates as TxnRow[]) {
      const { data: row } = await admin
        .schema("private")
        .from("payment_secrets")
        .select("mp_webhook_secret, mp_access_token")
        .eq("restaurant_id", candidate.restaurant_id)
        .maybeSingle();
      const candidateSecrets = (row ?? null) as SecretsRow | null;
      if (!candidateSecrets?.mp_webhook_secret) continue;
      if (
        await isValidMpSignature(candidateSecrets.mp_webhook_secret, paymentId, signature, requestId)
      ) {
        match = candidate;
        secrets = candidateSecrets;
        break;
      }
    }
    if (!match || !secrets) {
      console.error(`payments-webhook: assinatura inválida para ${paymentId} - recusado`);
      return json(401, { error: "Assinatura inválida." });
    }

    // Guarda de status: evento repetido (ou conta já resolvida) é no-op 200.
    if (match.status !== "pending" && match.status !== "processing") {
      return json(200, { ok: true, noop: "resolved" });
    }
    if (!secrets.mp_access_token) {
      console.error(`payments-webhook: restaurante ${match.restaurant_id} sem access token`);
      return json(409, { error: "integration_not_configured" });
    }

    // Estado autoritativo vem do GET: o corpo do webhook traz só o id.
    const payment = await fetchPayment(secrets.mp_access_token, paymentId);
    if (!payment) {
      return json(502, { error: "Falha ao consultar o gateway." });
    }

    const paidAmount = Number(payment.transaction_amount);
    if (!Number.isFinite(paidAmount) || Math.abs(paidAmount - Number(match.amount)) > 0.005) {
      console.error(
        `payments-webhook: amount_mismatch txn=${match.id} esperado=${match.amount} recebido=${payment.transaction_amount}`,
      );
      await admin
        .from("payment_transactions")
        .update({ status: "rejected" })
        .eq("id", match.id)
        .in("status", ["pending", "processing"]);
      return json(200, { ok: true, status: "rejected" });
    }

    if (payment.status === "approved") {
      const { error } = await admin
        .from("payment_transactions")
        .update({ status: "approved", paid_at: new Date().toISOString() })
        .eq("id", match.id)
        .in("status", ["pending", "processing"]);
      if (error) {
        console.error("payments-webhook: update falhou", error.message);
        return json(500, { error: "Falha ao registrar a aprovação." });
      }
      // Quita a conta, marca os pedidos como pagos e libera a mesa (D6) -
      // settle_bill é no-op seguro se a conta já saiu de 'aberta'.
      const { data: settled } = await admin
        .schema("private")
        .rpc("settle_bill", { p_bill_id: match.bill_id });
      if ((settled as { ok?: boolean } | null)?.ok === false) {
        console.error("payments-webhook: settle_bill", JSON.stringify(settled));
      }
      return json(200, { ok: true, status: "approved" });
    }

    if (payment.status === "rejected" || payment.status === "cancelled") {
      await admin
        .from("payment_transactions")
        .update({ status: "rejected" })
        .eq("id", match.id)
        .in("status", ["pending", "processing"]);
      return json(200, { ok: true, status: "rejected" });
    }

    // pending/processing/in_process: ainda aguardando - no-op.
    return json(200, { ok: true, status: "pending" });
  } catch (caught) {
    console.error("payments-webhook:", caught);
    // 500 faz o provedor reenviar (falha transitória); 200 pararia os retries.
    return json(500, { error: "Falha inesperada no webhook." });
  }
});
