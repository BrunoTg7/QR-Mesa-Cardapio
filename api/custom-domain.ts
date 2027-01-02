// Função serverless da Vercel para registrar/verificar/remover domínios próprios
// de restaurantes automaticamente via API REST da Vercel.
//
// Variáveis de ambiente necessárias na Vercel (NUNCA exponha com prefixo VITE_):
//   - VERCEL_TOKEN        (token de acesso da conta/time na Vercel)
//   - VERCEL_PROJECT_ID   (ID do projeto na Vercel)
//   - VERCEL_TEAM_ID      (opcional, se o projeto estiver em um Team)
//   - SUPABASE_URL        (URL do projeto Supabase)
//   - SUPABASE_SERVICE_ROLE_KEY (chave service_role para marcar verified no banco)

type ApiReq = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
};

type ApiRes = {
  status: (code: number) => ApiRes;
  json: (payload: unknown) => void;
};

const normalize = (raw: unknown) =>
  String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.+$/, "");

export default async function handler(req: ApiReq, res: ApiRes) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Método não permitido." });
  }

  const vercelToken = process.env.VERCEL_TOKEN;
  const projectId = process.env.VERCEL_PROJECT_ID;
  const teamId = process.env.VERCEL_TEAM_ID;
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const supabaseAnonKey =
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!vercelToken || !projectId || !supabaseUrl || !supabaseAnonKey) {
    return res.status(501).json({
      ok: false,
      error:
        "Automação da API da Vercel ainda não configurada (VERCEL_TOKEN / VERCEL_PROJECT_ID / URL ou chave pública do Supabase).",
    });
  }

  const authHeader = String(req.headers.authorization || "");
  if (!authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ ok: false, error: "Token de autenticação ausente." });
  }

  // Valida o JWT do usuário no Supabase.
  const userResp = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: {
      Authorization: authHeader,
      apikey: supabaseAnonKey,
    },
  });
  if (!userResp.ok) {
    return res.status(401).json({ ok: false, error: "Sessão inválida ou expirada." });
  }
  const user = (await userResp.json()) as { id?: string };
  if (!user.id) {
    return res.status(401).json({ ok: false, error: "Usuário não identificado." });
  }

  const body = (typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {}) as {
    restaurantId?: string;
    domain?: string;
    action?: "add" | "verify" | "remove";
  };
  const restaurantId = String(body.restaurantId || "").trim();
  const domain = normalize(body.domain);
  const action = body.action || "verify";

  if (!restaurantId || !domain) {
    return res.status(400).json({ ok: false, error: "Informe restaurantId e domain." });
  }

  // Confirma permissão (dono/gerente) consultando memberships com o próprio JWT do usuário.
  const memberResp = await fetch(
    `${supabaseUrl}/rest/v1/memberships?restaurant_id=eq.${encodeURIComponent(restaurantId)}&user_id=eq.${encodeURIComponent(user.id)}&select=role`,
    {
      headers: {
        Authorization: authHeader,
        apikey: supabaseAnonKey,
      },
    },
  );
  const members = (await memberResp.json().catch(() => [])) as { role?: string }[];
  const role = members[0]?.role;
  if (role !== "dono" && role !== "gerente") {
    return res.status(403).json({ ok: false, error: "Apenas dono ou gerente pode alterar o domínio." });
  }

  const teamQuery = teamId ? `?teamId=${encodeURIComponent(teamId)}` : "";
  const vercelHeaders = {
    Authorization: `Bearer ${vercelToken}`,
    "Content-Type": "application/json",
  };

  if (action === "add") {
    const addResp = await fetch(
      `https://api.vercel.com/v10/projects/${encodeURIComponent(projectId)}/domains${teamQuery}`,
      {
        method: "POST",
        headers: vercelHeaders,
        body: JSON.stringify({ name: domain }),
      },
    );
    const data = (await addResp.json().catch(() => ({}))) as {
      verified?: boolean;
      error?: { message?: string; code?: string };
    };
    if (!addResp.ok && data.error?.code !== "domain_already_in_use") {
      return res.status(addResp.status).json({
        ok: false,
        error: data.error?.message || "Erro ao registrar domínio na Vercel.",
      });
    }
    return res.status(200).json({
      ok: true,
      verified: Boolean(data.verified),
      message: data.verified
        ? "Domínio registrado e verificado na Vercel!"
        : "Domínio registrado na Vercel. Aponte o DNS e clique em Verificar DNS.",
    });
  }

  if (action === "remove") {
    await fetch(
      `https://api.vercel.com/v9/projects/${encodeURIComponent(projectId)}/domains/${encodeURIComponent(domain)}${teamQuery}`,
      { method: "DELETE", headers: vercelHeaders },
    );
    return res.status(200).json({ ok: true, message: "Domínio removido da Vercel." });
  }

  // verify
  const verifyResp = await fetch(
    `https://api.vercel.com/v9/projects/${encodeURIComponent(projectId)}/domains/${encodeURIComponent(domain)}/verify${teamQuery}`,
    { method: "POST", headers: vercelHeaders },
  );
  const verifyData = (await verifyResp.json().catch(() => ({}))) as {
    verified?: boolean;
    error?: { message?: string };
  };
  const verified = Boolean(verifyResp.ok && verifyData.verified);

  if (verified && serviceRoleKey) {
    await fetch(
      `${supabaseUrl}/rest/v1/restaurants?id=eq.${encodeURIComponent(restaurantId)}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${serviceRoleKey}`,
          apikey: serviceRoleKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          custom_domain_verified: true,
          custom_domain_verified_at: new Date().toISOString(),
        }),
      },
    );
  }

  return res.status(200).json({
    ok: true,
    verified,
    message: verified
      ? "Domínio verificado e ativo com HTTPS!"
      : verifyData.error?.message || "DNS ainda não propagou. Tente novamente em alguns minutos.",
  });
}
