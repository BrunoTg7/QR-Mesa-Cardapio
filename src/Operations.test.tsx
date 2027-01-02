// KDS (Kitchen): beep de novo pedido só com o som armado no botão, nunca no
// primeiro carregamento (o que já estava na tela não vira backlog sonoro).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  DEFAULT_PRINT_SETTINGS,
  defaultQrStyle,
  type Order,
  type OrderItem,
} from "./data";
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
// consome estas primitivas mockadas - preferência "ligado no alto" por padrão.
vi.mock("./lib/sound", () => ({
  armAlert,
  beepTwoTone,
  createAlertContext,
  readSoundPrefs,
  writeSoundPrefs,
  SOUND_PREFS_EVENT: "qrmesa:sound-prefs",
  VOLUME_GAINS: { baixo: 0.08, medio: 0.32, alto: 0.9 },
}));

vi.mock("./lib/printer", () => ({
  connectSerial: vi.fn(async () => null),
  connectUsb: vi.fn(async () => null),
  disconnect: vi.fn(async () => null),
  getPrinterState: vi.fn(() => ({ status: "disconnected" })),
  isBridgeConfigured: vi.fn((settings: { bridgeUrl?: string } | null | undefined) =>
    Boolean(settings?.bridgeUrl?.trim()),
  ),
  isPrinterSupported: vi.fn(() => false),
  normalizeBridgeUrl: vi.fn((value: string) => {
    const raw = value.trim();
    if (!raw) return "";
    const withProtocol = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`;
    try {
      const url = new URL(withProtocol);
      if (!url.pathname || url.pathname === "/") url.pathname = "/print";
      return url.toString();
    } catch {
      return raw;
    }
  }),
  print: vi.fn(async () => null),
  printViaBridge: vi.fn(async () => null),
  restorePrinter: vi.fn(async () => undefined),
  subscribePrinter: vi.fn(() => () => undefined),
  testBridge: vi.fn(async () => ({ ok: true, message: "Ponte online." })),
  ticketEscpos: vi.fn(() => new Uint8Array([1, 2, 3])),
}));

vi.mock("./lib/print", () => ({ printTicket: vi.fn(() => null) }));

vi.mock("./lib/menuPdf", () => ({
  buildMenuLines: vi.fn(() => []),
  downloadMenuPdf: vi.fn(),
  generateMenuPdf: vi.fn(),
}));

// A capa/fundo/QR não pintam em jsdom (sem canvas) - devolvem null e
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

  it("apita quando entra pedido recebido novo - som ligado por padrão", async () => {
    const { rerender } = render(<Kitchen orders={[order("a")]} onUpdate={vi.fn()} />);
    await act(async () => {});

    rerender(<Kitchen orders={[order("a"), order("b")]} onUpdate={vi.fn()} />);
    await act(async () => {});
    expect(beepTwoTone).toHaveBeenCalledTimes(1);
  });

  it("abre o modal de som, muta e persiste a escolha por área", async () => {
    const { rerender } = render(<Kitchen orders={[order("a")]} onUpdate={vi.fn()} />);
    await act(async () => {});

    await userEvent.click(screen.getByRole("button", { name: /som ligado/i }));
    const dialog = screen.getByRole("dialog", { name: /alerta sonoro da cozinha/i });
    await userEvent.click(within(dialog).getByRole("button", { name: /som ligado/i }));
    await act(async () => {});
    expect(writeSoundPrefs).toHaveBeenCalledWith("kitchen", expect.objectContaining({ on: false }));
    expect(within(dialog).getByRole("button", { name: /ativar som/i })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    rerender(<Kitchen orders={[order("a"), order("b")]} onUpdate={vi.fn()} />);
    await act(async () => {});
    expect(beepTwoTone).not.toHaveBeenCalled();

    // Religar volta a bipar (e a nova preferência é persistida de novo).
    await userEvent.click(within(dialog).getByRole("button", { name: /ativar som/i }));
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

describe("Kitchen - impressora de rede (ponte TCP 9100)", () => {
  it("salva URL da ponte, IP e porta da impressão do restaurante", async () => {
    const onPrintSettings = vi.fn(async () => null);
    render(
      <Kitchen
        orders={[]}
        onUpdate={vi.fn()}
        printSettings={{ ...DEFAULT_PRINT_SETTINGS }}
        onPrintSettings={onPrintSettings}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: /^Impressora$/i }));
    await userEvent.type(
      screen.getByLabelText(/URL da ponte/i),
      "http://127.0.0.1:9123/print",
    );
    await userEvent.type(screen.getByLabelText(/IP da impressora/i), "192.168.0.50");
    const port = screen.getByLabelText(/Porta TCP/i);
    await userEvent.clear(port);
    await userEvent.type(port, "9100");
    await userEvent.click(screen.getByRole("button", { name: /Salvar impressora de rede/i }));
    await act(async () => {});
    expect(onPrintSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        bridgeUrl: "http://127.0.0.1:9123/print",
        printerHost: "192.168.0.50",
        printerPort: 9100,
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent(/Impressora de rede salva/i);
  });

  it("oferece a ponte para download e comandos usando a URL pública do site", async () => {
    render(
      <Kitchen
        orders={[]}
        onUpdate={vi.fn()}
        printSettings={{ ...DEFAULT_PRINT_SETTINGS }}
        onPrintSettings={vi.fn(async () => null)}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: /^Impressora$/i }));
    const download = screen.getByRole("link", { name: /Baixar print-bridge\.mjs/i });
    expect(download).toHaveAttribute("href", "/print-bridge.mjs");
    expect(download).toHaveAttribute("download", "print-bridge.mjs");

    await userEvent.type(screen.getByLabelText(/IP da impressora/i), "192.168.0.77");
    const port = screen.getByLabelText(/Porta TCP/i);
    await userEvent.clear(port);
    await userEvent.type(port, "9101");
    await userEvent.click(screen.getByText(/Como rodar a ponte no restaurante/i));

    const expectedUrl = `${window.location.origin}/print-bridge.mjs`;
    const windows = screen.getByText(/Invoke-WebRequest -UseBasicParsing/i);
    expect(windows).toHaveTextContent(expectedUrl);
    expect(windows).toHaveTextContent('PRINTER_HOST="192.168.0.77"');
    expect(windows).toHaveTextContent('PRINTER_PORT="9101"');
    expect(windows).toHaveTextContent("node print-bridge.mjs");
    const unix = screen.getByText(/curl -fsSL/i);
    expect(unix).toHaveTextContent(expectedUrl);
    expect(unix).toHaveTextContent('PRINTER_HOST="192.168.0.77"');
    expect(unix).toHaveTextContent('PRINTER_PORT="9101"');
    expect(screen.getByText(/sem instalar o sistema/i)).toBeInTheDocument();
  });

  it("testa a conexão da ponte com a URL informada", async () => {
    render(
      <Kitchen
        orders={[]}
        onUpdate={vi.fn()}
        printSettings={{ ...DEFAULT_PRINT_SETTINGS }}
        onPrintSettings={vi.fn(async () => null)}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: /^Impressora$/i }));
    await userEvent.type(
      screen.getByLabelText(/URL da ponte/i),
      "http://127.0.0.1:9123/print",
    );
    await userEvent.click(screen.getByRole("button", { name: /Testar conexão/i }));
    await act(async () => {});
    const { testBridge } = await import("./lib/printer");
    expect(testBridge).toHaveBeenCalledWith({
      bridgeUrl: "http://127.0.0.1:9123/print",
      token: "",
    });
    expect(await screen.findByText(/Ponte online/i)).toBeInTheDocument();
  });

  it("imprime a comanda pela ponte quando ela está configurada", async () => {
    render(
      <Kitchen
        orders={[order("a")]}
        onUpdate={vi.fn()}
        printSettings={{
          ...DEFAULT_PRINT_SETTINGS,
          bridgeUrl: "http://127.0.0.1:9123/print",
          printerHost: "192.168.0.50",
          printerPort: 9100,
        }}
      />,
    );
    await act(async () => {});
    await userEvent.click(screen.getByRole("button", { name: /^Imprimir$/i }));
    await act(async () => {});
    const { printViaBridge } = await import("./lib/printer");
    expect(printViaBridge).toHaveBeenCalledWith(
      expect.objectContaining({
        bridgeUrl: "http://127.0.0.1:9123/print",
        host: "192.168.0.50",
        port: 9100,
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent(/ponte de rede/i);
  });

  it("imprime automaticamente pela ponte quando o pedido novo chega", async () => {
    const settings = {
      ...DEFAULT_PRINT_SETTINGS,
      autoPrint: true,
      bridgeUrl: "http://127.0.0.1:9123/print",
      printerHost: "192.168.0.50",
    };
    const { rerender } = render(
      <Kitchen orders={[order("a")]} onUpdate={vi.fn()} printSettings={settings} />,
    );
    await act(async () => {});
    rerender(<Kitchen orders={[order("a"), order("b")]} onUpdate={vi.fn()} printSettings={settings} />);
    await act(async () => {});
    const { printViaBridge } = await import("./lib/printer");
    expect(printViaBridge).toHaveBeenCalledTimes(1);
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

// P2 (migração 40): a cozinha só vê item de rota cozinha - bebida/balcão é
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
