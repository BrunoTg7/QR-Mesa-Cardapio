export type Section =
  | "cardapio"
  | "customer"
  | "kitchen"
  | "cashier"
  | "delivery"
  | "garcom"
  | "fechamento"
  | "financeiro"
  | "manager"
  | "notificacoes";

export const SECTION_IDS: Section[] = [
  "cardapio",
  "customer",
  "kitchen",
  "cashier",
  "delivery",
  "garcom",
  "fechamento",
  "financeiro",
  "manager",
  "notificacoes",
];

// Preferência de impressão do QR por restaurante (coluna restaurants.qr_style).
export type QrDots =
  | "square"
  | "dots"
  | "classy"
  | "gradient"
  | "minimal"
  | "rounded"
  | "extra-rounded"
  | "dotted"
  | "rounded-blocks"
  | "pixel"
  | "fade"
  | "transparent";
export type QrFrame =
  | "nenhuma"
  | "solido"
  | "floral"
  | "madeira"
  | "tropical"
  | "neon"
  | "dourado"
  | "vintage"
  | "minimalista-dark"
  | "gradiente-suave"
  | "geometrico"
  | "marble"
  | "paper-craft"
  | "glassmorphism"
  | "neon-gradient"
  | "watercolor"
  | "industrial"
  | "vintage-paper"
  | "holografico"
  | "minimal-line"
  | "sakura-floral"
  | "jardim-rosas"
  | "girassol-verao"
  | "botanica-lavanda"
  | "gamer-rgb"
  | "arcade-retro"
  | "pixel-quest"
  | "cyber-esports"
  | "burger-grill"
  | "pizza-italiana"
  | "sushi-zen"
  | "cafe-artesanal"
  | "churrasco-brasa"
  | "acai-tropical"
  | "padaria-francesa"
  | "pub-cerveja"
  | "mexicana-fiesta"
  | "sorveteria-pastel"
  | "wine-bar"
  | "bistro-azul";
export type QrDisplayFormat = "tstand" | "quadrado" | "compacto" | "a5";
export type QrPrintSheet = "a4" | "a5";

/**
 * Listas canônicas dos modelos de QR e das molduras.
 *
 * IMPORTANTE: `normalizeQrStyle` usa estas listas como filtro. Antes elas
 * existiam só "inline" com os 7 modelos / 8 molduras antigos - o que fazia
 * o estilo salvo no banco (moldura ou modelo novo) voltar ao padrão sempre
 * que a página recarregava. Qualquer novo modelo/moldura precisa entrar
 * aqui, senão não persiste.
 */
export const QR_DOTS_VALUES: readonly QrDots[] = [
  "square",
  "dots",
  "classy",
  "gradient",
  "minimal",
  "rounded",
  "extra-rounded",
  "dotted",
  "rounded-blocks",
  "pixel",
  "fade",
  "transparent",
] as const;

export const QR_FRAME_VALUES: readonly QrFrame[] = [
  "nenhuma",
  "solido",
  "floral",
  "madeira",
  "tropical",
  "neon",
  "dourado",
  "vintage",
  "minimalista-dark",
  "gradiente-suave",
  "geometrico",
  "marble",
  "paper-craft",
  "glassmorphism",
  "neon-gradient",
  "watercolor",
  "industrial",
  "vintage-paper",
  "holografico",
  "minimal-line",
  "sakura-floral",
  "jardim-rosas",
  "girassol-verao",
  "botanica-lavanda",
  "gamer-rgb",
  "arcade-retro",
  "pixel-quest",
  "cyber-esports",
  "burger-grill",
  "pizza-italiana",
  "sushi-zen",
  "cafe-artesanal",
  "churrasco-brasa",
  "acai-tropical",
  "padaria-francesa",
  "pub-cerveja",
  "mexicana-fiesta",
  "sorveteria-pastel",
  "wine-bar",
  "bistro-azul",
] as const;

/** Fontes do cartão - chave → pilha CSS (mesma chave vale para o canvas). */
export const QR_FONT_OPTIONS: readonly { value: string; label: string; stack: string }[] = [
  { value: "dm-sans", label: "DM Sans (padrão)", stack: '"DM Sans", "Segoe UI", sans-serif' },
  { value: "serif", label: "Serifada clássica", stack: 'Georgia, "Times New Roman", serif' },
  { value: "slab", label: "Slab robusta", stack: 'Rockwell, "Courier New", serif' },
  { value: "rounded", label: "Arredondada", stack: '"Trebuchet MS", "Segoe UI", sans-serif' },
  {
    value: "condensed",
    label: "Condensada",
    stack: '"Arial Narrow", "Roboto Condensed", sans-serif',
  },
  { value: "mono", label: "Monoespaçada", stack: '"Courier New", ui-monospace, monospace' },
] as const;

export const QR_FONT_STACKS: Record<string, string> = Object.fromEntries(
  QR_FONT_OPTIONS.map((f) => [f.value, f.stack]),
);

export const DEFAULT_QR_FONT = "dm-sans";

export function qrFontStack(font?: string | null): string {
  if (!font) return QR_FONT_STACKS[DEFAULT_QR_FONT];
  return QR_FONT_STACKS[font] || QR_FONT_STACKS[DEFAULT_QR_FONT];
}

export type QrStyle = {
  fg: string;
  bg: string;
  logo: boolean;
  printSheet: QrPrintSheet;
  dots: QrDots;
  frame: QrFrame;
  displayFormat?: QrDisplayFormat;
  /** Tamanho do QR em % do tamanho padrão (80–130). */
  qrScale?: number;
  /** Deslocamento vertical do QR em % da faixa central (-25 a 25). */
  qrOffsetY?: number;
  /** Chave da fonte do cartão (ver QR_FONT_OPTIONS). */
  font?: string;
  /** URL ou data URL de uma foto personalizada para fundo da moldura temática. */
  customFrameImage?: string;
  /** Frase exibida na capa frontal (frente do display de mesa). */
  frontPhrase?: string;
};

export const defaultQrStyle: QrStyle = {
  fg: "#1e4433",
  bg: "#ffffff",
  logo: true,
  printSheet: "a4",
  dots: "square",
  frame: "nenhuma",
  displayFormat: "tstand",
  qrScale: 100,
  qrOffsetY: 0,
  font: DEFAULT_QR_FONT,
  customFrameImage: "",
  frontPhrase: "Sabores preparados na hora para você",
};

export function normalizeQrStyle(raw: unknown): QrStyle {
  const defaults = defaultQrStyle;
  if (!raw || typeof raw !== "object") return defaults;

  const r = raw as Record<string, unknown>;

  const fg = typeof r.fg === "string" ? r.fg : defaults.fg;
  const bg = typeof r.bg === "string" ? r.bg : defaults.bg;
  const logo = typeof r.logo === "boolean" ? r.logo : defaults.logo;
  // Legado: template "1" significava 1 cartão por folha A5.
  const legacySheet = r.template === "1" ? "a5" : undefined;
  const printSheet =
    typeof r.printSheet === "string" && ["a4", "a5"].includes(r.printSheet)
      ? (r.printSheet as QrPrintSheet)
      : (legacySheet ?? defaults.printSheet);
  const dots =
    typeof r.dots === "string" && QR_DOTS_VALUES.includes(r.dots as QrDots)
      ? (r.dots as QrDots)
      : defaults.dots;
  const frame =
    typeof r.frame === "string" && QR_FRAME_VALUES.includes(r.frame as QrFrame)
      ? (r.frame as QrFrame)
      : defaults.frame;
  const displayFormat =
    typeof r.displayFormat === "string" &&
    ["tstand", "quadrado", "compacto", "a5"].includes(r.displayFormat)
      ? (r.displayFormat as QrDisplayFormat)
      : defaults.displayFormat;

  // Ajustes finos (tamanho/posição do QR e fonte) - clamp para não quebrar
  // o layout se vier valor corrompido do banco.
  const rawScale =
    typeof r.qrScale === "number" && Number.isFinite(r.qrScale) ? r.qrScale : defaults.qrScale!;
  const qrScale = Math.min(130, Math.max(80, Math.round(rawScale)));
  const rawOffset =
    typeof r.qrOffsetY === "number" && Number.isFinite(r.qrOffsetY)
      ? r.qrOffsetY
      : defaults.qrOffsetY!;
  const qrOffsetY = Math.min(25, Math.max(-25, Math.round(rawOffset)));
  const font = typeof r.font === "string" && QR_FONT_STACKS[r.font] ? r.font : defaults.font;
  const rawFrameImg = typeof r.customFrameImage === "string" ? r.customFrameImage.trim() : "";
  const customFrameImage =
    rawFrameImg && /^(https?:\/\/|data:image\/|\/)/i.test(rawFrameImg) ? rawFrameImg : "";
  const frontPhrase =
    typeof r.frontPhrase === "string" && r.frontPhrase.trim()
      ? r.frontPhrase.trim().slice(0, 120)
      : defaults.frontPhrase;

  return {
    fg,
    bg,
    logo,
    printSheet,
    dots,
    frame,
    displayFormat,
    qrScale,
    qrOffsetY,
    font,
    customFrameImage,
    frontPhrase,
  };
}
export type Table = {
  id: number;
  uid?: string;
  seats: number;
  location: string;
  active: boolean;
  // Migração 47: linha técnica oculta "Balcão" (number = 0) usada pela venda
  // rápida do caixa. Só o painel autenticado a enxerga; nunca é mesa de salão.
  isCounter?: boolean;
  // S8: sessão aberta pelo primeiro leitor do QR (migração 11, colunas em
  // `restaurant_tables`). `null`/ausente = banco sem a migração 11, e aí o
  // gate de PIN fica desligado (fail-open do spec).
  session?: TableSession | null;
  // S11: segredo por mesa embutido no QR (`?chave=`). Só quem escaneou o
  // QR impresso consegue abrir a mesa - fecha o furo de um atacante remoto
  // enumerando mesas via `fetchTables`. Ausente = banco sem a migração 16
  // (aí o `open` cai no modo legado, sem chave).
  secret?: string | null;
};
export const initialTables: Table[] = Array.from({ length: 15 }, (_, index) => ({
  id: index + 1,
  seats: index % 3 === 0 ? 6 : 4,
  location: index < 8 ? "Salão principal" : "Varanda",
  active: true,
}));
export type Status =
  | "received"
  | "preparing"
  | "ready"
  | "paid"
  | "cancelled"
  | "confirmed"
  | "dispatched"
  | "delivered";

// Janela de venda de um produto (spec S4, D2). `days`: 0 = Dom … 6 = Sáb.
// `from`/`to` no formato "HH:MM" e no relógio local do cliente (D10);
// `to < from` cruza a meia-noite - 17h→02h vale (D8).
export type ProductWindow = {
  days: number[];
  from: string;
  to: string;
};

export type ProductMediaItem = {
  id: string;
  productId: string;
  kind: "image" | "video";
  url: string;
  position: number;
};

export type ProductSocialMetrics = {
  productId: string;
  likesCount: number;
  viewsCount: number;
  avgViewSeconds: number;
};

export type Product = {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image: string;
  popular?: boolean;
  available: boolean;
  // `null` = produto sem controle de estoque (D1); `0` = esgotado, o cardápio
  // mostra a badge e desliga o botão (D9). Oba campos são obrigatórios no tipo:
  // quem monta um `Product` é obrigado a dizer o que acontece.
  stockQty: number | null;
  // `[]` = sempre à venda; fora das janelas o produto some do cardápio (D12).
  windows: ProductWindow[];
  // Tempo estimado de preparo em minutos (opcional, migração 43).
  prepTimeMin?: number | null;
  // Galeria extra (fotos e vídeos, migração 43).
  media?: ProductMediaItem[];
  // Métricas sociais agregadas (curtidas, views, tempo médio, migração 43).
  metrics?: ProductSocialMetrics;
  // "Desconto no prato": preço "DE" (original/referência), opcional, SÓ para
  // exibição. Quando `compareAtPrice > price`, o cardápio mostra
  // "~~compareAtPrice~~ price". O preço cobrado é sempre `price` (o servidor
  // não muda - `compare_at_price` é display, migração 34).
  compareAtPrice?: number | null;
  // P2 (migração 40): para onde o produto vai - "cozinha" (preparo, KDS) ou
  // "balcao" (bebidas etc. que o caixa/bar atende). Ausente = cozinha.
  route?: "cozinha" | "balcao";
};
export type OrderItem = {
  id: string;
  productId: string;
  name: string;
  price: number;
  quantity: number;
  extras: string[];
  note: string;
  doneness?: string;
  // P2 (migração 40): snapshot da rota do produto no momento do pedido -
  // mudar a rota depois não reescreve comanda em preparo. Ausente = cozinha.
  route?: "cozinha" | "balcao";
};
// S5: par de venda cruzada. Consumido como `Record<string, string[]>`
// (origem → ids sugeridos, na ordem de `position`).
export type ProductSuggestion = {
  productId: string;
  suggestedId: string;
  position: number;
};
export type Order = {
  id: string;
  uid?: string;
  table: number;
  name: string;
  phone?: string;
  items: OrderItem[];
  status: Status;
  createdAt: number;
  // S8 (módulo 3): pedido flagrado pela régua anti-fraude que ainda espera o
  // garçom validar. Opcional de propósito: pode vir de um banco sem a 11 ou de
  // um pedido criado pelo caminho legado (sem RPC) - nesse caso `undefined`
  // conta como `false` no KDS.
  requiresConfirmation?: boolean;
  confirmationReason?: string;
  gpsUnverified?: boolean;
  // Fase 3: delivery próprio - campos extras para pedidos de delivery/retirada
  total?: number;
  paidAt?: number | null;
  deliveryType?: "delivery" | "takeout" | "dinein";
  address?: string;
  zoneName?: string;
  paymentType?: "online" | "cash";
  paymentStatus?: "pending" | "paid" | "failed" | "refunded";
  trackingToken?: string;
  changeForCents?: number | null;
};
export type Extra = { label: string; price: number };
// Fase 1 (item 1): adicional do catálogo - id + quais produtos o oferecem
// (product_extra_links, migração 27). `productIds` vazio = não aparece em
// nenhum produto; o cliente/garçom sempre filtram por produto.
export type CatalogExtra = Extra & { id: string; productIds: string[] };
export type Role = "dono" | "gerente" | "cozinha" | "caixa" | "garcom";

// S7: preferências de impressão térmica do restaurante (migração 10, jsonb
// `restaurants.print_settings`). `paperWidth` define quantas colunas a comanda
// ocupa (58mm = 32, 80mm = 48) nas duas camadas de impressão.
// A ponte de rede (print-bridge.mjs, publicado em /print-bridge.mjs) usa os mesmos bytes ESC/POS via
// HTTP → TCP 9100; `bridgeUrl` vazio = ponte desligada (diálogo/USB).
export type PrintSettings = {
  paperWidth: 58 | 80;
  autoPrint: boolean;
  bridgeUrl: string;
  printerHost: string;
  printerPort: number;
  bridgeToken: string;
};
export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  paperWidth: 80,
  autoPrint: false,
  bridgeUrl: "",
  printerHost: "",
  printerPort: 9100,
  bridgeToken: "",
};

const printText = (value: unknown) => (typeof value === "string" ? value.trim() : "");

// Banco antigo sem a migração 10 (ou coluna nula) → null, e o consumo faz
// `?? DEFAULT_PRINT_SETTINGS`. Objeto parcial/estranho vira os defaults em
// vez de quebrar o KDS - mesmo molde de normalizeQrStyle.
export function normalizePrintSettings(value: unknown): PrintSettings | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const printerPort = Number(raw.printerPort);
  return {
    paperWidth: raw.paperWidth === 58 ? 58 : 80,
    autoPrint: raw.autoPrint === true,
    bridgeUrl: printText(raw.bridgeUrl),
    printerHost: printText(raw.printerHost),
    printerPort:
      Number.isInteger(printerPort) && printerPort >= 1 && printerPort <= 65535
        ? printerPort
        : 9100,
    bridgeToken: printText(raw.bridgeToken),
  };
}

// S8 (migração 11, jsonb `restaurants.security_settings`): régua anti-fraude.
// Mesmo molde de PrintSettings - 1 coluna, 1 tier na cadeia de select (D14).
export type SecuritySettings = {
  requireGps: boolean;
  latitude: number | null;
  longitude: number | null;
  maxDistanceMeters: number;
  highValueThreshold: number;
};

export const DEFAULT_SECURITY_SETTINGS: SecuritySettings = {
  requireGps: false,
  latitude: null,
  longitude: null,
  maxDistanceMeters: 100,
  highValueThreshold: 150,
};

const coord = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

// Banco sem a migração 11 (ou coluna nula) → null, e o consumo faz
// `?? DEFAULT_SECURITY_SETTINGS`. Objeto parcial vira defaults campo a campo.
export function normalizeSecuritySettings(value: unknown): SecuritySettings | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const distance = Number(raw.maxDistanceMeters);
  // `null`/ausente = não configurado (default 150); `0` é válido e desliga a
  // régua de valor (D17), então não pode cair no default.
  const threshold =
    raw.highValueThreshold === null || raw.highValueThreshold === undefined
      ? Number.NaN
      : Number(raw.highValueThreshold);
  return {
    requireGps: raw.requireGps === true,
    latitude: coord(raw.latitude),
    longitude: coord(raw.longitude),
    maxDistanceMeters:
      Number.isFinite(distance) && distance > 0
        ? distance
        : DEFAULT_SECURITY_SETTINGS.maxDistanceMeters,
    highValueThreshold: Number.isFinite(threshold)
      ? threshold
      : DEFAULT_SECURITY_SETTINGS.highValueThreshold,
  };
}

// S10 - Pagamentos e Checkout (migração 14). Espelha os CHECKs de
// restaurant_payment_configs / payment_transactions / bills: se o union mudar
// no banco, muda aqui junto (typecheck no one).
export type PaymentMethod = "pix" | "credit_card" | "debit_card" | "cash" | "meal_voucher";

export type PaymentStatus =
  | "pending"
  | "processing"
  | "approved"
  | "rejected"
  | "refunded"
  | "cancelled";

export type IntegrationType =
  | "static_pix"
  | "mercadopago"
  | "itau_oauth"
  | "inter_oauth"
  | "manual"
  // Migração 48: maquininha (cartão) - baixa pendente até o webhook/polling
  // confirmar no provedor (mesmo molde do Pix dinâmico).
  | "mercadopago_point"
  | "pagarme_connect";

/** Provedor de maquininha (migração 48). null = baixa manual de cartão. */
export type CardMachineProvider = "mercadopago_point" | "pagarme_connect";

export type DiscountType = "percentage" | "fixed";
export type BillStatus = "aberta" | "quitada" | "cancelled";
export type BillScope = "mesa" | "pessoa";

// Config não-sensível da loja (1 linha por restaurante). O segredo de
// gateway (D8) fica em private.payment_secrets e nunca chega aqui.
export type PaymentConfig = {
  activeIntegration: IntegrationType;
  staticPixKey: string | null;
  staticPixHolder: string | null;
  staticPixCity: string | null;
  mpPublicKey: string | null;
  serviceFeeEnabled: boolean;
  serviceFeePercentage: number;
  tipEnabled: boolean;
  // Migração 48: maquininha (cartão). Segredo (SK do Pagar.me) fica em
  // private.card_secrets e nunca chega aqui - só a PRESENÇA via config_status.
  cardProvider: CardMachineProvider | null;
  cardTerminalId: string | null;
  cardDeviceSerials: string[];
};

export const DEFAULT_PAYMENT_CONFIG: PaymentConfig = {
  activeIntegration: "static_pix",
  staticPixKey: null,
  staticPixHolder: null,
  staticPixCity: null,
  mpPublicKey: null,
  serviceFeeEnabled: true,
  serviceFeePercentage: 10,
  tipEnabled: true,
  cardProvider: null,
  cardTerminalId: null,
  cardDeviceSerials: [],
};

// Linha de auditoria de cada recebimento (Fase 3/5 mostram a trilha).
export type PaymentTransaction = {
  id: string;
  billId: string;
  method: PaymentMethod;
  status: PaymentStatus;
  integration: IntegrationType;
  amount: number;
  receivedAmount: number | null;
  changeAmount: number | null;
  paidAt: string | null;
  createdAt: string;
};

// Cupom de desconto com código (gerenciado por dono/gerente, Fase 5).
export type Coupon = {
  id: string;
  code: string;
  discountType: DiscountType;
  discountValue: number;
  minOrderValue: number;
  maxDiscountAmount: number | null;
  validFrom: string;
  validUntil: string;
  usageLimit: number | null;
  timesUsed: number;
  isActive: boolean;
};

// Conta devolvida pela RPC (_bill_payload): a composição gravada no servidor
// (D4) - a UI corrige o rascunho local com ela.
export type BillSummary = {
  billId: string;
  status: BillStatus;
  scope: BillScope;
  customerName: string | null;
  subtotal: number;
  serviceFee: number;
  discount: number;
  tip: number;
  total: number;
  paidAmount: number;
  change: number;
};

// Chip de localização no cabeçalho do cardápio (D8): nada aqui trava a tela,
// `outside` é o único estado que desliga o envio do pedido.
export type GpsState = "checking" | "inside" | "outside" | "unverified";
// S9 (D32): motivo do último fecho, só lido enquanto `active === false`.
// `idle` = relógio de 15 min (cron/aparelho), `self` = cliente encerrou no
// modal, `manual` = liberada pelo Caixa (ou fecho de conta). `null` em mesa
// que nunca teve sessão nesta visita.
export type TableSessionCloseReason = "idle" | "self" | "manual";
// S9 (D24): `expiresAt` é o relógio de ociosidade (`session_expires_at`, 15
// min a partir da abertura). `null` = sem relógio: mesa livre, liberada ou
// comanda que já pediu (D27).
export type TableSession = {
  active: boolean;
  openedBy: string;
  openedAt: string | null;
  expiresAt?: string | null;
  closeReason?: TableSessionCloseReason | null;
};

// S8 no demo: posição simulada no "Sandbox" da rota QR do Casa do Pátio. Sem
// isso os três estados do chip só seriam testáveis com localização real.
export type GpsSimulation = "inside" | "outside" | "denied";
export type DemoSecurity = {
  requireGps: boolean;
  simulate: GpsSimulation;
  highValueThreshold: number;
};
export const DEFAULT_DEMO_SECURITY: DemoSecurity = {
  requireGps: false,
  simulate: "inside",
  highValueThreshold: 150,
};
// Coordenada fictícia do restaurante demo - dentro/fora dela simulam os chips.
export const DEMO_VENUE = { latitude: -23.5505, longitude: -46.6333 };

export function normalizeDemoSecurity(value: unknown): DemoSecurity {
  if (!value || typeof value !== "object") return DEFAULT_DEMO_SECURITY;
  const raw = value as Record<string, unknown>;
  const threshold = Number(raw.highValueThreshold);
  return {
    requireGps: raw.requireGps === true,
    simulate:
      raw.simulate === "outside" || raw.simulate === "denied"
        ? (raw.simulate as GpsSimulation)
        : "inside",
    highValueThreshold: Number.isFinite(threshold)
      ? threshold
      : DEFAULT_DEMO_SECURITY.highValueThreshold,
  };
}

export const money = (value: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);

export const orderTotal = (order: Order) =>
  order.items.reduce((sum, item) => sum + item.price * item.quantity, 0);

export const initialProducts: Product[] = [
  {
    id: "p1",
    name: "Burger da Casa",
    description: "Blend 180g, queijo cheddar, cebola caramelizada e molho especial no pão brioche.",
    price: 38.9,
    category: "Lanches",
    image: "/images/burger-house.webp",
    popular: true,
    available: true,
    stockQty: null,
    windows: [],
  },
  {
    id: "p2",
    name: "Classic Smash",
    description: "Dois smash burgers, queijo americano, picles e maionese da casa.",
    price: 34.9,
    category: "Lanches",
    image: "/images/burger-smash.webp",
    available: true,
    stockQty: null,
    windows: [],
  },
  {
    id: "p3",
    name: "Crispy Chicken",
    description: "Frango crocante, salada fresca, maionese de ervas e pão macio.",
    price: 36.9,
    category: "Lanches",
    image: "/images/chicken.webp",
    available: true,
    stockQty: null,
    windows: [],
  },
  {
    id: "p4",
    name: "Limonada da Casa",
    description: "Limão espremido na hora, hortelã fresca e um toque de gengibre.",
    price: 14.9,
    category: "Bebidas",
    image: "/images/lemonade.webp",
    available: true,
    stockQty: null,
    windows: [],
  },
  {
    id: "p5",
    name: "Brownie com Sorvete",
    description: "Brownie quentinho de chocolate com uma bola de sorvete de baunilha.",
    price: 24.9,
    category: "Sobremesas",
    image: "/images/brownie.webp",
    available: true,
    stockQty: null,
    windows: [],
  },
  {
    id: "p6",
    name: "Combo da Casa",
    description: "Nosso Burger da Casa com batatas crocantes e limonada.",
    price: 54.9,
    category: "Combos",
    image: "/images/combo.webp",
    available: true,
    stockQty: null,
    windows: [],
  },
];

// S5 (D13): pares demo do "Casa do Pátio" - o QR demo mostra a feature sem
// banco. Ids batem com `initialProducts` acima (p1 Burger → p4 Limonada +
// p5 Brownie; p3 Crispy → p4 Limonada).
export const initialSuggestions: ProductSuggestion[] = [
  { productId: "p1", suggestedId: "p4", position: 0 },
  { productId: "p1", suggestedId: "p5", position: 1 },
  { productId: "p3", suggestedId: "p4", position: 0 },
];

// Normalização na leitura (S5): par cujo produto de origem ou sugerido não
// existe mais na lista é ignorado - defesa extra além do `on delete cascade`.
export function groupSuggestions(
  rows: ProductSuggestion[],
  products: Product[],
): Record<string, string[]> {
  const known = new Set(products.map((product) => product.id));
  const grouped: Record<string, string[]> = {};
  for (const row of rows) {
    if (!known.has(row.productId) || !known.has(row.suggestedId)) continue;
    const list = grouped[row.productId];
    if (list) list.push(row.suggestedId);
    else grouped[row.productId] = [row.suggestedId];
  }
  return grouped;
}

const ago = (minutes: number) => Date.now() - minutes * 60_000;
export const initialOrders: Order[] = [
  {
    id: "1048",
    table: 4,
    name: "João",
    status: "received",
    createdAt: ago(4),
    items: [
      {
        id: "i1",
        productId: "p1",
        name: "Burger da Casa",
        price: 44.9,
        quantity: 1,
        extras: ["Bacon extra"],
        note: "Sem cebola, por favor",
        doneness: "Ao ponto",
      },
      {
        id: "i2",
        productId: "p4",
        name: "Limonada da Casa",
        price: 14.9,
        quantity: 1,
        extras: [],
        note: "",
      },
    ],
  },
  {
    id: "1047",
    table: 4,
    name: "Maria",
    status: "preparing",
    createdAt: ago(12),
    items: [
      {
        id: "i3",
        productId: "p2",
        name: "Classic Smash",
        price: 34.9,
        quantity: 1,
        extras: [],
        note: "Bem passado",
      },
      {
        id: "i4",
        productId: "p5",
        name: "Brownie com Sorvete",
        price: 24.9,
        quantity: 1,
        extras: [],
        note: "",
      },
    ],
  },
  {
    id: "1046",
    table: 7,
    name: "Pedro",
    status: "ready",
    createdAt: ago(21),
    items: [
      {
        id: "i5",
        productId: "p6",
        name: "Combo da Casa",
        price: 54.9,
        quantity: 1,
        extras: [],
        note: "",
      },
    ],
  },
  {
    id: "1045",
    table: 2,
    name: "Luiza",
    status: "received",
    createdAt: ago(8),
    items: [
      {
        id: "i6",
        productId: "p3",
        name: "Crispy Chicken",
        price: 36.9,
        quantity: 2,
        extras: [],
        note: "Molho à parte",
      },
    ],
  },
];
