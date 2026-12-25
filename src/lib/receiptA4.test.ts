// receiptA4.ts — PDF A4 + download + Web Share (spec 2026-12-24). jsPDF roda
// headless em jsdom (mesmo molde de menuPdf.test); object URLs e o click do
// anchor não existem de fato no jsdom → stubs locais.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ISSUER, type Issuer } from "./issuer";
import { buildReceiptA4, downloadReceiptPdf, shareReceiptPdf } from "./receiptA4";
import type { ReceiptData } from "./receipt";

const EMITENTE: Issuer = {
  ...DEFAULT_ISSUER,
  razaoSocial: "Casa do Pátio LTDA",
  documento: "11.222.333/0001-81",
  rua: "Rua das Flores",
  numero: "10",
  bairro: "Centro",
  cidade: "São Paulo",
  uf: "SP",
  cep: "01310100",
};

const base: ReceiptData = {
  restaurantName: "Casa do Pátio",
  table: 3,
  closedAt: new Date(2026, 9, 17, 21, 34),
  items: [{ name: "Burger da Casa", quantity: 2, unitPrice: 38.9 }],
  subtotal: 87.3,
  serviceFee: 8.73,
  discount: 5,
  tip: 2,
  total: 93.03,
  paid: 93.03,
  payments: [
    { method: "cash", amount: 50 },
    { method: "pix", amount: 43.03 },
  ],
};

let createObjectURL: ReturnType<typeof vi.fn>;
let revokeObjectURL: ReturnType<typeof vi.fn>;
let clickSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  createObjectURL = vi.fn(() => "blob:mock");
  revokeObjectURL = vi.fn();
  (URL as unknown as Record<string, unknown>).createObjectURL = createObjectURL;
  (URL as unknown as Record<string, unknown>).revokeObjectURL = revokeObjectURL;
  clickSpy = vi.spyOn(HTMLElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("buildReceiptA4", () => {
  it("gera o PDF sem lançar (jsPDF headless)", () => {
    const pdf = buildReceiptA4(base);
    expect(pdf.output("arraybuffer").byteLength).toBeGreaterThan(0);
  });

  it("gera com emitente, número e saldo pendente", () => {
    expect(() =>
      buildReceiptA4({ ...base, issuer: EMITENTE, number: 12, remaining: 30 }),
    ).not.toThrow();
  });

  it("degrada sem emitente configurado e sem nome da loja", () => {
    expect(() => buildReceiptA4({ ...base, restaurantName: "" })).not.toThrow();
  });
});

describe("downloadReceiptPdf", () => {
  it("cria o object URL, clica no anchor e revoga (sem lançar)", () => {
    const pdf = buildReceiptA4(base);
    expect(() => downloadReceiptPdf(pdf, "recibo.pdf")).not.toThrow();
    expect(createObjectURL).toHaveBeenCalled();
    expect(clickSpy).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalled();
  });
});

describe("shareReceiptPdf", () => {
  it("sem Web Share (jsdom) cai no download e resolve false", async () => {
    // jsdom não tem navigator.share — o próprio ambiente já exercita o fallback.
    const pdf = buildReceiptA4(base);
    await expect(shareReceiptPdf(pdf, "recibo.pdf")).resolves.toBe(false);
    expect(createObjectURL).toHaveBeenCalled();
    expect(clickSpy).toHaveBeenCalled();
  });

  it("com Web Share disponível compartilha o arquivo e resolve true", async () => {
    const pdf = buildReceiptA4(base);
    const share = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { share, canShare: () => true });
    await expect(shareReceiptPdf(pdf, "recibo.pdf")).resolves.toBe(true);
    expect(share).toHaveBeenCalledTimes(1);
    const arg = share.mock.calls[0][0] as { files: File[]; title: string };
    expect(arg.files[0]).toBeInstanceOf(File);
    expect(arg.files[0].name).toBe("recibo.pdf");
    expect(arg.title).toBe("recibo.pdf");
  });

  it("share cancelado pelo usuário (AbortError) resolve false sem baixar", async () => {
    const pdf = buildReceiptA4(base);
    const abort = new DOMException("cancelado", "AbortError");
    vi.stubGlobal("navigator", {
      share: vi.fn(async () => {
        throw abort;
      }),
      canShare: () => true,
    });
    await expect(shareReceiptPdf(pdf, "recibo.pdf")).resolves.toBe(false);
    // Sem fallback de download: o usuário cancelou de propósito.
    expect(createObjectURL).not.toHaveBeenCalled();
  });
});
