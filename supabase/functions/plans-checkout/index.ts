// Cobrança da assinatura da plataforma — Fase 4 do plano de produção (T7).
//
// O painel (Configurações → Conta → Assinatura) chama esta função; ela cria
// uma preapproval (recorrência mensal) no Mercado Pago DA PLATAFORMA e devolve
// o `init_point` (URL do checkout hospedado) para o navegador redirecionar.
//
// O token mora em private.platform_secrets (não existe para o front, D8 da 14)
// e o preço vem daqui, nunca do corpo da requisição: o cliente manda só
// { restaurantId, plan } e o valor é decidido no servidor.
//
// Papel: só o DONO do restaurante (gerente/caixa não podem endividar a loja).
//
// Deploy: supabase functions deploy plans-checkout
// (MANTER o verify-jwt ligado: quem chama é o painel logado; o retorno do
// checkout vai para /planos na Vercel, não para cá.)

import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { isAllowedCheckoutBackUrl } from "../_shared/backurl.ts";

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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Fonte única de preço do plano — espelha PublicSite (`plans`) e a coluna
// restaurants.monthly_price. Se o preço mudar, muda aqui e no rodapé da 15.
const PLANS: Record<string, { label: string; amount: number }> = {
  basico: { label: "Plano Básico", amount: 49.9 },
  profissional: { label: "Plano Profissional", amount: 89.9 },
};

type SecretsRow = {
  mp_access_token: string | null;
  mp_webhook_secret: string | null;
};

// O dono é quem assina: a membership vem da policy members_select (cada um
// enxerga só a própria linha), então o papel lido aqui é o papel real.
async function requireOwner(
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
  if (role !== "dono") {
    return { status: 403, error: "Somente o dono do restaurante pode assinar." };
  }
  return { user: { id: caller.user.id } };
}

// (O createPreapproval direto — modelo 2026-10-17 — saiu daqui em
// 2026-10-18: integrações novas do MP recusam preapproval sem plano.
// O corpo vivo do checkout é ensureMpPlan, abaixo.)

// ---- Checkout por plano hospedado (2026-10-18) ----------------------------
// Integrações NOVAS do MP recusam preapproval sem plano (401 "This app can't
// create preapprovals without a plan") e preapproval COM plano exige
// card_token (cobrança com cartão na mão). O caminho de checkout hospedado é
// então o init_point do PRÓPRIO plano: o comprador paga no checkout do MP e
// o MP cria a assinatura. Um plano POR RESTAURANTE (external_reference =
// restaurantId) é o que permite ao plans-verify achar a assinatura depois
// (search por external_reference). Idempotente: plano existente é reusado.
async function ensureMpPlan(
  accessToken: string,
  label: string,
  amount: number,
  restaurantId: string,
): Promise<{ initPoint: string } | { error: string }> {
  const reason = `QR Mesa Cardápio — ${label}`;
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json",
  };

  // 1) Cache: planos ativos do MP com este reason; o corte por
  //    external_reference garante o plano DA loja certa.
  const search = await fetch(
    `https://api.mercadopago.com/preapproval_plan/search?status=active&q=${encodeURIComponent(label)}`,
    { headers, signal: AbortSignal.timeout(8000) },
  ).catch(() => null);
  if (search?.ok) {
    const body = await search.json().catch(() => null);
    const match = (body?.results ?? []).find(
      (item: { external_reference?: string; reason?: string; init_point?: string }) =>
        item?.external_reference === restaurantId &&
        item?.reason === reason &&
        typeof item?.init_point === "string",
    );
    if (match) return { initPoint: String(match.init_point) };
  }

  // 2) Plano novo da loja. `back_url` do plano NÃO aceita localhost (o MP
  //    valida URL pública): o retorno de dev é manual — volta no painel e
  //    clica "Já fiz o pagamento". Em produção, trocar pelo domínio real do
  //    site quando existir (PUT /preapproval_plan/{id} atualiza os planos
  //    já criados).
  const response = await fetch("https://api.mercadopago.com/preapproval_plan", {
    method: "POST",
    headers: { ...headers, "X-Idempotency-Key": crypto.randomUUID() },
    body: JSON.stringify({
      reason,
      external_reference: restaurantId,
      back_url: `${SUPABASE_URL}/planos`,
      auto_recurring: {
        frequency: 1,
        frequency_type: "months",
        transaction_amount: amount,
        currency_id: "BRL",
      },
    }),
    signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  const body = await response?.json().catch(() => null);
  if (!response?.ok || typeof body?.init_point !== "string") {
    console.error("plans-checkout: plano recusado", response?.status, JSON.stringify(body));
    return { error: "Falha ao abrir o checkout no gateway." };
  }
  return { initPoint: body.init_point };
}

async function handleStart(
  admin: SupabaseClient,
  authHeader: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const restaurantId = typeof body.restaurantId === "string" ? body.restaurantId : "";
  const plan = typeof body.plan === "string" ? body.plan.trim().toLowerCase() : "";
  const backUrl = typeof body.backUrl === "string" ? body.backUrl : "";
  if (!UUID_RE.test(restaurantId)) return json(400, { error: "Requisição inválida." });
  if (!(plan in PLANS)) return json(400, { error: "Plano inválido." });
  // Só retorno por HTTPS no /planos da própria origem do painel (ou
  // localhost em dev — regra pura compartilhada, testada no front, §7).
  if (!isAllowedCheckoutBackUrl(backUrl)) return json(400, { error: "Requisição inválida." });

  const caller = await requireOwner(authHeader, restaurantId);
  if ("status" in caller) return json(caller.status, { error: caller.error });

  const { data } = await admin
    .schema("private")
    .from("platform_secrets")
    .select("mp_access_token, mp_webhook_secret")
    .eq("id", true)
    .maybeSingle();
  const secrets = (data ?? null) as SecretsRow | null;
  if (!secrets?.mp_access_token)
    return json(409, { error: "integration_not_configured" });

  const { label, amount } = PLANS[plan];
  const mpPlan = await ensureMpPlan(secrets.mp_access_token, label, amount, restaurantId);
  if ("error" in mpPlan) return json(502, { error: mpPlan.error });

  // Sem linha pendente: no fluxo por plano a assinatura só nasce no MP quando
  // o comprador paga (hosted checkout); o histórico entra depois pela RPC
  // idempotente da 15 (register_plan_payment), chamada pelo plans-verify e
  // pelo plans-webhook.
  return json(200, { ok: true, initPoint: mpPlan.initPoint });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (!SUPABASE_URL || !ANON_KEY || !SERVICE_ROLE_KEY)
    return json(500, { error: "Função sem credenciais configuradas." });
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

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  try {
    return await handleStart(admin, authHeader, body);
  } catch (caught) {
    console.error("plans-checkout:", caught);
    return json(500, { error: caught instanceof Error ? caught.message : "Falha inesperada." });
  }
});
