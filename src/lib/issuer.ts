// Dados do emitente do recibo (spec 2026-12-24) - mesmo molde de `theme.ts`:
// o jsonb `restaurants.issuer` é desconfiado (banco antigo não tem a coluna,
// valor gravado à mão pode ter tipo errado) e entra por `normalizeIssuer`
// (whitelist de strings). A validação de CNPJ/CPF roda com dígitos
// verificadores de verdade - o card avisa quando o documento é inválido, mas
// emitente mal configurado NUNCA bloqueia um recibo (degradação elegante).
export type IssuerDocType = "cnpj" | "cpf";

export type Issuer = {
  razaoSocial: string;
  docType: IssuerDocType;
  documento: string;
  ie: string;
  rua: string;
  numero: string;
  complemento: string;
  bairro: string;
  cep: string;
  cidade: string;
  uf: string;
  telefone: string;
};

export const DEFAULT_ISSUER: Issuer = {
  razaoSocial: "",
  docType: "cnpj",
  documento: "",
  ie: "",
  rua: "",
  numero: "",
  complemento: "",
  bairro: "",
  cep: "",
  cidade: "",
  uf: "",
  telefone: "",
};

const text = (value: unknown): string => (typeof value === "string" ? value : "");

const digits = (value: string): string => value.replace(/\D/g, "");

export function normalizeIssuer(raw: unknown): Issuer {
  const source = (raw ?? {}) as Record<string, unknown>;
  return {
    razaoSocial: text(source.razaoSocial).trim(),
    docType: source.docType === "cpf" ? "cpf" : "cnpj",
    documento: text(source.documento).trim(),
    ie: text(source.ie).trim(),
    rua: text(source.rua).trim(),
    numero: text(source.numero).trim(),
    complemento: text(source.complemento).trim(),
    bairro: text(source.bairro).trim(),
    cep: text(source.cep).trim(),
    cidade: text(source.cidade).trim(),
    uf: text(source.uf).trim().toUpperCase().slice(0, 2),
    telefone: text(source.telefone).trim(),
  };
}

// Dígito verificador módulo 11 com pesos explícitos: CPF usa 10..2 (9
// dígitos) e 11..2 (10 dígitos); CNPJ usa 5..2+9..8 (12) e 6..2+9..8 (13).
// Resto < 2 → dígito 0; senão 11 - resto.
const mod11Digit = (base: string, weights: number[]): string => {
  let sum = 0;
  for (let i = 0; i < base.length; i++) sum += Number(base[i]) * weights[i];
  const rest = sum % 11;
  return String(rest < 2 ? 0 : 11 - rest);
};

export function isValidDocumento(docType: IssuerDocType, value: string): boolean {
  const clean = digits(value);
  // Sequência repetida (111.111.111-11, 00.000.000/0000-00) passa no módulo
  // 11 mas é documento inválido por regra - rejeita aqui.
  if (!clean || /^(\d)\1+$/.test(clean)) return false;
  if (docType === "cnpj") {
    if (clean.length !== 14) return false;
    return (
      clean[12] === mod11Digit(clean.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) &&
      clean[13] === mod11Digit(clean.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
    );
  }
  if (clean.length !== 11) return false;
  return (
    clean[9] === mod11Digit(clean.slice(0, 9), [10, 9, 8, 7, 6, 5, 4, 3, 2]) &&
    clean[10] === mod11Digit(clean.slice(0, 10), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2])
  );
}

export function formatDocumento(docType: IssuerDocType, value: string): string {
  const clean = digits(value);
  if (docType === "cnpj" && clean.length === 14) {
    return `${clean.slice(0, 2)}.${clean.slice(2, 5)}.${clean.slice(5, 8)}/${clean.slice(8, 12)}-${clean.slice(12)}`;
  }
  if (docType === "cpf" && clean.length === 11) {
    return `${clean.slice(0, 3)}.${clean.slice(3, 6)}.${clean.slice(6, 9)}-${clean.slice(9)}`;
  }
  // Tamanho fora do padrão: devolve o valor como está (rascunho em digitação).
  return value;
}

export function formatCep(value: string): string {
  const clean = digits(value);
  return clean.length === 8 ? `${clean.slice(0, 5)}-${clean.slice(5)}` : value;
}

// Configurado = tem documento (com dígitos). Validade é outra coisa: o card
// avisa quando o documento é inválido, mas recibo sai mesmo assim.
export function isIssuerConfigured(issuer: Issuer): boolean {
  return digits(issuer.documento ?? "").length > 0;
}

const truncate = (line: string, width: number): string =>
  line.length > width ? `${line.slice(0, Math.max(width - 1, 0))}…` : line;

/**
 * Linhas do cabeçalho do recibo (plain text - quem formata centraliza/pade
 * com largura própria). Com emitente: razão social, documento, IE, endereço
 * e telefone (omitindo o que estiver vazio). Sem emitente: nome do
 * restaurante + aviso de configuração. Tudo vazio: [].
 */
export function issuerHeaderLines(issuer: Issuer, restaurantName: string, width: number): string[] {
  const lines: string[] = [];
  const name = restaurantName.trim();

  if (isIssuerConfigured(issuer)) {
    const razao = issuer.razaoSocial.trim();
    lines.push((razao || name).toUpperCase());
    lines.push(
      `${issuer.docType.toUpperCase()}: ${formatDocumento(issuer.docType, issuer.documento)}`,
    );
    if (issuer.ie.trim()) lines.push(`IE: ${issuer.ie.trim()}`);

    const street = [issuer.rua, issuer.numero].filter(Boolean).join(", ");
    if (street) lines.push(street + (issuer.complemento ? ` - ${issuer.complemento}` : ""));

    const cityUf = [issuer.cidade, issuer.uf].filter(Boolean).join("/");
    const place = [issuer.bairro, cityUf].filter(Boolean).join(" - ");
    if (place) lines.push(issuer.cep.trim() ? `${place} CEP ${formatCep(issuer.cep)}` : place);

    if (issuer.telefone.trim()) lines.push(`Tel: ${issuer.telefone.trim()}`);
  } else if (name) {
    lines.push(name.toUpperCase());
    lines.push("Configure os dados do emitente (recibo)");
  }

  return lines.map((line) => truncate(line, width));
}
