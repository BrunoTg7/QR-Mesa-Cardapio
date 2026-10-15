// Fonte única da assinatura no front-end (spec S1).
// Nada mais no código deve comparar `status` ou `trial_ends_at` na mão —
// o predicado mora aqui para o gate, o banner e o SuperAdmin falarem a mesma língua.

export type SubscriptionState = "ativo" | "trial" | "vencido" | "suspenso" | "desconhecido"; // banco ainda sem a migração 04_trial_assinatura.sql

export type SubscriptionInput = {
  status: string;
  trial_ends_at?: string | null;
};

const DAY_MS = 86_400_000;

/**
 * Predicado único de ativação:
 *
 *   ativa = status = 'ativo'
 *        or (status = 'teste' and trial_ends_at > now())
 *
 * `undefined` (a coluna nem chegou do banco) é diferente de `null` (coluna
 * selecionada e vazia): o PostgREST só emite a chave quando ela foi pedida.
 * `undefined` + `teste` = `desconhecido` → fail-open, o painel abre e o gate
 * não renderiza. Enquanto a migração 04 não rodar, o produto funciona como hoje.
 */
export function subscriptionState(restaurant: SubscriptionInput): SubscriptionState {
  const status = (restaurant.status || "").toLowerCase();

  if (status === "ativo") return "ativo";
  if (status === "inadimplente") return "suspenso";
  if (status !== "teste") return "desconhecido";

  // status === "teste"
  if (restaurant.trial_ends_at === undefined) return "desconhecido";
  // D14: trial nulo com status de teste = legado que nunca passou pelo backfill.
  if (restaurant.trial_ends_at === null) return "vencido";
  const end = Date.parse(restaurant.trial_ends_at);
  if (Number.isNaN(end)) return "vencido";
  return end > Date.now() ? "trial" : "vencido";
}

/**
 * Dias inteiros até o fim do trial (arredondados para cima, igual ao banner).
 * `null` quando não há data confiável — aí o componente não mostra número.
 */
export function trialDaysLeft(trialEndsAt: string | null | undefined): number | null {
  if (!trialEndsAt) return null;
  const end = Date.parse(trialEndsAt);
  if (Number.isNaN(end)) return null;
  return Math.ceil((end - Date.now()) / DAY_MS);
}

/**
 * Fim de um trial recém-concedido (D13 do spec S1): marcar um restaurante
 * como `Teste` no SuperAdmin é o botão natural de "dar mais 7 dias".
 */
export function trialEndsIn(days = 7): string {
  return new Date(Date.now() + days * DAY_MS).toISOString();
}

/** Limite do plano Básico: o restaurante cria as próprias mesas, mas nunca
 *  mais que 15 ativas ao mesmo tempo. */
export const BASIC_TABLE_LIMIT = 15;

// ---------------------------------------------------------------
// Cobrança da assinatura (Fase 4 do plano de produção — fecha o T7)
// Fonte de preço/rotulo PARA O FRONT. O servidor tem a própria cópia
// (supabase/functions/plans-checkout/index.ts) de propósito: o cliente
// nunca manda valor, só o id do plano.
// ---------------------------------------------------------------

export const PLAN_OPTIONS = [
  { id: "basico", label: "Plano Básico", price: 49.9 },
  { id: "profissional", label: "Plano Profissional", price: 89.9 },
] as const;

const planMeta = (plan: string) =>
  PLAN_OPTIONS.find((option) => option.id === (plan || "").trim().toLowerCase()) ?? PLAN_OPTIONS[0];

/** "Plano Básico" / "Plano Profissional" — o resto do código não monta esse texto na mão. */
export function planLabel(plan: string): string {
  return planMeta(plan).label;
}

/** Preço mensal em reais (número), mesmo valor que o checkout cobra. */
export function planPrice(plan: string): number {
  return planMeta(plan).price;
}

/** "49,90" — formato pt-BR para o card de preço (PublicSite e Settings). */
export function planPriceLabel(plan: string): string {
  return planPrice(plan).toFixed(2).replace(".", ",");
}

/** `null` = ilimitado (Profissional). */
export function tableLimit(plan: string): number | null {
  return (plan || "").trim().toLowerCase() === "profissional" ? null : BASIC_TABLE_LIMIT;
}

/**
 * Mensagem de erro do guard de mesas, usada por `syncTables` e pela UI.
 * Mantida aqui para o texto não divergir entre as duas camadas (D8).
 */
export function tableLimitMessage(limit: number): string {
  return `Seu plano permite até ${limit} mesas ativas. Desative uma mesa para ativar outra.`;
}
