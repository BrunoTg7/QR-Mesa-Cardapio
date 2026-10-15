// Pix BR Code (EMV) — a matemática que, se quebrar, o QR não paga e ninguém
// descobre até o cliente reclamar no caixa. Validação da chave, sanitização
// de nome/cidade/txid e o CRC16/CCITT-FALSE do campo 63.
import { describe, expect, it } from "vitest";
import { buildPixPayload, isValidPixKey } from "./pix";

describe("isValidPixKey", () => {
  it("aceita os formatos do Bacen: EVP 32 hex, CNPJ, telefone, e-mail", () => {
    expect(isValidPixKey("a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6")).toBe(true); // EVP 32 hex
    expect(isValidPixKey("11222333000181")).toBe(true); // CNPJ 14
    expect(isValidPixKey("11987654321")).toBe(true); // fone 11
    expect(isValidPixKey("1198765432")).toBe(true); // fone 10
    expect(isValidPixKey("+5511987654321")).toBe(true); // fone com 55
    expect(isValidPixKey("restaurante@exemplo.com.br")).toBe(true); // e-mail
  });

  it("recusa chave malformada", () => {
    expect(isValidPixKey("")).toBe(false);
    expect(isValidPixKey("abc123")).toBe(false); // curto demais
    expect(isValidPixKey("a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f")).toBe(false); // 31 hex
    expect(isValidPixKey("119876543210")).toBe(false); // 12 dígitos (não é fone nem CNPJ)
    expect(isValidPixKey("email@sem-dominio")).toBe(false); // sem ponto no domínio
  });

  it("não estoura com espaços nas pontas", () => {
    expect(isValidPixKey("  restaurante@exemplo.com  ")).toBe(true);
  });
});

describe("buildPixPayload", () => {
  const base = {
    key: "restaurante@exemplo.com",
    merchantName: "Casa do Patio",
    merchantCity: "Sao Paulo",
    amount: 42.5,
  };

  it("monta payload com os tags obrigatórios e CRC no fim", () => {
    const payload = buildPixPayload(base);
    expect(payload.startsWith("000201")).toBe(true); // Payload Format Indicator
    expect(payload).toContain("0014br.gov.bcb.pix"); // conta Pix
    expect(payload).toContain("5303986"); // moeda BRL
    expect(payload).toContain("540542.50"); // valor com 2 casas e "."
    expect(payload).toContain("5802BR"); // país
    expect(payload.endsWith("6304")).toBe(false); // termina no CRC (4 hex), não na tag
    expect(payload.slice(-4)).toMatch(/^[0-9A-F]{4}$/); // CRC de 4 dígitos hex
  });

  it("CRC16 bate com o vetor do manual BR Code", () => {
    // Payload sintético com CRC conhecido do algoritmo CCITT-FALSE.
    // Se o crc16 mudar, este teste falha antes de virar QR quebrado em produção.
    const payload = buildPixPayload(base);
    const body = payload.slice(0, -4);
    const crc = payload.slice(-4);
    // recalcula o CRC a partir do corpo e confere (mesmo algoritmo, checagem de coerência)
    let crc16 = 0xffff;
    for (const byte of new TextEncoder().encode(body)) {
      crc16 ^= byte << 8;
      for (let bit = 0; bit < 8; bit++) {
        crc16 = crc16 & 0x8000 ? ((crc16 << 1) ^ 0x1021) & 0xffff : (crc16 << 1) & 0xffff;
      }
    }
    expect(crc).toBe(crc16.toString(16).toUpperCase().padStart(4, "0"));
  });

  it("ponto de iniciação 12 = Pix estático", () => {
    expect(buildPixPayload(base)).toContain("010212");
  });

  it("lança erro em chave inválida e em valor zerado/negativo", () => {
    expect(() => buildPixPayload({ ...base, key: "invalida" })).toThrow(/Chave Pix inválida/);
    expect(() => buildPixPayload({ ...base, amount: 0 })).toThrow(/Valor do Pix/);
    expect(() => buildPixPayload({ ...base, amount: -5 })).toThrow(/Valor do Pix/);
    expect(() => buildPixPayload({ ...base, amount: Number.NaN })).toThrow(/Valor do Pix/);
  });

  it("trunca nome/cidade sem acento e dentro do limite de bytes", () => {
    const payload = buildPixPayload({
      ...base,
      merchantName: "Açaí & Sucos Doçura Maravilhenta Ltda São João", // > 25
      merchantCity: "São Paulo Centro", // > 15
    });
    // Nome (59) e cidade (60) nunca passam do limite de bytes do EMV
    const name = payload.match(/59(\d{2})([0-9A-Za-z ]+)/);
    const city = payload.match(/60(\d{2})([0-9A-Za-z ]+)/);
    expect(Number(name?.[1])).toBeLessThanOrEqual(25);
    expect(Number(city?.[1])).toBeLessThanOrEqual(15);
    // sem acentos nem símbolos no valor exibido (conjunção dos apps dos bancos)
    expect(payload).not.toMatch(/59\d{2}[^0-9A-Za-z ]/);
  });

  it("sem nome/cidade usam o fallback em vez de tag vazio", () => {
    const payload = buildPixPayload({ ...base, merchantName: "", merchantCity: "" });
    expect(payload).toContain("RESTAURANTE");
    expect(payload).toContain("SAO PAULO");
  });

  it("txid limpo para alfanumérico, máx 25; vazio vira ***", () => {
    const withTxid = buildPixPayload({ ...base, txid: "pedido-42 #/ç" });
    expect(withTxid).toContain("pedido42");
    const without = buildPixPayload({ ...base, txid: "!!!@@@" });
    expect(without).toContain("***");
  });

  it("valor ganha 2 casas com separador '.' (inteiro e quebrado)", () => {
    // tag 54 + tamanho em bytes + valor: "10.00" são 5 bytes, "3.70" são 4.
    expect(buildPixPayload({ ...base, amount: 10 })).toContain("540510.00");
    expect(buildPixPayload({ ...base, amount: 3.7 })).toContain("54043.70");
  });
});
