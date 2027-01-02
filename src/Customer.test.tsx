// Fase 1 (item 1): adicionais do cliente QR. A seção "Adicionais" do modal
// de produto lista só o que está VINCULADO ao produto aberto
// (product_extra_links, migração 27) e some quando a lista vem vazia -
// catálogo vazio ou produto sem nenhum adicional.
//
// Fase 1 (item 3): os botões de chamar garçom/pedir a conta dependem da
// leitura da RPC da migração 29 (mockada aqui) e o Customer monta o canal
// de pagamentos quando recebe tableUid (stubado para não abrir WebSocket
// real no meio do teste).
import { describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { money, type CatalogExtra, type Order, type Product } from "./data";
import { DEFAULT_THEME } from "./lib/theme";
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
  await userEvent.click(screen.getByRole("button", { name: new RegExp(`Ver opções de ${name}`, "i") }));
  const openSheet = await screen.findByRole("button", {
    name: new RegExp(`Abrir adicionais e observações de ${name}`, "i"),
  });
  await userEvent.click(openSheet);
};

describe("Customer - adicionais por produto", () => {
  it("o modal lista o adicional vinculado ao produto aberto", async () => {
    renderCustomer();
    await openProduct("X-Burger");
    expect(screen.getByRole("dialog", { name: /Feed de pratos/ })).toBeInTheDocument();
    expect(screen.getByLabelText(/Bacon/)).toBeInTheDocument();
  });

  it("some quando o produto não tem nenhum adicional vinculado", async () => {
    renderCustomer();
    await openProduct("Batata rústica");
    expect(screen.getByRole("dialog", { name: /Feed de pratos/ })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /Adicionais/ })).toBeNull();
  });

  it("catálogo vazio esconde a seção inteira", async () => {
    renderCustomer([]);
    await openProduct("X-Burger");
    expect(screen.getByRole("dialog", { name: /Feed de pratos/ })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /Adicionais/ })).toBeNull();
  });

  it("marcar o adicional soma no total do botão Adicionar", async () => {
    renderCustomer();
    await openProduct("X-Burger");
    // textContent cru: `toHaveTextContent` com string é match exato e o money()
    // traz NBSP - comparação direta de substring evita a armadilha dos dois.
    const addButton = () => screen.getByRole("button", { name: /Adicionar · R\$/ });
    expect(addButton().textContent).toContain(money(30));
    await userEvent.click(screen.getByLabelText(/Bacon/));
    expect(addButton().textContent).toContain(money(36));
  });

  it("o item entra no carrinho com o nome do adicional escolhido", async () => {
    renderCustomer();
    await openProduct("X-Burger");
    await userEvent.click(screen.getByLabelText(/Bacon/));
    await userEvent.click(screen.getByRole("button", { name: /Adicionar · R\$/ }));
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

describe("Customer - chamar garçom e pedir a conta", () => {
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

// Imagem de entrada (mesa) - spec 2026-12-24: a imagem do estúdio tem que
// aparecer na página da mesa. Na identificação ela troca a foto do primeiro
// prato (faixa no celular + painel à direita no desktop); no herói do cardápio
// aparece também no celular (hoje o círculo só pintava a partir de sm).
describe("Customer - imagem de entrada (mesa)", () => {
  const ENTRANCE = "https://cdn/entrada.jpg";
  const FIRST_DISH = "https://cdn/prato.jpg";

  const renderWith = (over: { name?: string; dishImage?: string; entrance?: string | null }) => {
    const products: Product[] = [{ ...burger, image: over.dishImage ?? "" }];
    const style = { ...DEFAULT_THEME, entranceImage: over.entrance ?? null };
    return render(
      <Customer
        table={7}
        products={products}
        orders={[]}
        name={over.name ?? ""}
        setName={vi.fn()}
        onOrder={vi.fn()}
        extras={[]}
        style={style}
      />,
    );
  };

  const countImg = (container: HTMLElement, src: string) =>
    container.querySelectorAll(`img[src="${src}"]`).length;

  it("a identificação usa a imagem de entrada (faixa + painel), não a 1ª foto do prato", () => {
    const { container } = renderWith({ entrance: ENTRANCE, dishImage: FIRST_DISH });
    expect(countImg(container, ENTRANCE)).toBeGreaterThanOrEqual(2);
    expect(countImg(container, FIRST_DISH)).toBe(0);
  });

  it("sem imagem de entrada cadastrada cai na primeira foto do cardápio", () => {
    const { container } = renderWith({ entrance: null, dishImage: FIRST_DISH });
    expect(countImg(container, FIRST_DISH)).toBeGreaterThanOrEqual(2);
  });

  it("o herói do cardápio mostra a imagem de entrada também no celular", () => {
    const { container } = renderWith({ name: "Maria", entrance: ENTRANCE });
    expect(screen.getByAltText("Prato principal")).toHaveAttribute("src", ENTRANCE);
    expect(countImg(container, ENTRANCE)).toBeGreaterThanOrEqual(2);
  });
});

// Gramática (revisão do roteiro de marketing, 2026-12-24): "Bem-vindo à
// Restaurante X" não fecha para nomes masculinos ("ao Restaurante"), e os
// contadores escreviam "1 pessoas"/"1 itens".
describe("Customer - concordância e boas-vindas", () => {
  const orderMaria = {
    id: "o1",
    table: 7,
    name: "Maria",
    items: [
      { id: "i1", productId: "p1", name: "X-Burger", price: 30, quantity: 1, extras: [], note: "" },
    ],
    status: "received" as const,
    createdAt: Date.now(),
  };

  it("a identificação escreve 'Bem-vindo ao cardápio de …' (vale para qualquer nome)", () => {
    render(
      <Customer
        table={7}
        products={[burger]}
        orders={[]}
        name=""
        setName={vi.fn()}
        onOrder={vi.fn()}
        extras={[]}
      />,
    );
    expect(screen.getByText(/bem-vindo ao cardápio de/i)).toBeInTheDocument();
  });

  it("a comanda com 1 pessoa escreve '1 pessoa'", async () => {
    render(
      <Customer
        table={7}
        products={[burger]}
        orders={[orderMaria]}
        name="Maria"
        setName={vi.fn()}
        onOrder={vi.fn()}
        extras={[]}
      />,
    );
    // Nome exato: existe também o "Ver comanda completa" (rodapé do carrinho).
    await userEvent.click(screen.getByRole("button", { name: "Ver comanda" }));
    expect(screen.getByText("1 pessoa")).toBeInTheDocument();
    expect(screen.queryByText("1 pessoas")).toBeNull();
  });

  it("o carrinho com 1 item escreve '1 item'", async () => {
    render(
      <Customer
        table={7}
        products={[burger]}
        orders={[]}
        name="Maria"
        setName={vi.fn()}
        onOrder={vi.fn()}
        extras={[]}
      />,
    );
    await openProduct("X-Burger");
    // "Adicionar" fecha o modal; o subtotal singular aparece no rodapé do
    // carrinho (era "1 itens" antes da correção).
    await userEvent.click(screen.getByRole("button", { name: /Adicionar · R\$/ }));
    await userEvent.click(screen.getByRole("button", { name: /Ver carrinho/i }));
    expect(screen.getByText(/Subtotal · 1 item/)).toBeInTheDocument();
    expect(screen.queryByText(/1 itens/)).toBeNull();
  });
});

// P1 (migração 39): o cliente cancela o PRÓPRIO pedido na comanda -
// Aguardando/Preparando e dentro dos 60s (o servidor revalida a janela).
describe("Customer - cancelar o próprio pedido", () => {
  const orderMaria = (over: Partial<Order> = {}): Order => ({
    id: "o1",
    table: 7,
    name: "Maria",
    items: [
      { id: "i1", productId: "p1", name: "X-Burger", price: 30, quantity: 1, extras: [], note: "" },
    ],
    status: "received",
    createdAt: Date.now(),
    ...over,
  });

  const renderComanda = async (
    orders: Order[],
    onCancelOrder?: (orderId: string) => Promise<{ ok: boolean; error?: string }>,
  ) => {
    render(
      <Customer
        table={7}
        products={[burger]}
        orders={orders}
        name="Maria"
        setName={vi.fn()}
        onOrder={vi.fn()}
        extras={[]}
        onCancelOrder={onCancelOrder}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Ver comanda" }));
  };

  it("oferece o cancelamento no pedido próprio dentro dos 60s", async () => {
    const onCancelOrder = vi.fn(async () => ({ ok: true }));
    await renderComanda([orderMaria()], onCancelOrder);
    const cancel = screen.getByRole("button", { name: /cancelar pedido/i });
    expect(cancel).toBeInTheDocument();
    await userEvent.click(cancel);
    expect(screen.getByRole("alertdialog", { name: /cancelar pedido/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /sim, cancelar/i }));
    expect(onCancelOrder).toHaveBeenCalledWith("o1");
  });

  it("pedido de outra pessoa da mesa não oferece cancelamento", async () => {
    await renderComanda(
      [orderMaria({ name: "João" })],
      vi.fn(async () => ({ ok: true })),
    );
    expect(screen.queryByRole("button", { name: /cancelar pedido/i })).toBeNull();
  });

  it("janela de 60s expirada esconde o botão", async () => {
    await renderComanda(
      [orderMaria({ createdAt: Date.now() - 61_000 })],
      vi.fn(async () => ({ ok: true })),
    );
    expect(screen.queryByRole("button", { name: /cancelar pedido/i })).toBeNull();
  });

  it("pedido já pronto não oferece cancelamento ao cliente", async () => {
    await renderComanda(
      [orderMaria({ status: "ready" })],
      vi.fn(async () => ({ ok: true })),
    );
    expect(screen.queryByRole("button", { name: /cancelar pedido/i })).toBeNull();
  });

  it("sem a prop (demo/preview) não há botão", async () => {
    await renderComanda([orderMaria()]);
    expect(screen.queryByRole("button", { name: /cancelar pedido/i })).toBeNull();
  });
});

describe("Customer - preview do painel (embedded)", () => {
  it("não repinta o fundo do tema para não emendar com a casca da página", () => {
    const base = {
      table: 7,
      products: [burger],
      orders: [],
      name: "Maria",
      setName: vi.fn(),
      onOrder: vi.fn(),
    };
    const normal = render(<Customer {...base} />);
    const normalRoot = normal.container.firstElementChild as HTMLElement;
    expect(normalRoot.style.backgroundColor).toBe("");
    normal.unmount();

    const embedded = render(<Customer {...base} embedded />);
    const embeddedRoot = embedded.container.firstElementChild as HTMLElement;
    expect(embeddedRoot.style.backgroundColor).toBe("transparent");
    expect(embeddedRoot.style.backgroundImage).toBe("none");
    expect(embeddedRoot.style.getPropertyValue("--menu-bg")).not.toBe("");
  });
});
