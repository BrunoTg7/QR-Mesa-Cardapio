// Cobrança da assinatura da plataforma - Fase 4 do plano de produção (T7).
//
// Duas actions (POST + JWT obrigatório):
//   1. { restaurantId, plan, backUrl } - cria/reusa o plano da loja no MP
//      e devolve o `init_point` do checkout HOSPEDADO para redirecionar;
//   2. { action: "public-key" } - devolve a public key do SDK usada pelo
//      checkout TRANSPARENTE (modal da landing, spec 2026-10-23).
//
// O token e a public key moram em private.platform_secrets (nunca no .env,
// D8 da 14) e o preço vem do _shared/plans.ts, nunca do corpo da requisição.
//
// Papel: só o DONO do restaurante pode abrir o checkout (gerente/caixa não
// podem endividar a loja); a action public-key não move dinheiro e passa
// só pela sessão (verify-jwt).
//
// Deploy: supabase functions deploy plans-checkout
// (MANTER o verify-jwt ligado: quem chama é a landing logada; o retorno do
// checkout vai para /planos na Vercel, não para cá.)

import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { isAllowedCheckoutBackUrl } from "../_shared/backurl.ts";
import { PLANS, ensureMpPlan } from "../_shared/plans.ts";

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

type SecretsRow = {
  mp_access_token: string | null;
  mp_webhook_secret: string | null;
  mp_public_key?: string | null;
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

// ensureMpPlan (plano por restaurante, cache por search) saiu para
// _shared/plans.ts em 2026-10-23: o checkout transparente da landing
// (plans-subscribe) usa exatamente o mesmo plano - fonte única.

async function handleStart(
  admin: SupabaseClient,
  authHeader: string,
  body: Record<string, unknown>,
): Promise<Response> {
  // Checkout transparente (spec 2026-10-23): a public key do SDK só vai pro
  // browser de quem está logado (verify-jwt aqui) - mesma regra do access
  // token, que continua exclusivamente no banco. Vem ANTES das validações de
  // restaurantId/plan/backUrl: esta action não manda esses campos e não
  // precisa de requireOwner (a chave é pública; o gate é a sessão).
  if (body.action === "public-key") {
    const { data } = await admin
      .schema("private")
      .from("platform_secrets")
      .select("mp_public_key")
      .eq("id", true)
      .maybeSingle();
    const publicKey = (data as { mp_public_key?: string } | null)?.mp_public_key;
    if (!publicKey) return json(409, { error: "integration_not_configured" });
    return json(200, { ok: true, publicKey });
  }

  const restaurantId = typeof body.restaurantId === "string" ? body.restaurantId : "";
  const plan = typeof body.plan === "string" ? body.plan.trim().toLowerCase() : "";
  const backUrl = typeof body.backUrl === "string" ? body.backUrl : "";
  if (!UUID_RE.test(restaurantId)) return json(400, { error: "Requisição inválida." });
  if (!(plan in PLANS)) return json(400, { error: "Plano inválido." });
  // Só retorno por HTTPS no /planos da própria origem do painel (ou
  // localhost em dev - regra pura compartilhada, testada no front, §7).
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
