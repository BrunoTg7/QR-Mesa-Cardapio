// P3: seção "Delivery & retirada" do painel. O ponto central é a cadeia de
// status: cada botão precisa ser a transição VÁLIDA da máquina da migração
// 31 (`delivery_update_status`) - a cadeia antiga do Caixa mandava
// received→preparing direto, que a máquina recusa (invalid_transition).
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import DeliveryOrders from "./DeliveryOrders";
import type { Order } from "./data";

const deliveryOrder = (over: Partial<Order> = {}): Order => ({
  id: "12",
  table: 0,
  name: "João",
  items: [
    { id: "i1", productId: "p1", name: "Pizza", price: 45, quantity: 1, extras: [], note: "" },
  ],
  status: "confirmed",
  createdAt: Date.now(),
  deliveryType: "delivery",
  total: 45,
  paymentType: "online",
  ...over,
});

describe("DeliveryOrders", () => {
  it("confirmed oferece 'Iniciar preparo' (próxima transição válida)", async () => {
    const onUpdate = vi.fn(async () => {});
    render(
      <DeliveryOrders orders={[deliveryOrder({ status: "confirmed" })]} onUpdate={onUpdate} />,
    );
    await userEvent.click(screen.getByRole("button", { name: /iniciar preparo/i }));
    expect(onUpdate).toHaveBeenCalledWith("12", "preparing");
  });

  it("received oferece 'Confirmar pagamento' - nunca o pulo para o preparo", async () => {
    const onUpdate = vi.fn(async () => {});
    render(<DeliveryOrders orders={[deliveryOrder({ status: "received" })]} onUpdate={onUpdate} />);
    await userEvent.click(screen.getByRole("button", { name: /confirmar pagamento/i }));
    expect(onUpdate).toHaveBeenCalledWith("12", "confirmed");
    expect(screen.queryByRole("button", { name: /iniciar preparo/i })).toBeNull();
  });

  it("pedido entregue não tem ação de status", () => {
    render(
      <DeliveryOrders
        orders={[deliveryOrder({ status: "delivered" })]}
        onUpdate={vi.fn(async () => {})}
      />,
    );
    expect(
      screen.queryByRole("button", {
        name: /marcar entregue|iniciar preparo|confirmar pagamento|cancelar/i,
      }),
    ).toBeNull();
  });

  it("cancelar pede confirmação antes de chamar onUpdate", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    const onUpdate = vi.fn(async () => {});
    render(
      <DeliveryOrders orders={[deliveryOrder({ status: "confirmed" })]} onUpdate={onUpdate} />,
    );
    await userEvent.click(screen.getByRole("button", { name: /cancelar/i }));
    expect(onUpdate).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it("estado vazio explica de onde vêm os pedidos", () => {
    render(<DeliveryOrders orders={[]} onUpdate={vi.fn(async () => {})} />);
    expect(screen.getByText(/nenhum pedido de delivery/i)).toBeInTheDocument();
  });
});
