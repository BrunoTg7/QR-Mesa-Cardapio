// Checkout online do delivery/retirada (Fase 3, item 7).
//
// O cliente não está logado: quem chama é o próprio dono do pedido, provado
// pelo TOKEN DE RASTREIO (uuid aleatório do pedido — o mesmo que abre a tela
// de acompanhamento). A função:
//
//   1. confere que orderId + trackingToken apontam para o MESMO pedido;
//   2. recusa pedido já pago, cancelado ou que não é de pagamento online;
//   3. monta a preferência do Mercado Pago com os itens gravados no banco
//      (nome/preço do snapshot — nunca o que o navegador mandou);
//   4. devolve o `init_point` do checkout hospedado.
//
// O token de gateway fica em private.payment_secrets (nunca no .env e nunca
// no front). O front NÃO manda valor: quem cobra é o servidor.
//
// O webhook (payments-webhook) recebe a confirmação, valida a assinatura e
// chama private.delivery_confirm_payment, que marca payment_status='paid' e
// leva o pedido de received para confirmed (aí ele entra na fila da cozinha).
//
// Deploy: supabase functions deploy delivery-checkout --no-verify-jwt
// (sem JWT: quem compra é anônimo — a autorização é o token de rastreio).

import { createClient } from "jsr:@supabase/supabase-js@2";
import { isAllowedDeliveryReturnUrl } from "../_shared/deliveryReturn.ts";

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
const EMAIL_RE = /^\S+@\S+\.\S+$/;

type OrderRow = {
  id: string;
  restaurant_id: string;
  status: string;
  payment_type: string;
  payment_status: string;
  total_cents: number;
  subtotal_cents: number;
  delivery_fee_cents: number;
  /** A2: desconto do cupom em centavos (0 = sem cupom). Já abatido do total. */
  discount_cents: number;
  coupon_code: string | null;
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  delivery_type: string;
  mp_preference_id: string | null;
};

type ItemRow = {
  name: string;
  unit_price: number | string;
  quantity: number;
  extras: { id?: string; name?: string; price?: number | string }[] | null;
};

type SecretsRow = {
  mp_access_token: string | null;
  mp_webhook_secret: string | null;
};

const toReais = (value: number | string | null | undefined): number =>
  Math.round(Number(value ?? 0) * 100) / 100;

// Monta os itens da preferência a partir do que está GRAVADO no pedido
// (snapshot do catálogo no momento da compra). A soma tem que dar
// exatamente o total do pedido — o webhook compara centavo a centavo.
function buildItems(order: OrderRow, items: ItemRow[]) {
  const lines: { title: string; quantity: number; unit_price: number; currency_id: string }[] = [];
  for (const item of items) {
    lines.push({
      title: item.name.slice(0, 60),
      quantity: item.quantity,
      unit_price: toReais(item.unit_price),
      currency_id: "BRL",
    });
    for (const extra of item.extras ?? []) {
      lines.push({
        title: `Adicional: ${String(extra.name ?? "").slice(0, 50)}`,
        quantity: item.quantity,
        unit_price: toReais(extra.price),
        currency_id: "BRL",
      });
    }
  }
  if (order.delivery_fee_cents > 0) {
    lines.push({
      title: "Taxa de entrega",
      quantity: 1,
      unit_price: Math.round(order.delivery_fee_cents) / 100,
      currency_id: "BRL",
    });
  }
  // A2: cupom de desconto. O total_cents do pedido já vem abatido do desconto
  // (a RPC delivery_create_order calculou no servidor). Para o MP cobrar
  // exatamente esse total — e o webhook payments-webhook bater centavo a
  // centavo — a soma dos itens precisa incluir o desconto como linha negativa.
  // Os itens no banco (delivery_order_items) NÃO mudam: isto é só a preferência
  // do gateway. Snapshot do catálogo fica intacto.
  if (order.discount_cents > 0) {
    lines.push({
      title: order.coupon_code ? `Cupom ${order.coupon_code}` : "Desconto",
      quantity: 1,
      unit_price: -(Math.round(order.discount_cents) / 100),
      currency_id: "BRL",
    });
  }
  return lines;
}

async function createPreference(
  accessToken: string,
  payload: Record<string, unknown>,
): Promise<{ id: string; initPoint: string } | { error: string }> {
  const response = await fetch("https://api.mercadopago.com/checkout/preferences", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "X-Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(12000),
  }).catch(() => null);
  const body = await response?.json().catch(() => null);
  if (!response?.ok || typeof body?.id !== "string" || typeof body?.init_point !== "string") {
    console.error("delivery-checkout: MP recusou", response?.status, JSON.stringify(body));
    return { error: "Falha ao abrir o checkout no gateway." };
  }
  return { id: body.id, initPoint: body.init_point };
}

// Preferência já criada (o cliente tentou payear e voltou): reusa o mesmo
// checkout em vez de gerar outro (evita cobrança dupla).
async function reusePreference(
  accessToken: string,
  preferenceId: string,
): Promise<{ id: string; initPoint: string } | null> {
  const response = await fetch(
    `https://api.mercadopago.com/checkout/preferences/${preferenceId}`,
    { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(8000) },
  ).catch(() => null);
  const body = await response?.json().catch(() => null);
  if (!response?.ok || typeof body?.init_point !== "string") return null;
  return { id: String(body.id ?? preferenceId), initPoint: body.init_point };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "Método não permitido." });
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY)
    return json(500, { error: "Função sem credenciais configuradas." });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Requisição inválida." });
  }

  const orderId = typeof body.orderId === "string" ? body.orderId.trim() : "";
  const trackingToken = typeof body.trackingToken === "string" ? body.trackingToken.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim() : "";
  const returnUrl = typeof body.returnUrl === "string" ? body.returnUrl.trim() : "";

  if (!UUID_RE.test(orderId) || !UUID_RE.test(trackingToken))
    return json(400, { error: "Requisição inválida." });
  if (!EMAIL_RE.test(email)) return json(400, { error: "E-mail inválido." });
  // O retorno do checkout só pode ser a tela de acompanhar ESTE pedido.
  if (!isAllowedDeliveryReturnUrl(returnUrl, trackingToken))
    return json(400, { error: "Requisição inválida." });

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  try {
    const { data: orderData, error: orderError } = await admin
      .from("delivery_orders")
      .select(
        "id, restaurant_id, status, payment_type, payment_status, total_cents, subtotal_cents, delivery_fee_cents, discount_cents, coupon_code, customer_name, customer_phone, customer_email, delivery_type, mp_preference_id",
      )
      .eq("id", orderId)
      .eq("tracking_token", trackingToken)
      .maybeSingle();
    if (orderError) {
      console.error("delivery-checkout: select falhou", orderError.message);
      return json(500, { error: "Não foi possível consultar o pedido." });
    }
    if (!orderData) return json(404, { error: "Pedido não encontrado." });
    const order = orderData as OrderRow;

    if (order.payment_type !== "online")
      return json(409, { error: "Este pedido não é de pagamento online." });
    if (order.payment_status === "paid") return json(409, { error: "Este pedido já foi pago." });
    if (order.status === "cancelled") return json(409, { error: "Este pedido foi cancelado." });

    const { data: secretsData } = await admin
      .schema("private")
      .from("payment_secrets")
      .select("mp_access_token, mp_webhook_secret")
      .eq("restaurant_id", order.restaurant_id)
      .maybeSingle();
    const secrets = (secretsData ?? null) as SecretsRow | null;
    if (!secrets?.mp_access_token)
      return json(409, { error: "integration_not_configured" });

    // Preferência existente → reusa (não cria cobrança nova).
    if (order.mp_preference_id) {
      const reused = await reusePreference(secrets.mp_access_token, order.mp_preference_id);
      if (reused) return json(200, { ok: true, initPoint: reused.initPoint });
    }

    const { data: itemRows } = await admin
      .from("delivery_order_items")
      .select("name, unit_price, quantity, extras")
      .eq("delivery_order_id", order.id)
      .order("position", { ascending: true });
    const items = (itemRows ?? []) as ItemRow[];
    if (!items.length) return json(409, { error: "Pedido sem itens." });

    const { data: restaurantData } = await admin
      .from("restaurants")
      .select("name")
      .eq("id", order.restaurant_id)
      .maybeSingle();
    const restaurantName = String((restaurantData as { name?: string } | null)?.name ?? "Delivery");

    const preference = await createPreference(secrets.mp_access_token, {
      items: buildItems(order, items),
      payer: {
        name: order.customer_name,
        email,
        phone: { number: order.customer_phone },
      },
      // O external_reference é o que amarra o pagamento ao pedido: é por
      // ele que o webhook acha a loja e o pedido.
      external_reference: order.id,
      notification_url: `${SUPABASE_URL}/functions/v1/payments-webhook`,
      back_urls: { success: returnUrl, pending: returnUrl, failure: returnUrl },
      auto_return: "approved",
      statement_descriptor: restaurantName.slice(0, 22),
      metadata: { order_id: order.id, tracking_token: trackingToken },
    });
    if ("error" in preference) return json(502, { error: preference.error });

    // Guarda a preferência e o e-mail do pagador (o MP manda o recibo pra ele).
    const { error: updateError } = await admin
      .from("delivery_orders")
      .update({ mp_preference_id: preference.id, customer_email: email })
      .eq("id", order.id);
    if (updateError) {
      console.error("delivery-checkout: update falhou", updateError.message);
      return json(500, { error: "Falha ao registrar o checkout." });
    }

    return json(200, { ok: true, initPoint: preference.initPoint });
  } catch (caught) {
    console.error("delivery-checkout:", caught);
    return json(500, { error: "Falha inesperada." });
  }
});
