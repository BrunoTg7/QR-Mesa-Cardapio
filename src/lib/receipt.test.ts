import { describe, expect, it } from "vitest";
import { buildReceipt, type ReceiptData } from "./receipt";

const base: ReceiptData = {
  restaurantName: "Casa do Pátio",
  table: 3,
  closedAt: new Date(2026, 9, 17, 21, 34),
  items: [
    { name: "Burger da Casa", quantity: 2, unitPrice: 38.9 },
    { name: "Suco", quantity: 1, unitPrice: 9.5 },
  ],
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

describe("buildReceipt", () => {
  it("monta o cabeçalho com loja, mesa e data", () => {
    const text = buildReceipt(base).join("\n");
    expect(text).toContain("CASA DO PÁTIO");
    expect(text).toContain("Mesa 3");
    expect(text).toContain("17/10/2026 21:34");
  });

  it("lista itens com quantidade e valor", () => {
    const text = buildReceipt(base).join("\n");
    expect(text).toContain("2x Burger da Casa");
    expect(text).toContain("1x Suco");
  });

  it("mostra taxa, desconto, gorjeta e total", () => {
    const text = buildReceipt(base).join("\n");
    expect(text).toContain("Taxa de serviço");
    expect(text).toContain("Desconto");
    expect(text).toContain("Gorjeta");
    expect(text).toContain("TOTAL");
  });

  it("mostra as formas de pagamento e o troco", () => {
    const text = buildReceipt({ ...base, change: 6.97 }).join("\n");
    expect(text).toContain("Dinheiro");
    expect(text).toContain("Pix");
    expect(text).toContain("Troco");
  });

  it("respeita a largura de 58mm (32 colunas)", () => {
    const lines = buildReceipt(base, 32);
    expect(lines.every((line) => line.length <= 32)).toBe(true);
  });

  it("não quebra com lista de itens vazia", () => {
    const text = buildReceipt({ ...base, items: [] }).join("\n");
    expect(text).toContain("TOTAL");
    expect(text).not.toContain("QTD  ITEM");
  });
});
