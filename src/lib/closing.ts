// Matemática pura da página Fechamento & pagamentos: composição da conta,
// rateio e conferência do caixa. Fica fora do componente (e testada) porque
// dinheiro não pode depender de arredondamento de render.

export const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

// Campo digitado em pt-BR ("1.234,50" ou "1234,5"). Inválido/negativo = 0.
export const parseAmount = (raw: string): number => {
  const text = String(raw ?? "").trim();
  if (!text) return 0;
  const normalized = text.includes(",") ? text.replace(/\./g, "").replace(",", ".") : text;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
};

export const percentOf = (value: number, percent: number): number =>
  percent > 0 && value > 0 ? round2((value * percent) / 100) : 0;

export const clampDiscount = (value: number, subtotal: number): number =>
  Math.min(Math.max(round2(value), 0), Math.max(round2(subtotal), 0));

export type BillComposition = {
  subtotal: number;
  serviceFee: number;
  discount: number;
  tip: number;
};

export const billTotal = (bill: BillComposition): number =>
  round2(Math.max(bill.subtotal + bill.serviceFee - bill.discount + bill.tip, 0));

// Divide em N partes iguais; a última absorve o arredondamento (soma exata).
export const splitEqual = (total: number, parts: number): number[] => {
  const count = Math.min(Math.max(Math.floor(parts) || 1, 1), 20);
  const safeTotal = Math.max(round2(total), 0);
  const each = round2(safeTotal / count);
  const list = Array.from({ length: count - 1 }, () => each);
  list.push(round2(safeTotal - each * (count - 1)));
  return list;
};

export const sumParts = (parts: number[]): number =>
  round2(parts.reduce((sum, part) => sum + part, 0));

export const remainingOf = (total: number, paid: number): number =>
  round2(Math.max(total - paid, 0));

export const changeFor = (amount: number, received: number | null | undefined): number => {
  if (received == null || !Number.isFinite(received)) return 0;
  return round2(Math.max(received - amount, 0));
};

// Esperado em espécie no fechamento do caixa: fundo + dinheiro recebido −
// sangrias + suprimentos. Cartão/Pix/vale não entram (não há dinheiro na
// gaveta), mas aparecem nos totais por forma.
export const expectedCash = (input: {
  opening: number;
  cash: number;
  sangrias: number;
  suprimentos: number;
}): number =>
  round2(
    Math.max(input.opening, 0) +
      Math.max(input.cash, 0) -
      Math.max(input.sangrias, 0) +
      Math.max(input.suprimentos, 0),
  );

export const cashDifference = (counted: number, expected: number): number =>
  round2(Math.max(counted, 0) - expected);

export const METHOD_LABELS: Record<string, string> = {
  cash: "Dinheiro",
  debit_card: "Cartão de débito",
  credit_card: "Cartão de crédito",
  pix: "Pix",
  meal_voucher: "Vale-refeição",
};

export const methodLabel = (method: string): string => METHOD_LABELS[method] ?? method;

export const MOVEMENT_LABELS = {
  sangria: "Sangria",
  suprimento: "Suprimento",
} as const;
