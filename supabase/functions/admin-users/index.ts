// Gestão de administradores da plataforma.
//
// É o único lugar do projeto que usa a service_role: a chave nunca chega ao
// navegador. O chamador é validado pelo JWT e precisa ter
// app_metadata.role = "super_admin".
//
// Ações: list | invite | promote | demote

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
const ANON_KEY =
  Deno.env.get("SUPABASE_ANON_KEY") ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const PAGE_SIZE = 100;
const MAX_PAGES = 20;

type UserRow = {
  id: string;
  email?: string;
  created_at?: string;
  app_metadata?: Record<string, unknown> | null;
  user_metadata?: Record<string, unknown> | null;
};

type Profile = { id: string; email: string; name: string; createdAt: string };

const toProfile = (user: UserRow): Profile => ({
  id: user.id,
  email: user.email ?? "",
  name: String(user.user_metadata?.name ?? user.email?.split("@")[0] ?? "Sem nome"),
  createdAt: user.created_at ?? "",
});

const isSuperAdmin = (user: UserRow) => user.app_metadata?.role === "super_admin";

// /admin/users é paginado e não tem busca por e-mail: varremos as páginas.
async function scan(admin: SupabaseClient, email?: string): Promise<UserRow[]> {
  const matches: UserRow[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: PAGE_SIZE });
    if (error) throw new Error(error.message);
    const users = (data?.users ?? []) as unknown as UserRow[];
    if (email) {
      const hit = users.find((user) => (user.email ?? "").toLowerCase() === email);
      if (hit) return [hit];
    } else {
      matches.push(...users.filter(isSuperAdmin));
    }
    if (users.length < PAGE_SIZE) break;
  }
  return email ? [] : matches;
}

// Grava o papel inteiro de volta: updateUserById faz merge raso em
// app_metadata, então lemos antes para não apagar os outros campos.
async function setSuperAdmin(
  admin: SupabaseClient,
  userId: string,
  enabled: boolean,
): Promise<string | null> {
  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error) return error.message;
  const meta: Record<string, unknown> = { ...(data.user.app_metadata ?? {}) };
  if (enabled) meta.role = "super_admin";
  else if (meta.role === "super_admin") delete meta.role;
  const { error: updateError } = await admin.auth.admin.updateUserById(userId, {
    app_metadata: meta,
  });
  return updateError ? updateError.message : null;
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
  if (caller.user.app_metadata?.role !== "super_admin")
    return json(403, { error: "Sem permissão para gerenciar administradores." });

  let body: { action?: string; email?: string; userId?: string };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Requisição inválida." });
  }

  const email = (body.email ?? "").trim().toLowerCase();
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  try {
    switch (body.action) {
      case "list": {
        const admins = await scan(admin);
        return json(200, { admins: admins.map(toProfile) });
      }

      case "invite": {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
          return json(400, { error: "Informe um e-mail válido." });
        const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
          data: { name: email.split("@")[0] },
          ...(req.headers.get("origin")
            ? { redirectTo: `${req.headers.get("origin")}/login` }
            : {}),
        });
        if (error) {
          if (/already registered/i.test(error.message))
            return json(409, {
              error: "Já existe uma conta com este e-mail. Use “Promover conta existente”.",
            });
          return json(400, { error: error.message });
        }
        const failure = await setSuperAdmin(admin, data.user.id, true);
        if (failure) return json(400, { error: failure });
        return json(200, { ok: true });
      }

      case "promote": {
        if (!email) return json(400, { error: "Informe um e-mail válido." });
        const [user] = await scan(admin, email);
        if (!user) return json(404, { error: "Nenhuma conta encontrada com este e-mail." });
        if (isSuperAdmin(user)) return json(409, { error: "Esta conta já é administradora." });
        const failure = await setSuperAdmin(admin, user.id, true);
        if (failure) return json(400, { error: failure });
        return json(200, { ok: true });
      }

      case "demote": {
        if (!body.userId) return json(400, { error: "Administrador não informado." });
        const current = await scan(admin);
        if (!current.some((row) => row.id === body.userId))
          return json(409, { error: "Esta conta não é administradora." });
        if (current.length <= 1)
          return json(409, {
            error: "Esta é a última conta administradora. Não é possível remover.",
          });
        const failure = await setSuperAdmin(admin, body.userId, false);
        if (failure) return json(400, { error: failure });
        return json(200, { ok: true });
      }

      default:
        return json(400, { error: "Ação desconhecida." });
    }
  } catch (caught) {
    return json(500, {
      error: caught instanceof Error ? caught.message : "Falha inesperada na função.",
    });
  }
});
