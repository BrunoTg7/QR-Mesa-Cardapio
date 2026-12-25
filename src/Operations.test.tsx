// KDS (Kitchen): beep de novo pedido só com o som armado no botão, nunca no
// primeiro carregamento (o que já estava na tela não vira backlog sonoro).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { defaultQrStyle, type Order, type OrderItem } from "./data";
import { DEFAULT_ISSUER } from "./lib/issuer";

const { armAlert, beepTwoTone, createAlertContext, readSoundPrefs, writeSoundPrefs } = vi.hoisted(
  () => ({
    armAlert: vi.fn(async () => true),
    beepTwoTone: vi.fn(),
    createAlertContext: vi.fn(() => ({})),
    readSoundPrefs: vi.fn(() => ({ on: true, volume: "alto" as const })),
    writeSoundPrefs: vi.fn(),
  }),
);

// Som (P4): o hook useAreaSound roda de verdade nos testes (não é mockado) e
// consome estas primitivas mockadas — preferência "ligado no alto" por padrão.
vi.mock("./lib/sound", () => ({
  armAlert,
  beepTwoTone,
  createAlertContext,
  readSoundPrefs,
  writeSoundPrefs,
  VOLUME_GAINS: { baixo: 0.35, medio: 0.55, alto: 0.8 },
}));

vi.mock("./lib/printer", () => ({
  connectSerial: vi.fn(async () => null),
  connectUsb: vi.fn(async () => null),
  disconnect: vi.fn(async () => null),
  getPrinterState: vi.fn(() => ({ status: "disconnected" })),
  isPrinterSupported: vi.fn(() => false),
  print: vi.fn(async () => null),
  restorePrinter: vi.fn(async () => undefined),
  subscribePrinter: vi.fn(() => () => undefined),
  ticketEscpos: vi.fn(() => ""),
}));

vi.mock("./lib/print", () => ({ printTicket: vi.fn(() => null) }));

vi.mock("./lib/menuPdf", () => ({
  buildMenuLines: vi.fn(() => []),
  downloadMenuPdf: vi.fn(),
  generateMenuPdf: vi.fn(),
}));

// A capa/fundo/QR não pintam em jsdom (sem canvas) — devolvem null e
// exercitam os fallbacks do generateMenuPdf (também mockado aqui).
vi.mock("./lib/menuPdfCover", () => ({
  renderMenuCover: vi.fn(async () => null),
  renderFramePage: vi.fn(async () => null),
  renderMenuQr: vi.fn(async () => null),
}));

import { Kitchen, Manager } from "./Operations";

const order = (id: string, status: Order["status"] = "received"): Order => ({
  id,
  table: 4,
  name: "Maria",
  items: [
    {
      id: `${id}-item`,
      productId: "p1",
      name: "X-Burger",
      price: 32.9,
      quantity: 1,
      extras: [],
      note: "",
    },
  ],
  status,
  createdAt: Date.now(),
});

beforeEach(() => {
  armAlert.mockClear();
  beepTwoTone.mockClear();
  createAlertContext.mockClear();
  readSoundPrefs.mockClear();
  writeSoundPrefs.mockClear();
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("Kitchen - alerta sonoro", () => {
  it("não apita no primeiro carregamento nem com pedido só mudando de coluna", async () => {
    const { rerender } = render(<Kitchen orders={[order("a")]} onUpdate={vi.fn()} />);
    await act(async () => {});
    expect(beepTwoTone).not.toHaveBeenCalled();

    // Mesmo pedido mudando received → preparing não é pedido novo.
    rerender(<Kitchen orders={[order("a", "preparing")]} onUpdate={vi.fn()} />);
    await act(async () => {});
    expect(beepTwoTone).not.toHaveBeenCalled();
  });

  it("apita quando entra pedido recebido novo — som ligado por padrão", async () => {
    const { rerender } = render(<Kitchen orders={[order("a")]} onUpdate={vi.fn()} />);
    await act(async () => {});

    rerender(<Kitchen orders={[order("a"), order("b")]} onUpdate={vi.fn()} />);
    await act(async () => {});
    expect(beepTwoTone).toHaveBeenCalledTimes(1);
  });

  it("mutar silencia o aviso e persiste a escolha por área", async () => {
    const { rerender } = render(<Kitchen orders={[order("a")]} onUpdate={vi.fn()} />);
    await act(async () => {});

    await userEvent.click(screen.getByRole("button", { name: /som ligado/i }));
    await act(async () => {});
    expect(writeSoundPrefs).toHaveBeenCalledWith("kitchen", expect.objectContaining({ on: false }));
    expect(screen.getByRole("button", { name: /ativar som/i })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    rerender(<Kitchen orders={[order("a"), order("b")]} onUpdate={vi.fn()} />);
    await act(async () => {});
    expect(beepTwoTone).not.toHaveBeenCalled();

    // Religar volta a bipar (e a nova preferência é persistida de novo).
    await userEvent.click(screen.getByRole("button", { name: /ativar som/i }));
    await act(async () => {});
    expect(writeSoundPrefs).toHaveBeenLastCalledWith(
      "kitchen",
      expect.objectContaining({ on: true }),
    );

    rerender(<Kitchen orders={[order("a"), order("b"), order("c")]} onUpdate={vi.fn()} />);
    await act(async () => {});
    expect(beepTwoTone).toHaveBeenCalledTimes(1);
  });
});

describe("Kitchen - cancelar pedido", () => {
  it("oferece o cancelamento no pedido aberto e chama onUpdate com 'cancelled'", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const onUpdate = vi.fn(async () => {});
    render(<Kitchen orders={[order("a")]} onUpdate={onUpdate} />);
    await act(async () => {});
    await userEvent.click(screen.getByRole("button", { name: /cancelar pedido/i }));
    expect(onUpdate).toHaveBeenCalledWith("a", "cancelled");
    confirmSpy.mockRestore();
  });

  it("confirmação recusada não cancela nada", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    const onUpdate = vi.fn(async () => {});
    render(<Kitchen orders={[order("a")]} onUpdate={onUpdate} />);
    await act(async () => {});
    await userEvent.click(screen.getByRole("button", { name: /cancelar pedido/i }));
    expect(onUpdate).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });
});

// P2 (migração 40): a cozinha só vê item de rota cozinha — bebida/balcão é
// da aba "Balcão" do Caixa. Item sem rota (banco antigo) conta como cozinha.
describe("Kitchen - rota dos itens (P2)", () => {
  const withItems = (items: OrderItem[]): Order => ({ ...order("a"), items });

  it("pedido só de balcão não aparece na cozinha", async () => {
    const solo = withItems([
      {
        id: "i1",
        productId: "p2",
        name: "Coca-Cola",
        price: 7.9,
        quantity: 1,
        extras: [],
        note: "",
        route: "balcao",
      },
    ]);
    render(<Kitchen orders={[solo]} onUpdate={vi.fn()} />);
    await act(async () => {});
    expect(screen.queryByText(/Coca-Cola/)).toBeNull();
  });

  it("card do pedido misto mostra só os itens de cozinha", async () => {
    const mixed = withItems([
      {
        id: "i1",
        productId: "p1",
        name: "X-Burger",
        price: 32.9,
        quantity: 1,
        extras: [],
        note: "",
      },
      {
        id: "i2",
        productId: "p2",
        name: "Coca-Cola",
        price: 7.9,
        quantity: 1,
        extras: [],
        note: "",
        route: "balcao",
      },
    ]);
    render(<Kitchen orders={[mixed]} onUpdate={vi.fn()} />);
    await act(async () => {});
    expect(screen.getByText(/X-Burger/)).toBeInTheDocument();
    expect(screen.queryByText(/Coca-Cola/)).toBeNull();
  });
});

describe("Manager - PDF do Cardápio", () => {
  it("exporta o PDF usando a moldura salva no estilo do QR", async () => {
    render(
      <Manager
        products={[]}
        categories={[]}
        tables={[]}
        suggestions={{}}
        menuExtras={[]}
        onProducts={vi.fn()}
        onCategories={vi.fn()}
        restaurantId="r1"
        selfId="u1"
        restaurantName="Santa Terezinha"
        slug="santa-terezinha"
        accent="#1e4433"
        qrStyle={{ ...defaultQrStyle, frame: "dourado", fg: "#123456" }}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: /PDF do Cardápio/ }));
    // Flush do handler assíncrono (cover + framePage + menuQr em paralelo →
    // generateMenuPdf → download).
    await act(async () => {});
    const { generateMenuPdf, downloadMenuPdf } = await import("./lib/menuPdf");
    const { renderMenuCover, renderFramePage, renderMenuQr } = await import("./lib/menuPdfCover");
    expect(renderMenuCover).toHaveBeenCalledWith(
      expect.objectContaining({ restaurantName: "Santa Terezinha" }),
    );
    // Follow-up 2026-12-24: fundo da moldura nas internas + QR do cardápio
    // na capa, montado a partir do slug público.
    expect(renderFramePage).toHaveBeenCalledWith(
      expect.objectContaining({ style: expect.objectContaining({ frame: "dourado" }) }),
    );
    expect(renderMenuQr).toHaveBeenCalledWith(expect.stringContaining("santa-terezinha"));
    expect(generateMenuPdf).toHaveBeenCalledWith(
      expect.anything(),
      "Santa Terezinha",
      "#1e4433",
      expect.objectContaining({ frame: "dourado", fg: "#123456" }),
    );
    expect(downloadMenuPdf).toHaveBeenCalled();
  });

  it("pula o fundo da moldura e o QR quando o frame é 'nenhuma'", async () => {
    render(
      <Manager
        products={[]}
        categories={[]}
        tables={[]}
        suggestions={{}}
        menuExtras={[]}
        onProducts={vi.fn()}
        onCategories={vi.fn()}
        restaurantId="r1"
        selfId="u1"
        restaurantName="Santa Terezinha"
        slug="santa-terezinha"
        accent="#1e4433"
        qrStyle={defaultQrStyle}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: /PDF do Cardápio/ }));
    await act(async () => {});
    const { renderFramePage, renderMenuQr } = await import("./lib/menuPdfCover");
    expect(renderFramePage).not.toHaveBeenCalled();
    // Sem moldura não há fundo pintado, mas o QR da capa continua.
    expect(renderMenuQr).toHaveBeenCalled();
  });
});

describe("Manager - dados do emitente (recibo)", () => {
  it("card na aba Pagamentos salva via onIssuer", async () => {
    const onIssuer = vi.fn(async () => null);
    render(
      <Manager
        products={[]}
        categories={[]}
        tables={[]}
        suggestions={{}}
        menuExtras={[]}
        onProducts={vi.fn()}
        onCategories={vi.fn()}
        restaurantId="r1"
        selfId="u1"
        restaurantName="Santa Terezinha"
        canManagePayments
        issuer={{ ...DEFAULT_ISSUER, razaoSocial: "X LTDA" }}
        onIssuer={onIssuer}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: /Pagamentos/ }));
    const razao = await screen.findByLabelText("Razão social");
    expect((razao as HTMLInputElement).value).toBe("X LTDA");
    await userEvent.clear(razao);
    await userEvent.type(razao, "Y LTDA");
    await userEvent.click(screen.getByRole("button", { name: /Salvar emitente/ }));
    expect(onIssuer).toHaveBeenCalledWith(expect.objectContaining({ razaoSocial: "Y LTDA" }));
  });
});
