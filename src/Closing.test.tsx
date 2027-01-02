// Aba "Recibos" do Fechamento (spec 2026-12-24): lista numerada + busca. O
// realdata é mockado por função (importOriginal mantém o resto real - em teste
// o supabase é null, então as funções reais degradam sem chamadas de rede).
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { DEFAULT_PAYMENT_CONFIG } from "./data";

const { row } = vi.hoisted(() => ({
  row: {
    id: "r1",
    billId: "bill-1",
    number: 12,
    amount: 93.03,
    createdAt: new Date().toISOString(),
    receipt: {
      restaurantName: "Casa do Pátio",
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
      number: 12,
    },
  },
}));

vi.mock("./lib/realdata", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./lib/realdata")>();
  return {
    ...actual,
    fetchReceipts: vi.fn(async () => [row]),
    fetchPrintSettings: vi.fn(async () => ({ paperWidth: 80 as const, autoPrint: false })),
  };
});

import Closing from "./Closing";

const renderClosing = () =>
  render(
    <Closing
      restaurantId="r1"
      restaurantName="Casa do Pátio"
      orders={[]}
      tables={[]}
      paymentConfig={DEFAULT_PAYMENT_CONFIG}
      canDiscount={false}
      onPay={vi.fn(async () => ({ error: null }))}
    />,
  );

describe("Closing - aba Recibos", () => {
  it("lista o recibo numerado e o valor ao abrir a aba", async () => {
    renderClosing();
    await userEvent.click(screen.getByRole("tab", { name: "Recibos" }));
    expect(await screen.findByText("RECIBO nº 000012")).toBeTruthy();
    expect(screen.getByText(/93,03/)).toBeTruthy();
  });

  it("busca filtra por cliente - a linha some quando não bate", async () => {
    renderClosing();
    await userEvent.click(screen.getByRole("tab", { name: "Recibos" }));
    expect(await screen.findByText("RECIBO nº 000012")).toBeTruthy();

    const search = screen.getByLabelText("Buscar recibo");
    await userEvent.type(search, "Maria");
    expect(screen.getByText("RECIBO nº 000012")).toBeTruthy();

    await userEvent.clear(search);
    await userEvent.type(search, "Zé");
    expect(screen.queryByText("RECIBO nº 000012")).toBeNull();
  });
});
