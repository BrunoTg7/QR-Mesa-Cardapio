import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BillSummary, CatalogExtra, PaymentConfig, Product } from "./data";
import type { CounterSaleRequest, PaymentResult } from "./lib/realdata";
import CounterSaleCard from "./CounterSaleCard";

vi.mock("./QrStyled", () => ({
  QrStyled: ({ value }: { value: string }) => <div data-testid="pix-qr">{value}</div>,
}));

// Migração 48: a maquininha é mockada - os testes de UI cobrem o fluxo
// assíncrono (espera/cancelamento/aprovação) sem rede.
vi.mock("./lib/cardMachine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./lib/cardMachine")>();
  return {
    ...actual,
    chargeCounterOnMachine: vi.fn(),
    pollMachineCharge: vi.fn(),
    cancelMachineCharge: vi.fn(),
  };
});

const cardMachine = await import("./lib/cardMachine");
const chargeCounterOnMachine = vi.mocked(cardMachine.chargeCounterOnMachine);
const pollMachineCharge = vi.mocked(cardMachine.pollMachineCharge);
const cancelMachineCharge = vi.mocked(cardMachine.cancelMachineCharge);

const water: Product = {
  id: "p-water",
  name: "Água mineral 500ml",
  description: "Sem gás",
  price: 6,
  category: "Bebidas",
  image: "",
  available: true,
  stockQty: null,
  windows: [],
};

const extras: CatalogExtra[] = [
  { id: "e-gelo", label: "Gelo", price: 1, productIds: ["p-water"] },
  { id: "e-bacon", label: "Bacon", price: 5, productIds: ["p-burger"] },
];

const bill = (over: Partial<BillSummary> = {}): BillSummary => ({
  billId: "bill-1",
  status: "quitada",
  scope: "mesa",
  customerName: "Balcão",
  subtotal: 6,
  serviceFee: 0,
  discount: 0,
  tip: 0,
  total: 6,
  paidAmount: 6,
  change: 0,
  ...over,
});

const success = (over: Partial<PaymentResult> = {}): PaymentResult => ({
  error: null,
  bill: bill(),
  change: 0,
  remaining: 0,
  orderId: "order-1",
  ...over,
});

const paymentConfig: PaymentConfig = {
  activeIntegration: "static_pix",
  staticPixKey: "restaurante@exemplo.com",
  staticPixHolder: "Casa do Pátio",
  staticPixCity: "SAO PAULO",
  mpPublicKey: null,
  serviceFeeEnabled: true,
  serviceFeePercentage: 10,
  tipEnabled: true,
  cardProvider: null,
  cardTerminalId: null,
  cardDeviceSerials: [],
};

type SubmitMock = ReturnType<
  typeof vi.fn<(input: CounterSaleRequest) => Promise<PaymentResult>>
>;

const renderCard = (
  onSubmit: (input: CounterSaleRequest) => Promise<PaymentResult> = async () => success(),
  props: Partial<React.ComponentProps<typeof CounterSaleCard>> = {},
) => {
  render(
    <CounterSaleCard
      products={[water]}
      categories={["Bebidas"]}
      extras={extras}
      paymentConfig={paymentConfig}
      restaurantName="Casa do Pátio"
      available
      onSubmit={onSubmit}
      {...props}
    />,
  );
};

describe("CounterSaleCard - venda no balcão", () => {
  it("mostra estado indisponível quando a migração/serviço não está ativo", () => {
    renderCard(vi.fn(), { available: false });
    expect(screen.getByText(/Venda no balcão indisponível/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Finalizar venda/ })).toBeNull();
  });

  it("vende um item no dinheiro, calcula troco e envia o payload correto", async () => {
    const onSubmit: SubmitMock = vi.fn(async () =>
      success({ bill: bill({ change: 4 }), change: 4, receipt: { id: "r1", number: 7 } }),
    );
    renderCard(onSubmit);

    await userEvent.click(screen.getByRole("button", { name: "Adicionar Água mineral 500ml" }));
    expect(screen.getByText("Carrinho")).toBeInTheDocument();
    // Total 6, recebido 10 → troco 4.
    await userEvent.type(screen.getByLabelText("Valor recebido no balcão"), "10");
    expect(screen.getByText("Troco").parentElement?.textContent).toMatch(/4,00/);

    await userEvent.click(screen.getByRole("button", { name: /Finalizar venda/ }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const payload = onSubmit.mock.calls[0][0];
    expect(payload.items).toEqual([{ product_id: "p-water", quantity: 1 }]);
    expect(payload.method).toBe("cash");
    expect(payload.received).toBe(10);
    expect(payload.idempotencyKey).toEqual(expect.any(String));
    expect(payload.customerName).toBeUndefined();
    expect(screen.getByText(/Venda finalizada/)).toBeInTheDocument();
    expect(screen.getByText(/Recibo #7 emitido/)).toBeInTheDocument();
  });

  it("bloqueia dinheiro insuficiente e mantém o carrinho", async () => {
    const onSubmit: SubmitMock = vi.fn(async () => success());
    renderCard(onSubmit);
    await userEvent.click(screen.getByRole("button", { name: "Adicionar Água mineral 500ml" }));
    await userEvent.type(screen.getByLabelText("Valor recebido no balcão"), "3");
    expect(screen.getByText("Valor recebido menor que o total.")).toBeInTheDocument();
    const finalize = screen.getByRole("button", { name: /Finalizar venda/ });
    expect(finalize).toBeDisabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("inclui adicionais do produto no payload (e só os vinculados a ele)", async () => {
    const onSubmit: SubmitMock = vi.fn(async () => success());
    renderCard(onSubmit);
    await userEvent.click(screen.getByRole("button", { name: "Adicionar Água mineral 500ml" }));
    const group = screen.getByRole("group", { name: "Adicionais de Água mineral 500ml no balcão" });
    expect(screen.queryByRole("button", { name: /Bacon/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Gelo/ }));
    expect(group).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Finalizar venda/ }));
    const payload = onSubmit.mock.calls[0][0];
    expect(payload.items[0]).toEqual({
      product_id: "p-water",
      quantity: 1,
      extras: [{ extra_id: "e-gelo" }],
    });
  });

  it("Pix mostra QR e só finaliza com o comprovante conferido", async () => {
    const onSubmit: SubmitMock = vi.fn(async () => success());
    renderCard(onSubmit);
    await userEvent.click(screen.getByRole("button", { name: "Adicionar Água mineral 500ml" }));
    await userEvent.click(screen.getByRole("button", { name: "Pix" }));
    expect(screen.getByTestId("pix-qr").textContent).toContain("br.gov.bcb.pix");
    const finalize = screen.getByRole("button", { name: /Finalizar venda/ });
    expect(finalize).toBeDisabled();
    await userEvent.click(
      screen.getByRole("checkbox", { name: /Conferi o comprovante Pix de/ }),
    );
    expect(finalize).toBeEnabled();
    await userEvent.click(finalize);
    const payload = onSubmit.mock.calls[0][0];
    expect(payload.method).toBe("pix");
    expect(payload.received).toBeUndefined();
  });

  it("mostra erro do servidor, preserva o carrinho e reusa a mesma chave de idempotência", async () => {
    const onSubmit: SubmitMock = vi.fn();
    onSubmit
      .mockResolvedValueOnce({ error: "Não foi possível concluir o pagamento." })
      .mockResolvedValueOnce(success());
    renderCard(onSubmit);
    await userEvent.click(screen.getByRole("button", { name: "Adicionar Água mineral 500ml" }));
    await userEvent.click(screen.getByRole("button", { name: /Finalizar venda/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível concluir o pagamento.");
    expect(screen.queryByText(/Venda finalizada/)).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: /Finalizar venda/ }));
    expect(onSubmit).toHaveBeenCalledTimes(2);
    expect(onSubmit.mock.calls[0][0].idempotencyKey).toBe(onSubmit.mock.calls[1][0].idempotencyKey);
  });

  it("respeita estoque esgotado e desabilita o produto", () => {
    renderCard(vi.fn(), { products: [{ ...water, stockQty: 0 }] });
    const add = screen.getByRole("button", { name: "Adicionar Água mineral 500ml" });
    expect(add).toBeDisabled();
    expect(screen.getByText("Indisponível")).toBeInTheDocument();
  });
});

describe("CounterSaleCard - cartão na maquininha (migração 48)", () => {
  const addWater = async () => {
    await userEvent.click(screen.getByRole("button", { name: "Adicionar Água mineral 500ml" }));
    await userEvent.click(screen.getByRole("button", { name: "Crédito" }));
  };

  it("com maquininha, cartão só finaliza depois do provedor aprovar", async () => {
    chargeCounterOnMachine.mockResolvedValue({
      ok: true,
      chargeId: "c1",
      billId: "b1",
      orderId: "o1",
      total: 6,
      expiresAt: null,
    });
    pollMachineCharge.mockResolvedValue({
      state: "processed",
      released: false,
      billStatus: "quitada",
      timedOut: false,
    });
    renderCard(vi.fn(), { machineEnabled: true, restaurantId: "rest-1" });
    await addWater();
    await userEvent.click(screen.getByRole("button", { name: /Finalizar venda/ }));

    await screen.findByText(/Venda finalizada/);
    expect(chargeCounterOnMachine).toHaveBeenCalledWith({
      restaurantId: "rest-1",
      items: [{ product_id: "p-water", quantity: 1 }],
      method: "credit_card",
    });
    expect(pollMachineCharge.mock.calls[0][0]).toEqual({
      restaurantId: "rest-1",
      chargeId: "c1",
    });
  });

  it("recusa do provedor mantém o carrinho e mostra o motivo", async () => {
    chargeCounterOnMachine.mockResolvedValue({
      ok: true,
      chargeId: "c2",
      billId: "b2",
      orderId: "o2",
      total: 6,
      expiresAt: null,
    });
    pollMachineCharge.mockResolvedValue({
      state: "failed",
      released: false,
      billStatus: "aberta",
      timedOut: false,
    });
    renderCard(vi.fn(), { machineEnabled: true, restaurantId: "rest-1" });
    await addWater();
    await userEvent.click(screen.getByRole("button", { name: /Finalizar venda/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/não aprovado na maquininha/i);
    expect(screen.getByRole("button", { name: /Finalizar venda/ })).toBeEnabled();
  });

  it("cancelar durante a espera interrompe o polling e avisa", async () => {
    chargeCounterOnMachine.mockResolvedValue({
      ok: true,
      chargeId: "c3",
      billId: "b3",
      orderId: "o3",
      total: 6,
      expiresAt: null,
    });
    let resolvePoll: (value: Awaited<ReturnType<typeof pollMachineCharge>>) => void = () => {};
    pollMachineCharge.mockImplementation(
      () => new Promise((resolve) => {
        resolvePoll = resolve as typeof resolvePoll;
      }),
    );
    cancelMachineCharge.mockResolvedValue({ ok: true, state: "canceled", released: true });

    renderCard(vi.fn(), { machineEnabled: true, restaurantId: "rest-1" });
    await addWater();
    await userEvent.click(screen.getByRole("button", { name: /Finalizar venda/ }));
    await screen.findByText(/Aguardando pagamento na maquininha/);

    await userEvent.click(screen.getByRole("button", { name: "Cancelar cobrança" }));
    expect(cancelMachineCharge).toHaveBeenCalledWith({ restaurantId: "rest-1", chargeId: "c3" });
    resolvePoll({ state: "canceled", released: true, billStatus: "cancelled", timedOut: false });

    await screen.findByText(/Cobrança cancelada/);
    expect(screen.getByRole("button", { name: /Finalizar venda/ })).toBeEnabled();
  });

  it("sem maquininha, cartão continua baixa manual via onSubmit", async () => {
    const onSubmit: SubmitMock = vi.fn(async () => success());
    renderCard(onSubmit, { machineEnabled: false, restaurantId: "rest-1" });
    await addWater();
    await userEvent.click(screen.getByRole("button", { name: /Finalizar venda/ }));

    await screen.findByText(/Venda finalizada/);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0].method).toBe("credit_card");
    expect(chargeCounterOnMachine).not.toHaveBeenCalled();
  });
});
