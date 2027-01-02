// Edge Function: plans-cancel
// Cancela a assinatura recorrente (preapproval) do restaurante no Mercado Pago.
// Exige JWT válido e papel `dono`. Secrets necessários:
//   - SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
//   - MERCADOPAGO_ACCESS_TOKEN
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { ok: false, error: "Método não permitido." });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const mpToken = Deno.env.get("MERCADOPAGO_ACCESS_TOKEN");

  if (!supabaseUrl || !anonKey || !serviceKey || !mpToken) {
    return json(501, {
      ok: false,
      error: "Cancelamento automático não configurado no servidor. Solicite pelo suporte.",
    });
  }

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return json(401, { ok: false, error: "Não autenticado." });
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData.user) return json(401, { ok: false, error: "Sessão inválida." });

  const body = (await req.json().catch(() => ({}))) as { restaurantId?: string };
  const restaurantId = String(body.restaurantId ?? "").trim();
  if (!restaurantId) return json(400, { ok: false, error: "Informe restaurantId." });

  const admin = createClient(supabaseUrl, serviceKey);
  const { data: member } = await admin
    .from("restaurant_members")
    .select("role")
    .eq("restaurant_id", restaurantId)
    .eq("user_id", userData.user.id)
    .maybeSingle();

  if (member?.role !== "dono") {
    return json(403, { ok: false, error: "Apenas o dono pode cancelar a assinatura." });
  }

  const { data: restaurant } = await admin
    .from("restaurants")
    .select("id, mp_preapproval_id")
    .eq("id", restaurantId)
    .maybeSingle();

  if (!restaurant) return json(404, { ok: false, error: "Restaurante não encontrado." });

  const preapprovalId = (restaurant as { mp_preapproval_id?: string | null }).mp_preapproval_id;
  if (preapprovalId) {
    const mpResp = await fetch(`https://api.mercadopago.com/preapproval/${preapprovalId}`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${mpToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ status: "cancelled" }),
    });
    if (!mpResp.ok) {
      return json(502, {
        ok: false,
        error: "Não foi possível cancelar no Mercado Pago agora. Tente novamente ou fale com o suporte.",
      });
    }
  }

  await admin
    .from("restaurants")
    .update({ status: "inadimplente" })
    .eq("id", restaurantId);

  return json(200, {
    ok: true,
    message: "Assinatura cancelada com sucesso. Não haverá novas cobranças mensais.",
  });
});
