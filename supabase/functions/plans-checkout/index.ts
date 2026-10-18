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

// Preapproval = recorrência mensal. `external_reference` carrega o
// restaurant_id para o webhook devolver sem consulta; `metadata` é o plano,
// porque o webhook lê a linha criada abaixo e o metadata é o fallback.
async function createPreapproval(
  accessToken: string,
  plan: string,
  label: string,
  amount: number,
  restaurantId: string,
  backUrl: string,
): Promise<{ id: string; initPoint: string } | { error: string }> {
  const payload = {
    reason: `QR Mesa Cardápio — ${label}`,
    external_reference: restaurantId,
    back_url: backUrl,
    auto_return: "approved",
    transaction_amount: amount,
    frequency: 1,
    frequency_type: "months",
    notification_url: `${SUPABASE_URL}/functions/v1/plans-webhook`,
    metadata: { restaurant_id: restaurantId, plan },
  };

  const post = (body: Record<string, unknown>) =>
    fetch("https://api.mercadopago.com/preapproval", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "X-Idempotency-Key": crypto.randomUUID(),
      },
      body: JSON.stringify(body),
    });

  let response = await post(payload);
  // Conta do MP sem domínio cadastrado recusa `auto_return`/`back_url`; sem
  // ele o checkout ainda funciona e o usuário volta pelo link do próprio MP.
  if (!response.ok) {
    console.warn(`plans-checkout: MP recusou com auto_return (${response.status}), re-tentando sem`);
    const { auto_return: _ignored, ...fallback } = payload;
    response = await post(fallback);
  }

  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.id || !body?.init_point) {
    console.error("plans-checkout: Mercado Pago recusou", response.status, JSON.stringify(body));
    return { error: "Falha ao abrir o checkout no gateway." };
  }
  return { id: String(body.id), initPoint: String(body.init_point) };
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
  const mp = await createPreapproval(secrets.mp_access_token, plan, label, amount, restaurantId, backUrl);
  if ("error" in mp) return json(502, { error: mp.error });

  // Linha pendente: o webhook atualiza por mp_preapproval_id (RPC da 15) e é
  // ela que o Manager lê como histórico. Falha aqui não trava o checkout.
  const { error: insertError } = await admin.from("subscription_payments").insert({
    restaurant_id: restaurantId,
    plan,
    amount,
    status: "pending",
    mp_preapproval_id: mp.id,
  });
  if (insertError) {
    console.error("plans-checkout: insert falhou", insertError.code, insertError.message);
  }

  return json(200, { ok: true, initPoint: mp.initPoint, preapprovalId: mp.id });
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
