// S11 - o parser de rota pública decide se o segredo do QR (`?chave=`) é
// honrado. Regressão aqui = QR impresso para de abrir mesa (o gate exige a
// chave e o parser não a extrai) ou o segredo vaza pra rota errada.
import { describe, expect, it } from "vitest";
import {
  isReservedSlug,
  parsePublicRoute,
  tableQrSecretPath,
  tableQrPrefix,
  canonicalPath,
} from "./routes";

describe("parsePublicRoute", () => {
  it("extrai o segredo do QR da rota de mesa", () => {
    expect(parsePublicRoute("/casa-do-patio/mesa/7?chave=abc-123")).toEqual({
      slug: "casa-do-patio",
      mode: "order",
      table: 7,
      secret: "abc-123",
    });
  });

  it("rota de mesa sem segredo devolve secret null (banco antigo / QR legado)", () => {
    expect(parsePublicRoute("/casa-do-patio/mesa/7")).toEqual({
      slug: "casa-do-patio",
      mode: "order",
      table: 7,
      secret: null,
    });
  });

  it("chave vazia vira null (não abre porta para string vazia)", () => {
    expect(parsePublicRoute("/casa-do-patio/mesa/3?chave=")).toEqual({
      slug: "casa-do-patio",
      mode: "order",
      table: 3,
      secret: null,
    });
  });

  it("menu e lista de mesas nunca têm segredo", () => {
    expect(parsePublicRoute("/casa-do-patio?chave=x")).toEqual({
      slug: "casa-do-patio",
      mode: "menu",
      table: null,
      secret: null,
    });
    expect(parsePublicRoute("/casa-do-patio/mesa?chave=x")).toEqual({
      slug: "casa-do-patio",
      mode: "mesaList",
      table: null,
      secret: null,
    });
  });

  it("rota legada /cardapio canonicaliza e ainda lê a chave", () => {
    expect(parsePublicRoute("/cardapio/casa-do-patio/mesa/2?chave=k1")).toEqual({
      slug: "casa-do-patio",
      mode: "order",
      table: 2,
      secret: "k1",
    });
  });

  it("ignora query que não seja a chave", () => {
    expect(parsePublicRoute("/casa-do-patio/mesa/5?utm=abc&chave=s2")).toEqual({
      slug: "casa-do-patio",
      mode: "order",
      table: 5,
      secret: "s2",
    });
  });

  it("slug reservado continua recusado mesmo com chave", () => {
    expect(parsePublicRoute("/app/mesa/1?chave=x")).toBeNull();
  });

  // Fase 1 (item 2): /tv/<token> é a TV de pedidos - se "tv" pudesse virar
  // slug de restaurante, o cardápio de alguém collidiria com a rota da TV.
  it("slug da TV é reservado (nunca vira cardápio)", () => {
    expect(isReservedSlug("tv")).toBe(true);
    expect(parsePublicRoute("/tv")).toBeNull();
    expect(parsePublicRoute("/tv/abc123")).toBeNull();
  });
});

describe("tableQrSecretPath", () => {
  it("embute o segredo como ?chave=", () => {
    expect(tableQrSecretPath("casa-do-patio", 7, "abc-123")).toBe(
      "/casa-do-patio/mesa/7?chave=abc-123",
    );
  });

  it("sem segredo cai no formato simples (compat com banco antigo)", () => {
    expect(tableQrSecretPath("casa-do-patio", 7)).toBe("/casa-do-patio/mesa/7");
    expect(tableQrSecretPath("casa-do-patio", 7, null)).toBe("/casa-do-patio/mesa/7");
  });

  it("roundtrip: o que a montagem escreve o parser lê igual", () => {
    const path = tableQrSecretPath("casa-do-patio", 9, "segredo com espaço");
    expect(parsePublicRoute(path)).toEqual({
      slug: "casa-do-patio",
      mode: "order",
      table: 9,
      secret: "segredo com espaço",
    });
  });
});

describe("canonicalPath", () => {
  it("não mexe em query string (o parsePublicRoute separa antes)", () => {
    expect(canonicalPath("/cardapio/casa-do-patio?chave=x")).toBe("/casa-do-patio?chave=x");
  });
});

describe("tableQrPrefix", () => {
  it("mantém o prefixo usado pelo QrStudio", () => {
    expect(tableQrPrefix("casa-do-patio")).toBe("/casa-do-patio/mesa/");
  });
});
