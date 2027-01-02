import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Product } from "./data";
import CounterSaleModal from "./CounterSaleModal";

vi.mock("./QrStyled", () => ({
  QrStyled: ({ value }: { value: string }) => <div data-testid="pix-qr">{value}</div>,
}));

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

const renderModal = (
  onClose: () => void = vi.fn(),
  props: Partial<React.ComponentProps<typeof CounterSaleModal>> = {},
) => {
  render(
    <CounterSaleModal
      products={[water]}
      categories={["Bebidas"]}
      extras={[]}
      available
      onSubmit={async () => ({ error: null })}
      onClose={onClose}
      {...props}
    />,
  );
};

describe("CounterSaleModal - venda no balcão em modal", () => {
  it("abre o diálogo com o card de venda dentro", () => {
    renderModal();
    expect(screen.getByRole("dialog", { name: /Venda no balcão/i })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Adicionar Água mineral 500ml" }),
    ).toBeInTheDocument();
    // Carrinho vazio → finalizar desabilitado (o fluxo em si é do card).
    expect(screen.getByRole("button", { name: /Finalizar venda/ })).toBeDisabled();
  });

  it("fecha pelo botão X e clicando no backdrop", async () => {
    const onClose = vi.fn();
    renderModal(onClose);

    await userEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    const overlay = screen.getByRole("dialog").parentElement as HTMLElement;
    fireEvent.mouseDown(overlay);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("mostra o aviso de indisponível quando a migração 47 não está aplicada", () => {
    renderModal(vi.fn(), {
      available: false,
      unavailableMessage: "Venda no balcão indisponível: aplique a migração 47 no Supabase.",
    });
    expect(screen.getByText(/migração 47/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Finalizar venda/ })).toBeNull();
  });
});
