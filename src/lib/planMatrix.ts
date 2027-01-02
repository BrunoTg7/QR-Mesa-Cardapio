// Matriz oficial de planos (D5 - decisão do dono em 06/12/2026, "opção A refinada").
//
// ESTA É A FONTE ÚNICA: a landing (/planos) mostra exatamente esta matriz e
// o gate do pedido pelo garçom usa exatamente esta matriz. Marketing e código
// não podem divergir - se um recurso muda de plano, muda AQUI.
//
// Regra do dono:
//   • Nos DOIS planos: TV, chamar garçom, delivery e adicionais.
//   • Só no Profissional: pedido pelo garçom (staff order).
//   • Mesas ativas: ILIMITADAS nos dois planos (decisão do dono em
//     26/12/2026 - a migração 42 removeu o trigger que travava o Básico em 15).
//
// (O plano "gratuito" não existe: quem não contracted nada tem o TESTE de
// 7 dias, que usa os mesmos recursos do Básico.)

export type PlanId = "basico" | "profissional";

export type PlanMatrixRow = {
  id: string;
  label: string;
  /** Texto mostrado na coluna do plano (✅ / ❌ / "15" / "Ilimitado"). */
  basico: string;
  profissional: string;
  /** Recurso liberado só no Profissional (usado pelo gate do garçom). */
  staffOnly?: boolean;
  /** Destaque (topo da lista, aparece no card de plano). */
  destaque?: boolean;
};

/** Ordem de exibição: destaques primeiro, depois o resto. */
export const PLAN_MATRIX: PlanMatrixRow[] = [
  {
    id: "mesas",
    label: "Mesas ativas",
    basico: "Ilimitado",
    profissional: "Ilimitado",
    destaque: true,
  },
  {
    id: "cardapio_qr",
    label: "Cardápio digital com QR Code",
    basico: "✅",
    profissional: "✅",
    destaque: true,
  },
  {
    id: "estudio_qr",
    label: "Estúdio de QR (20 molduras, PNG 300 DPI, PDF e SVG)",
    basico: "✅",
    profissional: "✅",
    destaque: true,
  },
  {
    id: "kds",
    label: "Painel da cozinha em tempo real",
    basico: "✅",
    profissional: "✅",
    destaque: true,
  },
  {
    id: "tv",
    label: "TV de pedidos",
    basico: "✅",
    profissional: "✅",
    destaque: true,
  },
  {
    id: "chamar_garcom",
    label: "Chamar garçom e pedir a conta pelo QR",
    basico: "✅",
    profissional: "✅",
    destaque: true,
  },
  {
    id: "delivery",
    label: "Delivery próprio (zonas, taxa e checkout)",
    basico: "✅",
    profissional: "✅",
    destaque: true,
  },
  {
    id: "adicionais",
    label: "Adicionais por produto",
    basico: "✅",
    profissional: "✅",
    destaque: true,
  },
  {
    id: "comanda_pessoa",
    label: "Comanda coletiva por pessoa",
    basico: "✅",
    profissional: "✅",
  },
  {
    id: "equipe",
    label: "Equipe com permissões",
    basico: "✅",
    profissional: "✅",
  },
  {
    id: "painel_gestao",
    label: "Caixa, fechamento e recibo gerencial (não fiscal)",
    basico: "✅",
    profissional: "✅",
  },
  {
    id: "pdf_cardapio",
    label: "Cardápio em PDF",
    basico: "✅",
    profissional: "✅",
  },
  {
    id: "relatorios",
    label: "Relatórios e canais de venda",
    basico: "✅",
    profissional: "✅",
  },
  {
    id: "staff_order",
    label: "Pedido feito pelo garçom",
    basico: "❌",
    profissional: "✅",
    staffOnly: true,
  },
  {
    id: "suporte",
    label: "Suporte prioritário",
    basico: "❌",
    profissional: "✅",
  },
];

const truthy = (value: string) => value === "✅";

export function planFeatureEnabled(plan: string, featureId: string): boolean {
  const row = PLAN_MATRIX.find((item) => item.id === featureId);
  if (!row) return false;
  const value =
    (plan || "").trim().toLowerCase() === "profissional" ? row.profissional : row.basico;
  return truthy(value);
}

/** Recurso exclusivo do Profissional (hoje: só o pedido pelo garçom). */
export function isStaffOnlyFeature(featureId: string): boolean {
  return PLAN_MATRIX.find((item) => item.id === featureId)?.staffOnly === true;
}

/** Labels dos recursos liberados no plano - usado nos cards da landing. */
export function planFeatureLabels(plan: string): string[] {
  return PLAN_MATRIX.filter((row) => planFeatureEnabled(plan, row.id)).map((row) => row.label);
}
