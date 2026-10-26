// Plano de assinatura POR RESTAURANTE no Mercado Pago (2026-10-18) —
// compartilhado por duas funções:
//
//   - plans-checkout: checkout HOSPEDADO (init_point do plano, redirect);
//   - plans-subscribe: checkout TRANSPARENTE (modal da landing — spec
//     2026-10-23) — cria a preapproval com plano + card_token_id direto.
//
// Integrações NOVAS do MP recusam preapproval sem plano (401 "This app
// can't create preapprovals without a plan") e preapproval COM plano exige
// card_token (cobrança com cartão na mão). O plano por restaurante
// (external_reference = restaurantId) é o que permite ao plans-verify achar
// a assinatura depois (search por external_reference). Idempotente: plano
// existente é reusado pelo cache de busca.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";

// Fonte única de preço do plano — espelha PublicSite (`plans`) e a coluna
// restaurants.monthly_price. Se o preço mudar, muda aqui e no rodapé da 15.
export const PLANS: Record<string, { label: string; amount: number }> = {
  basico: { label: "Plano Básico", amount: 49.9 },
  profissional: { label: "Plano Profissional", amount: 89.9 },
};

export type MpPlanResult = { planId: string; initPoint: string } | { error: string };

export async function ensureMpPlan(
  accessToken: string,
  label: string,
  amount: number,
  restaurantId: string,
): Promise<MpPlanResult> {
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
      (item: { id?: string; external_reference?: string; reason?: string; init_point?: string }) =>
        item?.external_reference === restaurantId &&
        item?.reason === reason &&
        typeof item?.id === "string" &&
        typeof item?.init_point === "string",
    );
    if (match) return { planId: match.id, initPoint: match.init_point };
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
  if (
    !response?.ok ||
    typeof body?.id !== "string" ||
    typeof body?.init_point !== "string"
  ) {
    console.error("plans: plano recusado", response?.status, JSON.stringify(body));
    return { error: "Falha ao abrir o checkout no gateway." };
  }
  return { planId: body.id, initPoint: body.init_point };
}
