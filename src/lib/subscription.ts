// Fonte única da assinatura no front-end (spec S1).
// Nada mais no código deve comparar `status` ou `trial_ends_at` na mão -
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
 * `null` quando não há data confiável - aí o componente não mostra número.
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
// Cobrança da assinatura (Fase 4 do plano de produção - fecha o T7)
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

/** "Plano Básico" / "Plano Profissional" - o resto do código não monta esse texto na mão. */
export function planLabel(plan: string): string {
  return planMeta(plan).label;
}

/**
 * Rótulo de STATUS do plano para o painel (fonte única: cabeçalho e
 * Settings falam a mesma língua). A pedido do dono (2026-10-28): quem não
 * tem plano contratado vê "Sem plano" - nunca "Plano Básico" enganoso.
 *   ativo                → "Plano Básico"/"Plano Profissional"
 *   trial                → "Teste grátis" (usando, ainda sem contrato)
 *   vencido/suspenso/…   → "Sem plano"
 *   null (não calculado) → "" - nunca exibe status errado por engano.
 */
export function planStatusLabel(state: SubscriptionState | null, plan: string): string {
  if (state === null) return "";
  if (state === "ativo") return planLabel(plan);
  if (state === "trial") return "Teste grátis";
  return "Sem plano";
}

/** Preço mensal em reais (número), mesmo valor que o checkout cobra. */
export function planPrice(plan: string): number {
  return planMeta(plan).price;
}

/** "49,90" - formato pt-BR para o card de preço (PublicSite e Settings). */
export function planPriceLabel(plan: string): string {
  return planPrice(plan).toFixed(2).replace(".", ",");
}

/**
 * Limite de mesas ativas por plano - DONO (26/12/2026): mesas são
 * ILIMITADAS em todos os planos; devolve `null` sempre. O `BASIC_TABLE_LIMIT`
 * e a mensagem abaixo ficam dormentes (a fonte única continua aqui, caso o
 * limite volte um dia); o trigger do banco (25) saiu pela migração 42.
 */
export function tableLimit(_plan: string): number | null {
  return null;
}

/**
 * Mensagem de erro do guard de mesas, usada por `syncTables` e pela UI.
 * Mantida aqui para o texto não divergir entre as duas camadas (D8).
 */
export function tableLimitMessage(limit: number): string {
  return `Seu plano permite até ${limit} mesas ativas. Desative uma mesa para ativar outra.`;
}

// ---------------------------------------------------------------
// Reconciliação do Mercado Pago (spec 2026-10-17): o webhook deixa de
// ser a única fonte - o painel/landing podem consultar o MP sob demanda.
// Tudo aqui é puro (sem rede, sem storage): a janela de 60s protege a
// cota da API do MP contra cliques repetidos, e as mensagens são o
// contrato literal da §4 da spec.
// ---------------------------------------------------------------

export type VerifyOutcome =
  | "ativo"
  | "pendente"
  | "rejeitado"
  | "sem-cobranca"
  | "throttled"
  | "erro";

export const VERIFY_WINDOW_MS = 60_000;

/**
 * Pode consultar o MP de novo? `lastAt` nulo = sem histórico; NaN =
 * storage corrompido (travar o usuário aqui seria pior que perder 1 GET).
 * Relógio para trás (lastAt > now) bloqueia: nunca libera de imediato
 * quando o tempo está confuso.
 */
export function canVerify(lastAt: number | null, now: number): boolean {
  if (lastAt === null || !Number.isFinite(lastAt)) return true;
  return now - lastAt >= VERIFY_WINDOW_MS;
}

/**
 * Textos PT-BR do contrato da §4. `httpStatus` só discrimina outcome
 * "erro" (as 4 linhas de erro da tabela); nos demais outcomes é ignorado.
 */
export function verifyMessage(outcome: VerifyOutcome, httpStatus?: number): string {
  if (outcome === "ativo") return "Pagamento confirmado! Sua assinatura está ativa.";
  if (outcome === "pendente")
    return "Pagamento em processamento. A ativação pode levar alguns minutos.";
  if (outcome === "rejeitado")
    return "O Mercado Pago não aprovou esta assinatura. Regularize em Planos para religar o acesso.";
  if (outcome === "sem-cobranca")
    return "Nenhuma cobrança encontrada para este restaurante. Se você pagou, fale com o suporte.";
  if (outcome === "throttled") return "Verificação repetida - aguarde um minuto.";
  if (httpStatus === 502)
    return "Não foi possível consultar o gateway agora. Tente novamente em instantes.";
  if (httpStatus === 409)
    return "A assinatura online ainda está em homologação. Fale com o suporte para ativar seu plano.";
  if (httpStatus === 401 || httpStatus === 403)
    return "Sem permissão para verificar esta assinatura.";
  if (httpStatus === 404) return "A verificação ainda não foi publicada. Fale com o suporte.";
  return "Não foi possível verificar agora. Tente novamente em instantes.";
}

/**
 * `results` do plans-verify → outcome. Função total: lista vazia (shape
 * `checked:false` não traz results) é `sem-cobranca`; qualquer
 * authorized/approved vence (modo "all" com uma loja paga já é notícia
 * boa), depois pendente; o resto é `rejeitado` (cancelled/paused/
 * rejected/expired/status desconhecido - conservador: não aprovado).
 */
export function verifyResultOutcome(statuses: string[]): VerifyOutcome {
  if (statuses.length === 0) return "sem-cobranca";
  if (statuses.some((status) => status === "authorized" || status === "approved")) return "ativo";
  if (statuses.includes("pending")) return "pendente";
  return "rejeitado";
}

/** Tom de UI da nota/banner: sucesso só para o que é (ou vai virar) ativo. */
export function verifyTone(outcome: VerifyOutcome): "success" | "error" {
  return outcome === "ativo" || outcome === "pendente" ? "success" : "error";
}
