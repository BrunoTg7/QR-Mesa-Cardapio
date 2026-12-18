// Fase 1 (item 1): adicionais no pedido do garçom. O modal recebe o catálogo
// da loja (com os produtos que oferecem cada adicional) e monta os chips por
// LINHA do carrinho, filtrados pelo produto da linha. O total soma produto +
// adicionais e o submit manda os labels — o servidor grava o snapshot do
// catálogo na RPC (S11), nunca o preço do payload.
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { money, type CatalogExtra, type OrderItem, type Product } from "./data";
import { StaffOrderModal } from "./Cashier";

const burger: Product = {
  id: "p1",
  name: "X-Burger",
  description: "Pão, carne e queijo",
  price: 30,
  category: "Lanches",
  image: "",
  available: true,
  stockQty: null,
  windows: [],
};

const fries: Product = {
  id: "p2",
  name: "Batata rústica",
  description: "Porção individual",
  price: 12,
  category: "Acompanhamentos",
  image: "",
  available: true,
  stockQty: null,
  windows: [],
};

const soda: Product = {
  id: "p3",
  name: "Refrigerante lata",
  description: "350ml",
  price: 6,
  category: "Bebidas",
  image: "",
  available: true,
  stockQty: null,
  windows: [],
};

// Bacon e Queijo são do X-Burger; Molho só da Batata; Refrigerante não tem
// nenhum — é o trio que prova o filtro por produto.
const extras: CatalogExtra[] = [
  { id: "e1", label: "Bacon", price: 6, productIds: ["p1"] },
  { id: "e2", label: "Queijo", price: 4, productIds: ["p1"] },
  { id: "e3", label: "Molho da casa", price: 3, productIds: ["p2"] },
];

const renderModal = () => {
  const onSubmit = vi.fn<(name: string, items: OrderItem[]) => Promise<string | null>>(
    async () => null,
  );
  const onClose = vi.fn();
  render(
    <StaffOrderModal
      table={7}
      products={[burger, fries, soda]}
      categories={["Lanches", "Acompanhamentos", "Bebidas"]}
      extras={extras}
      onClose={onClose}
      onSubmit={onSubmit}
    />,
  );
  return { onSubmit, onClose };
};

const addProduct = async (name: string) => {
  await userEvent.click(screen.getByRole("button", { name: new RegExp(name) }));
};

// O `getByText(money(x))` nunca casa: o normalizador do testing-library colapsa
// o NBSP do `money()` no texto do nó, mas o matcher string entra sem normalizar.
// Comparando o textContent cru da linha de Total, os dois lados são money().
const totalText = () => screen.getByText("Total").parentElement?.textContent ?? "";

describe("StaffOrderModal — adicionais por produto", () => {
  it("a linha do carrinho lista só os adicionais vinculados ao produto", async () => {
    renderModal();
    await addProduct("X-Burger");
    const group = screen.getByRole("group", { name: "Adicionais de X-Burger" });
    expect(within(group).getByRole("button", { name: /Bacon/ })).toBeInTheDocument();
    expect(within(group).getByRole("button", { name: /Queijo/ })).toBeInTheDocument();
    // Molho só é da Batata — filtragem por produto da linha.
    expect(within(group).queryByRole("button", { name: /Molho/ })).toBeNull();
  });

  it("chip selecionado entra no total e no payload do submit", async () => {
    const { onSubmit } = renderModal();
    await addProduct("X-Burger");
    const chip = screen.getByRole("button", { name: /Bacon/ });
    await userEvent.click(chip);
    expect(chip).toHaveAttribute("aria-pressed", "true");
    // 30 do produto + 6 do Bacon.
    expect(totalText()).toContain(money(36));

    await userEvent.click(screen.getByRole("button", { name: /Enviar para a cozinha/ }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    const items = onSubmit.mock.calls[0][1];
    expect(items).toHaveLength(1);
    expect(items[0].extras).toEqual(["Bacon"]);
  });

  it("desmarcar o chip volta o total para o preço do produto", async () => {
    renderModal();
    await addProduct("X-Burger");
    await userEvent.click(screen.getByRole("button", { name: /Bacon/ }));
    expect(totalText()).toContain(money(36));
    await userEvent.click(screen.getByRole("button", { name: /Bacon/ }));
    expect(totalText()).toContain(money(30));
  });

  it("produto sem nenhum adicional vinculado não abre fileira de chips", async () => {
    renderModal();
    await addProduct("Refrigerante lata");
    expect(screen.queryByRole("group", { name: "Adicionais de Refrigerante lata" })).toBeNull();
  });

  it("a Batata mostra só o Molho (o da X-Burger fica de fora)", async () => {
    renderModal();
    await addProduct("Batata rústica");
    const group = screen.getByRole("group", { name: "Adicionais de Batata rústica" });
    expect(within(group).getByRole("button", { name: /Molho da casa/ })).toBeInTheDocument();
    expect(within(group).queryByRole("button", { name: /Bacon/ })).toBeNull();
  });
});
