// Checkout TRANSPARENTE da assinatura (spec 2026-10-23) - modal da landing.
//
// O form de cartão mora no browser (SDK oficial do Mercado Pago → token de
// uso único) e esta função cria a assinatura DIRETO no MP, sem redirect:
//
//   { restaurantId, plan, cardTokenId, holderEmail? }
//     1. requireOwner (idem plans-checkout: só o dono pode endividar a loja)
//     2. access token em private.platform_secrets (409 se ausente)
//     3. ensureMpPlan (_shared/plans.ts) - plano por restaurante, cacheado
//     4. POST /preapproval { preapproval_plan_id, card_token_id,
//        external_reference, status: "authorized" } - modelos COM plano do
//        MP exigem cartão na mão (a API recusa preapproval sem plano,
//        401 "This app can't create preapprovals without a plan")
//     5. RPC private.register_plan_payment (migração 15) com o status
//        autoritativo → restaurants.status = 'ativo' NA HORA (religação
//        imediata; webhook/verify seguem como rede de segurança)
//
// Preço NUNCA vem do corpo: vem do plano MP (auto_recurring) e do PLANS.
// Primeira cobrança é agendada (~1h) pelo MP: se falhar depois, webhook e
// plans-verify reconciliam (a assinatura é achável por external_reference).
//
// Se a RPC falhar DEPOIS de a assinatura existir no MP, respondemos
// { ok: true, activated: false } - o front chama o verify (busca por
// external_reference + mesma RPC idempotente) e a ativação se autocura.
// Nunca 500 nesse ponto: um retry do usuário geraria UMA SEGUNDA
// assinatura com um cartão-token novo.
//
// Deploy: supabase functions deploy plans-subscribe
// (verify-jwt LIGADO: quem chama é a landing logada.)

import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { PLANS, ensureMpPlan } from "../_shared/plans.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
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

// Causa legível do MP (recusa de cartão), no máx. 160 chars; se o texto vier
// técnico/demais longo, a front mostra a mensagem genérica padrão.
function mpDetail(body: Record<string, unknown> | null): string {
  const causes = Array.isArray(body?.cause) ? (body?.cause as { description?: unknown }[]) : [];
  const detail = causes
    .map((c) => String(c?.description ?? "").trim())
    .filter(Boolean)
    .join(" - ");
  return detail.length > 0 && detail.length <= 160 ? detail : "";
}

async function handleSubscribe(
  admin: SupabaseClient,
  authHeader: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const restaurantId = typeof body.restaurantId === "string" ? body.restaurantId : "";
  const plan = typeof body.plan === "string" ? body.plan.trim().toLowerCase() : "";
  const cardTokenId = typeof body.cardTokenId === "string" ? body.cardTokenId.trim() : "";
  const holderEmail = typeof body.holderEmail === "string" ? body.holderEmail.trim() : "";

  if (!UUID_RE.test(restaurantId)) return json(400, { error: "Pedido inválido." });
  if (!(plan in PLANS)) return json(400, { error: "Plano inválido." });
  if (!cardTokenId || cardTokenId.length > 100) return json(400, { error: "Pedido inválido." });
  if (holderEmail.length > 320) return json(400, { error: "Pedido inválido." });

  const caller = await requireOwner(authHeader, restaurantId);
  if ("status" in caller) return json(caller.status, { error: caller.error });

  const { data } = await admin
    .schema("private")
    .from("platform_secrets")
    .select("mp_access_token")
    .eq("id", true)
    .maybeSingle();
  const accessToken = (data as { mp_access_token?: string | null } | null)?.mp_access_token;
  if (!accessToken) return json(409, { error: "integration_not_configured" });

  const { label, amount } = PLANS[plan];
  const mpPlan = await ensureMpPlan(accessToken, label, amount, restaurantId);
  if ("error" in mpPlan) return json(502, { error: mpPlan.error });

  // Assinatura COM plano: a criação é via card_token (form transparente).
  // back_url documentado no payload (o fluxo de cartão não redireciona; o
  // MP aceita a URL pública do plano como fallback de navegação).
  const payload: Record<string, unknown> = {
    preapproval_plan_id: mpPlan.planId,
    card_token_id: cardTokenId,
    external_reference: restaurantId,
    status: "authorized",
    back_url: `${SUPABASE_URL}/planos`,
  };
  if (holderEmail) payload.payer_email = holderEmail;

  const response = await fetch("https://api.mercadopago.com/preapproval", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "X-Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  const mpBody = (await response?.json().catch(() => null)) as Record<string, unknown> | null;
  const preapprovalId = typeof mpBody?.id === "string" ? mpBody.id : "";

  if (!response?.ok || !preapprovalId) {
    const status = response?.status ?? 0;
    const detail = mpDetail(mpBody);
    console.error("plans-subscribe: MP recusou", status, JSON.stringify(mpBody));
    // 401 sem causa = token da plataforma ruim (não é o cartão) → gateway.
    if (status >= 500 || (status === 401 && !detail))
      return json(502, { error: "Falha ao consultar o gateway." });
    return json(402, {
      error: detail || "O Mercado Pago recusou o pagamento. Confira os dados do cartão.",
    });
  }

  const status = typeof mpBody.status === "string" && mpBody.status ? mpBody.status : "authorized";
  const activated = status === "authorized" || status === "approved";

  const { data: result, error: rpcError } = await admin
    .schema("private")
    .rpc("register_plan_payment", {
      p_restaurant_id: restaurantId,
      p_plan: plan,
      p_amount: amount,
      p_status: status,
      p_preapproval_id: preapprovalId,
      p_payment_id: null,
      p_period_end: typeof mpBody.next_payment_date === "string" ? mpBody.next_payment_date : null,
    });
  if (rpcError || (result as { ok?: boolean } | null)?.ok === false) {
    // A assinatura EXISTE no MP: o front reconcilia pelo plans-verify
    // (busca por external_reference + esta RPC idempotente). Nunca 500
    // aqui - o usuário não pode tentar de novo com cartão-token novo.
    console.error(
      "plans-subscribe: RPC de ativação falhou - front deve chamar o verify",
      rpcError?.message ?? JSON.stringify(result),
    );
    return json(200, { ok: true, activated: false, status, preapprovalId });
  }

  return json(200, { ok: true, activated, status, preapprovalId });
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
    return await handleSubscribe(admin, authHeader, body);
  } catch (caught) {
    console.error("plans-subscribe:", caught);
    return json(500, { error: caught instanceof Error ? caught.message : "Falha inesperada." });
  }
});
