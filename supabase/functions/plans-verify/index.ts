// Reconciliação da assinatura sob demanda (spec 2026-10-17).
//
// O webhook é otimização de latência, não mais a única fonte: se o evento
// do Mercado Pago não chegar, quem paga fica bloqueado para sempre. Esta
// função consulta GET /preapproval/{id} e reaplica o estado AUTORITATIVO
// do MP pela MESMA RPC idempotente (private.register_plan_payment, 15).
// Webhook e verificação convergem no mesmo caminho de efeito.
//
// Corpo: { restaurantId? }. Com restaurantId → requireOwner idêntico ao
// plans-checkout (só o dono). Sem → modo "all": o servidor lista via RLS
// as lojas onde o caller é dono (caso do /planos, que não conhece a
// membership) e verifica cada uma — 1 GET por loja, sem paralelismo.
//
// O token mora em private.platform_secrets (service_role); o corpo do
// cliente nunca é fonte de verdade — status vem do GET, igual ao webhook.
//
// Deploy: supabase functions deploy plans-verify
// (MANTER o verify-jwt ligado: quem chama é o painel/landing logados —
// o contrário do plans-webhook, que o MP chama sem JWT.)

import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";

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

// GET no MP com timeout: o cliente espera no máximo 8s (a UI do gate tem
// os próprios 1500ms mínimos de spinner, mas a rede não é confiável).
const MP_TIMEOUT_MS = 8000;

const mpGet = (accessToken: string, path: string) =>
  fetch(`https://api.mercadopago.com${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(MP_TIMEOUT_MS),
  });

// Espelho dos helpers do plans-webhook (linhas 97-103): mesmos domínios da
// 15 (`check (plan in ...)`) — valor de fora que não estoura a constraint.
const planOr = (value: unknown, fallback = "basico"): string =>
  value === "profissional" || value === "basico" ? value : fallback;

const amountOf = (value: unknown): number => {
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : 0;
};

type SecretsRow = { mp_access_token: string | null };

type MpPreapproval = {
  id?: string;
  status?: string;
  transaction_amount?: number;
  next_payment_date?: string | null;
  external_reference?: string | null;
  metadata?: { plan?: string };
};

// Cópia literal do requireOwner do plans-checkout (linhas 51-73): o dono é
// quem pode reconciliar; a membership vem da policy members_select.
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

// Modo "all": RLS entrega só as memberships do próprio caller; o filtro de
// papel acontece aqui (um gerente não deve disparar GETs no MP da loja).
async function listOwnerRestaurants(
  authHeader: string,
): Promise<{ ids: string[] } | { status: number; error: string }> {
  const scoped = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  // Token explícito, igual ao requireOwner: no edge runtime não existe
  // "sessão salva" no cliente — sem isto o getUser cai em "session missing".
  const token = authHeader.replace(/^Bearer\s+/i, "");
  const { data: caller, error } = await scoped.auth.getUser(token);
  if (error || !caller.user) return { status: 401, error: "Sessão inválida." };

  const { data: rows, error: listError } = await scoped
    .from("restaurant_members")
    .select("restaurant_id")
    .eq("user_id", caller.user.id)
    .eq("role", "dono");
  if (listError) return { status: 500, error: "Falha ao listar restaurantes." };
  return { ids: (rows ?? []).map((row) => String(row.restaurant_id)) };
}

async function handleVerify(
  admin: SupabaseClient,
  authHeader: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const restaurantId = typeof body.restaurantId === "string" ? body.restaurantId : "";

  let targets: string[];
  if (restaurantId) {
    if (!UUID_RE.test(restaurantId)) return json(400, { error: "Requisição inválida." });
    const caller = await requireOwner(authHeader, restaurantId);
    if ("status" in caller) return json(caller.status, { error: caller.error });
    targets = [restaurantId];
  } else {
    const listed = await listOwnerRestaurants(authHeader);
    if ("status" in listed) return json(listed.status, { error: listed.error });
    targets = listed.ids;
  }
  // Sem loja nenhuma (nunca assinou / não é dono de nada): caso legítimo,
  // mesmo shape de "sem preapproval" — nada a consultar no MP.
  if (targets.length === 0)
    return json(200, { ok: true, checked: false, reason: "no_subscription" });

  // Segredo DEPOIS da autorização (mesma ordem do checkout): quem não é
  // dono não deve descobrir estado da plataforma.
  const { data } = await admin
    .schema("private")
    .from("platform_secrets")
    .select("mp_access_token")
    .eq("id", true)
    .maybeSingle();
  const secrets = (data ?? null) as SecretsRow | null;
  if (!secrets?.mp_access_token)
    return json(409, { error: "integration_not_configured" });

  const results: { restaurantId: string; status: string }[] = [];
  for (const id of targets) {
    // Linha mais recente da loja: fonte de plano/valor do fluxo antigo (no
    // fluxo por plano hospedado ela só nasce na primeira reconciliação).
    const { data: row } = await admin
      .from("subscription_payments")
      .select("plan, amount, mp_preapproval_id")
      .eq("restaurant_id", id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    // A assinatura vive no MP. No fluxo por plano hospedado (2026-10-18) o
    // MP cria a preapproval NO PAGAMENTO herdando o plano cujo
    // external_reference é o restaurantId — o search é o caminho. Sem
    // resultado, cai no id gravado (fluxo antigo, 2026-10-17).
    let preapprovalId: string | null = null;
    let preapproval: MpPreapproval | null = null;
    try {
      const response = await mpGet(
        secrets.mp_access_token,
        `/preapproval/search?external_reference=${id}&sort=date_created&criteria=desc`,
      );
      if (!response.ok) {
        console.error(`plans-verify: search falhou (${response.status})`);
        return json(502, { error: "Falha ao consultar o gateway." });
      }
      const body = (await response.json()) as { results?: MpPreapproval[] };
      const found = (body.results ?? []).find((item) => item?.id);
      if (found) {
        preapprovalId = String(found.id);
        preapproval = found;
      }
    } catch (caught) {
      console.error("plans-verify: search da preapproval:", caught);
      return json(502, { error: "Falha ao consultar o gateway." });
    }

    // Legado: quem já pagou pelo fluxo antigo tem o id na própria linha.
    if (!preapprovalId) {
      const legacyId = (row as { mp_preapproval_id?: string } | null)?.mp_preapproval_id;
      if (!legacyId) continue;
      try {
        const response = await mpGet(secrets.mp_access_token, `/preapproval/${legacyId}`);
        if (!response.ok) {
          console.error(`plans-verify: GET da preapproval falhou (${response.status})`);
          return json(502, { error: "Falha ao consultar o gateway." });
        }
        preapproval = (await response.json()) as MpPreapproval;
        preapprovalId = legacyId;
      } catch (caught) {
        console.error("plans-verify: GET da preapproval:", caught);
        return json(502, { error: "Falha ao consultar o gateway." });
      }
    }
    if (!preapprovalId || !preapproval) continue;

    // Espelho do plans-webhook (linhas 184-197): o mesmo vocabulário de
    // status que a RPC 15 entende (authorized/approved → ativo etc.).
    const mpStatus = (preapproval.status ?? "").toLowerCase();
    const status =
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

    // Plano/valor: o cliente nunca manda. No fluxo por plano hospedado a
    // linha e o metadata podem não existir — restaurants.plan é a fonte
    // (é o plano que o dono escolheu no painel; a RPC alinha o mesmo valor).
    const { data: restaurantRow } = await admin
      .from("restaurants")
      .select("plan")
      .eq("id", id)
      .maybeSingle();
    const plan = planOr(
      (restaurantRow as { plan?: string } | null)?.plan ??
        (row as { plan?: string } | null)?.plan ??
        preapproval.metadata?.plan,
    );
    const amount = amountOf(
      (row as { amount?: number } | null)?.amount ?? preapproval.transaction_amount,
    );

    const { data: result } = await admin.schema("private").rpc("register_plan_payment", {
      p_restaurant_id: id,
      p_plan: plan,
      p_amount: amount,
      p_status: status,
      p_preapproval_id: preapprovalId,
      p_payment_id: null,
      p_period_end: preapproval.next_payment_date ?? null,
    });
    if ((result as { ok?: boolean } | null)?.ok === false) {
      // Inesperado: requireOwner/RLS provaram que a loja existe. Fail-safe:
      // interrompe sem aplicar mais nada (o que já foi aplicado é idempotente).
      console.error("plans-verify: register_plan_payment", JSON.stringify(result));
      return json(500, { error: "Falha ao aplicar a verificação." });
    }

    results.push({ restaurantId: id, status });
  }

  // Nenhuma loja tinha preapproval (cliente nunca iniciou checkout, ou o
  // insert do checkout falhou): caso legítimo, sem-cobranca no front.
  if (results.length === 0)
    return json(200, { ok: true, checked: false, reason: "no_subscription" });
  return json(200, { ok: true, checked: true, results });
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
    return await handleVerify(admin, authHeader, body);
  } catch (caught) {
    console.error("plans-verify:", caught);
    return json(500, { error: "Falha inesperada na verificação." });
  }
});
