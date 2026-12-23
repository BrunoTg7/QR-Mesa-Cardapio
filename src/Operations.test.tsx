// KDS (Kitchen): beep de novo pedido só com o som armado no botão, nunca no
// primeiro carregamento (o que já estava na tela não vira backlog sonoro).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { defaultQrStyle, type Order } from "./data";

const { armAlert, beepTwoTone, createAlertContext } = vi.hoisted(() => ({
  armAlert: vi.fn(async () => true),
  beepTwoTone: vi.fn(),
  createAlertContext: vi.fn(() => ({})),
}));

vi.mock("./lib/sound", () => ({ armAlert, beepTwoTone, createAlertContext }));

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

// A capa não pinta em jsdom (sem canvas) — devolve null e exercita o fallback
// vetorial do generateMenuPdf (também mockado aqui).
vi.mock("./lib/menuPdfCover", () => ({ renderMenuCover: vi.fn(async () => null) }));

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
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("Kitchen - alerta sonoro", () => {
  it("não apita no primeiro carregamento nem sem o som armado", async () => {
    const { rerender } = render(<Kitchen orders={[order("a")]} onUpdate={vi.fn()} />);
    await act(async () => {});
    expect(beepTwoTone).not.toHaveBeenCalled();

    rerender(<Kitchen orders={[order("a"), order("b")]} onUpdate={vi.fn()} />);
    await act(async () => {});
    expect(beepTwoTone).not.toHaveBeenCalled();
  });

  it("apita quando entra pedido recebido novo depois de ativar o som", async () => {
    const { rerender } = render(<Kitchen orders={[order("a")]} onUpdate={vi.fn()} />);
    await act(async () => {});

    await userEvent.click(screen.getByRole("button", { name: /Ativar som/ }));
    await act(async () => {});
    expect(armAlert).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /Som ligado/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    rerender(<Kitchen orders={[order("a"), order("b")]} onUpdate={vi.fn()} />);
    await act(async () => {});
    expect(beepTwoTone).toHaveBeenCalledTimes(1);
    expect(beepTwoTone).toHaveBeenCalledWith(createAlertContext.mock.results[0].value);
  });

  it("silencia ao clicar de novo e não apita com pedido só mudando de coluna", async () => {
    const { rerender } = render(<Kitchen orders={[order("a")]} onUpdate={vi.fn()} />);
    await act(async () => {});
    await userEvent.click(screen.getByRole("button", { name: /Ativar som/ }));
    await act(async () => {});

    // Mesmo pedido mudando received → preparing não é pedido novo.
    rerender(<Kitchen orders={[order("a", "preparing")]} onUpdate={vi.fn()} />);
    await act(async () => {});
    expect(beepTwoTone).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: /Som ligado/ }));
    await act(async () => {});
    expect(screen.getByRole("button", { name: /Ativar som/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    rerender(<Kitchen orders={[order("a", "preparing"), order("b")]} onUpdate={vi.fn()} />);
    await act(async () => {});
    expect(beepTwoTone).not.toHaveBeenCalled();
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
        accent="#1e4433"
        qrStyle={{ ...defaultQrStyle, frame: "dourado", fg: "#123456" }}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: /PDF do Cardápio/ }));
    // Flush do handler assíncrono (renderMenuCover → generateMenuPdf → download).
    await act(async () => {});
    const { generateMenuPdf, downloadMenuPdf } = await import("./lib/menuPdf");
    const { renderMenuCover } = await import("./lib/menuPdfCover");
    expect(renderMenuCover).toHaveBeenCalledWith(
      expect.objectContaining({ restaurantName: "Santa Terezinha" }),
    );
    expect(generateMenuPdf).toHaveBeenCalledWith(
      expect.anything(),
      "Santa Terezinha",
      "#1e4433",
      expect.objectContaining({ frame: "dourado", fg: "#123456" }),
    );
    expect(downloadMenuPdf).toHaveBeenCalled();
  });
});
