// Análise financeira da loja (página do dono/gerente).
//
// Tudo aqui é função pura sobre dados já buscados (bills, orders e totais por
// forma de pagamento), para dar para testar a matemática sem banco. A UI só
// formata o resultado.
import type { Order } from "../data";
import { orderTotal } from "../data";
import type { Bill } from "./realdata";

export type DailyPoint = {
  key: string;
  label: string;
  revenue: number;
  bills: number;
};

export type ProductSales = {
  name: string;
  quantity: number;
  revenue: number;
};

export type HourPoint = {
  hour: number;
  orders: number;
  revenue: number;
};

export type MethodSlice = {
  method: string;
  amount: number;
  share: number;
};

export type SalesSummary = {
  revenue: number;
  paidBills: number;
  avgTicket: number;
  openBills: number;
  openAmount: number;
  cancelledBills: number;
  itemsSold: number;
  daily: DailyPoint[];
  products: ProductSales[];
  hours: HourPoint[];
};

const dayKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

// yyyy-mm-dd local → dd/mm (rótulo curto dos gráficos).
const shortLabel = (key: string) => {
  const [, month, day] = key.split("-");
  return `${day}/${month}`;
};

// Série diária com todos os dias do recorte, inclusive os zerados - o gráfico
// precisa do buraco visível, não só dos dias com venda.
export function buildDailySeries(
  bills: Bill[],
  days: number,
  now: Date = new Date(),
): DailyPoint[] {
  const buckets = new Map<string, DailyPoint>();
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = startOfDay(now);
    date.setDate(date.getDate() - offset);
    const key = dayKey(date);
    buckets.set(key, { key, label: shortLabel(key), revenue: 0, bills: 0 });
  }

  for (const bill of bills) {
    if (bill.status !== "quitada") continue;
    const key = dayKey(new Date(bill.createdAt));
    const bucket = buckets.get(key);
    if (!bucket) continue;
    bucket.revenue += bill.paidAmount;
    bucket.bills += 1;
  }

  return [...buckets.values()].map((point) => ({
    ...point,
    revenue: Math.round(point.revenue * 100) / 100,
  }));
}

// Ranking de produtos: quantidade primeiro, receita como desempate.
export function buildProductRanking(orders: Order[]): ProductSales[] {
  const map = new Map<string, ProductSales>();
  for (const order of orders) {
    if (String(order.status) === "cancelled") continue;
    for (const item of order.items) {
      const name = item.name.trim() || "Item";
      const current = map.get(name) ?? { name, quantity: 0, revenue: 0 };
      current.quantity += item.quantity;
      current.revenue += item.price * item.quantity;
      map.set(name, current);
    }
  }
  return [...map.values()]
    .map((item) => ({ ...item, revenue: Math.round(item.revenue * 100) / 100 }))
    .sort((a, b) => b.quantity - a.quantity || b.revenue - a.revenue);
}

// Movimento por hora do dia (0–23), no fuso do navegador.
export function buildHourly(orders: Order[]): HourPoint[] {
  const hours: HourPoint[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    orders: 0,
    revenue: 0,
  }));
  for (const order of orders) {
    if (String(order.status) === "cancelled") continue;
    const bucket = hours[new Date(order.createdAt).getHours()];
    if (!bucket) continue;
    bucket.orders += 1;
    bucket.revenue += orderTotal(order);
  }
  return hours.map((point) => ({
    ...point,
    revenue: Math.round(point.revenue * 100) / 100,
  }));
}

export function summarizeSales(
  bills: Bill[],
  orders: Order[],
  days: number,
  now: Date = new Date(),
): SalesSummary {
  const paid = bills.filter((bill) => bill.status === "quitada");
  const open = bills.filter((bill) => bill.status === "aberta");
  const revenue = paid.reduce((sum, bill) => sum + bill.paidAmount, 0);
  const openAmount = open.reduce((sum, bill) => sum + Math.max(0, bill.total - bill.paidAmount), 0);
  const itemsSold = orders.reduce(
    (sum, order) =>
      String(order.status) === "cancelled"
        ? sum
        : sum + order.items.reduce((qty, item) => qty + item.quantity, 0),
    0,
  );

  return {
    revenue: Math.round(revenue * 100) / 100,
    paidBills: paid.length,
    avgTicket: paid.length ? Math.round((revenue / paid.length) * 100) / 100 : 0,
    openBills: open.length,
    openAmount: Math.round(openAmount * 100) / 100,
    cancelledBills: bills.filter((bill) => bill.status === "cancelled").length,
    itemsSold,
    daily: buildDailySeries(bills, days, now),
    products: buildProductRanking(orders),
    hours: buildHourly(orders),
  };
}

// Variação percentual contra o período anterior. `null` quando não havia base
// (loja nova ou primeiro dia) - a UI mostra "sem base", não "+100%".
export function comparePercent(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

// Fatias de pagamento normalizadas (share 0–1) para as barras horizontais.
export function paymentMix(totals: Record<string, number>): MethodSlice[] {
  const total = Object.values(totals).reduce((sum, value) => sum + value, 0);
  return Object.entries(totals)
    .filter(([, amount]) => amount > 0)
    .map(([method, amount]) => ({
      method,
      amount: Math.round(amount * 100) / 100,
      share: total > 0 ? amount / total : 0,
    }))
    .sort((a, b) => b.amount - a.amount);
}

// "14:00" a partir do número da hora.
export const hourLabel = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

// Breakdown por canal (Fase 3 item 4): Salão (dinein) / Delivery / Retirada (takeout).
export type ChannelSlice = {
  channel: "dinein" | "delivery" | "takeout";
  label: string;
  orders: number;
  revenue: number;
  avgTicket: number;
  deliveryFee: number; // só delivery
};

const CHANNEL_LABELS: Record<string, string> = {
  dinein: "Salão",
  delivery: "Delivery",
  takeout: "Retirada",
};

export function buildChannelBreakdown(orders: Order[]): ChannelSlice[] {
  const map = new Map<string, ChannelSlice>();
  for (const order of orders) {
    if (String(order.status) === "cancelled") continue;
    const channel = order.deliveryType ?? "dinein";
    const total = orderTotal(order);
    const fee = channel === "delivery" ? (order as any).deliveryFeeCents / 100 || 0 : 0;
    const current = map.get(channel) ?? {
      channel: channel as "dinein" | "delivery" | "takeout",
      label: CHANNEL_LABELS[channel] ?? channel,
      orders: 0,
      revenue: 0,
      avgTicket: 0,
      deliveryFee: 0,
    };
    current.orders += 1;
    current.revenue += total;
    current.deliveryFee += fee;
    map.set(channel, current);
  }
  return [...map.values()].map((slice) => ({
    ...slice,
    revenue: Math.round(slice.revenue * 100) / 100,
    avgTicket: slice.orders > 0 ? Math.round((slice.revenue / slice.orders) * 100) / 100 : 0,
    deliveryFee: Math.round(slice.deliveryFee * 100) / 100,
  }));
}
