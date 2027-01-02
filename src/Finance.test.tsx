// Botão de recibo do Financeiro (spec 2026-12-24): conta sem recibo guardado
// mostra "Emitir recibo" → issueReceiptForBill; conta com recibo guarda → abre
// o modal (os 3 formatos moram em ReceiptActions). O realdata é mockado por
// completo - o Finance lê várias fontes (bills, pedidos, pagamentos, caixa,
// equipe, recibos, prefs de impressão).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const BILL = {
  id: "bill-1",
  createdAt: Date.now(),
  table: 3,
  scope: "mesa" as const,
  customerName: "Maria",
  total: 93.03,
  status: "quitada" as const,
  paidAmount: 93.03,
  methods: ["cash"],
};

const ROW = {
  id: "r1",
  billId: "bill-1",
  number: 5,
  amount: 93.03,
  createdAt: new Date().toISOString(),
  receipt: {
    restaurantName: "Casa",
    person: "Maria",
    table: 3,
    closedAt: new Date().toISOString(),
    items: [],
    subtotal: 87.3,
    serviceFee: 0,
    discount: 0,
    tip: 0,
    total: 93.03,
    paid: 93.03,
    remaining: 0,
    payments: [],
    number: 5,
  },
};

const { fetchReceiptsMock, issueReceiptForBillMock, fetchReceiptByBillMock } = vi.hoisted(() => ({
  fetchReceiptsMock: vi.fn(),
  issueReceiptForBillMock: vi.fn(),
  fetchReceiptByBillMock: vi.fn(),
}));

vi.mock("./lib/realdata", () => ({
  fetchBills: vi.fn(async () => [BILL]),
  fetchOrdersInRange: vi.fn(async () => []),
  fetchPaymentTotals: vi.fn(async () => ({})),
  fetchCashSessions: vi.fn(async () => ({ rows: [], unavailable: true })),
  fetchTeam: vi.fn(async () => []),
  fetchReceipts: fetchReceiptsMock,
  fetchReceiptByBill: fetchReceiptByBillMock,
  issueReceiptForBill: issueReceiptForBillMock,
  fetchPrintSettings: vi.fn(async () => ({ paperWidth: 80, autoPrint: false })),
}));

import Finance from "./Finance";

beforeEach(() => {
  fetchReceiptsMock.mockResolvedValue([]);
  issueReceiptForBillMock.mockResolvedValue({ id: "rec-1", number: 5 });
  fetchReceiptByBillMock.mockResolvedValue(null);
});

const renderFinance = () => render(<Finance restaurantId="r1" restaurantName="Casa" selfId="u1" />);

describe("Finance - recibo da conta", () => {
  it("conta sem recibo mostra 'Emitir recibo' e emite ao clicar", async () => {
    renderFinance();
    const btn = await screen.findByRole("button", { name: /Emitir recibo/ });
    await userEvent.click(btn);
    expect(issueReceiptForBillMock).toHaveBeenCalledWith("bill-1");
  });

  it("conta com recibo guardado mostra 'Recibo' e abre o modal", async () => {
    fetchReceiptsMock.mockResolvedValue([ROW]);
    renderFinance();
    const btn = await screen.findByRole("button", { name: "Recibo" });
    await userEvent.click(btn);
    expect(await screen.findByRole("dialog")).toBeTruthy();
  });
});
