// Fase 1 (item 1): adicionais do cliente QR. A seção "Adicionais" do modal
// de produto lista só o que está VINCULADO ao produto aberto
// (product_extra_links, migração 27) e some quando a lista vem vazia —
// catálogo vazio ou produto sem nenhum adicional.
//
// Fase 1 (item 3): os botões de chamar garçom/pedir a conta dependem da
// leitura da RPC da migração 29 (mockada aqui) e o Customer monta o canal
// de pagamentos quando recebe tableUid (stubado para não abrir WebSocket
// real no meio do teste).
import { describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { money, type CatalogExtra, type Product } from "./data";
import Customer from "./Customer";
import {
  fetchTableWaiterCalls,
  type WaiterCallCreateResult,
  type WaiterCallType,
} from "./lib/realdata";

vi.mock("./lib/realdata", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./lib/realdata")>()),
  fetchTableWaiterCalls: vi.fn(),
}));

vi.mock("./lib/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./lib/hooks")>()),
  useTablePayments: vi.fn(),
}));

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

// Bacon é do X-Burger; a Batata não tem vínculo nenhum.
const extras: CatalogExtra[] = [{ id: "e1", label: "Bacon", price: 6, productIds: ["p1"] }];

const renderCustomer = (catalog: CatalogExtra[] = extras) => {
  const setName = vi.fn();
  const onOrder = vi.fn();
  render(
    <Customer
      table={7}
      products={[burger, fries]}
      orders={[]}
      name="Maria"
      setName={setName}
      onOrder={onOrder}
      extras={catalog}
    />,
  );
  return { setName, onOrder };
};

const openProduct = async (name: string) => {
  await userEvent.click(screen.getByRole("button", { name: new RegExp(name) }));
};

describe("Customer — adicionais por produto", () => {
  it("o modal lista o adicional vinculado ao produto aberto", async () => {
    renderCustomer();
    await openProduct("X-Burger");
    expect(screen.getByRole("dialog", { name: /Personalizar X-Burger/ })).toBeInTheDocument();
    expect(screen.getByLabelText(/Bacon/)).toBeInTheDocument();
  });

  it("some quando o produto não tem nenhum adicional vinculado", async () => {
    renderCustomer();
    await openProduct("Batata rústica");
    expect(screen.getByRole("dialog", { name: /Personalizar Batata rústica/ })).toBeInTheDocument();
    expect(screen.queryByText(/Adicionais/)).toBeNull();
  });

  it("catálogo vazio esconde a seção inteira", async () => {
    renderCustomer([]);
    await openProduct("X-Burger");
    expect(screen.getByRole("dialog", { name: /Personalizar X-Burger/ })).toBeInTheDocument();
    expect(screen.queryByText(/Adicionais/)).toBeNull();
  });

  it("marcar o adicional soma no total do botão Adicionar", async () => {
    renderCustomer();
    await openProduct("X-Burger");
    // textContent cru: `toHaveTextContent` com string é match exato e o money()
    // traz NBSP — comparação direta de substring evita a armadilha dos dois.
    const addButton = () => screen.getByRole("button", { name: /Adicionar ·/ });
    expect(addButton().textContent).toContain(money(30));
    await userEvent.click(screen.getByLabelText(/Bacon/));
    expect(addButton().textContent).toContain(money(36));
  });

  it("o item entra no carrinho com o nome do adicional escolhido", async () => {
    renderCustomer();
    await openProduct("X-Burger");
    await userEvent.click(screen.getByLabelText(/Bacon/));
    await userEvent.click(screen.getByRole("button", { name: /Adicionar ·/ }));
    // O carrinho só aparece na gaveta "Ver carrinho": a linha mostra o join
    // de doneness + extras ("Ao ponto · Bacon") e o preço já com o extra.
    await userEvent.click(screen.getByRole("button", { name: /Ver carrinho/ }));
    expect(screen.getByText(/Bacon/)).toBeInTheDocument();
    expect(screen.getAllByText(/36,00/).length).toBeGreaterThan(0);
  });
});

// ------------------------------------------------- Fase 1 (item 3): chamar garçom / pedir a conta

const renderWaiterCustomer = (
  onWaiterCall: (type: WaiterCallType) => Promise<WaiterCallCreateResult> = vi.fn(
    async (): Promise<WaiterCallCreateResult> => ({ kind: "ok", already: false }),
  ),
) => {
  render(
    <Customer
      table={7}
      products={[burger, fries]}
      orders={[]}
      name="Maria"
      setName={vi.fn()}
      onOrder={vi.fn()}
      tableUid="mesa-uid-1"
      qrKey="qr-key-1"
      onWaiterCall={onWaiterCall}
    />,
  );
  return { onWaiterCall };
};

describe("Customer — chamar garçom e pedir a conta", () => {
  it("esconde os botões enquanto o banco não responde a RPC (migração 29)", async () => {
    vi.mocked(fetchTableWaiterCalls).mockResolvedValue({ kind: "unavailable" });
    renderWaiterCustomer();
    await act(async () => {});
    expect(screen.queryByRole("button", { name: /Chamar garçom/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Pedir a conta/ })).toBeNull();
  });

  it("sem prop de chamada (preview/demo) não há botão, mesmo com RPC ok", async () => {
    vi.mocked(fetchTableWaiterCalls).mockResolvedValue({ kind: "ok", calls: [] });
    render(
      <Customer
        table={7}
        products={[burger]}
        orders={[]}
        name="Maria"
        setName={vi.fn()}
        onOrder={vi.fn()}
        tableUid="mesa-uid-1"
        qrKey="qr-key-1"
      />,
    );
    await act(async () => {});
    expect(screen.queryByRole("button", { name: /Chamar garçom/ })).toBeNull();
  });

  it("os botões chamam a criação com o tipo escolhido", async () => {
    vi.mocked(fetchTableWaiterCalls).mockResolvedValue({ kind: "ok", calls: [] });
    const { onWaiterCall } = renderWaiterCustomer();
    await userEvent.click(await screen.findByRole("button", { name: /Chamar garçom/ }));
    await waitFor(() => expect(onWaiterCall).toHaveBeenCalledWith("waiter"));
    await userEvent.click(screen.getByRole("button", { name: /Pedir a conta/ }));
    await waitFor(() => expect(onWaiterCall).toHaveBeenCalledWith("bill"));
  });

  it("vira pill quando a leitura devolve chamada aberta", async () => {
    vi.mocked(fetchTableWaiterCalls).mockResolvedValue({
      kind: "ok",
      calls: [
        { type: "waiter", status: "open", createdAt: "2026-12-07T12:00:00Z", attendedAt: null },
      ],
    });
    renderWaiterCustomer();
    expect(await screen.findByText("Chamando garçom")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Chamar garçom/ })).toBeNull();
    // A chamada de conta não existe: o botão dela segue na tela.
    expect(screen.getByRole("button", { name: /Pedir a conta/ })).toBeInTheDocument();
  });

  it("mostra 'atendida' quando a chamada já saiu aberta na janela da RPC", async () => {
    vi.mocked(fetchTableWaiterCalls).mockResolvedValue({
      kind: "ok",
      calls: [
        { type: "bill", status: "attended", createdAt: "2026-12-07T12:00:00Z", attendedAt: null },
      ],
    });
    renderWaiterCustomer();
    expect(await screen.findByText("Conta atendida")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Pedir a conta/ })).toBeNull();
  });

  it("cooldown do servidor vira aviso com os segundos", async () => {
    vi.mocked(fetchTableWaiterCalls).mockResolvedValue({ kind: "ok", calls: [] });
    const onWaiterCall = vi.fn(async (): Promise<WaiterCallCreateResult> => ({
      kind: "cooldown",
      retryAfter: 45,
    }));
    renderWaiterCustomer(onWaiterCall);
    await userEvent.click(await screen.findByRole("button", { name: /Chamar garçom/ }));
    expect(await screen.findByText(/Aguarde 45 segundos/)).toBeInTheDocument();
  });

  it("sessão fechada vira o aviso de abrir a comanda", async () => {
    vi.mocked(fetchTableWaiterCalls).mockResolvedValue({ kind: "ok", calls: [] });
    const onWaiterCall = vi.fn(async (): Promise<WaiterCallCreateResult> => ({
      kind: "error",
      error: "no_session",
    }));
    renderWaiterCustomer(onWaiterCall);
    await userEvent.click(await screen.findByRole("button", { name: /Chamar garçom/ }));
    expect(await screen.findByText(/Abra a comanda da mesa para chamar/)).toBeInTheDocument();
  });
});
