import { describe, expect, it } from "vitest";
import { buildCsv, buildPeriodBounds, escapeCsvCell } from "./financeExport";

describe("buildPeriodBounds", () => {
  const now = new Date(2026, 11, 30, 14, 0, 0); // 30/12/2026

  it("calcula hoje com 1 dia e compara com ontem", () => {
    const { current, previous } = buildPeriodBounds("1d", "", "", now);
    expect(current.days).toBe(1);
    expect(new Date(previous.from).getDate()).toBe(29);
    expect(new Date(previous.to).getDate()).toBe(30);
  });

  it("calcula mês passado inteiro corretamente", () => {
    const { current } = buildPeriodBounds("prev_month", "", "", now);
    expect(current.days).toBe(30); // novembro
    expect(new Date(current.from).getMonth()).toBe(10);
    expect(new Date(current.to).getMonth()).toBe(11);
  });

  it("inverte intervalo personalizado caso o usuário digite ao contrário", () => {
    const { current } = buildPeriodBounds("custom", "2026-12-20", "2026-12-10", now);
    expect(current.days).toBe(11);
    expect(new Date(current.from).getDate()).toBe(10);
  });
});

describe("buildCsv / escapeCsvCell", () => {
  it("gera CSV com BOM UTF-8 e separador ponto e vírgula", () => {
    const csv = buildCsv(
      ["Produto", "Valor"],
      [["X-Burger; Especial", "32,90"]],
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"X-Burger; Especial";32,90');
  });

  it("neutraliza formula injection", () => {
    expect(escapeCsvCell("=CMD('x')")).toBe("'=CMD('x')");
  });
});
