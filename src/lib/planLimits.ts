// Limites e recursos por plano de assinatura.
//
// MODELO REAL DO SISTEMA (2026-12): dois planos pagos (`basico`, `profissional`)
// + trial de 7 dias (status 'teste'). NÃO existe plano "gratuito" no banco -
// o "grátis" é o trial, e ele usa os MESMOS limites do Básico (decisão do dono,
// Fase 0 §1.1: TV, chamar garçom, delivery, adicionais e equipe nos DOIS planos;
// só pedido-pelo-garçom é Profissional, já implementado no gate da Fase 2).
//
// Padrão do projeto: FAIL-OPEN. Plano desconhecido/vazio se comporta como
// Básico - nunca travamos um pagante por um dado que faltou (mesma filosofia
// do subscriptionState "desconhecido").
//
// O limite de MESAS continua na fonte única `tableLimit()` de
// lib/subscription.ts - desde 26/12/2026 devolve `null` (ilimitado em todos
// os planos; a migração 42 removeu o trigger do banco) - este arquivo não
// duplica esse número.

export type Plan = "basico" | "profissional";

export const PLAN_LIMITS = {
  basico: {
    deliveryZones: 5,
    exportFormats: ["png", "pdf"],
    // Fase 0 §1.1: estes recursos estão NOS DOIS planos - nunca bloquear aqui.
    features: {
      tvOrders: true,
      extras: true,
      customLogo: true,
      customColors: true,
      advancedAnalytics: true,
      deliveryHours: true,
      marketplaces: false, // Fase 4 (iFood/Rappi) - futura separação
    },
  },
  profissional: {
    deliveryZones: Infinity,
    exportFormats: ["png", "pdf", "svg", "transparent"],
    features: {
      tvOrders: true,
      extras: true,
      customLogo: true,
      customColors: true,
      advancedAnalytics: true,
      deliveryHours: true,
      marketplaces: true,
    },
  },
} as const;

export const getPlanLimits = (plan: string) =>
  plan === "profissional" ? PLAN_LIMITS.profissional : PLAN_LIMITS.basico;

export const canAddDeliveryZone = (plan: string, currentZones: number): boolean => {
  return currentZones < getPlanLimits(plan).deliveryZones;
};

export const hasFeature = (plan: string, feature: string): boolean => {
  return getPlanLimits(plan).features[feature as keyof typeof PLAN_LIMITS.basico.features] ?? false;
};

export const canExportFormat = (plan: string, format: string): boolean => {
  return getPlanLimits(plan).exportFormats.includes(format as never);
};

// Molduras e estilos de QR: TODOS liberados nos dois planos hoje.
// As funções existem para a futura separação (se o dono aprovar a matriz
// premium da análise) - até lá, fail-open total. NUNCA tirar recurso de
// pagante sem decisão explícita dele.
export const canUseFrame = (_plan: string, _frame: string): boolean => true;
export const canUseQrStyle = (_plan: string, _style: string): boolean => true;

// Mensagens de upgrade por recurso (usadas quando o dono aprovar a matriz).
export const UPGRADE_MESSAGES = {
  marketplaces: "Integração com marketplaces é exclusiva do Plano Profissional.",
  exportSvg: "Exportação SVG é exclusiva do Plano Profissional.",
  exportTransparent: "Exportação PNG transparente é exclusiva do Plano Profissional.",
  deliveryZones: (limit: number) =>
    `Seu plano permite até ${limit} zonas de entrega. Faça upgrade para adicionar mais.`,
  // Reservados para a matriz premium (se aprovada):
  tvOrders: "TV de Pedidos é exclusiva do Plano Básico ou superior.",
  extras: "Adicionais são exclusivos do Plano Básico ou superior.",
  customLogo: "Logo personalizado é exclusivo do Plano Básico ou superior.",
  customColors: "Cores customizadas são exclusivas do Plano Básico ou superior.",
  advancedAnalytics: "Relatórios avançados são exclusivos do Plano Básico ou superior.",
  deliveryHours: "Horários de delivery são exclusivos do Plano Básico ou superior.",
  qrStyles: "Este estilo de QR é exclusivo do plano pago.",
  qrFrames: "Esta moldura é exclusiva do plano pago.",
  exportPack: "Pack completo de exportação é exclusivo do Plano Profissional.",
};
