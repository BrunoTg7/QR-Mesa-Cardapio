// Adaptadores de maquininha (cartão) - camada compartilhada das edge
// functions `card-charge` / `card-webhook`.
//
// Tudo aqui é PURO (monta payload e interpreta resposta do provedor), sem
// supabase-js e sem Deno.*: dá para testar com vitest importando por caminho
// relativo. O I/O (fetch, DB) fica nas edge functions.
//
// Provedores com API pública de "enviar valor para a maquininha":
//   - Mercado Pago Point:  POST /v1/orders (type=point, terminal_id)
//   - Pagar.me Connect:    POST /core/v5/orders (closed=false + poi_payment_settings)
//     (Stone e, tendencialmente, Ton - mesmo grupo Pagar.me/Stone)

export type CardProvider = "mercadopago_point" | "pagarme_connect";

export type ChargeMethod = "credit_card" | "debit_card" | "meal_voucher";

/** Espelha o ciclo de vida da cobrança no provedor. */
export type ChargeState =
  | "created"
  | "at_terminal"
  | "processed"
  | "failed"
  | "canceled"
  | "expired";

export const TERMINAL_CHARGE_STATES: ChargeState[] = [
  "processed",
  "failed",
  "canceled",
  "expired",
];

export const isTerminalState = (state: ChargeState): boolean =>
  TERMINAL_CHARGE_STATES.includes(state);

export const MP_ORDERS_URL = "https://api.mercadopago.com/v1/orders";
export const MP_TERMINALS_URL = "https://api.mercadopago.com/terminals/v1/list";
export const PAGARME_ORDERS_URL = "https://api.pagar.me/core/v5/orders";

/** Valor decimal ("24.00") - exigência do MP para orders Point. */
export const moneyToString = (amount: number): string =>
  (Math.round(amount * 100) / 100).toFixed(2);

/** Centavos inteiros - exigência do Pagar.me core. */
export const moneyToCents = (amount: number): number => Math.round(amount * 100);

export const centsToMoney = (cents: number): number => Math.round(cents) / 100;

/** Método do sistema → tipo aceito pelo terminal Point. */
export function mpMethodFor(method: ChargeMethod): "credit_card" | "debit_card" | "voucher_card" {
  if (method === "debit_card") return "debit_card";
  if (method === "meal_voucher") return "voucher_card";
  return "credit_card";
}

/** "PT5M" → milissegundos (mínimo 30s, máximo 3h - limites do MP). */
export function parseIsoDurationMs(value: string | null | undefined): number | null {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value ?? "");
  if (!match) return null;
  const [, h, m, s] = match;
  const ms = (Number(h ?? 0) * 3600 + Number(m ?? 0) * 60 + Number(s ?? 0)) * 1000;
  return ms > 0 ? ms : null;
}

export type MpPointOrderInput = {
  amount: number;
  externalReference: string;
  terminalId: string;
  method?: ChargeMethod;
  expirationTime?: string;
  description?: string;
};

/** POST /v1/orders - corpo da order Point (amount SEMPRE com 2 casas). */
export function buildMpPointOrder(input: MpPointOrderInput): Record<string, unknown> {
  const config: Record<string, unknown> = {
    point: {
      terminal_id: input.terminalId,
      print_on_terminal: "no_ticket",
    },
  };
  // Sem default_type o terminal deixa o cliente escolher o meio (crédito,
  // débito, vale, Pix na maquininha). Com method, pré-seleciona o meio.
  if (input.method) {
    config.payment_method = { default_type: mpMethodFor(input.method) };
  }
  const body: Record<string, unknown> = {
    type: "point",
    external_reference: input.externalReference,
    expiration_time: input.expirationTime ?? "PT5M",
    transactions: { payments: [{ amount: moneyToString(input.amount) }] },
    config,
  };
  if (input.description) body.description = input.description;
  return body;
}

export type ProviderChargeState = {
  state: ChargeState;
  paymentId?: string | null;
  /** Valor efetivamente pago, quando o provedor informa. */
  paidAmount?: number | null;
};

/**
 * Estado autoritativo de uma order Point. Regra conservadora: só `processed`
 * com pagamento aprovado conta como pago; rejeição/cancelamento/expiração do
 * pagamento ou da order viram estado terminal falho.
 */
export function parseMpPointOrder(payload: unknown): ProviderChargeState {
  const order = (payload ?? {}) as Record<string, any>;
  const status = String(order.status ?? "").toLowerCase();
  const payments = Array.isArray(order.transactions?.payments)
    ? order.transactions.payments
    : [];
  const payment = payments[0] as Record<string, any> | undefined;
  const paymentStatus = String(payment?.status ?? "").toLowerCase();
  const paymentId = payment?.id ? String(payment.id) : null;
  const rawAmount = payment?.amount ?? payment?.transaction_amount;
  const paidAmount =
    typeof rawAmount === "number" ? rawAmount : rawAmount != null ? Number(rawAmount) : null;

  if (status === "processed" || paymentStatus === "approved" || paymentStatus === "accredited") {
    return { state: "processed", paymentId, paidAmount };
  }
  if (status === "canceled" || status === "cancelled") return { state: "canceled" };
  if (status === "expired") return { state: "expired" };
  if (
    paymentStatus === "rejected" ||
    paymentStatus === "cancelled" ||
    paymentStatus === "canceled" ||
    paymentStatus === "devolved" ||
    paymentStatus === "charged_back"
  ) {
    return { state: "failed", paymentId, paidAmount };
  }
  if (status === "at_terminal") return { state: "at_terminal", paymentId };
  return { state: "created", paymentId };
}

export type PagarmeOrderInput = {
  amount: number;
  serials: string[];
  displayName: string;
  customerName?: string;
  /** Tipo pré-selecionado no POS; omitido → operador escolhe na maquininha. */
  method?: ChargeMethod;
};

/** POST /core/v5/orders - pedido aberto que aparece no POS (valores em centavos). */
export function buildPagarmeOrder(input: PagarmeOrderInput): Record<string, unknown> {
  const poi: Record<string, unknown> = {
    visible: true,
    display_name: input.displayName.slice(0, 60),
    devices_serial_number: input.serials,
    print_order_receipt: false,
  };
  if (input.method && input.method !== "meal_voucher") {
    poi.payment_setup = {
      type: input.method === "debit_card" ? "debit" : "credit",
      installments: 1,
      installment_type: "merchant",
    };
  }
  return {
    customer: { name: (input.customerName || "Cliente").slice(0, 64) },
    items: [
      {
        amount: moneyToCents(input.amount),
        description: input.displayName.slice(0, 100),
        quantity: 1,
      },
    ],
    closed: false,
    poi_payment_settings: poi,
  };
}

/**
 * Estado autoritativo de um pedido Pagar.me Connect. Conservador: `closed`
 * (ou pagamento aprovado na lista) = pago; cancelamento = canceled; sem
 * sinal de pagamento = ainda na maquininha.
 */
export function parsePagarmeOrder(payload: unknown): ProviderChargeState {
  const order = (payload ?? {}) as Record<string, any>;
  const status = String(order.status ?? "").toLowerCase();

  const collections = [order.payments, order.charges].filter(Array.isArray) as any[][];
  const entries = collections.flat() as Record<string, any>[];
  const paid = entries.find((entry) => {
    const s = String(entry?.status ?? "").toLowerCase();
    return s === "paid" || s === "posted" || s === "approved" || s === "available";
  });

  if (order.closed === true || paid) {
    // O core do Pagar.me devolve valores em centavos inteiros.
    const rawAmount = order.paid_amount ?? paid?.amount;
    const paidAmount =
      rawAmount != null && Number.isFinite(Number(rawAmount))
        ? centsToMoney(Number(rawAmount))
        : null;
    return { state: "processed", paymentId: paid?.id ? String(paid.id) : null, paidAmount };
  }
  if (status === "canceled" || status === "cancelled" || order.canceled_at) {
    return { state: "canceled" };
  }
  if (status === "expired") return { state: "expired" };
  const rejected = entries.find((entry) => {
    const s = String(entry?.status ?? "").toLowerCase();
    return s === "rejected" || s === "refused" || s === "failed";
  });
  if (rejected) return { state: "failed" };
  return { state: "created" };
}

/** Tolerância de centavos para o match de valor (arredondamento do gateway). */
export const AMOUNT_TOLERANCE = 0.005;

export function amountsMatch(expected: number, paid: number | null | undefined): boolean {
  if (paid == null || !Number.isFinite(paid)) return false;
  return Math.abs(expected - paid) <= AMOUNT_TOLERANCE;
}
