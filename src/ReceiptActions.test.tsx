// ReceiptActions (spec 2026-12-24): os 3 formatos de saída. Os módulos de
// impressão/PDF/toast são mockados — o teste fija só o encadeamento
// (clique → função certa com os argumentos certos), não a impressão de fato.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("./lib/receipt", () => ({
  buildReceipt: vi.fn(() => ["LINHA FAKTA"]),
  printReceipt: vi.fn(() => null),
  receiptColumns: (paperWidth: 58 | 80) => (paperWidth === 58 ? 32 : 48),
}));
vi.mock("./lib/receiptA4", () => ({
  buildReceiptA4: vi.fn(() => ({ pdf: true })),
  downloadReceiptPdf: vi.fn(),
  shareReceiptPdf: vi.fn(async () => true),
}));
vi.mock("./lib/toast", () => ({ toast: vi.fn() }));

import { printReceipt } from "./lib/receipt";
import { buildReceiptA4, downloadReceiptPdf, shareReceiptPdf } from "./lib/receiptA4";
import { ReceiptButtons, ReceiptModal } from "./ReceiptActions";
import { toast } from "./lib/toast";
import type { ReceiptData } from "./lib/receipt";

const base: ReceiptData = {
  restaurantName: "Casa do Pátio",
  table: 3,
  closedAt: new Date(2026, 9, 17, 21, 34),
  items: [],
  subtotal: 0,
  serviceFee: 0,
  discount: 0,
  tip: 0,
  total: 0,
  paid: 0,
  payments: [],
  number: 12,
};

beforeEach(() => {
  vi.mocked(printReceipt).mockClear();
  vi.mocked(printReceipt).mockReturnValue(null);
  vi.mocked(buildReceiptA4).mockClear();
  vi.mocked(downloadReceiptPdf).mockClear();
  vi.mocked(shareReceiptPdf).mockClear();
  vi.mocked(toast).mockClear();
});

describe("ReceiptButtons", () => {
  it("Imprimir chama printReceipt com o receipt e a largura do papel", async () => {
    render(<ReceiptButtons receipt={base} paperWidth={58} />);
    await userEvent.click(screen.getByRole("button", { name: /Imprimir/ }));
    expect(printReceipt).toHaveBeenCalledWith(base, { paperWidth: 58 });
  });

  it("PDF monta o A4 e chama downloadReceiptPdf", async () => {
    render(<ReceiptButtons receipt={base} />);
    await userEvent.click(screen.getByRole("button", { name: "PDF" }));
    expect(buildReceiptA4).toHaveBeenCalledWith(base);
    expect(downloadReceiptPdf).toHaveBeenCalled();
  });

  it("Compartilhar chama shareReceiptPdf", async () => {
    render(<ReceiptButtons receipt={base} />);
    await userEvent.click(screen.getByRole("button", { name: /Compartilhar/ }));
    expect(shareReceiptPdf).toHaveBeenCalled();
  });

  it("erro do printReceipt vira toast de erro", async () => {
    vi.mocked(printReceipt).mockReturnValue("janela bloqueada");
    render(<ReceiptButtons receipt={base} />);
    await userEvent.click(screen.getByRole("button", { name: /Imprimir/ }));
    expect(toast).toHaveBeenCalledWith("janela bloqueada", "error");
  });
});

describe("ReceiptModal", () => {
  it("mostra o diálogo com os botões e fecha no botão Fechar", async () => {
    const onClose = vi.fn();
    render(<ReceiptModal receipt={base} onClose={onClose} />);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Imprimir/ })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(onClose).toHaveBeenCalled();
  });
});
