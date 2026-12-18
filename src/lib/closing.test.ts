import { describe, expect, it } from "vitest";
import {
  billTotal,
  cashDifference,
  changeFor,
  clampDiscount,
  expectedCash,
  parseAmount,
  percentOf,
  remainingOf,
  splitEqual,
  sumParts,
} from "./closing";

describe("closing — composição da conta", () => {
  it("lê valores em pt-BR (vírgula e milhar)", () => {
    expect(parseAmount("1.234,50")).toBe(1234.5);
    expect(parseAmount("12,9")).toBe(12.9);
    expect(parseAmount("0,01")).toBe(0.01);
  });

  it("campo vazio ou inválido vira zero", () => {
    expect(parseAmount("")).toBe(0);
    expect(parseAmount("abc")).toBe(0);
    expect(parseAmount("-10")).toBe(0);
  });

  it("calcula taxa percentual arredondada", () => {
    expect(percentOf(100, 10)).toBe(10);
    expect(percentOf(33.33, 10)).toBe(3.33);
    expect(percentOf(100, 0)).toBe(0);
  });

  it("limita desconto entre zero e o subtotal", () => {
    expect(clampDiscount(500, 100)).toBe(100);
    expect(clampDiscount(-5, 100)).toBe(0);
    expect(clampDiscount(12.345, 100)).toBe(12.35);
  });

  it("total = subtotal + taxa − desconto + gorjeta", () => {
    expect(billTotal({ subtotal: 100, serviceFee: 10, discount: 5, tip: 2 })).toBe(107);
    expect(billTotal({ subtotal: 10, serviceFee: 0, discount: 20, tip: 0 })).toBe(0);
  });
});

describe("closing — rateio", () => {
  it("divide em partes iguais com a última absorvendo o arredondamento", () => {
    const parts = splitEqual(100, 3);
    expect(parts).toEqual([33.33, 33.33, 33.34]);
    expect(sumParts(parts)).toBe(100);
  });

  it("soma exata em diversos totais", () => {
    for (const total of [10, 99.9, 123.45, 0.03]) {
      for (const count of [1, 2, 3, 4, 7]) {
        expect(sumParts(splitEqual(total, count))).toBeCloseTo(total, 2);
      }
    }
  });

  it("nunca gera zero partes", () => {
    expect(splitEqual(50, 0)).toEqual([50]);
    expect(splitEqual(50, -3)).toEqual([50]);
  });

  it("saldo em aberto não fica negativo", () => {
    expect(remainingOf(100, 30)).toBe(70);
    expect(remainingOf(100, 130)).toBe(0);
  });
});

describe("closing — dinheiro e caixa", () => {
  it("troco só existe quando o recebido cobre o valor", () => {
    expect(changeFor(40, 50)).toBe(10);
    expect(changeFor(40, 40)).toBe(0);
    expect(changeFor(40, 30)).toBe(0);
    expect(changeFor(40, null)).toBe(0);
  });

  it("esperado do caixa soma só o dinheiro e considera sangria/suprimento", () => {
    expect(expectedCash({ opening: 100, cash: 50, sangrias: 30, suprimentos: 10 })).toBe(130);
    expect(expectedCash({ opening: 0, cash: 0, sangrias: 0, suprimentos: 0 })).toBe(0);
  });

  it("diferença do fechamento é contado − esperado", () => {
    expect(cashDifference(120, 130)).toBe(-10);
    expect(cashDifference(135, 130)).toBe(5);
  });
});
