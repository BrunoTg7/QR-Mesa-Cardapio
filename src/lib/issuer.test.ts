// issuer.ts — dados do emitente do recibo (spec 2026-12-24): tipo,
// normalização de jsonb desconfiável do banco, validação de CNPJ/CPF com
// dígitos verificadores e linhas de cabeçalho do recibo.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_ISSUER,
  formatCep,
  formatDocumento,
  isIssuerConfigured,
  isValidDocumento,
  issuerHeaderLines,
  normalizeIssuer,
} from "./issuer";

const EMITENTE = {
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

describe("normalizeIssuer", () => {
  it("null/objeto vazio viram o default", () => {
    expect(normalizeIssuer(null)).toEqual(DEFAULT_ISSUER);
    expect(normalizeIssuer(undefined)).toEqual(DEFAULT_ISSUER);
    expect(normalizeIssuer({})).toEqual(DEFAULT_ISSUER);
  });

  it("descarta tipos errados, faz trim e respeita o whitelist de docType", () => {
    expect(
      normalizeIssuer({
        razaoSocial: 42,
        docType: "xyz",
        documento: " 11.222.333/0001-81 ",
        extras: { hacker: true },
      }),
    ).toEqual({ ...DEFAULT_ISSUER, documento: "11.222.333/0001-81" });
  });

  it("mantém cpf como docType válido", () => {
    expect(normalizeIssuer({ docType: "cpf" }).docType).toBe("cpf");
  });
});

describe("isValidDocumento", () => {
  it("aceita CNPJ/CPF com dígitos verificadores corretos", () => {
    expect(isValidDocumento("cnpj", "11.222.333/0001-81")).toBe(true);
    expect(isValidDocumento("cnpj", "11222333000181")).toBe(true);
    expect(isValidDocumento("cpf", "111.444.777-35")).toBe(true);
    expect(isValidDocumento("cpf", "123.456.789-09")).toBe(true);
  });

  it("rejeita DV errado, tamanho errado e sequências repetidas", () => {
    expect(isValidDocumento("cnpj", "11.222.333/0001-80")).toBe(false);
    expect(isValidDocumento("cnpj", "00.000.000/0000-00")).toBe(false);
    expect(isValidDocumento("cpf", "111.111.111-11")).toBe(false);
    expect(isValidDocumento("cpf", "123.456.789-00")).toBe(false);
    expect(isValidDocumento("cnpj", "123")).toBe(false);
    expect(isValidDocumento("cpf", "")).toBe(false);
  });
});

describe("formatDocumento / formatCep", () => {
  it("aplica as máscaras", () => {
    expect(formatDocumento("cnpj", "11222333000181")).toBe("11.222.333/0001-81");
    expect(formatDocumento("cpf", "11144477735")).toBe("111.444.777-35");
    expect(formatCep("01310100")).toBe("01310-100");
  });

  it("devolve o valor original quando o tamanho não bate", () => {
    expect(formatDocumento("cnpj", "123")).toBe("123");
    expect(formatCep("123")).toBe("123");
    expect(formatDocumento("cpf", "")).toBe("");
  });
});

describe("isIssuerConfigured", () => {
  it("documento com dígitos = configurado; vazio/só símbolo = não", () => {
    expect(isIssuerConfigured(EMITENTE)).toBe(true);
    expect(isIssuerConfigured(DEFAULT_ISSUER)).toBe(false);
    expect(isIssuerConfigured({ ...DEFAULT_ISSUER, documento: " - " })).toBe(false);
  });
});

describe("issuerHeaderLines", () => {
  it("com emitente: razão social, documento e endereço", () => {
    const lines = issuerHeaderLines(EMITENTE, "Casa do Pátio", 48).join("\n");
    expect(lines).toContain("CASA DO PÁTIO LTDA");
    expect(lines).toContain("11.222.333/0001-81");
    expect(lines).toContain("Rua das Flores");
  });

  it("sem emitente mas com nome: nome em caixa alta + aviso de configuração", () => {
    const lines = issuerHeaderLines(DEFAULT_ISSUER, "Casa do Pátio", 48).join("\n");
    expect(lines).toContain("CASA DO PÁTIO");
    expect(lines.toLowerCase()).toContain("configure os dados do emitente");
  });

  it("tudo vazio devolve lista vazia", () => {
    expect(issuerHeaderLines(DEFAULT_ISSUER, "", 48)).toEqual([]);
  });

  it("trunca linhas acima da largura", () => {
    const lines = issuerHeaderLines({ ...EMITENTE, razaoSocial: "X".repeat(80) }, "", 10);
    expect(lines[0].length).toBeLessThanOrEqual(10);
  });
});
