// Exclusão de conta — LGPD art. 18 (auditoria 2026-10-29, item D-4).
//
// O servidor faz tudo (o navegador nunca apaga dado direto):
//   1. valida o JWT do próprio usuário — nunca aceita id de terceiro;
//   2. exige {"confirm": "EXCLUIR"} (mesma trava digitada no Settings);
//   3. bloqueia com 409 se alguma loja do dono tiver OUTROS membros —
//      não apagamos dados de terceiros num delete de conta alheia;
//   4. para cada loja do dono (único membro): cancela assinatura no MP
//      (best effort), apaga os arquivos de assets/{restaurantId}/ e apaga a
//      linha da loja — o cascade leva produtos, pedidos, contas, imagens,
//      membros e pagamentos (migração 19_exclusao_conta.sql);
//   5. apaga o auth user → cascade remove profiles e restaurant_members.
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
// Best effort: falha do MP não impede a exclusão LGPD (o token pode nem estar
// preenchido ainda — fica registrado no log para conferência manual).
async function cancelSubscription(admin: SupabaseClient, restaurantId: string): Promise<void> {
  try {
    const { data: secretRow } = await admin
      .schema("private")
      .from("platform_secrets")
      .select("mp_access_token")
      .eq("id", true)
      .maybeSingle();
    const token = (secretRow as { mp_access_token?: string | null } | null)?.mp_access_token;
    if (!token) return;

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
    if (!preapprovalId) return;

    const response = await fetch(`https://api.mercadopago.com/preapproval/${preapprovalId}`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ status: "cancelled" }),
    });
    if (!response.ok) {
      console.error(`[account-delete] falha ao cancelar ${preapprovalId}: HTTP ${response.status}`);
    }
  } catch (caught) {
    console.error("[account-delete] cancelamento MP pulado:", caught);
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

    // Passo 1 (antes de apagar NADA): lojas com outros membros bloqueiam.
    const blocked: string[] = [];
    for (const restaurantId of ownedIds) {
      const { data: others, error: othersError } = await admin
        .from("restaurant_members")
        .select("user_id")
        .eq("restaurant_id", restaurantId)
        .neq("user_id", userId);
      if (othersError) return json(500, { error: othersError.message });
      if ((others ?? []).length > 0) {
        const { data: restaurant } = await admin
          .from("restaurants")
          .select("name")
          .eq("id", restaurantId)
          .maybeSingle();
        blocked.push(
          (restaurant as { name?: string } | null)?.name ?? "Loja sem nome",
        );
      }
    }
    if (blocked.length > 0) {
      return json(409, {
        error:
          `A conta não pode ser excluída: ${blocked.join(", ")} ainda tem outros ` +
          "membros. Remova a equipe (ou transfira a loja) antes de excluir sua conta.",
        blocked,
      });
    }

    // Passo 2: apaga lojas (MP best effort → storage → linha da loja/cascade).
    for (const restaurantId of ownedIds) {
      await cancelSubscription(admin, restaurantId);
      await purgeStorage(admin, restaurantId);
      const { error: restaurantError } = await admin
        .from("restaurants")
        .delete()
        .eq("id", restaurantId);
      if (restaurantError) return json(500, { error: restaurantError.message });
    }

    // Passo 3: a própria conta (cascade: profiles + restaurant_members).
    const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
    if (deleteError) return json(500, { error: deleteError.message });

    return json(200, { ok: true, deletedRestaurants: ownedIds.length });
  } catch (caught) {
    return json(500, {
      error: caught instanceof Error ? caught.message : "Falha inesperada na função.",
    });
  }
});
