// Cliente da integração de maquininha (migração 48) - front ↔ edge function
// `card-charge`. Mesmo molde do pixCharge: segredo nunca passa por aqui; a
// função valida papel staff dentro dela e devolve código/texto amigável.
//
// O fluxo de cartão é assíncrico: a cobrança nasce `pending` na conta e só
// vira quitada quando o provedor confirma (webhook ou polling `status`).
// O polling é a fonte de verdade da UI; o webhook acelera, não decide sozinho.

import { supabase } from "./backend";
import { paymentErrorMessage } from "./realdata";
import type { CardMachineProvider, PaymentMethod } from "../data";

export type CardChargeState =
  | "created"
  | "at_terminal"
  | "processed"
  | "failed"
  | "canceled"
  | "expired";

export const TERMINAL_CARD_STATES: CardChargeState[] = [
  "processed",
  "failed",
  "canceled",
  "expired",
];

export const isTerminalCardState = (state: CardChargeState): boolean =>
  TERMINAL_CARD_STATES.includes(state);

export type CardMachineChargeResult = {
  ok: true;
  chargeId: string;
  billId: string;
  orderId: string;
  total: number;
  expiresAt: string | null;
};

export type CardMachineFailure = { ok: false; error: string; billId?: string };

export type CardMachineChargeOutput = CardMachineChargeResult | CardMachineFailure;

export type CardMachineStatusOutput =
  | { ok: true; state: CardChargeState; released?: boolean; billStatus?: string | null }
  | { ok: false; error: string };

export type CardMachineConfigStatus = {
  ok: true;
  provider: CardMachineProvider | null;
  terminalId: string | null;
  serials: string[];
  hasMpToken: boolean;
  hasPagarmeKey: boolean;
  pagarmeRefererConfigured: boolean;
};

/** Métodos que, com a maquininha conectada, vão para o terminal. */
export const isCardMachineMethod = (method: PaymentMethod): boolean =>
  method === "credit_card" || method === "debit_card" || method === "meal_voucher";

/** A maquininha está realmente operacional (provedor + credencial + terminal)? */
export const machineIsReady = (
  status: CardMachineConfigStatus | null,
): status is CardMachineConfigStatus & { ok: true } => {
  if (!status?.ok || !status.provider) return false;
  if (status.provider === "mercadopago_point") {
    return Boolean(status.hasMpToken && status.terminalId);
  }
  return Boolean(status.hasPagarmeKey && status.serials.length > 0);
};

type Envelope = Record<string, unknown> & { ok?: boolean; error?: string };

const translate = (code: string | undefined): string => {
  if (code === "integration_not_configured") {
    return "Maquininha não configurada. Conecte o provedor na aba Pagamentos.";
  }
  return paymentErrorMessage(code);
};

/**
 * ÚNICO ponto de tradução: códigos de negócio viram mensagem amigável aqui;
 * os consumidores só leem `error`. Retorno normalizado {ok:true,data|ok:false,error}.
 */
async function invoke(
  action: string,
  body: Record<string, unknown>,
): Promise<
  | { ok: true; data: Envelope }
  | { ok: false; error: string; billId?: string }
> {
  if (!supabase) {
    return { ok: false, error: "Serviço não configurado. Fale com o suporte." };
  }
  try {
    const { data, error } = await supabase.functions.invoke("card-charge", {
      body: { action, ...body },
    });
    if (error) {
      // Status não-2xx: o payload amigável vem no corpo (mesmo molde do
      // pixCharge), não em error.message.
      const context = (error as { context?: { json?: () => Promise<unknown> } }).context;
      if (context && typeof context.json === "function") {
        try {
          const payload = (await context.json()) as Envelope;
          if (payload?.error) {
            return { ok: false, error: translate(payload.error), billId: payload.billId as string | undefined };
          }
        } catch {
          // corpo ilegível: cai no aviso abaixo
        }
      }
      return { ok: false, error: "Não foi possível falar com a maquininha agora." };
    }
    const envelope = (data ?? {}) as Envelope;
    if (envelope.ok === false) {
      return { ok: false, error: translate(envelope.error), billId: envelope.billId as string | undefined };
    }
    return { ok: true, data: envelope };
  } catch {
    return { ok: false, error: "Não foi possível falar com a maquininha agora." };
  }
}

function readCharge(result: Awaited<ReturnType<typeof invoke>>): CardMachineChargeOutput {
  if (!result.ok) return { ok: false, error: result.error, billId: result.billId };
  const payload = result.data;
  if (typeof payload.chargeId !== "string") {
    return { ok: false, error: "A maquininha não devolveu a cobrança." };
  }
  return {
    ok: true,
    chargeId: payload.chargeId,
    billId: String(payload.billId ?? ""),
    orderId: String(payload.orderId ?? ""),
    total: Number(payload.total ?? 0),
    expiresAt: (payload.expiresAt as string | null) ?? null,
  };
}

export async function chargeTableOnMachine(input: {
  restaurantId: string;
  tableUid: string;
  method: PaymentMethod;
  scope?: "mesa" | "pessoa";
  person?: string | null;
  serviceFeeEnabled?: boolean;
  discount?: number;
  tip?: number;
  couponCode?: string | null;
  amount?: number | null;
}): Promise<CardMachineChargeOutput> {
  if (!isCardMachineMethod(input.method)) {
    return { ok: false, error: "Escolha uma forma de pagamento no cartão." };
  }
  return readCharge(
    await invoke("charge", {
      restaurantId: input.restaurantId,
      mode: "table",
      tableUid: input.tableUid,
      method: input.method,
      scope: input.scope ?? "mesa",
      person: input.person ?? null,
      serviceFeeEnabled: input.serviceFeeEnabled ?? false,
      discount: input.discount ?? 0,
      tip: input.tip ?? 0,
      couponCode: input.couponCode ?? null,
      amount: input.amount ?? null,
    }),
  );
}

export async function chargeCounterOnMachine(input: {
  restaurantId: string;
  items: { product_id: string; quantity: number; note?: string; extras?: { extra_id: string }[] }[];
  method: PaymentMethod;
}): Promise<CardMachineChargeOutput> {
  if (!isCardMachineMethod(input.method)) {
    return { ok: false, error: "Escolha uma forma de pagamento no cartão." };
  }
  return readCharge(
    await invoke("charge", {
      restaurantId: input.restaurantId,
      mode: "counter",
      items: input.items,
      method: input.method,
    }),
  );
}

export async function machineChargeStatus(input: {
  restaurantId: string;
  chargeId: string;
}): Promise<CardMachineStatusOutput> {
  const result = await invoke("status", {
    restaurantId: input.restaurantId,
    chargeId: input.chargeId,
  });
  if (!result.ok) return { ok: false, error: result.error };
  return {
    ok: true,
    state: (result.data.state as CardChargeState) ?? "created",
    released: result.data.released === true,
    billStatus: (result.data.billStatus as string | null) ?? null,
  };
}

export async function cancelMachineCharge(input: {
  restaurantId: string;
  chargeId: string;
}): Promise<CardMachineStatusOutput> {
  const result = await invoke("cancel", {
    restaurantId: input.restaurantId,
    chargeId: input.chargeId,
  });
  if (!result.ok) return { ok: false, error: result.error };
  return {
    ok: true,
    state: (result.data.state as CardChargeState) ?? "canceled",
    released: result.data.released === true,
  };
}

export async function fetchMachineConfig(
  restaurantId: string,
): Promise<CardMachineConfigStatus | null> {
  const result = await invoke("config_status", { restaurantId });
  if (!result.ok) return null;
  return {
    ok: true,
    provider: (result.data.provider as CardMachineProvider | null) ?? null,
    terminalId: (result.data.terminalId as string | null) ?? null,
    serials: Array.isArray(result.data.serials) ? (result.data.serials as string[]) : [],
    hasMpToken: result.data.hasMpToken === true,
    hasPagarmeKey: result.data.hasPagarmeKey === true,
    pagarmeRefererConfigured: result.data.pagarmeRefererConfigured === true,
  };
}

export async function listMachineTerminals(
  restaurantId: string,
): Promise<{ terminals: { id: string; mode: string }[]; error: string | null }> {
  const result = await invoke("terminals", { restaurantId });
  if (!result.ok) return { terminals: [], error: result.error };
  const terminals = Array.isArray(result.data.terminals)
    ? (result.data.terminals as { id?: string; mode?: string }[])
        .map((t) => ({ id: String(t.id ?? ""), mode: String(t.mode ?? "") }))
        .filter((t) => t.id)
    : [];
  return { terminals, error: null };
}

export async function saveMachineSecret(input: {
  restaurantId: string;
  pagarmeSecretKey: string | null;
}): Promise<string | null> {
  const result = await invoke("save_secrets", {
    restaurantId: input.restaurantId,
    pagarmeSecretKey: input.pagarmeSecretKey,
  });
  if (!result.ok) return result.error;
  return null;
}

export type PollMachineOptions = {
  intervalMs?: number;
  timeoutMs?: number;
  onState?: (state: CardChargeState) => void;
  /** Chamado entre voltas: true interrompe o polling (drawer/modal fechou). */
  shouldStop?: () => boolean;
};

/**
 * Polling do estado da cobrança até terminal ou timeout. Devolve o último
 * estado visto; `timedOut: true` quando o relógio da UI venceu (a cobrança
 * continua valendo no provedor até expirar lá).
 */
/** Texto de status da espera na maquininha (Caixa e balcão compartilham). */
export const machineStateText = (state: CardChargeState | null): string => {
  switch (state) {
    case "at_terminal":
      return "Cobrança na maquininha - aguarde o cliente pagar.";
    case "created":
      return "Enviando o valor para a maquininha…";
    default:
      return "Aguardando confirmação do provedor…";
  }
};

/** Mensagem de fracasso da espera (timeout ≠ recusa ≠ cancelamento). */
export const machineFailureText = (outcome: {
  state: CardChargeState;
  timedOut: boolean;
}): string => {
  if (outcome.timedOut) {
    return "A maquininha não respondeu a tempo. Verifique o terminal e tente de novo.";
  }
  if (outcome.state === "canceled") return "Cobrança cancelada na maquininha.";
  if (outcome.state === "expired") return "A cobrança expirou na maquininha. Tente de novo.";
  return "Pagamento não aprovado na maquininha. Tente de novo ou escolha outro método.";
};

export type PollMachineResult = {
  state: CardChargeState;
  released: boolean;
  billStatus: string | null;
  timedOut: boolean;
  stopped?: boolean;
};

export async function pollMachineCharge(
  input: { restaurantId: string; chargeId: string },
  options: PollMachineOptions = {},
): Promise<PollMachineResult> {
  const intervalMs = options.intervalMs ?? 2500;
  const timeoutMs = options.timeoutMs ?? 180_000;
  const deadline = Date.now() + timeoutMs;
  let last: { state: CardChargeState; released: boolean; billStatus: string | null } = {
    state: "created",
    released: false,
    billStatus: null,
  };
  while (Date.now() < deadline) {
    if (options.shouldStop?.()) return { ...last, timedOut: false, stopped: true };
    const status = await machineChargeStatus(input);
    if (status.ok) {
      last = { state: status.state, released: status.released === true, billStatus: status.billStatus ?? null };
      options.onState?.(last.state);
      if (isTerminalCardState(last.state)) return { ...last, timedOut: false };
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return { ...last, timedOut: true };
}
