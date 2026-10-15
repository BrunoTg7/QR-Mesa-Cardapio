// Pix BR Code (EMV® Co Barra) — payload estático gerado LOCALMENTE, sem
// gateway: é o MVP gratuito da spec S10 (Fase 3A). O QR é renderizado com
// qr-code-styling (componente QrStyled) e a baixa é manual, feita pelo caixa
// depois de conferir o comprovante.

export type PixPayloadInput = {
  key: string;
  merchantName: string;
  merchantCity: string;
  amount: number;
  txid?: string;
};

// Chaves aceitas pelo Banco Central: aleatória (EVP, 32 hex), CNPJ (14 dígitos),
// telefone (+55 + 10/11) e e-mail. CPF/fone nacional (10-11 dígitos) também
// passam: são formatos válidos na praxe e recusar aqui só esconderia o QR.
export function isValidPixKey(key: string): boolean {
  const value = key.trim();
  return (
    /^[0-9a-f]{32}$/.test(value) ||
    /^\d{14}$/.test(value) ||
    /^\d{10,11}$/.test(value) ||
    /^\+55\d{10,11}$/.test(value) ||
    (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 77)
  );
}

// TLV do EMV: tag (2) + tamanho em BYTES (2) + valor. Campos do BR Code têm
// no máximo 99 bytes (o tamanho é sempre 2 dígitos).
const tlv = (tag: string, value: string): string => {
  const bytes = new TextEncoder().encode(value).length;
  return `${tag}${String(bytes).padStart(2, "0")}${value}`;
};

// Nome (25) e cidade (15): só A-Z/a-z/0-9/espaço, sem acentos — é o conjunto
// que os apps dos bancos aceitam exibir sem quebrar.
const sanitizeLabel = (value: string, max: number, fallback: string): string => {
  const clean = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
  return clean || fallback;
};

// txid: [A-Za-z0-9], máx 25; "***" = não informado (convenção do manual Pix).
const sanitizeTxid = (value: string): string =>
  value.replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "***";

// CRC16/CCITT-FALSE: polinômio 0x1021, init 0xFFFF, sem refinamento final —
// exatamente o algoritmo exigido pelo manual do BR Code (campo 63).
function crc16(value: string): string {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(value)) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

// Monta o payload completo. Lança erro se a chave ou o valor não forem
// válidos — quem chama (drawer/PWA) valida antes com isValidPixKey e trata
// o null do resultado.
export function buildPixPayload(input: PixPayloadInput): string {
  const key = input.key.trim();
  if (!isValidPixKey(key)) throw new Error("Chave Pix inválida.");
  const amount = Number.isFinite(input.amount) ? Math.round(input.amount * 100) / 100 : 0;
  if (amount <= 0) throw new Error("Valor do Pix inválido.");

  const merchantAccount = tlv("00", "br.gov.bcb.pix") + tlv("01", key);
  const head =
    tlv("00", "01") + // Payload Format Indicator
    tlv("01", "12") + // Point of Initiation: 12 = estático (uso único)
    tlv("26", merchantAccount) + // Conta > Preferência Pix
    tlv("52", "0000") + // Merchant Category Code (não informado)
    tlv("53", "986") + // Moeda: BRL
    tlv("54", amount.toFixed(2)) + // Sempre 2 casas com separador "."
    tlv("58", "BR") + // País
    tlv("59", sanitizeLabel(input.merchantName, 25, "RESTAURANTE")) +
    tlv("60", sanitizeLabel(input.merchantCity, 15, "SAO PAULO")) +
    tlv("62", tlv("05", sanitizeTxid(input.txid ?? "***"))); // Dados adicionais > txid

  const withCrcTag = `${head}6304`;
  return withCrcTag + crc16(withCrcTag);
}
