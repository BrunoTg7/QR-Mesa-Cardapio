// Cobrança de cartão na MAQUININHA (Mercado Pago Point / Pagar.me Connect).
//
// Mesmo molde do `pix-charge`: o front só convida a função; o chamador precisa
// de JWT válido + papel staff na loja (validado com o próprio token); os
// segredos ficam em private.* e nunca saem daqui (D8).
//
// Ações POST:
//   charge        - fecha a conta pendente (close_bill p_status=pending) e
//                   envia o valor para a maquininha; mode=counter usa a mesa
//                   técnica do balcão e libera a mesa se o provedor falhar.
//   status        - polling: estado autoritativo no provedor + aplica o
//                   resultado (aprova+settle_bill ou rejeita+libera balcão).
//   cancel        - cancela a cobrança (best-effort no provedor) e rejeita.
//   terminals     - lista terminais Point (aba Pagamentos, dono escolher).
//   config_status - presença de credenciais (valor nunca sai daqui).
//   save_secrets  - grava a SK do Pagar.me (dono/gerente).
//
// Deploy: supabase functions deploy card-charge --no-verify-jwt
// (a autorização do POST é feita aqui dentro, com o JWT do usuário).

import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  MP_ORDERS_URL,
  MP_TERMINALS_URL,
  PAGARME_ORDERS_URL,
  buildMpPointOrder,
  buildPagarmeOrder,
  isTerminalState,
  parseIsoDurationMs,
  parseMpPointOrder,
  parsePagarmeOrder,
  type CardProvider,
  type ChargeMethod,
  type ProviderChargeState,
} from "../_shared/cardProviders.ts";
import { applyChargeOutcome, type ChargeRow } from "../_shared/cardOutcome.ts";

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
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
// Id de parceiro da NOSSA plataforma no Partner Hub da Stone (Connect Stone).
const PAGARME_REFERER = Deno.env.get("PAGARME_SERVICE_REFERER_NAME") ?? "";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STAFF_ROLES = ["dono", "gerente", "caixa"];
const MANAGER_ROLES = ["dono", "gerente"];
const CARD_METHODS: ChargeMethod[] = ["credit_card", "debit_card", "meal_voucher"];

const admin: SupabaseClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

async function requireRole(
  authHeader: string,
  restaurantId: string,
  roles: string[],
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
  if (!roles.includes(role)) return { status: 403, error: "Sem permissão para esta operação." };
  return { user: { id: caller.user.id } };
}

type CardConfig = {
  provider: CardProvider | null;
  terminalId: string | null;
  serials: string[];
  mpAccessToken: string | null;
  pagarmeSecretKey: string | null;
};

async function readCardConfig(restaurantId: string): Promise<CardConfig> {
  const { data: cfg } = await admin
    .from("restaurant_payment_configs")
    .select("card_provider, card_terminal_id, card_device_serials")
    .eq("restaurant_id", restaurantId)
    .maybeSingle();
  const row = (cfg ?? null) as {
    card_provider?: string | null;
    card_terminal_id?: string | null;
    card_device_serials?: string[] | null;
  } | null;
  const { data: mp } = await admin
    .schema("private")
    .from("payment_secrets")
    .select("mp_access_token")
    .eq("restaurant_id", restaurantId)
    .maybeSingle();
  const { data: card } = await admin
    .schema("private")
    .from("card_secrets")
    .select("pagarme_secret_key")
    .eq("restaurant_id", restaurantId)
    .maybeSingle();
  const provider = row?.card_provider;
  return {
    provider: provider === "mercadopago_point" || provider === "pagarme_connect" ? provider : null,
    terminalId: row?.card_terminal_id ?? null,
    serials: Array.isArray(row?.card_device_serials) ? row!.card_device_serials! : [],
    mpAccessToken: (mp as { mp_access_token?: string | null } | null)?.mp_access_token ?? null,
    pagarmeSecretKey:
      (card as { pagarme_secret_key?: string | null } | null)?.pagarme_secret_key ?? null,
  };
}

// ------------------------------------------------------------------ provedores

async function providerCharge(
  cfg: CardConfig,
  input: {
    amount: number;
    externalReference: string;
    displayName: string;
    customerName?: string;
    method: ChargeMethod;
  },
): Promise<{ orderId: string; paymentId: string | null; expiresAt: string | null } | { error: string }> {
  if (cfg.provider === "mercadopago_point") {
    if (!cfg.mpAccessToken) return { error: "integration_not_configured" };
    if (!cfg.terminalId) return { error: "terminal_not_configured" };
    const response = await fetch(MP_ORDERS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.mpAccessToken}`,
        "Content-Type": "application/json",
        "X-Idempotency-Key": crypto.randomUUID(),
      },
      body: JSON.stringify(
        buildMpPointOrder({
          amount: input.amount,
          externalReference: input.externalReference,
          terminalId: cfg.terminalId,
          method: input.method,
          expirationTime: "PT5M",
          description: input.displayName,
        }),
      ),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      console.error("card-charge: MP Point recusou", response.status, JSON.stringify(payload));
      return { error: "Falha ao enviar o valor para a maquininha." };
    }
    const orderId = String(payload?.id ?? "");
    if (!orderId) return { error: "Gateway não devolveu o id da order." };
    const paymentId = payload?.transactions?.payments?.[0]?.id
      ? String(payload.transactions.payments[0].id)
      : null;
    const ttl = parseIsoDurationMs(String(payload?.expiration_time ?? "PT5M")) ?? 5 * 60_000;
    return { orderId, paymentId, expiresAt: new Date(Date.now() + ttl).toISOString() };
  }

  // Pagar.me Connect (Stone/Ton)
  if (!cfg.pagarmeSecretKey) return { error: "integration_not_configured" };
  if (!PAGARME_REFERER) return { error: "integration_not_configured" };
  if (cfg.serials.length === 0) return { error: "terminal_not_configured" };
  const response = await fetch(PAGARME_ORDERS_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${btoa(`${cfg.pagarmeSecretKey}:`)}`,
      "Content-Type": "application/json",
      ServiceRefererName: PAGARME_REFERER,
    },
    body: JSON.stringify(
      buildPagarmeOrder({
        amount: input.amount,
        serials: cfg.serials,
        displayName: input.displayName,
        customerName: input.customerName,
        method: input.method,
      }),
    ),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    console.error("card-charge: Pagar.me recusou", response.status, JSON.stringify(payload));
    return { error: "Falha ao enviar o valor para a maquininha." };
  }
  const orderId = String(payload?.id ?? "");
  if (!orderId) return { error: "Gateway não devolveu o id do pedido." };
  return { orderId, paymentId: null, expiresAt: null };
}

async function providerState(
  cfg: CardConfig,
  orderId: string,
): Promise<ProviderChargeState | { error: string }> {
  if (cfg.provider === "mercadopago_point") {
    if (!cfg.mpAccessToken) return { error: "integration_not_configured" };
    const response = await fetch(`${MP_ORDERS_URL}/${orderId}`, {
      headers: { Authorization: `Bearer ${cfg.mpAccessToken}` },
    }).catch(() => null);
    if (!response?.ok) return { error: "provider_unreachable" };
    return parseMpPointOrder(await response.json().catch(() => null));
  }
  if (!cfg.pagarmeSecretKey || !PAGARME_REFERER) return { error: "integration_not_configured" };
  const response = await fetch(`${PAGARME_ORDERS_URL}/${orderId}`, {
    headers: {
      Authorization: `Basic ${btoa(`${cfg.pagarmeSecretKey}:`)}`,
      ServiceRefererName: PAGARME_REFERER,
    },
  }).catch(() => null);
  if (!response?.ok) return { error: "provider_unreachable" };
  return parsePagarmeOrder(await response.json().catch(() => null));
}

async function providerCancel(cfg: CardConfig, orderId: string): Promise<void> {
  // Só o MP expõe cancelamento de order; o pedido do Pagar.me Connect some
  // sozinho quando o operador o recusa no POS (ou expira sem pagamento).
  if (cfg.provider !== "mercadopago_point" || !cfg.mpAccessToken) return;
  await fetch(`${MP_ORDERS_URL}/${orderId}/cancel`, {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.mpAccessToken}` },
  }).catch(() => null);
}

// ---------------------------------------------------------------------- ações

async function linkTransaction(
  billId: string,
  method: ChargeMethod,
  provider: CardProvider,
  orderId: string,
): Promise<void> {
  await admin
    .from("payment_transactions")
    .update({ integration: provider, external_id: `${provider}:${orderId}` })
    .eq("bill_id", billId)
    .eq("status", "pending")
    .eq("method", method);
}

async function insertCharge(row: Record<string, unknown>): Promise<string | null> {
  const { data } = await admin.from("card_charges").insert(row).select("id").maybeSingle();
  return data ? String((data as { id: string }).id) : null;
}

async function handleCharge(body: Record<string, any>, authHeader: string): Promise<Response> {
  const restaurantId = String(body.restaurantId ?? "");
  const mode = body.mode === "counter" ? "counter" : "table";
  const method = String(body.method ?? "") as ChargeMethod;
  if (!UUID_RE.test(restaurantId)) return json(400, { error: "Requisição inválida." });
  if (!CARD_METHODS.includes(method)) return json(400, { error: "Método inválido." });

  const caller = await requireRole(authHeader, restaurantId, STAFF_ROLES);
  if ("status" in caller) return json(caller.status, { error: caller.error });

  const cfg = await readCardConfig(restaurantId);
  if (!cfg.provider) return json(409, { error: "integration_not_configured" });

  const scoped = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });

  if (mode === "counter") {
    const items = Array.isArray(body.items) ? body.items : null;
    if (!items || items.length === 0) return json(400, { error: "empty_cart" });

    const { data: counter } = await admin
      .from("restaurant_tables")
      .select("id")
      .eq("restaurant_id", restaurantId)
      .eq("is_counter", true)
      .eq("active", true)
      .limit(1)
      .maybeSingle();
    const counterId = counter ? String((counter as { id: string }).id) : null;
    if (!counterId) return json(409, { error: "counter_unavailable" });

    // Cobranças antigas já vencidas liberam o balcão antes do novo
    // counter_sale (senão o caixa esbarraria em counter_busy).
    const { data: stale } = await admin
      .from("card_charges")
      .select("id")
      .eq("restaurant_id", restaurantId)
      .eq("mode", "counter")
      .in("status", ["created", "at_terminal"])
      .not("expires_at", "is", null)
      .lt("expires_at", new Date().toISOString());
    for (const row of stale ?? []) {
      await admin.rpc("card_charge_release", { p_charge_id: String((row as { id: string }).id) });
      await admin
        .from("card_charges")
        .update({ status: "expired", updated_at: new Date().toISOString() })
        .eq("id", String((row as { id: string }).id));
    }

    const { count: openBills } = await admin
      .from("bills")
      .select("id", { count: "exact", head: true })
      .eq("table_id", counterId)
      .eq("status", "aberta");
    const { count: openOrders } = await admin
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("table_id", counterId)
      .in("status", ["received", "preparing", "ready"]);
    if ((openBills ?? 0) > 0 || (openOrders ?? 0) > 0) {
      return json(409, { error: "counter_busy" });
    }

    const requestId = crypto.randomUUID();
    const { data: orderRes } = await scoped.rpc("create_order", {
      p_table_id: counterId,
      p_customer_name: "Balcão",
      p_customer_phone: null,
      p_items: items,
      p_pin: null,
      p_gps_unverified: false,
      p_request_id: requestId,
    });
    const order = (orderRes ?? null) as { ok?: boolean; order_id?: string; error?: string } | null;
    if (order?.ok !== true) return json(422, { error: order?.error ?? "order_failed" });

    const { data: billRes } = await scoped.rpc("close_bill", {
      p_table_id: counterId,
      p_scope: "mesa",
      p_person: null,
      p_service_fee: false,
      p_discount: 0,
      p_tip: 0,
      p_coupon_code: null,
      p_method: method,
      p_amount: null,
      p_received: null,
      p_idem: null,
      p_status: "pending",
      p_integration: null,
    });
    const bill = (billRes ?? null) as {
      ok?: boolean;
      bill_id?: string;
      total?: number | string;
      error?: string;
    } | null;
    if (bill?.ok !== true || !bill.bill_id) {
      await scoped.rpc("cancel_table", { p_table_id: counterId });
      return json(422, { error: bill?.error ?? "bill_failed" });
    }
    const billId = String(bill.bill_id);
    const amount = Number(bill.total ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      await scoped.rpc("cancel_table", { p_table_id: counterId });
      return json(422, { error: "bill_failed" });
    }

    const charged = await providerCharge(cfg, {
      amount,
      externalReference: `${restaurantId}:${billId}`,
      displayName: "Balcão",
      customerName: "Balcão",
      method,
    });
    if ("error" in charged) {
      await scoped.rpc("cancel_table", { p_table_id: counterId });
      return json(502, { error: charged.error });
    }

    await linkTransaction(billId, method, cfg.provider, charged.orderId);
    const chargeId = await insertCharge({
      restaurant_id: restaurantId,
      bill_id: billId,
      provider: cfg.provider,
      order_id: charged.orderId,
      payment_id: charged.paymentId,
      terminal: cfg.terminalId ?? cfg.serials[0] ?? null,
      mode: "counter",
      amount,
      method,
      status: "created",
      expires_at: charged.expiresAt,
      created_by: caller.user.id,
    });
    return json(200, {
      ok: true,
      chargeId,
      billId,
      orderId: charged.orderId,
      total: amount,
      expiresAt: charged.expiresAt,
    });
  }

  // mode = table: conta de mesa (drawer do Caixa / Fechamento).
  const tableUid = String(body.tableUid ?? "");
  if (!UUID_RE.test(tableUid)) return json(400, { error: "Requisição inválida." });

  const { data: billRes } = await scoped.rpc("close_bill", {
    p_table_id: tableUid,
    p_scope: body.scope === "pessoa" ? "pessoa" : "mesa",
    p_person: typeof body.person === "string" && body.person ? body.person : null,
    p_service_fee: body.serviceFeeEnabled === true,
    p_discount: Number(body.discount ?? 0) || 0,
    p_tip: Number(body.tip ?? 0) || 0,
    p_coupon_code: typeof body.couponCode === "string" && body.couponCode ? body.couponCode : null,
    p_method: method,
    p_amount: body.amount != null ? Number(body.amount) : null,
    p_received: null,
    p_idem: null,
    p_status: "pending",
    p_integration: null,
  });
  const bill = (billRes ?? null) as {
    ok?: boolean;
    bill_id?: string;
    total?: number | string;
    error?: string;
  } | null;
  if (bill?.ok !== true || !bill.bill_id) return json(422, { error: bill?.error ?? "bill_failed" });
  const billId = String(bill.bill_id);
  const amount = Number(bill.total ?? 0);
  if (!Number.isFinite(amount) || amount <= 0) return json(422, { error: "bill_failed" });

  const charged = await providerCharge(cfg, {
    amount,
    externalReference: `${restaurantId}:${billId}`,
    displayName: "Mesa",
    method,
  });
  if ("error" in charged) {
    // Conta fica aberta com a transação rejeitada: o caixa pode reenviar ou
    // escolher outro método (mesmo destino de um Pix recusado).
    await admin
      .from("payment_transactions")
      .update({ status: "rejected" })
      .eq("bill_id", billId)
      .eq("status", "pending")
      .eq("method", method);
    return json(502, { error: charged.error, billId });
  }

  await linkTransaction(billId, method, cfg.provider, charged.orderId);
  const chargeId = await insertCharge({
    restaurant_id: restaurantId,
    bill_id: billId,
    provider: cfg.provider,
    order_id: charged.orderId,
    payment_id: charged.paymentId,
    terminal: cfg.terminalId ?? cfg.serials[0] ?? null,
    mode: "table",
    amount,
    method,
    status: "created",
    expires_at: charged.expiresAt,
    created_by: caller.user.id,
  });
  return json(200, {
    ok: true,
    chargeId,
    billId,
    orderId: charged.orderId,
    total: amount,
    expiresAt: charged.expiresAt,
  });
}

async function loadCharge(restaurantId: string, chargeId: string): Promise<ChargeRow | null> {
  if (!UUID_RE.test(chargeId)) return null;
  const { data } = await admin
    .from("card_charges")
    .select(
      "id, restaurant_id, bill_id, provider, order_id, payment_id, mode, amount, method, status",
    )
    .eq("id", chargeId)
    .eq("restaurant_id", restaurantId)
    .maybeSingle();
  return (data as ChargeRow | null) ?? null;
}

async function handleStatus(body: Record<string, any>, authHeader: string): Promise<Response> {
  const restaurantId = String(body.restaurantId ?? "");
  const chargeId = String(body.chargeId ?? "");
  if (!UUID_RE.test(restaurantId)) return json(400, { error: "Requisição inválida." });
  const caller = await requireRole(authHeader, restaurantId, STAFF_ROLES);
  if ("status" in caller) return json(caller.status, { error: caller.error });

  const charge = await loadCharge(restaurantId, chargeId);
  if (!charge) return json(404, { error: "charge_not_found" });
  if (isTerminalState(charge.status as never)) {
    return json(200, { ok: true, state: charge.status });
  }

  const cfg = await readCardConfig(restaurantId);
  if (!cfg.provider) return json(409, { error: "integration_not_configured" });
  const parsed = await providerState(cfg, charge.order_id);
  if ("error" in parsed) return json(502, { error: parsed.error, state: charge.status });

  const outcome = await applyChargeOutcome(admin, charge, parsed);
  let billStatus: string | null = null;
  if (charge.bill_id) {
    const { data: bill } = await admin
      .from("bills")
      .select("status")
      .eq("id", charge.bill_id)
      .maybeSingle();
    billStatus = bill ? String((bill as { status: string }).status) : null;
  }
  return json(200, {
    ok: true,
    state: outcome.state,
    released: outcome.released,
    billStatus,
  });
}

async function handleCancel(body: Record<string, any>, authHeader: string): Promise<Response> {
  const restaurantId = String(body.restaurantId ?? "");
  const chargeId = String(body.chargeId ?? "");
  if (!UUID_RE.test(restaurantId)) return json(400, { error: "Requisição inválida." });
  const caller = await requireRole(authHeader, restaurantId, STAFF_ROLES);
  if ("status" in caller) return json(caller.status, { error: caller.error });

  const charge = await loadCharge(restaurantId, chargeId);
  if (!charge) return json(404, { error: "charge_not_found" });
  if (isTerminalState(charge.status as never)) {
    return json(200, { ok: true, state: charge.status });
  }

  const cfg = await readCardConfig(restaurantId);
  if (cfg.provider) await providerCancel(cfg, charge.order_id);
  const outcome = await applyChargeOutcome(admin, charge, { state: "canceled" });
  return json(200, { ok: true, state: outcome.state, released: outcome.released });
}

async function handleTerminals(body: Record<string, any>, authHeader: string): Promise<Response> {
  const restaurantId = String(body.restaurantId ?? "");
  if (!UUID_RE.test(restaurantId)) return json(400, { error: "Requisição inválida." });
  const caller = await requireRole(authHeader, restaurantId, STAFF_ROLES);
  if ("status" in caller) return json(caller.status, { error: caller.error });

  const cfg = await readCardConfig(restaurantId);
  if (!cfg.mpAccessToken) return json(409, { error: "integration_not_configured" });
  const response = await fetch(`${MP_TERMINALS_URL}?limit=50`, {
    headers: { Authorization: `Bearer ${cfg.mpAccessToken}` },
  }).catch(() => null);
  if (!response?.ok) return json(502, { error: "provider_unreachable" });
  const payload = (await response.json().catch(() => null)) as {
    data?: { terminals?: { id?: string; operating_mode?: string }[] };
  } | null;
  const terminals = (payload?.data?.terminals ?? []).map((t) => ({
    id: String(t.id ?? ""),
    mode: String(t.operating_mode ?? ""),
  }));
  return json(200, { ok: true, terminals });
}

async function handleConfigStatus(body: Record<string, any>, authHeader: string): Promise<Response> {
  const restaurantId = String(body.restaurantId ?? "");
  if (!UUID_RE.test(restaurantId)) return json(400, { error: "Requisição inválida." });
  const caller = await requireRole(authHeader, restaurantId, STAFF_ROLES);
  if ("status" in caller) return json(caller.status, { error: caller.error });
  const cfg = await readCardConfig(restaurantId);
  return json(200, {
    ok: true,
    provider: cfg.provider,
    terminalId: cfg.terminalId,
    serials: cfg.serials,
    hasMpToken: Boolean(cfg.mpAccessToken),
    hasPagarmeKey: Boolean(cfg.pagarmeSecretKey),
    pagarmeRefererConfigured: Boolean(PAGARME_REFERER),
  });
}

async function handleSaveSecrets(body: Record<string, any>, authHeader: string): Promise<Response> {
  const restaurantId = String(body.restaurantId ?? "");
  if (!UUID_RE.test(restaurantId)) return json(400, { error: "Requisição inválida." });
  const caller = await requireRole(authHeader, restaurantId, MANAGER_ROLES);
  if ("status" in caller) return json(caller.status, { error: caller.error });

  const key = typeof body.pagarmeSecretKey === "string" ? body.pagarmeSecretKey.trim() : null;
  const { data, error } = await admin
    .schema("private")
    .from("card_secrets")
    .upsert(
      { restaurant_id: restaurantId, pagarme_secret_key: key || null, updated_at: new Date().toISOString() },
      { onConflict: "restaurant_id" },
    )
    .select("restaurant_id");
  if (error) return json(500, { error: error.message });
  if (!data?.length) return json(403, { error: "Sem permissão para salvar a credencial." });
  return json(200, { ok: true });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  const authHeader = req.headers.get("Authorization") ?? "";
  let body: Record<string, any>;
  try {
    body = (await req.json()) as Record<string, any>;
  } catch {
    return json(400, { error: "Requisição inválida." });
  }

  try {
    switch (body.action) {
      case "charge":
        return await handleCharge(body, authHeader);
      case "status":
        return await handleStatus(body, authHeader);
      case "cancel":
        return await handleCancel(body, authHeader);
      case "terminals":
        return await handleTerminals(body, authHeader);
      case "config_status":
        return await handleConfigStatus(body, authHeader);
      case "save_secrets":
        return await handleSaveSecrets(body, authHeader);
      default:
        return json(400, { error: "unknown_action" });
    }
  } catch (error) {
    console.error("card-charge: erro inesperado", error);
    return json(500, { error: "internal_error" });
  }
});
