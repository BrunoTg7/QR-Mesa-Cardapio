// Comparação de assinatura dos webhooks do MP (auditoria 2026-10-29, item 20).
// O `===` de JavaScript para na primeira byte divergente — num HMAC isso vaza
// o prefixo correto por medição de tempo. timingSafeEqualHex percorre os dois
// valores por inteiro sempre. O módulo mora em _shared/ porque as edge
// functions importam de lá; o teste fica em src/ (ver backurl.test.ts).
import { describe, expect, it } from "vitest";
import { timingSafeEqualHex } from "../../supabase/functions/_shared/signature.ts";

const A = "a3f1c9d2b7e40586a3f1c9d2b7e40586a3f1c9d2b7e40586a3f1c9d2b7e40586";

describe("timingSafeEqualHex", () => {
  it("aceita hashes idênticos", () => {
    expect(timingSafeEqualHex(A, A)).toBe(true);
  });

  it("recusa diferença no primeiro caractere", () => {
    expect(timingSafeEqualHex(A, "b" + A.slice(1))).toBe(false);
  });

  it("recusa diferença no último caractere", () => {
    expect(timingSafeEqualHex(A, A.slice(0, -1) + "0")).toBe(false);
  });

  it("recusa tamanhos diferentes sem lançar", () => {
    expect(timingSafeEqualHex(A, A.slice(0, 63))).toBe(false);
  });

  it("recusa string da mesma tamanho que não é hex igual", () => {
    expect(timingSafeEqualHex(A, A.toUpperCase())).toBe(false);
  });
});
