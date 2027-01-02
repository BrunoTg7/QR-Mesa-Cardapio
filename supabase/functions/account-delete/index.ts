// Exclusão de conta - LGPD art. 18 (auditoria 2026-10-29, item D-4).
// v2 (Fase 0, migração 26_exclusao_conta_lgpd.sql): a loja não é mais
// apagada em cascade aqui - vira TÚMULO com o FINANCEIRO RETIDO, e o
// purgador (pg_cron) apaga de verdade quando o prazo de retenção vence.
//
// O servidor faz tudo (o navegador nunca apaga dado direto):
//   1. valida o JWT do próprio usuário - nunca aceita id de terceiro;
//   2. exige {"confirm": "EXCLUIR"} (mesma trava digitada no Settings);
//   3. ANTES de apagar NADA, duas travas (409 com texto pt-BR, que o
//      Settings.tsx exibe direto):
//        - loja com OUTROS membros → 409 (não apagamos dado de terceiros);
//        - assinatura ativa no MP → cancela no MP e só prossegue se o
//          cancelamento confirmar; se não confirmar → 409 (o dono não pode
//      ficar sendo cobrado por uma conta que sumiu);
//   4. para cada loja: chama a RPC private.close_restaurant_account com o
//      JWT DO DONO (auth.uid() dentro da RPC confere owner_id) - ela
//      anonimiza a loja, apaga o operacional e retém o financeiro;
//   5. purga os arquivos de assets/{restaurantId}/;
//   6. apaga o auth user → cascade remove profiles e restaurant_members.
//
// Ações: única (POST).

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

type Membership = { restaurant_id: string; role: string };

// Cancela a assinatura recorrente mais recente da loja no Mercado Pago.
// DIFERENTE do v1 (best effort), aqui o resultado VIRA TRAVA: `true` =
// seguro prosseguir (nada a cancelar, cancelado agora, ou já cancelada);
// `false` = não confirmou → a edge responde 409 e nada é apagado.
async function cancelSubscription(admin: SupabaseClient, restaurantId: string): Promise<boolean> {
  try {
    const { data: secretRow } = await admin
      .schema("private")
      .from("platform_secrets")
      .select("mp_access_token")
      .eq("id", true)
      .maybeSingle();
    const token = (secretRow as { mp_access_token?: string | null } | null)?.mp_access_token;
    if (!token) {
      // Sem token não há como a plataforma ter criado cobrança recorrente
      // (status 'ativo' só nasce do webhook, que exige o token). Loga para
      // auditoria manual, mas não prende o dono da conta.
      console.error(`[account-delete] sem mp_access_token - cancelamento de ${restaurantId} não verificável`);
      return true;
    }

    const { data: sub } = await admin
      .from("subscription_payments")
      .select("mp_preapproval_id")
      .eq("restaurant_id", restaurantId)
      .not("mp_preapproval_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const preapprovalId = (sub as { mp_preapproval_id?: string | null } | null)
      ?.mp_preapproval_id;
    if (!preapprovalId) {
      // Nenhuma assinatura registrada: nada que a plataforma cobre.
      return true;
    }

    const response = await fetch(`https://api.mercadopago.com/preapproval/${preapprovalId}`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ status: "cancelled" }),
    });
    if (response.ok) return true;

    // PUT recusado (ex.: já cancelada antes): confere o estado atual e
    // aceita se não houver mais cobrança a acontecer.
    console.error(`[account-delete] PUT cancelou com HTTP ${response.status} - consultando estado`);
    const check = await fetch(`https://api.mercadopago.com/preapproval/${preapprovalId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (check.ok) {
      const state = ((await check.json()) as { status?: string }).status ?? "";
      if (["cancelled", "paused", "expired"].includes(state)) return true;
      console.error(`[account-delete] assinatura ${preapprovalId} segue em '${state}'`);
    }
    return false;
  } catch (caught) {
    console.error("[account-delete] falha ao cancelar assinatura MP:", caught);
    return false;
  }
}

// Apaga os arquivos do bucket sob o prefixo da loja (imagens de produto,
// banner, avatar). Páginas de 100 até esvaziar.
async function purgeStorage(admin: SupabaseClient, restaurantId: string): Promise<void> {
  try {
    for (let page = 0; page < 20; page++) {
      const { data: files, error } = await admin.storage
        .from("assets")
        .list(restaurantId, { limit: 100 });
      if (error || !files || files.length === 0) return;
      const paths = files.map((file) => `${restaurantId}/${file.name}`);
      const { error: removeError } = await admin.storage.from("assets").remove(paths);
      if (removeError || files.length < 100) return;
    }
  } catch (caught) {
    console.error("[account-delete] storage pulado:", caught);
  }
}

// Traduz o erro PostgREST em mensagem pt-BR (o corpo vira o que o
// Settings exibe). `missing` = RPC não publicada (migração 26 pendente).
const RPC_MESSAGES: Record<string, string> = {
  has_team:
    "A conta não pode ser excluída: a loja ainda tem outros membros. " +
    "Remova a equipe (ou transfira a loja) antes de excluir sua conta.",
  subscription_active:
    "A conta não pode ser excluída: a assinatura ainda está ativa no " +
    "Mercado Pago e não foi possível cancelá-la. Tente novamente em " +
    "instantes ou fale com o suporte.",
  forbidden: "Você não pode excluir esta conta.",
  not_found: "Loja não encontrada.",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") return json(405, { error: "Método não permitido." });
  if (!SUPABASE_URL || !ANON_KEY || !SERVICE_ROLE_KEY)
    return json(500, { error: "Função sem credenciais configuradas." });

  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token) return json(401, { error: "Não autenticado." });

  // Cliente escopado NO JWT DO DONO: é ele quem chama a RPC (auth.uid()
  // dentro dela confere owner_id - a autorização mora no banco).
  const scoped = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: caller, error: callerError } = await scoped.auth.getUser(token);
  if (callerError || !caller.user) return json(401, { error: "Sessão inválida." });

  let body: { confirm?: string };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Requisição inválida." });
  }
  if (body.confirm !== "EXCLUIR")
    return json(400, { error: 'Confirmação inválida: digite "EXCLUIR".' });

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const userId = caller.user.id;

  try {
    const { data: memberships, error: memberError } = await admin
      .from("restaurant_members")
      .select("restaurant_id, role")
      .eq("user_id", userId);
    if (memberError) return json(500, { error: memberError.message });

    const ownedIds = ((memberships ?? []) as Membership[])
      .filter((row) => row.role === "dono")
      .map((row) => row.restaurant_id);
    if (ownedIds.length === 0) {
      // Sem loja própria: só remove a conta (cascade leva perfil e vínculos).
      const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
      if (deleteError) return json(500, { error: deleteError.message });
      return json(200, { ok: true, deletedRestaurants: 0 });
    }

    // ---- Passo 1 (antes de apagar NADA): validação de TODAS as lojas ----
    const teamBlocked: string[] = [];
    const subscriptionBlocked: string[] = [];
    for (const restaurantId of ownedIds) {
      const { data: others, error: othersError } = await admin
        .from("restaurant_members")
        .select("user_id")
        .eq("restaurant_id", restaurantId)
        .neq("user_id", userId);
      if (othersError) return json(500, { error: othersError.message });

      const { data: restaurant, error: restaurantError } = await admin
        .from("restaurants")
        .select("name, status")
        .eq("id", restaurantId)
        .maybeSingle();
      if (restaurantError) return json(500, { error: restaurantError.message });
      const name = (restaurant as { name?: string } | null)?.name ?? "Loja sem nome";
      const status = (restaurant as { status?: string } | null)?.status ?? "";

      if ((others ?? []).length > 0) {
        teamBlocked.push(name);
        continue; // com equipe não vale nem tentar o resto desta loja
      }

      if (status === "ativo") {
        const cancelled = await cancelSubscription(admin, restaurantId);
        if (!cancelled) {
          subscriptionBlocked.push(name);
          continue;
        }
        // Cancelado no MP: espelha o estado aqui (service_role passa pelo
        // trigger da migração 25) para a RPC liberar o túmulo. No fluxo
        // normal o webhook faria o mesmo (inadimplente após cancelar).
        const { error: statusError } = await admin
          .from("restaurants")
          .update({ status: "inadimplente" })
          .eq("id", restaurantId);
        if (statusError) return json(500, { error: statusError.message });
      }
    }
    if (teamBlocked.length > 0) {
      return json(409, {
        error:
          `A conta não pode ser excluída: ${teamBlocked.join(", ")} ainda tem outros ` +
          "membros. Remova a equipe (ou transfira a loja) antes de excluir sua conta.",
        blocked: teamBlocked,
      });
    }
    if (subscriptionBlocked.length > 0) {
      return json(409, {
        error: RPC_MESSAGES.subscription_active,
        blocked: subscriptionBlocked,
      });
    }

    // ---- Passo 2: executa a exclusão loja por loja (RPC → storage) ----
    for (const restaurantId of ownedIds) {
      const { data: rpcData, error: rpcError } = await scoped
        .schema("private")
        .rpc("close_restaurant_account", { p_restaurant_id: restaurantId });
      if (rpcError) {
        // PGRST202/404 = função não existe → migração 26 não publicada.
        const missing = rpcError.code === "PGRST202" || rpcError.code === "PGRST303";
        return json(missing ? 500 : 500, {
          error: missing
            ? "Função de exclusão não publicada. Rode a migração 26_exclusao_conta_lgpd.sql."
            : rpcError.message,
        });
      }
      const result = rpcData as { ok?: boolean; error?: string; already?: boolean } | null;
      if (!result?.ok) {
        const code = result?.error ?? "unknown";
        return json(code === "forbidden" ? 403 : 409, {
          error: RPC_MESSAGES[code] ?? "Não foi possível excluir a loja.",
          code,
        });
      }
      await purgeStorage(admin, restaurantId);
    }

    // ---- Passo 3: a própria conta (cascade: profiles + restaurant_members) ----
    const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
    if (deleteError) return json(500, { error: deleteError.message });

    return json(200, { ok: true, deletedRestaurants: ownedIds.length });
  } catch (caught) {
    return json(500, {
      error: caught instanceof Error ? caught.message : "Falha inesperada na função.",
    });
  }
});
