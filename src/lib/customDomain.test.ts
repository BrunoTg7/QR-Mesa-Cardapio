import { describe, expect, it } from "vitest";
import {
  isPlatformHost,
  isValidCustomDomain,
  normalizeDomain,
  parseCustomDomainRoute,
} from "./customDomain";

describe("normalizeDomain", () => {
  it("remove protocolo, caminho, porta e ponto final", () => {
    expect(normalizeDomain("  HTTPS://Cardapio.SantaTerezinha.com.br:443/delivery?x=1  ")).toBe(
      "cardapio.santaterezinha.com.br",
    );
    expect(normalizeDomain("restaurante.com.br.")).toBe("restaurante.com.br");
  });
});

describe("isValidCustomDomain / isPlatformHost", () => {
  it("aceita domínios e subdomínios de restaurantes", () => {
    expect(isValidCustomDomain("cardapio.santaterezinha.com.br")).toBe(true);
    expect(isValidCustomDomain("santaterezinha.com.br")).toBe(true);
  });

  it("rejeita domínios da plataforma, localhost e IPs", () => {
    expect(isPlatformHost("localhost")).toBe(true);
    expect(isPlatformHost("qr-mesa-cardapio.vercel.app")).toBe(true);
    expect(isPlatformHost("qrmesacardapio.com.br")).toBe(true);
    expect(isValidCustomDomain("meu.qrmesacardapio.com.br")).toBe(false);
    expect(isValidCustomDomain("app.vercel.app")).toBe(false);
    expect(isValidCustomDomain("192.168.0.10")).toBe(false);
    expect(isValidCustomDomain("sem-ponto")).toBe(false);
  });
});

describe("parseCustomDomainRoute", () => {
  it("mapeia rotas públicas direto na raiz do domínio do restaurante", () => {
    expect(parseCustomDomainRoute("santa-terezinha", "/")).toEqual({
      slug: "santa-terezinha",
      mode: "menu",
      table: null,
      secret: null,
    });
    expect(parseCustomDomainRoute("santa-terezinha", "/delivery")).toEqual({
      slug: "santa-terezinha",
      mode: "delivery",
      table: null,
      secret: null,
    });
    expect(parseCustomDomainRoute("santa-terezinha", "/mesa")).toEqual({
      slug: "santa-terezinha",
      mode: "mesaList",
      table: null,
      secret: null,
    });
    expect(parseCustomDomainRoute("santa-terezinha", "/mesa/7?chave=abc")).toEqual({
      slug: "santa-terezinha",
      mode: "order",
      table: 7,
      secret: "abc",
    });
  });

  it("mantém compatibilidade com links com prefixo /<slug>", () => {
    expect(parseCustomDomainRoute("santa-terezinha", "/santa-terezinha/delivery")).toEqual({
      slug: "santa-terezinha",
      mode: "delivery",
      table: null,
      secret: null,
    });
  });
});
