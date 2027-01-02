// Webhook de maquininha (Mercado Pago Point / Pagar.me Connect).
//
// GATILHO, nunca fonte de verdade: o corpo traz só o id da order; o estado
// autoritativo vem de GET na API do provedor (mesma regra do payments-webhook
// do Pix). Sem assinatura válida do MP → 401 e NENHUMA transação é tocada;
// sem segredo cadastrado, a validação é pulada mas o GET autoritativo +
// match de valor continuam protegendo (nunca se aprova só com o corpo).
//
// Deploy: supabase functions deploy card-webhook --no-verify-jwt

import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { timingSafeEqualHex } from "../_shared/signature.ts";
import {
  parseMpPointOrder,
  parsePagarmeOrder,
  type CardProvider,
} from "../_shared/cardProviders.ts";
import { applyChargeOutcome, type ChargeRow } from "../_shared/cardOutcome.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-signature, x-request-id",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const admin: SupabaseClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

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

// Manifesto do MP: "id:<id>;request-id:<x-request-id>;ts:<ts>;" (o
// request-id só entra quando o header existe), assinado e comparado com v1=.
async function isValidMpSignature(
  secret: string,
  orderId: string,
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
    `id:${orderId};` + (requestId ? `request-id:${requestId};` : "") + `ts:${fields.ts};`;
  const expected = await hmacHex(secret, manifest);
  return timingSafeEqualHex(expected, fields.v1.toLowerCase());
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  let body: Record<string, any>;
  try {
    body = (await req.json()) as Record<string, any>;
  } catch {
    return json(400, { error: "Requisição inválida." });
  }

  const url = new URL(req.url);
  const providerParam = url.searchParams.get("provider");
  const orderId = String(body?.data?.id ?? body?.id ?? body?.order_id ?? "");
  if (!orderId) return json(400, { error: "missing_order_id" });

  // Provedor: query explícita ou pela forma do corpo (MP traz data.id/type).
  const provider: CardProvider | null =
    providerParam === "pagarme_connect"
      ? "pagarme_connect"
      : providerParam === "mercadopago_point"
        ? "mercadopago_point"
        : body?.data?.id
          ? "mercadopago_point"
          : "pagarme_connect";

  const { data: chargeRow } = await admin
    .from("card_charges")
    .select(
      "id, restaurant_id, bill_id, provider, order_id, payment_id, mode, amount, method, status",
    )
    .eq("provider", provider)
    .eq("order_id", orderId)
    .limit(1)
    .maybeSingle();
  const charge = (chargeRow as ChargeRow | null) ?? null;
  if (!charge) return json(200, { ok: true, ignored: "charge_not_found" });

  // Assinatura MP (quando o restaurante cadastrou o segredo do webhook).
  if (provider === "mercadopago_point") {
    const signature = req.headers.get("x-signature");
    const requestId = req.headers.get("x-request-id");
    const { data: secretsRow } = await admin
      .schema("private")
      .from("payment_secrets")
      .select("mp_webhook_secret, mp_access_token")
      .eq("restaurant_id", charge.restaurant_id)
      .maybeSingle();
    const secrets = (secretsRow ?? null) as {
      mp_webhook_secret?: string | null;
      mp_access_token?: string | null;
    } | null;
    if (secrets?.mp_webhook_secret) {
      if (!signature) return json(401, { error: "missing_signature" });
      const valid = await isValidMpSignature(
        secrets.mp_webhook_secret,
        orderId,
        signature,
        requestId,
      );
      if (!valid) {
        console.error("card-webhook: assinatura MP inválida", charge.id);
        return json(401, { error: "invalid_signature" });
      }
    }
  }

  // Estado autoritativo no provedor.
  const { data: mpSecrets } = await admin
    .schema("private")
    .from("payment_secrets")
    .select("mp_access_token")
    .eq("restaurant_id", charge.restaurant_id)
    .maybeSingle();
  const { data: cardSecrets } = await admin
    .schema("private")
    .from("card_secrets")
    .select("pagarme_secret_key")
    .eq("restaurant_id", charge.restaurant_id)
    .maybeSingle();
  const mpToken = (mpSecrets as { mp_access_token?: string | null } | null)?.mp_access_token ?? null;
  const pagarmeKey =
    (cardSecrets as { pagarme_secret_key?: string | null } | null)?.pagarme_secret_key ?? null;

  let parsed;
  if (provider === "mercadopago_point") {
    if (!mpToken) return json(200, { ok: true, ignored: "no_credentials" });
    const response = await fetch(
      `https://api.mercadopago.com/v1/orders/${orderId}`,
      { headers: { Authorization: `Bearer ${mpToken}` } },
    ).catch(() => null);
    if (!response?.ok) return json(200, { ok: true, ignored: "provider_unreachable" });
    parsed = parseMpPointOrder(await response.json().catch(() => null));
  } else {
    const referer = Deno.env.get("PAGARME_SERVICE_REFERER_NAME") ?? "";
    if (!pagarmeKey || !referer) return json(200, { ok: true, ignored: "no_credentials" });
    const response = await fetch(
      `https://api.pagar.me/core/v5/orders/${orderId}`,
      {
        headers: {
          Authorization: `Basic ${btoa(`${pagarmeKey}:`)}`,
          ServiceRefererName: referer,
        },
      },
    ).catch(() => null);
    if (!response?.ok) return json(200, { ok: true, ignored: "provider_unreachable" });
    parsed = parsePagarmeOrder(await response.json().catch(() => null));
  }

  const outcome = await applyChargeOutcome(admin, charge, parsed);
  return json(200, { ok: true, state: outcome.state, released: outcome.released });
});
