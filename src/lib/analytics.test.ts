import { describe, expect, it } from "vitest";
import type { Order, OrderItem } from "../data";
import type { Bill } from "./realdata";
import {
  buildDailySeries,
  buildHourly,
  buildProductRanking,
  comparePercent,
  hourLabel,
  paymentMix,
  summarizeSales,
} from "./analytics";

const NOW = new Date(2026, 9, 31, 12, 0, 0); // 31/10/2026, 12h local

const item = (over: Partial<OrderItem> = {}): OrderItem => ({
  id: "i1",
  productId: "p1",
  name: "Burger",
  price: 20,
  quantity: 1,
  extras: [],
  note: "",
  ...over,
});

const order = (over: Partial<Order> = {}): Order => ({
  id: "o1",
  table: 1,
  name: "Ana",
  items: [item()],
  status: "received",
  createdAt: new Date(2026, 9, 31, 12, 15).getTime(),
  ...over,
});

const bill = (over: Partial<Bill> = {}): Bill => ({
  id: "b1",
  createdAt: NOW.getTime(),
  table: 1,
  scope: "mesa",
  customerName: null,
  total: 100,
  status: "quitada",
  paidAmount: 100,
  methods: ["cash"],
  ...over,
});

describe("summarizeSales", () => {
  it("soma só contas quitadas e calcula ticket médio", () => {
    const summary = summarizeSales(
      [
        bill({ id: "b1", paidAmount: 80 }),
        bill({ id: "b2", paidAmount: 120 }),
        bill({ id: "b3", status: "aberta", total: 50, paidAmount: 20 }),
        bill({ id: "b4", status: "cancelled", total: 30, paidAmount: 0 }),
      ],
      [],
      7,
      NOW,
    );

    expect(summary.revenue).toBe(200);
    expect(summary.paidBills).toBe(2);
    expect(summary.avgTicket).toBe(100);
    expect(summary.openBills).toBe(1);
    expect(summary.openAmount).toBe(30);
    expect(summary.cancelledBills).toBe(1);
  });

  it("conta itens vendidos e ignora pedido cancelado", () => {
    const summary = summarizeSales(
      [],
      [
        order({ items: [item({ quantity: 2 }), item({ id: "i2", quantity: 3 })] }),
        order({ id: "o2", status: "cancelled" as Order["status"], items: [item({ quantity: 9 })] }),
      ],
      7,
      NOW,
    );

    expect(summary.itemsSold).toBe(5);
  });
});

describe("buildDailySeries", () => {
  it("preenche todos os dias do recorte, inclusive os zerados", () => {
    const series = buildDailySeries(
      [
        bill({ id: "b1", createdAt: new Date(2026, 9, 31, 10).getTime(), paidAmount: 50 }),
        bill({ id: "b2", createdAt: new Date(2026, 9, 29, 10).getTime(), paidAmount: 30 }),
      ],
      7,
      NOW,
    );

    expect(series).toHaveLength(7);
    expect(series[series.length - 1]?.key).toBe("2026-10-31");
    expect(series[series.length - 1]?.revenue).toBe(50);
    expect(series.find((point) => point.key === "2026-10-29")?.revenue).toBe(30);
    expect(series.find((point) => point.key === "2026-10-30")?.revenue).toBe(0);
  });

  it("ignora conta aberta no faturamento do dia", () => {
    const series = buildDailySeries([bill({ status: "aberta", paidAmount: 40 })], 1, NOW);
    expect(series[0]?.revenue).toBe(0);
  });
});

describe("buildProductRanking", () => {
  it("agrupa por nome, soma quantidade e ordena pela quantidade", () => {
    const ranking = buildProductRanking([
      order({ items: [item({ name: "Burger", quantity: 2 })] }),
      order({ id: "o2", items: [item({ id: "i2", name: "Pizza", quantity: 4 })] }),
      order({ id: "o3", items: [item({ id: "i3", name: "Burger", quantity: 1 })] }),
    ]);

    expect(ranking[0]).toEqual({ name: "Pizza", quantity: 4, revenue: 80 });
    expect(ranking[1]).toEqual({ name: "Burger", quantity: 3, revenue: 60 });
    expect(ranking).toHaveLength(2);
  });
});

describe("buildHourly", () => {
  it("distribui pedidos por hora local", () => {
    const hours = buildHourly([
      order({ createdAt: new Date(2026, 9, 31, 12, 5).getTime() }),
      order({ id: "o2", createdAt: new Date(2026, 9, 31, 12, 55).getTime() }),
      order({ id: "o3", createdAt: new Date(2026, 9, 31, 19, 10).getTime() }),
    ]);

    expect(hours).toHaveLength(24);
    expect(hours[12]).toEqual({ hour: 12, orders: 2, revenue: 40 });
    expect(hours[19]?.orders).toBe(1);
    expect(hourLabel(9)).toBe("09:00");
  });
});

describe("comparePercent", () => {
  it("devolve a variação percentual", () => {
    expect(comparePercent(150, 100)).toBe(50);
    expect(comparePercent(80, 100)).toBe(-20);
  });

  it("sem base anterior devolve null", () => {
    expect(comparePercent(100, 0)).toBeNull();
  });
});

describe("paymentMix", () => {
  it("calcula a fatia de cada forma e ordena pela maior", () => {
    const mix = paymentMix({ cash: 50, pix: 150 });
    expect(mix[0]).toEqual({ method: "pix", amount: 150, share: 0.75 });
    expect(mix[1]).toEqual({ method: "cash", amount: 50, share: 0.25 });
  });

  it("ignora formas zeradas", () => {
    expect(paymentMix({ pix: 0, cash: 10 })).toHaveLength(1);
  });
});
