// Tela do garçom - gate de plano da Fase 2 (D5).
//
// Regressão coberta: no Plano Básico o garçom VÊ as mesas (e os pedidos
// abertos) mas NÃO consegue abrir novo pedido; o Profissional libera.
// O servidor valida de novo (RPC `private.create_order` → `plan_required`),
// mas o front precisa avisar antes de o usuário perder tempo.
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import Garcom from "./Garcom";
import type { Order, Table } from "./data";

vi.mock("./Cashier", () => ({
  StaffOrderModal: () => <div data-testid="staff-order-modal" />,
}));

const tables: Table[] = [
  { id: 1, seats: 4, location: "Salão", active: true },
  { id: 2, seats: 2, location: "Salão", active: true },
];

const orders: Order[] = [];

const renderGarcom = (plan: string) => {
  const onStaffOrder = vi.fn();
  render(
    <Garcom
      tables={tables}
      orders={orders}
      products={[]}
      categories={[]}
      extras={[]}
      restaurantName="Casa Teste"
      accent="#1e4433"
      planBlocked={false}
      plan={plan}
      go={vi.fn()}
      onStaffOrder={onStaffOrder}
    />,
  );
  return { onStaffOrder };
};

describe("Garcom - gate de plano", () => {
  it("no Básico avisa que o pedido do garçom é do Profissional", () => {
    renderGarcom("basico");
    expect(screen.getByText(/Plano Básico não permite pedidos da equipe/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Exclusivo do Profissional/i).length).toBeGreaterThan(0);
  });

  it("no Básico as mesas ficam visíveis, mas travadas para novo pedido", () => {
    renderGarcom("basico");
    // As mesas continuam listadas (o garçom precisa ver a comanda aberta)
    expect(screen.getAllByText("MESA").length).toBe(2);
    // ...mas o botão de abrir pedido não existe
    expect(screen.queryByTestId("staff-order-modal")).not.toBeInTheDocument();
    expect(screen.queryByText(/Novo pedido/i)).not.toBeInTheDocument();
  });

  it("no Profissional o pedido é liberado", () => {
    renderGarcom("profissional");
    expect(
      screen.queryByText(/Plano Básico não permite pedidos da equipe/i),
    ).not.toBeInTheDocument();
    expect(screen.getAllByText(/Novo pedido/i).length).toBeGreaterThan(0);
  });

  it("assinatura bloqueada avisa sobre a assinatura (não sobre o plano)", () => {
    render(
      <Garcom
        tables={tables}
        orders={orders}
        products={[]}
        categories={[]}
        extras={[]}
        restaurantName="Casa Teste"
        accent="#1e4433"
        planBlocked
        plan="profissional"
        go={vi.fn()}
        onStaffOrder={vi.fn()}
      />,
    );
    expect(screen.getByText(/Assinatura bloqueada/i)).toBeInTheDocument();
  });
});
