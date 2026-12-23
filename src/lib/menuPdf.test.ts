// generateMenuPdf (spec 2026-12-23): toda exportação tem capa (imagem da
// moldura ou fallback vetorial) + internas paginadas com acento da moldura e
// rodapé. jsPDF roda headless em jsdom (texto/vetor não dependem de canvas).
import { describe, expect, it } from "vitest";
import type { Product } from "../data";
import { buildMenuLines, generateMenuPdf } from "./menuPdf";

const product = (
  overrides: Partial<Product> & Pick<Product, "id" | "name" | "category">,
): Product => ({
  description: "",
  price: 10,
  image: "",
  available: true,
  stockQty: null,
  windows: [],
  ...overrides,
});

const lines = [
  {
    category: "Lanches",
    lines: [
      {
        name: "X-Burger",
        description: "Pão e burguer",
        price: 32.9,
        extras: [{ name: "Bacon", price: 4 }],
      },
      { name: "Misto", description: "", price: 18, extras: [] },
    ],
  },
  { category: "Bebidas", lines: [{ name: "Coca", description: "350ml", price: 7.9, extras: [] }] },
];

describe("generateMenuPdf", () => {
  it("gera capa + internas sem estilo (fallback) sem lançar", () => {
    const pdf = generateMenuPdf(lines, "Casa do Pátio", "#1e4433");
    expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(2); // capa + internas
  });

  it("gera capa + internas com moldura", () => {
    const pdf = generateMenuPdf(lines, "Casa", "#1e4433", { frame: "dourado", fg: "#1e4433" });
    expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(2);
  });

  it("coverImage inválida não quebra a exportação (capa vetorial de fallback)", () => {
    expect(() =>
      generateMenuPdf(lines, "Casa", "#1e4433", { coverImage: "data:image/png;base64,INVALIDO" }),
    ).not.toThrow();
  });

  it("aceita coverImage válida (PNG 1×1) e segue para as internas", () => {
    const onePixelPng =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const pdf = generateMenuPdf(lines, "Casa", "#1e4433", {
      coverImage: onePixelPng,
      frame: "dourado",
      fg: "#1e4433",
    });
    expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(2);
  });

  it("muitas categorias paginam sem lançar", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      category: `Categoria ${i}`,
      lines: [{ name: `Produto ${i}`, description: "x".repeat(200), price: 9.9, extras: [] }],
    }));
    const pdf = generateMenuPdf(many, "Casa", "#1e4433", { frame: "neon", fg: "#1e4433" });
    expect(pdf.getNumberOfPages()).toBeGreaterThan(2);
  });
});

describe("buildMenuLines", () => {
  it("filtra indisponíveis e ordena pela ordem de categorias", () => {
    const products = [
      product({ id: "a", name: "X-Burger", category: "Lanches" }),
      product({ id: "b", name: "Sumo", category: "Bebidas", available: false }),
      product({ id: "c", name: "Coca", category: "Bebidas" }),
    ];
    const result = buildMenuLines(products, ["Lanches", "Bebidas"], []);
    expect(result.map((group) => group.category)).toEqual(["Lanches", "Bebidas"]);
    expect(result[0].lines.map((line) => line.name)).toEqual(["X-Burger"]);
    expect(result[1].lines.map((line) => line.name)).toEqual(["Coca"]);
  });
});
