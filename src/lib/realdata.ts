import { supabase } from "./backend";
import {
  DEFAULT_PAYMENT_CONFIG,
  DEFAULT_PRINT_SETTINGS,
  normalizePrintSettings,
  normalizeSecuritySettings,
  orderTotal,
  type BillScope,
  type BillSummary,
  type CatalogExtra,
  type Coupon,
  type DiscountType,
  type Extra,
  type IntegrationType,
  type Order,
  type OrderItem,
  type PaymentConfig,
  type PaymentMethod,
  type PrintSettings,
  type Product,
  type ProductSuggestion,
  type QrStyle,
  type Role,
  type SecuritySettings,
  type Status,
  type Table,
  type TableSession,
} from "../data";
import { generatePin } from "./security";
import { round2 } from "./closing";
import { normalizeRestaurant, type Restaurant } from "./auth";
import { normalizeWindows } from "./schedule";
import {
  canVerify,
  tableLimit,
  tableLimitMessage,
  trialEndsIn,
  verifyMessage,
  verifyResultOutcome,
  type VerifyOutcome,
} from "./subscription";
import { normalizeTheme, type ThemeSettings } from "./theme";
import type { SocialLinks } from "./profile";
import { normalizeIssuer, type Issuer } from "./issuer";
import type { ReceiptData } from "./receipt";
import { isSafeStorageFolder, prepareImageFile } from "./media";

export type Category = { id: string; name: string; position: number };
export type TeamMember = {
  userId: string;
  name: string;
  email: string;
  role: Role;
  self: boolean;
};

const num = (value: unknown) => Number(value ?? 0);

// O segredo do QR é sempre um uuid; uma chave malformada não pode chegar ao
// RPC (o Postgres devolveria 22P02 em vez de invalid_qr_key).
const QR_KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PUBLIC_RESTAURANT_FIELDS = "id, name, slug, city";
const PUBLIC_IDENTITY_FIELDS = "logo_url, banner_url, theme_color, published";
const PUBLIC_PROFILE_FIELDS = "description, hours, address, phone";
const PUBLIC_BRAND_FIELDS = `${PUBLIC_RESTAURANT_FIELDS}, ${PUBLIC_IDENTITY_FIELDS}, ${PUBLIC_PROFILE_FIELDS}, theme`;
const PUBLIC_LEGACY_FIELDS = `${PUBLIC_RESTAURANT_FIELDS}, ${PUBLIC_IDENTITY_FIELDS}`;
// S8 (D18): o visitante do cardápio enxerga a régua anti-fraude - o endereço já
// é público e a coordenada não acrescenta vazamento novo. Banco sem a 11 cai
// no tier de baixo e o cardápio segue com os defaults.
const PUBLIC_SECURITY_FIELDS = `${PUBLIC_BRAND_FIELDS}, security_settings`;
// Migração 37: CEP e redes sociais na página pública. Banco antigo cai no tier
// de baixo e o cardápio continua funcionando sem esses campos.
const PUBLIC_PROFILE_SOCIAL_FIELDS = `${PUBLIC_SECURITY_FIELDS}, cep, social_links`;

export async function fetchPublicRestaurant(slug: string): Promise<Restaurant | null> {
  const client = supabase;
  if (!client) return null;
  const query = (fields: string) =>
    client.from("restaurants_public").select(fields).eq("slug", slug).maybeSingle();
  let { data, error } = await query(PUBLIC_PROFILE_SOCIAL_FIELDS);
  // Banco sem a migração 37_perfil_redes_tv_branding.sql ainda.
  if (error) ({ data, error } = await query(PUBLIC_SECURITY_FIELDS));
  // Banco sem a migração 11_seguranca_comanda.sql ainda.
  if (error) ({ data, error } = await query(PUBLIC_BRAND_FIELDS));
  // Banco sem a migração 03_perfil_publico.sql ainda.
  if (error) ({ data, error } = await query(PUBLIC_LEGACY_FIELDS));
  // Banco sem a migração 02_identidade_publicacao.sql ainda.
  if (error) ({ data, error } = await query(PUBLIC_RESTAURANT_FIELDS));
  if (error || !data) return null;
  return normalizeRestaurant(data as unknown as Record<string, unknown>);
}

// Identidade visual e perfil público do cardápio: logo, banner, cor, QR,
// sobre, horário, endereço, telefone e tema do cardápio (S2). Campos
// ausentes no input não são tocados (update parcial).
export async function updateRestaurantBrand(input: {
  restaurantId: string;
  logoUrl?: string;
  bannerUrl?: string;
  themeColor?: string;
  qrStyle?: QrStyle;
  description?: string;
  hours?: string;
  address?: string;
  city?: string;
  phone?: string;
  cep?: string;
  socialLinks?: SocialLinks;
  theme?: ThemeSettings;
}): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const payload: Record<string, unknown> = {};
  if (input.logoUrl !== undefined) payload.logo_url = input.logoUrl;
  if (input.bannerUrl !== undefined) payload.banner_url = input.bannerUrl;
  if (input.themeColor !== undefined) payload.theme_color = input.themeColor;
  if (input.qrStyle !== undefined) payload.qr_style = input.qrStyle;
  if (input.description !== undefined) payload.description = input.description;
  if (input.hours !== undefined) payload.hours = input.hours;
  if (input.address !== undefined) payload.address = input.address;
  if (input.city !== undefined) payload.city = input.city;
  if (input.phone !== undefined) payload.phone = input.phone;
  if (input.cep !== undefined) payload.cep = input.cep;
  if (input.socialLinks !== undefined) payload.social_links = input.socialLinks;
  if (input.theme !== undefined) payload.theme = input.theme;
  if (!Object.keys(payload).length) return null;
  const { data, error } = await supabase
    .from("restaurants")
    .update(payload)
    .eq("id", input.restaurantId)
    .select("id");
  if (error) return error.message;
  if (!data?.length) return "Você não tem permissão para editar este restaurante.";
  return null;
}

// S7: preferências de impressão do KDS (largura do papel + auto-print),
// jsonb `restaurants.print_settings` (migração 10). Mesmo molde de
// updateRestaurantBrand: escrita parcial com .select() para o RLS devolver
// "sem permissão" em vez de fingir que salvou.
export async function updatePrintSettings(
  restaurantId: string,
  settings: PrintSettings,
): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const normalized = normalizePrintSettings(settings) ?? DEFAULT_PRINT_SETTINGS;
  const payload = {
    paperWidth: normalized.paperWidth,
    autoPrint: normalized.autoPrint,
    bridgeUrl: normalized.bridgeUrl,
    printerHost: normalized.printerHost,
    printerPort: normalized.printerPort,
    bridgeToken: normalized.bridgeToken,
  };
  const { data, error } = await supabase
    .from("restaurants")
    .update({ print_settings: payload })
    .eq("id", restaurantId)
    .select("id");
  if (error) return error.message;
  if (!data?.length) return "Você não tem permissão para editar este restaurante.";
  return null;
}

// S7: lê as preferências de impressão do KDS (largura do papel + auto-print +
// ponte de rede). Normaliza para que linhas antigas do jsonb ganhem os defaults
// da ponte sem precisar de migração.
export async function fetchPrintSettings(restaurantId: string): Promise<PrintSettings | null> {
  const client = supabase;
  if (!client) return null;
  const { data, error } = await client
    .from("restaurants")
    .select("print_settings")
    .eq("id", restaurantId)
    .maybeSingle();
  if (error || !data) return null;
  return normalizePrintSettings(data.print_settings);
}

// S8: régua anti-fraude (raio GPS + alerta de alto valor), jsonb
// `restaurants.security_settings` (migração 11). Mesmo molde de
// updatePrintSettings: normaliza na hora de gravar e devolve string de erro.
export async function updateSecuritySettings(
  restaurantId: string,
  settings: SecuritySettings,
): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const normalized = normalizeSecuritySettings(settings) ?? settings;
  const payload = {
    requireGps: normalized.requireGps === true,
    latitude: normalized.latitude,
    longitude: normalized.longitude,
    maxDistanceMeters: normalized.maxDistanceMeters,
    highValueThreshold: normalized.highValueThreshold,
  };
  const { data, error } = await supabase
    .from("restaurants")
    .update({ security_settings: payload })
    .eq("id", restaurantId)
    .select("id");
  if (error) return error.message;
  if (!data?.length) return "Você não tem permissão para editar este restaurante.";
  return null;
}

// Publicar = o cardápio sai do rascunho e passa a valer no endereço público.
export async function setMenuPublished(
  restaurantId: string,
  published: boolean,
): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const { data, error } = await supabase
    .from("restaurants")
    .update({ published })
    .eq("id", restaurantId)
    .select("id");
  if (error) return error.message;
  if (!data?.length) return "Você não tem permissão para publicar este cardápio.";
  return null;
}

// Upload para o bucket público "assets" (caminho {restaurantId}/arquivo).
// Toda imagem passa pelo pipeline seguro (assinatura + reencode WebP +
// ajuste de qualidade) antes de tocar o Storage; o nome original é descartado.
export async function uploadRestaurantAsset(input: {
  restaurantId: string;
  file: File;
  kind: "logo" | "banner" | "product" | "avatar";
}): Promise<{ url: string; notice?: string } | { error: string }> {
  if (!supabase) return { error: "Serviço não configurado. Fale com o suporte." };
  if (!isSafeStorageFolder(input.restaurantId)) {
    return { error: "Restaurante inválido para envio de imagem." };
  }
  const prepared = await prepareImageFile(input.file, { kind: input.kind });
  if ("error" in prepared) return { error: prepared.error };
  const path = `${input.restaurantId}/${input.kind}-${crypto.randomUUID()}.webp`;
  const { error } = await supabase.storage.from("assets").upload(path, prepared.file, {
    cacheControl: "3600",
    upsert: false,
    contentType: "image/webp",
  });
  if (error) {
    if (/row-level security|policy/i.test(error.message))
      return { error: "Você não tem permissão para enviar imagens deste restaurante." };
    if (/mime|not supported|invalid/i.test(error.message))
      return {
        error:
          "O Storage recusou o formato WebP. Aplique a migração 46 no Supabase e tente novamente.",
      };
    return { error: error.message };
  }
  const { data } = supabase.storage.from("assets").getPublicUrl(path);
  return { url: data.publicUrl, notice: prepared.notice };
}

export async function fetchCategories(restaurantId: string): Promise<Category[]> {
  if (!supabase) return [];
  const { data } = await supabase
    .from("categories")
    .select("id, name, position")
    .eq("restaurant_id", restaurantId)
    .order("position");
  return (data ?? []) as Category[];
}

// S4: colunas de estoque e agenda só existem depois da migração 07.
// `compare_at_price` (migração 34) é o preço "de"/riscado - display only.
const PRODUCT_FIELDS = "id, name, description, price, image, popular, available, position";
const PRODUCT_STOCK_FIELDS = `${PRODUCT_FIELDS}, stock_qty, schedule, compare_at_price`;
// P2 (migração 40): rota do produto. Banco sem a 40 cai no select de estoque
// acima (rota vira "cozinha" - conservador, a cozinha continua vendo tudo).
const PRODUCT_ROUTE_FIELDS = `${PRODUCT_STOCK_FIELDS}, route`;
// Migração 43: tempo de preparo por produto (opcional).
const PRODUCT_SOCIAL_FIELDS = `${PRODUCT_ROUTE_FIELDS}, prep_time_min`;

export async function fetchProducts(restaurantId: string): Promise<Product[]> {
  const client = supabase;
  if (!client) return [];
  const run = (fields: string) =>
    client
      .from("products")
      .select(`${fields}, category:categories(name)`)
      .eq("restaurant_id", restaurantId)
      .order("position");

  // Cadeia de fallback (mesmo padrão de fetchMembership/fetchAdminRestaurants):
  // banco sem o 07 não pode deixar o cardápio inteiro em branco - só perde os
  // campos novos, que caem em `stockQty: null` / `windows: []` (D1/D2).
  let { data, error } = await run(PRODUCT_SOCIAL_FIELDS);
  if (error) ({ data, error } = await run(PRODUCT_ROUTE_FIELDS));
  if (error) ({ data } = await run(PRODUCT_STOCK_FIELDS));
  if (error) ({ data } = await run(PRODUCT_FIELDS));
  return ((data ?? []) as unknown as ProductRow[]).map((row) => {
    const category = Array.isArray(row.category) ? row.category[0] : row.category;
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      price: num(row.price),
      image: row.image,
      popular: Boolean(row.popular),
      available: Boolean(row.available),
      category: category?.name ?? "",
      // `int >= 0` senão `null`: a linha pode vir sem a coluna (fallback acima)
      // ou com um valor que o form nunca teria escrito.
      stockQty:
        typeof row.stock_qty === "number" && Number.isInteger(row.stock_qty) && row.stock_qty >= 0
          ? row.stock_qty
          : null,
      windows: normalizeWindows(row.schedule),
      // Migração 34 (opcional): ausente/negativo vira `null` (sem riscado).
      compareAtPrice:
        typeof row.compare_at_price === "number" &&
        Number.isFinite(row.compare_at_price) &&
        row.compare_at_price > 0
          ? row.compare_at_price
          : null,
      // P2 (migração 40): ausente (banco sem a coluna) = cozinha.
      route: row.route === "balcao" ? "balcao" : "cozinha",
      // Migração 43: tempo estimado de preparo (opcional).
      prepTimeMin:
        typeof (row as { prep_time_min?: unknown }).prep_time_min === "number" &&
        Number.isFinite((row as { prep_time_min?: number }).prep_time_min)
          ? Number((row as { prep_time_min?: number }).prep_time_min)
          : null,
    };
  });
}

type ProductRow = {
  id: string;
  name: string;
  description: string;
  price: number;
  image: string;
  popular: boolean | null;
  available: boolean;
  position: number;
  category: { name: string } | { name: string }[] | null;
  stock_qty?: number | null;
  schedule?: unknown;
  compare_at_price?: number | null;
  route?: string | null;
};

// S5: pares de venda cruzada, ordenados por `position` - a ordem é o que o
// pop-up do cliente respeita (D9). Sem migração 08 aplicada o select falha,
// `data` vem null e o cardápio simplesmente segue sem sugestões.
export async function fetchSuggestions(restaurantId: string): Promise<ProductSuggestion[]> {
  if (!supabase) return [];
  const { data } = await supabase
    .from("product_suggestions")
    .select("product_id, suggested_id, position")
    .eq("restaurant_id", restaurantId)
    .order("position");
  return ((data ?? []) as { product_id: string; suggested_id: string; position: number }[]).map(
    (row) => ({
      productId: row.product_id,
      suggestedId: row.suggested_id,
      position: num(row.position),
    }),
  );
}

// S8 (D13): as 3 colunas de sessão entram só na frente da cadeia - banco sem a
// migração 11 perde o gate de PIN, não a lista de mesas. `session_active` vem
// pelo canal `menu-tables`/`panel-tables` que já existe (mesma tabela).
// S9 (D35): as 2 colunas do relógio entram na mesma cadeia - banco sem a
// migração 12 cai no fallback de 5 campos e desliga o gate (a ordem de
// publicação é migração primeiro, front depois).
const TABLE_FIELDS = "id, number, seats, location, active";
const TABLE_SESSION_FIELDS = `${TABLE_FIELDS}, session_active, session_opened_by, session_opened_at, session_expires_at, session_close_reason`;
// S11: `qr_secret` só existe depois da migração 16. Se o banco ainda não tem,
// o `run` abaixo cai no erro e a leitura recai para os campos antigos - o QR
// sai sem a chave e o `open` entra no modo legado (fail-open, como o gate).
const TABLE_QR_FIELDS = `${TABLE_SESSION_FIELDS}, qr_secret`;
// Migração 47: coluna is_counter. O painel pede includeCounter=true para
// localizar a linha técnica do balcão; cliente/QR e demais telas continuam
// recebendo só mesas físicas (também filtradas pela RLS para anon).
const TABLE_COUNTER_FIELDS = `${TABLE_QR_FIELDS}, is_counter`;

export async function fetchTables(
  restaurantId: string,
  options?: { includeCounter?: boolean },
): Promise<Table[]> {
  const client = supabase;
  if (!client) return [];
  const includeCounter = options?.includeCounter === true;
  const run = (fields: string) =>
    client
      .from("restaurant_tables")
      .select(fields)
      .eq("restaurant_id", restaurantId)
      .order("number");
  // Público/QR: lê is_counter quando existe para filtrar a linha técnica mesmo
  // quando o chamador é membro autenticado (a RLS só a esconde de não-membros).
  // `TABLE_SESSION_FIELDS` já tem grant por coluna para anon; is_counter ganhou
  // a mesma grant na migração 47.
  const TABLE_COUNTER_PUBLIC_FIELDS = `${TABLE_SESSION_FIELDS}, is_counter`;
  const chain = includeCounter
    ? [
        TABLE_COUNTER_FIELDS,
        TABLE_QR_FIELDS,
        TABLE_COUNTER_PUBLIC_FIELDS,
        TABLE_SESSION_FIELDS,
        TABLE_FIELDS,
      ]
    : [TABLE_COUNTER_PUBLIC_FIELDS, TABLE_QR_FIELDS, TABLE_SESSION_FIELDS, TABLE_FIELDS];
  let result = await run(chain[0]);
  for (let index = 1; index < chain.length && result.error; index += 1) {
    result = await run(chain[index]);
  }
  const rows = (result.data ?? []) as unknown as TableRow[];
  return rows
    .filter((row) => includeCounter || row.is_counter !== true)
    .map((row) => ({
      uid: row.id,
      id: row.number,
      seats: row.seats,
      location: row.location,
      active: row.active,
      isCounter: row.is_counter === true,
      session: row.session_active === undefined ? null : sessionOf(row),
      secret: row.qr_secret ?? null,
    }));
}

type TableRow = {
  id: string;
  number: number;
  seats: number;
  location: string;
  active: boolean;
  is_counter?: boolean;
  session_active?: boolean;
  session_opened_by?: string | null;
  session_opened_at?: string | null;
  session_expires_at?: string | null;
  session_close_reason?: string | null;
  qr_secret?: string | null;
};

function sessionOf(row: TableRow): TableSession {
  const closeReason = row.session_close_reason;
  return {
    active: row.session_active === true,
    openedBy: row.session_opened_by ?? "",
    openedAt: row.session_opened_at ?? null,
    expiresAt: row.session_expires_at ?? null,
    closeReason:
      closeReason === "idle" || closeReason === "self" || closeReason === "manual"
        ? closeReason
        : null,
  };
}

type ExtraRow = {
  id: string;
  name: string;
  price: number;
  available?: boolean;
  product_extra_links: { product_id: string }[] | null;
};

const mapExtraRow = (row: ExtraRow): CatalogExtra & { available: boolean } => ({
  id: row.id,
  label: row.name,
  price: num(row.price),
  available: row.available !== false,
  productIds: (row.product_extra_links ?? []).map((link) => link.product_id),
});

// Fase 1 (item 1): catálogo do CLIENTE/garçom - só disponíveis, com os
// produtos que o oferecem (o front filtra por produto antes de mostrar).
export async function fetchExtras(restaurantId: string): Promise<CatalogExtra[]> {
  if (!supabase) return [];
  const { data } = await supabase
    .from("product_extras")
    .select("id, name, price, product_extra_links(product_id)")
    .eq("restaurant_id", restaurantId)
    .eq("available", true);
  return ((data ?? []) as ExtraRow[]).map(mapExtraRow);
}

// Lista COMPLETA para o CRUD do painel (inclusive os indisponíveis, que só a
// equipe vê - RLS da 01:462). `available` guia o toggle na lista.
export type AdminExtra = CatalogExtra & { available: boolean };

export async function fetchExtrasAdmin(restaurantId: string): Promise<AdminExtra[]> {
  if (!supabase) return [];
  const { data } = await supabase
    .from("product_extras")
    .select("id, name, price, available, product_extra_links(product_id)")
    .eq("restaurant_id", restaurantId)
    .order("name");
  return ((data ?? []) as ExtraRow[]).map(mapExtraRow);
}

// Insert (sem id) ou update (com id) de UM adicional do catálogo da loja.
// O unique (restaurant_id, name) da 01:95 vira mensagem amigável.
export async function saveExtra(input: {
  id?: string;
  restaurantId: string;
  name: string;
  price: number;
  available: boolean;
}): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const row = { name: input.name, price: input.price, available: input.available };
  const { error } = input.id
    ? await supabase.from("product_extras").update(row).eq("id", input.id)
    : await supabase.from("product_extras").insert({ ...row, restaurant_id: input.restaurantId });
  if (!error) return null;
  if (error.code === "23505") return "Já existe um adicional com esse nome.";
  return error.message;
}

// Excluir o adicional não mexe em pedido antigo: order_item_extras.extra_id
// é `on delete set null` (01:132) - a cópia de nome/preço fica.
export async function deleteExtra(id: string): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const { error } = await supabase.from("product_extras").delete().eq("id", id);
  return error ? error.message : null;
}

type OrderRow = {
  id: string;
  order_number: number;
  customer_name: string;
  customer_phone: string | null;
  status: Status;
  created_at: string;
  table: { number: number } | { number: number }[] | null;
  order_items: {
    id: string;
    product_id: string | null;
    name: string;
    unit_price: number;
    quantity: number;
    note: string;
    doneness: string | null;
    // P2 (migração 40): ausente no banco sem a coluna (tier de fallback).
    route?: string | null;
    order_item_extras: { name: string }[];
  }[];
  // S8: colunas novas só existem com a migração 11 (tier de fallback abaixo).
  requires_confirmation?: boolean;
  confirmation_reason?: string | null;
  gps_unverified?: boolean;
};

const ORDER_ITEMS_FIELDS = "id, product_id, name, unit_price, quantity, note, doneness";
const ORDER_SELECT = `id, order_number, customer_name, customer_phone, status, created_at,
  table:restaurant_tables(number),
  order_items(${ORDER_ITEMS_FIELDS},
    order_item_extras(name))`;

// S8 (módulo 3): o KDS precisa das flags de confirmação para acender o card
// amarelo. Banco sem a 11 cai no select de antes e os pedidos simplesmente
// continuam nascendo sem flag.
const ORDER_SELECT_SECURE = `${ORDER_SELECT}, requires_confirmation, confirmation_reason, gps_unverified`;

// P2 (migração 40): rota do item - select primário. Banco sem a 40 cai no
// select acima (item conta como cozinha - a cozinha continua vendo tudo).
const ORDER_SELECT_ROUTE_SECURE = `id, order_number, customer_name, customer_phone, status, created_at,
  table:restaurant_tables(number),
  order_items(${ORDER_ITEMS_FIELDS}, route,
    order_item_extras(name)), requires_confirmation, confirmation_reason, gps_unverified`;

function mapOrder(row: OrderRow): Order {
  const embeddedTable = Array.isArray(row.table) ? row.table[0] : row.table;
  return {
    id: String(row.order_number),
    uid: row.id,
    table: embeddedTable?.number ?? 0,
    name: row.customer_name,
    phone: row.customer_phone ?? undefined,
    status: row.status,
    createdAt: new Date(row.created_at).getTime(),
    requiresConfirmation: row.requires_confirmation === true,
    confirmationReason: row.confirmation_reason ?? "",
    gpsUnverified: row.gps_unverified === true,
    items: (row.order_items ?? []).map((item) => ({
      id: item.id,
      productId: item.product_id ?? "",
      name: item.name,
      price: num(item.unit_price),
      quantity: item.quantity,
      extras: (item.order_item_extras ?? []).map((extra) => extra.name),
      note: item.note,
      doneness: item.doneness ?? undefined,
      // P2 (migração 40): snapshot da rota - ausente (banco sem a coluna) = cozinha.
      route: item.route === "balcao" ? "balcao" : "cozinha",
    })),
  };
}

async function runOrderQuery(
  run: (fields: string) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<Order[]> {
  let { data, error } = await run(ORDER_SELECT_ROUTE_SECURE);
  if (error) ({ data, error } = await run(ORDER_SELECT_SECURE));
  if (error) ({ data } = await run(ORDER_SELECT));
  return ((data ?? []) as unknown as OrderRow[]).map(mapOrder);
}

export async function fetchOpenOrders(restaurantId: string): Promise<Order[]> {
  const client = supabase;
  if (!client) return [];
  return runOrderQuery((fields) =>
    client
      .from("orders")
      .select(fields)
      .eq("restaurant_id", restaurantId)
      .in("status", ["received", "preparing", "ready"])
      .order("created_at", { ascending: false }),
  );
}

// Fase 3: busca pedidos de delivery/retirada abertos (received/preparing/ready/dispatched)
export async function fetchOpenDeliveryOrders(restaurantId: string): Promise<Order[]> {
  const client = supabase;
  if (!client) return [];
  const { data, error } = await client
    .from("delivery_orders")
    .select(`
      id,
      restaurant_id,
      zone_id,
      customer_name,
      customer_phone,
      address,
      lat,
      lng,
      status,
      payment_type,
      payment_status,
      subtotal_cents,
      delivery_fee_cents,
      total_cents,
      change_for_cents,
      tracking_token,
      created_at,
      confirmed_at,
      ready_at,
      dispatched_at,
      delivered_at,
      cancelled_at,
      cancel_reason
    `)
    .eq("restaurant_id", restaurantId)
    .in("status", ["received", "preparing", "ready", "dispatched"])
    .order("created_at", { ascending: false });
  if (error || !data) return [];
  return (data as any[]).map(mapDeliveryOrder);
}

// Mapeia linha de delivery_orders para o tipo Order (compatível com o front)
function mapDeliveryOrder(row: any): Order {
  const zoneName = row.zone?.name ?? row.zone_name ?? "";
  const deliveryType = row.delivery_type ?? "delivery";
  return {
    id: row.id,
    uid: row.id, // delivery_orders usa id como PK, não tem uid separado
    table: 0, // delivery não tem mesa; 0 = entrega/retirada
    name: row.customer_name,
    phone: row.customer_phone,
    address: row.address ?? null,
    items: [], // itens não vêm no select simples; carrega via fetchDeliveryOrderItems se necessário
    status: row.status,
    createdAt: new Date(row.created_at).getTime(),
    total: row.total_cents / 100,
    paidAt: row.paid_at ? new Date(row.paid_at).getTime() : null,
    requiresConfirmation: false,
    confirmationReason: "",
    gpsUnverified: false,
    deliveryType,
    zoneName,
    paymentType: row.payment_type,
    paymentStatus: row.payment_status,
    trackingToken: row.tracking_token,
    changeForCents: row.change_for_cents,
  };
}

// Pedidos de um período para a análise financeira (produtos e horários de
// pico). Inclui os já pagos - o painel só usa pedidos abertos, então os
// quitados precisam vir daqui.
export async function fetchOrdersInRange(
  restaurantId: string,
  range: { from: string; to: string },
): Promise<Order[]> {
  const client = supabase;
  if (!client) return [];
  return runOrderQuery((fields) =>
    client
      .from("orders")
      .select(fields)
      .eq("restaurant_id", restaurantId)
      .gte("created_at", range.from)
      .lt("created_at", range.to)
      .order("created_at", { ascending: false })
      .limit(2000),
  );
}

// D-6 (auditoria 2026-10-29): a leitura do cliente do QR passa pela RPC
// `table_orders`, que exige o `qr_secret` da mesa (migração 20) - o select
// direto de `anon` não enxerga mais linhas. Com QR antigo/banco sem a
// migração 20 (RPC ausente), mantém o select direto como fail-open.
export async function fetchTableOrders(tableUid: string, qrKey?: string | null): Promise<Order[]> {
  const client = supabase;
  if (!client) return [];
  if (qrKey) {
    const { data, error } = await client.schema("private").rpc("table_orders", {
      p_table_id: tableUid,
      p_qr_key: qrKey,
    });
    if (!error) {
      const raw = (data ?? {}) as { ok?: boolean; orders?: unknown[] };
      return raw.ok === true ? ((raw.orders ?? []) as unknown as OrderRow[]).map(mapOrder) : [];
    }
    // Só o "função não existe" cai no select direto (banco sem a migração 20).
    if (!isMissingRpc(error)) return [];
  }
  return runOrderQuery((fields) =>
    client
      .from("orders")
      .select(fields)
      .eq("table_id", tableUid)
      .in("status", ["received", "preparing", "ready"])
      .order("created_at", { ascending: false }),
  );
}

// ---------------------------------------------------------- Fase 1 (item 2): TV de pedidos
// A TV (/tv/:token) é leitura pública sem login: o anon não tem select de
// orders, então tudo vem da RPC `tv_orders` (migração 28). Três desfechos
// distintos para a tela tratar: dado ok, token inválido (tela fixa, sem
// retry automático) e falha de rede/banco (banner + reconexão sozinha).

export type TvOrder = {
  number: number;
  label: string;
  status: "received" | "preparing" | "ready";
  statusChangedAt: number;
  // Migração 38: mesa e primeiro nome separados - o card mostra os dois em
  // vez de escolher um (o `label` antigo caía em "Mesa N" só quando não
  // havia nome). Ausentes em banco sem a migração → null, e a TV usa o
  // `label` de sempre.
  table?: number | null;
  name?: string | null;
};

export type TvBrand = {
  logoUrl: string;
  bannerUrl: string;
  themeColor: string;
  theme: ThemeSettings;
  city: string;
};

export type TvSnapshot = {
  restaurant: string;
  hold: number;
  orders: TvOrder[];
  // Migração 37: identidade do restaurante para a TV usar a mesma cara da
  // página pública. Ausente em banco antigo -> TV cai no tema escuro atual.
  brand?: TvBrand | null;
};

export type TvFetchResult =
  | { kind: "ok"; snapshot: TvSnapshot }
  | { kind: "invalid" }
  | { kind: "offline" };

export async function fetchTvOrders(token: string): Promise<TvFetchResult> {
  const client = supabase;
  if (!client) return { kind: "offline" };
  try {
    const { data, error } = await client.schema("private").rpc("tv_orders", {
      p_token: token,
    });
    if (error) return { kind: "offline" };
    const raw = (data ?? {}) as {
      ok?: boolean;
      restaurant?: string;
      hold?: number;
      orders?: {
        number?: number;
        label?: string;
        table?: number | string | null;
        name?: string | null;
        status?: string;
        status_changed_at?: string;
      }[];
      brand?: {
        logo_url?: string;
        banner_url?: string;
        theme_color?: string;
        theme?: unknown;
        city?: string;
      } | null;
    };
    if (raw.ok !== true) return { kind: "invalid" };
    return {
      kind: "ok",
      snapshot: {
        restaurant: String(raw.restaurant ?? ""),
        // Faixa do check da migração 28 (10..600); default defensivo 60.
        hold: Math.min(600, Math.max(10, Number(raw.hold) || 60)),
        orders: (raw.orders ?? []).map((row) => ({
          number: Number(row.number),
          label: String(row.label ?? ""),
          status: row.status === "preparing" || row.status === "ready" ? row.status : "received",
          statusChangedAt: Date.parse(String(row.status_changed_at ?? "")) || Date.now(),
          // Migração 38: banco antigo não devolve os campos → null (a TV
          // mantém o `label`). Número vindo como string também é aceito.
          table: row.table != null && Number.isFinite(Number(row.table)) ? Number(row.table) : null,
          name: row.name != null ? String(row.name) : null,
        })),
        brand:
          raw.brand && typeof raw.brand === "object"
            ? {
                logoUrl: String(raw.brand.logo_url ?? ""),
                bannerUrl: String(raw.brand.banner_url ?? ""),
                themeColor: String(raw.brand.theme_color || "#1e4433"),
                theme: normalizeTheme(raw.brand.theme),
                city: String(raw.brand.city ?? ""),
              }
            : null,
      },
    };
  } catch {
    return { kind: "offline" };
  }
}

// Fase 3 (item 5): TV de delivery/retirada - a mesma TV de pedidos, mas o
// canal de delivery. O anon não tem select de delivery_orders, então a RPC
// `private.tv_delivery_orders` (migração 32) devolve só o recorte seguro:
// número, primeiro nome, status traduzido, canal e zona.
export type TvDeliveryOrder = {
  orderId: string;
  label: string;
  status: "received" | "preparing" | "ready";
  statusChangedAt: number;
  channel: "delivery" | "takeout";
  zone: string | null;
};

export type TvDeliveryFetchResult =
  | { kind: "ok"; orders: TvDeliveryOrder[] }
  | { kind: "invalid" }
  | { kind: "offline" };

export async function fetchTvDeliveryOrders(token: string): Promise<TvDeliveryFetchResult> {
  const client = supabase;
  if (!client) return { kind: "offline" };
  try {
    const { data, error } = await client.schema("private").rpc("tv_delivery_orders", {
      p_token: token,
    });
    if (error) return { kind: "offline" };
    const raw = (data ?? {}) as {
      ok?: boolean;
      error?: string;
      orders?: {
        order_id?: string;
        label?: string;
        status?: string;
        status_changed_at?: string;
        channel?: string;
        zone?: string | null;
      }[];
    };
    if (raw.ok !== true) return { kind: "invalid" };
    return {
      kind: "ok",
      orders: (raw.orders ?? []).map((row) => ({
        orderId: String(row.order_id ?? ""),
        label: String(row.label ?? ""),
        status:
          row.status === "preparing" || row.status === "ready" ? row.status : ("received" as const),
        statusChangedAt: Date.parse(String(row.status_changed_at ?? "")) || Date.now(),
        channel: row.channel === "takeout" ? "takeout" : "delivery",
        zone: typeof row.zone === "string" && row.zone ? row.zone : null,
      })),
    };
  } catch {
    return { kind: "offline" };
  }
}

// Gestão da TV na aba "TV de pedidos" do Operations: config + token. A
// coluna existe só com a migração 28 - select dela falha no banco antigo e
// a aba avisa em vez de travar.
export type TvConfig = { token: string | null; hold: number };

export async function fetchTvConfig(restaurantId: string): Promise<TvConfig | null> {
  const client = supabase;
  if (!client) return null;
  const { data, error } = await client
    .from("restaurants")
    .select("tv_token, tv_ready_hold_seconds")
    .eq("id", restaurantId)
    .maybeSingle();
  if (error || !data) return null;
  const row = data as { tv_token?: string | null; tv_ready_hold_seconds?: number };
  if (row.tv_ready_hold_seconds === undefined && row.tv_token === undefined) return null;
  return {
    token: typeof row.tv_token === "string" ? row.tv_token : null,
    hold: Math.min(600, Math.max(10, Number(row.tv_ready_hold_seconds) || 60)),
  };
}

// Fase 3: Delivery settings
export async function fetchDeliverySettings(restaurantId: string): Promise<any> {
  const client = supabase;
  if (!client) return null;
  const { data, error } = await client
    .from("delivery_settings")
    .select("*")
    .eq("restaurant_id", restaurantId)
    .maybeSingle();
  if (error || !data) return null;
  return data;
}

export async function fetchDeliveryZones(restaurantId: string): Promise<any[]> {
  const client = supabase;
  if (!client) return [];
  const { data, error } = await client
    .from("delivery_zones")
    .select("*")
    .eq("restaurant_id", restaurantId)
    .eq("active", true);
  if (error || !data) return [];
  return data;
}

// --------------------------------------------------------------- avaliações
// S6: o cliente nota a mesa (1-5) + comentário na tela "thanks" e grava em
// `nps_ratings` (migração 09). A policy `nps_select` já deixa MEMBRO ler -
// esta é a leitura pro painel do Manager (média + distribuição + comentários).
export type NpsRating = {
  id: string;
  table_id: string;
  score: number;
  comment: string;
  guest_name: string;
  created_at: string;
};

export async function fetchNpsRatings(restaurantId: string): Promise<NpsRating[]> {
  const client = supabase;
  if (!client) return [];
  const { data, error } = await client
    .from("nps_ratings")
    .select("id, table_id, score, comment, guest_name, created_at")
    .eq("restaurant_id", restaurantId)
    .order("created_at", { ascending: false })
    .limit(300);
  if (error || !data) return [];
  return data as NpsRating[];
}

// Migração 36: a avaliação do cliente passa pela RPC `private.nps_submit`,
// que exige o segredo do QR da mesa (ou membro da equipe) - o insert direto
// em `nps_ratings` foi fechado contra spam. `unavailable` avisa o chamador
// que o banco ainda não tem a migração, para manter o fallback antigo.
export async function submitNpsRating(input: {
  tableUid: string;
  qrKey: string | null;
  score: number;
  comment: string;
  guestName: string;
}): Promise<{ ok: boolean; unavailable?: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: "db" };
  const { data, error } = await privateRpc<{ ok?: boolean; error?: string }>("nps_submit", {
    p_table_id: input.tableUid,
    p_qr_key: input.qrKey,
    p_score: input.score,
    p_comment: input.comment,
    p_guest_name: input.guestName,
  });
  if (error) {
    return isMissingRpc(error)
      ? { ok: false, unavailable: true }
      : { ok: false, error: error.message };
  }
  if (data?.ok === true) return { ok: true };
  if (data) logRpcRefusal("nps_submit", data);
  return { ok: false, error: data?.error ?? "db" };
}

// Token aleatório de 24 bytes (48 hex) - acima do mínimo de 32 do check
// da migração 28. Mesmo comprimento do qr_secret: nada de token curto.
export function generateTvToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function saveTvConfig(
  restaurantId: string,
  patch: { token?: string | null; hold?: number },
): Promise<string | null> {
  const client = supabase;
  if (!client) return "Serviço indisponível.";
  const payload: { tv_token?: string | null; tv_ready_hold_seconds?: number } = {};
  if (patch.token !== undefined) {
    if (patch.token !== null && patch.token.length < 32) {
      return "Token inválido (mínimo de 32 caracteres).";
    }
    payload.tv_token = patch.token;
  }
  if (patch.hold !== undefined) {
    const hold = Math.round(patch.hold);
    if (hold < 10 || hold > 600) return "Tempo fora da faixa (10 a 600 segundos).";
    payload.tv_ready_hold_seconds = hold;
  }
  const { error } = await client.from("restaurants").update(payload).eq("id", restaurantId);
  if (!error) return null;
  if (error.code === "23505") return "Esse token já está em uso - gere outro.";
  if (error.code === "23514") return "Valor recusado pelo banco (10 a 600 s / token ≥ 32).";
  return "Não foi possível salvar. Tente de novo.";
}

// ------------------------------------------------- Fase 1 (item 3): chamar garçom / pedir a conta
// Criação e leitura passam pelas RPCs da migração 29 (mesma régua dupla do
// pedido: segredo do QR + sessão da mesa). Sem a migração o cardápio esconde
// os botões (RPC ausente) e o painel fica sem banner (tabela ausente).

export type WaiterCallType = "waiter" | "bill";
export type WaiterCallStatus = "open" | "attended";

export type WaiterCallCreateResult =
  | { kind: "ok"; already: boolean }
  | { kind: "cooldown"; retryAfter: number }
  | { kind: "error"; error: string }
  | { kind: "unavailable" };

export async function createWaiterCall(input: {
  tableUid: string;
  qrKey: string | null;
  type: WaiterCallType;
  pin: string | null;
}): Promise<WaiterCallCreateResult> {
  const client = supabase;
  if (!client) return { kind: "unavailable" };
  try {
    const { data, error } = await client.schema("private").rpc("waiter_call_create", {
      p_table_id: input.tableUid,
      p_qr_key: input.qrKey,
      p_type: input.type,
      p_pin: input.pin,
    });
    if (error) return { kind: "unavailable" };
    const raw = (data ?? {}) as {
      ok?: boolean;
      already?: boolean;
      error?: string;
      retry_after?: number;
    };
    if (raw.ok === true) return { kind: "ok", already: raw.already === true };
    if (raw.error === "cooldown") {
      return {
        kind: "cooldown",
        retryAfter: Math.max(1, Math.round(Number(raw.retry_after) || 60)),
      };
    }
    return { kind: "error", error: String(raw.error ?? "unknown") };
  } catch {
    return { kind: "unavailable" };
  }
}

// Uma chamada mais recente por tipo: aberta (sempre) ou atendida nos
// últimos 30 min (daí o cardápio mostra "Atendido ✓" e volta ao normal).
export type TableWaiterCall = {
  type: WaiterCallType;
  status: WaiterCallStatus;
  createdAt: string;
  attendedAt: string | null;
};

export type WaiterCallsFetch =
  | { kind: "ok"; calls: TableWaiterCall[] }
  // RPC ausente (banco sem a migração 29) ou mesa recusada - esconde os botões.
  | { kind: "unavailable" }
  // Falha de rede: mantém o último estado conhecido em vez de piscar a UI.
  | { kind: "error" };

export async function fetchTableWaiterCalls(
  tableUid: string,
  qrKey: string | null,
): Promise<WaiterCallsFetch> {
  const client = supabase;
  if (!client) return { kind: "unavailable" };
  try {
    const { data, error } = await client.schema("private").rpc("table_waiter_calls", {
      p_table_id: tableUid,
      p_qr_key: qrKey,
    });
    if (error) return isMissingRpc(error) ? { kind: "unavailable" } : { kind: "error" };
    const raw = (data ?? {}) as {
      ok?: boolean;
      calls?: {
        type?: string;
        status?: string;
        created_at?: string;
        attended_at?: string | null;
      }[];
    };
    if (raw.ok !== true) return { kind: "unavailable" };
    return {
      kind: "ok",
      calls: (raw.calls ?? []).map((row) => ({
        type: row.type === "bill" ? ("bill" as const) : ("waiter" as const),
        status: row.status === "attended" ? ("attended" as const) : ("open" as const),
        createdAt: String(row.created_at ?? ""),
        attendedAt: row.attended_at ? String(row.attended_at) : null,
      })),
    };
  } catch {
    return { kind: "error" };
  }
}

// Banner do painel: chamadas ABERTAS da loja (select direto, RLS de membro).
// Banco sem a migração 29 → null e o banner some (fail-open da casa).
export type WaiterCall = {
  id: string;
  tableNumber: number;
  type: WaiterCallType;
  status: WaiterCallStatus;
  createdAt: string;
};

export async function fetchWaiterCalls(restaurantId: string): Promise<WaiterCall[] | null> {
  const client = supabase;
  if (!client) return null;
  const { data, error } = await client
    .from("waiter_calls")
    .select("id, type, status, created_at, table:restaurant_tables(number)")
    .eq("restaurant_id", restaurantId)
    .eq("status", "open")
    .order("created_at", { ascending: false });
  if (error) return null;
  const rows = (data ?? []) as {
    id: string;
    type: string;
    status: string;
    created_at: string;
    table: { number: number } | { number: number }[] | null;
  }[];
  return rows.map((row) => {
    const embeddedTable = Array.isArray(row.table) ? row.table[0] : row.table;
    return {
      id: String(row.id),
      tableNumber: Number(embeddedTable?.number ?? 0),
      type: row.type === "bill" ? ("bill" as const) : ("waiter" as const),
      status: row.status === "attended" ? ("attended" as const) : ("open" as const),
      createdAt: String(row.created_at),
    };
  });
}

// Marcar como atendida: update simples de status; attended_at/attended_by
// são do gatilho da migração 29 (servidor, não payload). false = falha de
// rede/RLS - o chamador refaz a leitura para reconciliar.
export async function attendWaiterCall(id: string): Promise<boolean> {
  const client = supabase;
  if (!client) return false;
  const { error } = await client.from("waiter_calls").update({ status: "attended" }).eq("id", id);
  return !error;
}

// ---------------------------------------------------------------- S8 sessão/PIN

// As 4 funções moram no schema `private` (D11), então o client precisa dizer
// qual schema chamar. Se o schema não estiver exposto no Data API ou a função
// não existir (banco sem a migração 11), caímos no caminho antigo - é o mesmo
// fail-open das cadeias de select do repo.
const isMissingRpc = (error: { code?: string | null; message?: string | null }): boolean => {
  const code = error.code ?? "";
  const message = error.message ?? "";
  return (
    code === "PGRST202" ||
    code === "PGRST300" ||
    code === "PGRST303" ||
    // PGRST106 = "Invalid schema: private" - PostgREST só responde assim quando
    // o schema está fora do Data API. É o mesmo caso do "exposed schema".
    code === "PGRST106" ||
    code === "42883" ||
    /could not find the function|exposed schema|not in the exposed|accept-profile|does not exist/i.test(
      message,
    )
  );
};

// Erro cru do PostgREST. A UI só vê a tradução em pt-BR, então o console
// guarda `code` + `message` + `hint` - e é o `hint` que entrega a causa raiz,
// ex.: "Only the following schemas are exposed: public, graphql_public".
type RpcError = { code?: string; message: string; hint?: string | null };

// Segredos do S8: entram mascarados no log, nunca em claro (o PIN é o que
// destrava a comanda de terceiros).
const SECRET_RPC_KEYS = new Set(["p_pin", "p_customer_phone", "p_qr_key"]);

const logRpcCall = (fn: string, args: Record<string, unknown>) =>
  console.info(
    `[rpc] private.${fn} chamada`,
    Object.fromEntries(
      Object.entries(args).map(([key, value]) => [key, SECRET_RPC_KEYS.has(key) ? "***" : value]),
    ),
  );

const logRpcError = (fn: string, error: RpcError) =>
  console.warn(`[rpc] private.${fn} → falha no Data API`, {
    code: error.code ?? null,
    message: error.message,
    hint: error.hint ?? null,
  });

// Recusa de negócio (código `ok:false` voltou, sem HTTP de erro): ex.
// `already_open`, `pin_locked`, `table_inactive`.
const logRpcRefusal = (fn: string, data: unknown) =>
  console.warn(`[rpc] private.${fn} → recusa do banco`, data);

const privateRpc = async <T>(
  fn: string,
  args: Record<string, unknown>,
): Promise<{ data: T | null; error: RpcError | null }> => {
  logRpcCall(fn, args);
  const { data, error } = (await supabase!.schema("private").rpc(fn, args)) as {
    data: T | null;
    error: RpcError | null;
  };
  if (error) logRpcError(fn, error);
  return { data, error };
};

export type SessionResult = {
  ok: boolean;
  error?: string;
  unavailable?: boolean;
  pin?: string;
  // S9: relógio novo devolvido pelo `keep` - o aparelho atualiza a contagem
  // na hora, sem esperar o canal `menu-tables`.
  expiresAt?: string | null;
};

// Abrir a mesa: o servidor gera o PIN (`table_pins`) e já acende o relógio
// de ociosidade (`session_expires_at`, S9/D25). `already_open` = outro
// aparelho chegou primeiro (on conflict do nothing).
export async function openTableSession(input: {
  slug: string;
  tableNumber: number;
  // Opcional: sem PIN o servidor gera. Mandar `''` (que era o que o front
  // fazia) fazia o `coalesce(p_pin, ...)` do SQL ver um valor vazio e o QR
  // recebia `invalid_pin` - bug 1 do spec S9.
  pin?: string;
  // S11: segredo da mesa vindo do QR (`?chave=`). Com a migração 16 no banco,
  // a RPC exige esta chave para abrir mesa de cliente (fecha o furo de PIN).
  qrSecret?: string | null;
}): Promise<SessionResult> {
  if (!supabase) return { ok: false, unavailable: true };
  const qrKey = input.qrSecret?.trim() || null;
  if (qrKey && !QR_KEY_RE.test(qrKey)) return { ok: false, error: "invalid_qr_key" };
  const { data, error } = await privateRpc<{ ok?: boolean; error?: string; pin?: string }>(
    "open_table_session",
    {
      p_slug: input.slug,
      p_table_number: input.tableNumber,
      p_pin: input.pin || null,
      p_qr_key: qrKey,
    },
  );
  if (error)
    return isMissingRpc(error)
      ? { ok: false, unavailable: true }
      : { ok: false, error: error.message };
  // Bug 2 do spec S9: o `pin` que a RPC devolve é o que o aparelho guarda
  // (banner "PIN da Mesa" + próximos pedidos). Descartá-lo aqui deixava
  // `openTable` sem código para salvar.
  if (data?.ok === true) return { ok: true, pin: data.pin };
  if (data) logRpcRefusal("open_table_session", data);
  return { ok: false, error: data?.error ?? "db" };
}

// Validar PIN (sempre conta a tentativa - spec: sem `count_failure`).
export async function verifyTablePin(input: {
  tableUid: string;
  pin: string;
}): Promise<SessionResult> {
  if (!supabase) return { ok: false, unavailable: true };
  const { data, error } = await privateRpc<{ ok?: boolean; error?: string }>("verify_table_pin", {
    p_table_id: input.tableUid,
    p_pin: input.pin,
  });
  if (error)
    return isMissingRpc(error)
      ? { ok: false, unavailable: true }
      : { ok: false, error: error.message };
  if (data?.ok === true) return { ok: true };
  if (data) logRpcRefusal("verify_table_pin", data);
  return { ok: false, error: data?.error ?? "db" };
}

// S9 (D26): "Continuar na mesa" - soma +15 min a partir do clique. A validação
// do PIN acontece no servidor via `_check_pin` (D29, gasta tentativa igual ao
// modal de PIN), então o aparelho manda o código que já tem. Sessão já vencida
// responde `expired` (o aparelho trata como encerrada e expulsa).
export async function keepTableSession(input: {
  tableUid: string;
  pin: string;
}): Promise<SessionResult> {
  if (!supabase) return { ok: false, unavailable: true };
  const { data, error } = await privateRpc<{
    ok?: boolean;
    error?: string;
    expires_at?: string;
  }>("keep_table_session", {
    p_table_id: input.tableUid,
    p_pin: input.pin,
  });
  if (error)
    return isMissingRpc(error)
      ? { ok: false, unavailable: true }
      : { ok: false, error: error.message };
  if (data?.ok === true) return { ok: true, expiresAt: data.expires_at ?? null };
  if (data) logRpcRefusal("keep_table_session", data);
  return { ok: false, error: data?.error ?? "db" };
}

// S9: encerrar a sessão de dentro do aparelho. `beforeExpiry` é o "Encerrar
// agora" do modal (fecha mesmo com tempo restante); sem ele a RPC só fecha
// mesa já vencida - é também o fallback do cron para o aparelho no 0:00.
// Resposta idempotente: bater em cima do cron ou de outro aparelho dá ok.
export async function endTableSession(input: {
  tableUid: string;
  pin: string;
  beforeExpiry: boolean;
}): Promise<SessionResult> {
  if (!supabase) return { ok: false, unavailable: true };
  const { data, error } = await privateRpc<{ ok?: boolean; error?: string }>("end_table_session", {
    p_table_id: input.tableUid,
    p_pin: input.pin,
    p_before_expiry: input.beforeExpiry,
  });
  if (error)
    return isMissingRpc(error)
      ? { ok: false, unavailable: true }
      : { ok: false, error: error.message };
  if (data?.ok === true) return { ok: true };
  if (data) logRpcRefusal("end_table_session", data);
  return { ok: false, error: data?.error ?? "db" };
}

// Liberar mesa (D5): "Liberar Mesa" do Caixa e o fecho de conta. No-op quando
// não há sessão ou o banco ainda não tem a migração.
export async function releaseTableSession(tableUid: string): Promise<string | null> {
  if (!supabase) return null;
  const { error } = await privateRpc<null>("release_table_session", { p_table_id: tableUid });
  if (!error) return null;
  // Schema fora do Data API com a migração 11 já rodada: a sessão é real, então
  // o fail-open abaixo mentiria para o Caixa ("mesa liberada" sem liberar).
  // Devolve o passo que falta em vez do erro cru do PostgREST - e o `hint`
  // (ex.: "Only the following schemas are exposed: public, graphql_public")
  // diz quais schemas de fato estão no expose agora.
  if (error.code === "PGRST106")
    return (
      "o schema `private` não está exposto na API - Supabase → Settings → API → " +
      `Exposed schemas${error.hint ? ` (${error.hint})` : ""}`
    );
  return isMissingRpc(error) ? null : error.message;
}

// S10 (edge case): "Liberar mesa sem faturar" também marca as contas ABERTAS
// como canceladas e devolve os pedidos ao faturável - sem a migração 14 é
// no-op (a bill cancelada nem existe). Só equipe: sem grant para anon.
export async function cancelOpenBill(tableUid: string): Promise<void> {
  if (!supabase) return;
  const { error } = await privateRpc<null>("cancel_open_bill", { p_table_id: tableUid });
  if (error && !isMissingRpc(error)) logRpcError("cancel_open_bill", error);
}

// --------------------------------------------------------------- P1 cancelamentos
// Migração 39: o cliente do QR cancela o próprio pedido em até 60s (janela
// conferida NO SERVIDOR) e o Caixa cancela a mesa inteira (pedidos + contas +
// sessão, numa transação só). Banco sem a migração → `unavailable` e a UI
// esconde os botões (fail-open do repo, molde das RPCs do caixa).

const CANCEL_UNAVAILABLE =
  "Cancelamento indisponível: aplique a migração 39_cancelamento_pedidos.sql e habilite as funções cancel_table_order/cancel_table em Settings → API → Functions.";

const CANCEL_ERROR_MESSAGES: Record<string, string> = {
  table_inactive: "Esta mesa não está ativa.",
  invalid_qr_key: "QR Code inválido - escaneie o QR da mesa de novo.",
  order_not_found: "Este pedido não está mais disponível nesta mesa.",
  status_not_cancellable: "Este pedido não pode mais ser cancelado.",
  window_expired: "O prazo de cancelamento (60s) já passou. Chame o garçom.",
  forbidden: "Você não tem permissão para cancelar esta mesa.",
};

const cancelRefusal = (code: string | undefined) =>
  CANCEL_ERROR_MESSAGES[String(code ?? "")] ?? "Não foi possível cancelar agora.";

export async function cancelTableOrder(input: {
  tableUid: string;
  qrKey: string | null;
  orderId: string;
}): Promise<{ ok: boolean; error?: string; unavailable?: boolean }> {
  if (!supabase)
    return { ok: false, unavailable: true, error: "Serviço não configurado. Fale com o suporte." };
  const { data, error } = await privateRpc<{ ok?: boolean; error?: string }>("cancel_table_order", {
    p_table_id: input.tableUid,
    p_qr_key: input.qrKey,
    p_order_id: input.orderId,
  });
  if (error) {
    return isMissingRpc(error)
      ? { ok: false, unavailable: true, error: CANCEL_UNAVAILABLE }
      : { ok: false, error: error.message };
  }
  if (data?.ok !== true) return { ok: false, error: cancelRefusal(data?.error) };
  return { ok: true };
}

export async function cancelTable(tableUid: string): Promise<{
  ok: boolean;
  error?: string;
  unavailable?: boolean;
  cancelledOrders?: number;
  cancelledBills?: number;
}> {
  if (!supabase)
    return { ok: false, unavailable: true, error: "Serviço não configurado. Fale com o suporte." };
  const { data, error } = await privateRpc<{
    ok?: boolean;
    error?: string;
    cancelled_orders?: number;
    cancelled_bills?: number;
  }>("cancel_table", { p_table_id: tableUid });
  if (error) {
    return isMissingRpc(error)
      ? { ok: false, unavailable: true, error: CANCEL_UNAVAILABLE }
      : { ok: false, error: error.message };
  }
  if (data?.ok !== true) return { ok: false, error: cancelRefusal(data?.error) };
  return {
    ok: true,
    cancelledOrders: Number(data.cancelled_orders ?? 0),
    cancelledBills: Number(data.cancelled_bills ?? 0),
  };
}

// Regenerar PIN (D10: só o painel). É também como o Caixa destrava uma mesa
// bloqueada - zera `failed_attempts` e `locked_at` junto do código.
export async function regenerateTablePin(
  tableUid: string,
): Promise<{ pin?: string; error?: string }> {
  if (!supabase) return { error: "Serviço não configurado. Fale com o suporte." };
  const pin = generatePin();
  const { data, error } = await supabase
    .from("table_pins")
    .update({ pin_code: pin, failed_attempts: 0, locked_at: null })
    .eq("table_id", tableUid)
    .select("pin_code");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "Esta mesa não tem sessão aberta." };
  return { pin };
}

// PIN atual de cada mesa com sessão (só membro lê: RLS da 11). Sem migração o
// select falha e o Caixa simplesmente não mostra o bloco de sessão.
export async function fetchTablePins(tableUids: string[]): Promise<Record<string, string>> {
  if (!supabase || !tableUids.length) return {};
  const { data } = await supabase
    .from("table_pins")
    .select("table_id, pin_code")
    .in("table_id", tableUids);
  const rows = (data ?? []) as { table_id: string; pin_code: string }[];
  return Object.fromEntries(rows.map((row) => [row.table_id, row.pin_code]));
}

// Trava de 2 etapas do KDS (D3): o garçom confirma e só aí o card volta ao
// normal e libera "Iniciar preparo".
export async function confirmOrder(orderUid: string): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const { error } = await supabase
    .from("orders")
    .update({ requires_confirmation: false, confirmation_reason: "" })
    .eq("id", orderUid);
  return error ? error.message : null;
}

const ORDER_ERROR_MESSAGES: Record<string, string> = {
  table_inactive: "Esta mesa não está aceitando pedidos agora.",
  empty_cart: "Carrinho vazio.",
  // Migração 22 (auditoria item 11): régua de 8 pedidos por mesa em 60s.
  rate_limited: "Muitos pedidos em seguida. Aguarde um minuto e envie de novo.",
  no_session: "A comanda da mesa não está aberta. Chame o garçom.",
  pin_invalid: "PIN incorreto. Solicite o código a quem já está na mesa.",
  pin_locked: "Mesa bloqueada temporariamente por tentativas. Chame o garçom.",
  stock: "Estoque insuficiente para um ou mais itens.",
  // Fase 1 (item 1): item/adicional fora do catálogo ou sem vínculo com o
  // produto (a RPC da 22/27 recusa antes de gravar qualquer coisa).
  invalid_item:
    "Um item do pedido não está mais disponível no cardápio. Atualize a página e tente de novo.",
  db: "Não foi possível registrar o pedido.",
  // Fase 3 (delivery): recusas da RPC delivery_create_order.
  delivery_disabled: "Este restaurante não está aceitando pedidos de delivery agora.",
  delivery_paused: "O delivery está pausado no momento. Tente mais tarde.",
  zone_required: "Escolha a região de entrega.",
  zone_invalid: "A região de entrega escolhida não está mais disponível.",
  takeout_disabled: "A retirada está desativada neste restaurante.",
  min_order: "O pedido ainda não atingiu o valor mínimo.",
  // Fase 2 (D5): pedido de EQUIPE (garçom logado) só existe no Profissional.
  // A mensagem é a mesma da tela do garçom - o servidor é quem decide.
  plan_required:
    "O pedido feito pelo garçom é exclusivo do Plano Profissional. Faça upgrade para liberar.",
};

export function orderErrorMessage(code: string | undefined): string {
  return (code && ORDER_ERROR_MESSAGES[code]) || ORDER_ERROR_MESSAGES.db;
}

// Erros das 3 RPCs de sessão (D1–D4) em pt-BR. O QR não pode mostrar
// `table_inactive` cru para o cliente que acabou de escanear.
const SESSION_ERROR_MESSAGES: Record<string, string> = {
  table_inactive: "Esta mesa não está aceitando pedidos agora.",
  // Migração 16/20: segredo do QR ausente, errado ou de outra mesa/loja.
  invalid_qr_key:
    "QR Code inválido ou desatualizado. Peça ao garçom ou escaneie novamente o código da mesa.",
  invalid_pin: "PIN incorreto. Solicite o código a quem já está na mesa.",
  already_open: "Outro aparelho abriu a comanda primeiro. Digite o PIN.",
  no_session: "A comanda da mesa não está aberta. Tente abrir de novo.",
  pin_invalid: "PIN incorreto. Solicite o código a quem já está na mesa.",
  pin_locked: "Mesa bloqueada por tentativas. Chame a equipe para liberar.",
  // S9: recusas das RPCs de relógio. `expired` o aparelho trata como sessão
  // encerrada (kick), então em geral nem chega a aparecer.
  expired: "O tempo acabou: esta comanda foi encerrada por inatividade.",
  not_expired: "A comanda ainda está ativa. Use Encerrar agora se quiser sair.",
  db: "Não foi possível falar com o servidor. Tente de novo.",
};

export function sessionErrorMessage(code: string | undefined): string {
  // Código desconhecido ou mensagem cru do PostgREST (rede, RLS, schema fora
  // do expose) → genérica, sem vazar SQL para o cliente do QR.
  return (code && SESSION_ERROR_MESSAGES[code]) || SESSION_ERROR_MESSAGES.db;
}

export type TableQrValidation = "valid" | "invalid" | "unavailable";

// Valida o `?chave=` da URL antes de mostrar o cardápio da mesa. O RPC
// `table_orders` é somente leitura e já exige o segredo (migração 20); para
// autenticados o segredo da mesa também é comparado localmente, porque o RPC
// libera membros sem chave. Banco sem o RPC/segredo cai em fail-open.
export async function validateTableQr(input: {
  tableUid: string;
  qrKey: string | null;
  tableSecret?: string | null;
  authenticated?: boolean;
}): Promise<TableQrValidation> {
  if (!supabase) return "unavailable";
  const rawKey = input.qrKey?.trim() ?? "";
  if (rawKey && !QR_KEY_RE.test(rawKey)) return "invalid";
  const key = rawKey ? rawKey.toLowerCase() : null;

  let tableSecret = input.tableSecret?.trim().toLowerCase() || null;
  if (!tableSecret && input.authenticated) {
    // Sessão restaurada depois do carregamento do cardápio público: busca o
    // segredo direto da mesa (o authenticated tem select; o anon não).
    try {
      const { data, error } = await supabase
        .from("restaurant_tables")
        .select("qr_secret")
        .eq("id", input.tableUid)
        .maybeSingle();
      const secret = !error && data ? (data as { qr_secret?: string | null }).qr_secret : null;
      if (typeof secret === "string" && secret) tableSecret = secret.trim().toLowerCase();
    } catch {
      // fail-open: o RPC abaixo ainda valida o caso anônimo
    }
  }

  if (tableSecret && key) return key === tableSecret ? "valid" : "invalid";

  const { data, error } = await supabase.schema("private").rpc("table_orders", {
    p_table_id: input.tableUid,
    p_qr_key: key,
  });
  if (error) return error.code === "22P02" ? "invalid" : "unavailable";
  const result = (data ?? {}) as { ok?: boolean; error?: string };
  if (result.ok === true) return "valid";
  if (result.error) return "invalid";
  return "unavailable";
}

// S10: recusas das RPCs de pagamento (migração 14) em pt-BR. É a mesma lista
// de códigos que o SQL devolve em {ok:false, error} - se a RPC mudar um
// código, muda aqui junto.
const PAYMENT_ERROR_MESSAGES: Record<string, string> = {
  table_inactive: "Esta mesa não está aceitando pedidos agora.",
  invalid_scope: "Escopo de conta inválido.",
  person_required: "Informe quem está pagando nesta pessoa.",
  forbidden: "Você não tem permissão para fechar esta conta.",
  no_open_orders: "Não há pedidos em aberto para faturar.",
  order_already_billed: "Estes pedidos já estão em outra conta.",
  bill_not_found: "Conta não encontrada.",
  bill_already_settled: "Esta conta já foi quitada.",
  bill_cancelled: "Esta conta foi cancelada.",
  coupon_invalid: "Cupom inválido.",
  coupon_expired: "Cupom expirado.",
  coupon_limit: "Cupom atingiu o limite de uso.",
  discount_above_total: "Desconto maior que o valor da conta.",
  change_negative: "Valor recebido menor que o total.",
  invalid_method: "Forma de pagamento inválida.",
  invalid_status: "Status de pagamento inválido.",
  integration_not_configured: "Pagamento online não configurado. Use dinheiro ou cartão.",
  amount_mismatch: "Valor informado não confere com o saldo da conta.",
  unavailable: "Pagamento indisponível. Atualize a página ou chame a equipe.",
  counter_unavailable:
    "Venda no balcão indisponível. Aplique a migração 47 no Supabase e recarregue o painel.",
  counter_busy: "Há uma venda em aberto no balcão. Finalize-a antes de iniciar outra.",
  empty_cart: "Adicione pelo menos um item ao carrinho.",
  invalid_item: "Um item do carrinho está indisponível ou foi alterado. Revise e tente de novo.",
  stock: "Estoque insuficiente para um dos itens.",
  plan_required: "Este recurso está disponível no plano Profissional.",
  rate_limited: "Muitos pedidos em pouco tempo. Aguarde um instante e tente de novo.",
  // Migração 48: maquininha (cartão).
  terminal_not_configured:
    "Maquininha não configurada. Conecte o terminal na aba Pagamentos.",
  charge_not_found: "Cobrança da maquininha não encontrada.",
  provider_unreachable: "A maquininha não respondeu. Tente de novo em instantes.",
  order_failed: "Não foi possível criar o pedido para a maquininha.",
  bill_failed: "Não foi possível faturar a conta para a maquininha.",
  db: "Não foi possível concluir o pagamento.",
};

export function paymentErrorMessage(code: string | undefined): string {
  // Código desconhecido ou recusa sem corpo → genérica, sem vazar SQL.
  return (code && PAYMENT_ERROR_MESSAGES[code]) || PAYMENT_ERROR_MESSAGES.db;
}

// Item no formato que a RPC `private.create_order` espera (p_items jsonb).
// É o mesmo snapshot de hoje, mais os adicionais com preço.
function rpcItems(items: OrderItem[], extraCatalog: Map<string, Extra & { id?: string }>) {
  return items.map((item) => ({
    product_id: item.productId || null,
    name: item.name,
    unit_price: item.price,
    quantity: item.quantity,
    note: item.note,
    doneness: item.doneness ?? null,
    extras: item.extras.map((label) => {
      const extra = extraCatalog.get(label);
      return { extra_id: extra?.id ?? null, name: label, price: extra?.price ?? 0 };
    }),
  }));
}

export async function createOrder(input: {
  restaurantId: string;
  tableUid: string;
  name: string;
  phone?: string;
  items: OrderItem[];
  extraCatalog: Map<string, Extra & { id?: string }>;
  // S8: PIN da mesa (quem não é membro) e se a localização não foi confirmada.
  // Ambos só valem no caminho da RPC; o caminho legado não tem onde guardá-los.
  pin?: string;
  gpsUnverified?: boolean;
  // Fase 2 (D3): idempotência - chave de retry por loja. O front gera e
  // reenvia o mesmo id na chamada repetida (falha de rede).
  requestId?: string;
}): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  if (!input.items.length) return "Carrinho vazio.";

  const { data, error } = await privateRpc<{
    ok?: boolean;
    error?: string;
    order_id?: string;
    duplicate?: boolean;
  }>("create_order", {
    p_table_id: input.tableUid,
    p_customer_name: input.name,
    p_customer_phone: input.phone ?? "",
    p_items: rpcItems(input.items, input.extraCatalog),
    p_pin: input.pin ?? "",
    p_gps_unverified: input.gpsUnverified === true,
    p_request_id: input.requestId ?? null,
  });
  if (!error) {
    if (data?.ok === true) return null;
    logRpcRefusal("create_order", data);
    return orderErrorMessage(data?.error);
  }
  // Só o "função não existe" cai para os 3 inserts de antes (banco sem a 11,
  // ou schema `private` ainda não exposto no Data API). Qualquer outro erro é
  // erro de verdade e precisa chegar no cliente.
  if (!isMissingRpc(error)) return error.message;
  // Caminho legado (banco sem a migração 11). Com a 11 já rodada e `private`
  // fora do expose o insert abaixo é negado pelo RLS - registra os dois lados
  // para o QR não falhar "mudo".
  console.warn("[rpc] create_order → RPC indisponível, tentando insert direto", {
    code: error.code ?? null,
    hint: error.hint ?? null,
  });

  const orderId = crypto.randomUUID();
  const { error: orderError } = await supabase.from("orders").insert({
    id: orderId,
    restaurant_id: input.restaurantId,
    table_id: input.tableUid,
    customer_name: input.name,
    customer_phone: input.phone ?? null,
    status: "received",
    request_id: input.requestId ?? null,
  });
  if (orderError) {
    // Migração 11 rodou mas o schema `private` não está exposto: o insert
    // direto foi revogado e o RPC não responde. Não vaza SQL para o cliente.
    console.warn("[rpc] create_order → insert direto recusado", orderError.message);
    if (
      /row-level security|permission denied|violates row-level security/i.test(orderError.message)
    )
      return "Não foi possível registrar o pedido. Atualize a página ou chame a equipe.";
    return orderError.message;
  }

  const itemRows = input.items.map((item) => ({
    id: item.id,
    order_id: orderId,
    product_id: item.productId || null,
    name: item.name,
    unit_price: item.price,
    quantity: item.quantity,
    note: item.note,
    doneness: item.doneness ?? null,
  }));
  const { error: itemsError } = await supabase.from("order_items").insert(itemRows);
  if (itemsError) return itemsError.message;

  const extraRows = input.items.flatMap((item) =>
    item.extras.map((label) => {
      const extra = input.extraCatalog.get(label);
      return {
        order_item_id: item.id,
        extra_id: extra?.id ?? null,
        name: label,
        price: extra?.price ?? 0,
      };
    }),
  );
  if (extraRows.length) {
    const { error } = await supabase.from("order_item_extras").insert(extraRows);
    if (error) return error.message;
  }
  return null;
}

// --------------------------------------------------------------- Fase 3: Delivery
// RPCs para o delivery próprio (migração 31).
export async function createDeliveryOrder(input: {
  restaurantId: string;
  zoneId: string | null;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  items: OrderItem[];
  extraCatalog: Map<string, Extra & { id?: string }>;
  paymentType: "online" | "cash";
  deliveryType: "delivery" | "takeout";
  changeForCents?: number;
  /** A2: cupom de desconto (opcional). O servidor valida e recalcula o total. */
  couponCode?: string;
}): Promise<{
  error: string | null;
  orderId?: string;
  trackingToken?: string;
  totalCents?: number;
  feeCents?: number;
  discountCents?: number;
  couponCode?: string | null;
  prepTimeMin?: number;
}> {
  if (!supabase) return { error: "Serviço não configurado. Fale com o suporte." };
  if (!input.items.length) return { error: "Carrinho vazio." };

  const { data, error } = await privateRpc<{
    ok?: boolean;
    error?: string;
    order_id?: string;
    tracking_token?: string;
    total_cents?: number;
    fee_cents?: number;
    discount_cents?: number;
    coupon_code?: string | null;
    prep_time_min?: number;
  }>("delivery_create_order", {
    p_restaurant_id: input.restaurantId,
    p_zone_id: input.zoneId,
    p_customer_name: input.customerName,
    p_customer_phone: input.customerPhone,
    p_customer_email: input.customerEmail,
    p_address: input.address ?? "",
    p_lat: input.lat,
    p_lng: input.lng,
    p_items: rpcItems(input.items, input.extraCatalog),
    p_payment_type: input.paymentType,
    p_delivery_type: input.deliveryType,
    p_change_for_cents: input.changeForCents ?? null,
    p_coupon_code: input.couponCode?.trim() || null,
  });
  if (!error) {
    if (data?.ok === true) {
      return {
        error: null,
        orderId: data.order_id,
        trackingToken: data.tracking_token,
        totalCents: data.total_cents,
        feeCents: data.fee_cents,
        discountCents: data.discount_cents,
        couponCode: data.coupon_code,
        prepTimeMin: data.prep_time_min,
      };
    }
    logRpcRefusal("delivery_create_order", data);
    return { error: orderErrorMessage(data?.error) };
  }
  if (!isMissingRpc(error)) return { error: error.message };
  return { error: "Não foi possível registrar o pedido. Atualize a página ou chame a equipe." };
}

/**
 * A2: prévia do cupom de desconto no delivery. Roda a RPC anon
 * `delivery_coupon_preview` (não consome o limite do cupom) para o cliente ver
 * "Cupom X: -R$ Y" antes de finalizar. O servidor é a fonte da verdade: o
 * desconto exibido aqui é só estimativa - o total real é recalculado em
 * `createDeliveryOrder`.
 */
export async function previewDeliveryCoupon(input: {
  restaurantId: string;
  code: string;
  subtotalCents: number;
}): Promise<{
  error: string | null;
  discountCents?: number;
  discountType?: "percentage" | "fixed";
  discountValue?: number;
}> {
  if (!supabase) return { error: "Serviço não configurado. Fale com o suporte." };
  const { data, error } = await privateRpc<{
    ok?: boolean;
    error?: string;
    discount_cents?: number;
    discount_type?: "percentage" | "fixed";
    discount_value?: number;
  }>("delivery_coupon_preview", {
    p_restaurant_id: input.restaurantId,
    p_code: input.code,
    p_subtotal_cents: input.subtotalCents,
  });
  if (!error) {
    if (data?.ok === true) {
      return {
        error: null,
        discountCents: data.discount_cents,
        discountType: data.discount_type,
        discountValue: data.discount_value,
      };
    }
    return { error: orderErrorMessage(data?.error) };
  }
  if (!isMissingRpc(error)) return { error: error.message };
  return { error: "Não foi possível validar o cupom agora. Tente novamente." };
}

export async function trackDeliveryOrder(token: string): Promise<{
  error: string | null;
  orderId?: string;
  restaurantId?: string;
  status?: string;
  paymentType?: string;
  paymentStatus?: string;
  customerName?: string;
  customerPhone?: string;
  address?: string | null;
  zoneName?: string | null;
  subtotalCents?: number;
  deliveryFeeCents?: number;
  totalCents?: number;
  changeForCents?: number | null;
  createdAt?: string;
  confirmedAt?: string | null;
  readyAt?: string | null;
  dispatchedAt?: string | null;
  deliveredAt?: string | null;
  cancelledAt?: string | null;
  cancelReason?: string | null;
}> {
  if (!supabase) return { error: "Serviço não configurado. Fale com o suporte." };
  const { data, error } = await privateRpc<{
    ok?: boolean;
    error?: string;
    order_id?: string;
    restaurant_id?: string;
    status?: string;
    payment_type?: string;
    payment_status?: string;
    customer_name?: string;
    customer_phone?: string;
    address?: string | null;
    zone_name?: string | null;
    subtotal_cents?: number;
    delivery_fee_cents?: number;
    discount_cents?: number;
    coupon_code?: string | null;
    total_cents?: number;
    change_for_cents?: number | null;
    prep_time_min?: number;
    created_at?: string;
    confirmed_at?: string | null;
    ready_at?: string | null;
    dispatched_at?: string | null;
    delivered_at?: string | null;
    cancelled_at?: string | null;
    cancel_reason?: string | null;
  }>("delivery_track", { p_token: token });
  if (!error) {
    if (data?.ok === true) {
      return { error: null, ...data };
    }
    logRpcRefusal("delivery_track", data);
    return { error: orderErrorMessage(data?.error) };
  }
  return { error: error.message };
}

// Fase 3 (item 7): checkout online do delivery/retirada. O front NÃO manda
// valor - a edge function `delivery-checkout` lê o pedido (pelo token de
// rastreio, que é o que prova que quem chama é o dono do pedido), monta a
// preferência no Mercado Pago e devolve o `init_point` do checkout hospedado.
// O token de gateway fica no servidor (private.payment_secrets).
export async function startDeliveryCheckout(input: {
  orderId: string;
  trackingToken: string;
  email: string;
  returnUrl: string;
}): Promise<{ initPoint: string | null; error: string | null }> {
  if (!supabase) return { initPoint: null, error: "Serviço não configurado. Fale com o suporte." };
  try {
    const { data, error } = await supabase.functions.invoke("delivery-checkout", {
      body: {
        orderId: input.orderId,
        trackingToken: input.trackingToken,
        email: input.email,
        returnUrl: input.returnUrl,
      },
    });
    if (error) {
      const status = (error as { context?: { status?: number } }).context?.status;
      return { initPoint: null, error: deliveryCheckoutError(status) };
    }
    const raw = (data ?? {}) as Record<string, unknown>;
    if (raw.ok !== true || typeof raw.initPoint !== "string")
      return { initPoint: null, error: deliveryCheckoutError() };
    return { initPoint: raw.initPoint, error: null };
  } catch {
    return { initPoint: null, error: deliveryCheckoutError() };
  }
}

const DELIVERY_CHECKOUT_ERRORS: Record<number, string> = {
  400: "Pedido inválido. Recarregue a página e tente de novo.",
  404: "Pedido não encontrado.",
  409: "Este pedido já foi pago ou não aceita pagamento online.",
  502: "O gateway de pagamento recusou a cobrança. Tente de novo em instantes.",
};

function deliveryCheckoutError(status?: number): string {
  if (status && DELIVERY_CHECKOUT_ERRORS[status]) return DELIVERY_CHECKOUT_ERRORS[status];
  return "Pagamento online indisponível no momento. Use dinheiro na entrega ou chame a equipe.";
}

export async function updateDeliveryOrderStatus(
  orderId: string,
  newStatus:
    | "received"
    | "confirmed"
    | "preparing"
    | "ready"
    | "dispatched"
    | "delivered"
    | "cancelled",
): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const { data, error } = await privateRpc<{ ok?: boolean; error?: string }>(
    "delivery_update_status",
    { p_order_id: orderId, p_new_status: newStatus },
  );
  if (!error) {
    if (data?.ok === true) return null;
    logRpcRefusal("delivery_update_status", data);
    return orderErrorMessage(data?.error);
  }
  return error.message;
}

export async function pauseDelivery(
  restaurantId: string,
  pauseUntil: string | null,
): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const { data, error } = await privateRpc<{
    ok?: boolean;
    error?: string;
    paused_until?: string | null;
  }>("delivery_pause", { p_restaurant_id: restaurantId, p_pause_until: pauseUntil });
  if (!error) {
    if (data?.ok === true) return null;
    logRpcRefusal("delivery_pause", data);
    return orderErrorMessage(data?.error);
  }
  return error.message;
}

export async function saveDeliverySettings(
  restaurantId: string,
  input: {
    enabled: boolean;
    takeout_enabled: boolean;
    min_order_cents: number;
    prep_time_min: number;
    hours: any[];
  },
): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const { error } = await supabase
    .from("delivery_settings")
    .upsert({
      restaurant_id: restaurantId,
      enabled: input.enabled,
      takeout_enabled: input.takeout_enabled,
      min_order_cents: input.min_order_cents,
      prep_time_min: input.prep_time_min,
      hours: input.hours,
      updated_at: new Date().toISOString(),
    })
    .eq("restaurant_id", restaurantId);
  return error ? error.message : null;
}

export async function saveDeliveryZone(
  restaurantId: string,
  zoneId: string | null,
  input: {
    name: string;
    fee_cents: number;
    min_order_cents: number;
    polygon: any;
  },
): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const payload = {
    restaurant_id: restaurantId,
    name: input.name,
    fee_cents: input.fee_cents,
    min_order_cents: input.min_order_cents,
    polygon: input.polygon,
    active: true,
  };
  let error: any;
  if (zoneId) {
    const { error: e } = await supabase
      .from("delivery_zones")
      .update(payload)
      .eq("id", zoneId)
      .eq("restaurant_id", restaurantId);
    error = e;
  } else {
    const { error: e } = await supabase.from("delivery_zones").insert(payload);
    error = e;
  }
  return error ? error.message : null;
}

export async function deleteDeliveryZone(
  restaurantId: string,
  zoneId: string,
): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const { error } = await supabase
    .from("delivery_zones")
    .delete()
    .eq("id", zoneId)
    .eq("restaurant_id", restaurantId);
  return error ? error.message : null;
}

export async function updateOrderStatus(orderUid: string, status: Status): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const { error } = await supabase.from("orders").update({ status }).eq("id", orderUid);
  return error ? error.message : null;
}

// --------------------------------------------------------------- S10 pagamentos
// Conta devolvida pela RPC (`private._bill_payload`): a composição gravada no
// servidor (D4) é a fonte da verdade - a UI corrige o rascunho local com ela.
export type PaymentResult = {
  error: string | null;
  bill?: BillSummary;
  change?: number;
  remaining?: number;
  unavailable?: boolean;
  // Recibo funcional (spec 2026-12-24): emitido automaticamente após o
  // pagamento bem-sucedido (best-effort - o pagamento NUNCA falha por causa
  // do recibo). `receipt` = emitido {id, number}; `receiptFailed` = a emissão
  // falhou (a UI então oferece "Emitir recibo" para recuperar).
  receipt?: { id: string; number: number };
  receiptFailed?: boolean;
  // Migração 47: pedido criado pela venda atômica de balcão.
  orderId?: string;
};

// Composição financeira que o drawer do Caixa manda para o closeBill (D4:
// o total NÃO vai aqui - o servidor recalcula). `amount` só existe no
// rateio (1ª parcela); `received` só no dinheiro (troco).
export type PaymentInput = {
  serviceFeeEnabled: boolean;
  discount: number;
  tip: number;
  couponCode?: string;
  method: PaymentMethod;
  amount?: number;
  received?: number;
  status?: "approved" | "pending";
  idempotencyKey?: string;
};

const normalizeBill = (raw: Record<string, unknown>): BillSummary => ({
  billId: String(raw.bill_id ?? ""),
  status: (raw.status ?? "aberta") as BillSummary["status"],
  scope: ((raw.scope ?? "mesa") as BillScope) ?? "mesa",
  customerName: (raw.customer_name as string | null) ?? null,
  subtotal: num(raw.subtotal),
  serviceFee: num(raw.service_fee),
  discount: num(raw.discount),
  tip: num(raw.tip),
  total: num(raw.total),
  paidAmount: num(raw.paid_amount),
  change: num(raw.change),
});

// Sucesso devolve bill + troco + saldo; recusa de negócio vira mensagem.
const readPaymentResponse = (fn: string, data: Record<string, unknown> | null): PaymentResult => {
  if (data?.ok === true) {
    const bill = normalizeBill(data);
    return {
      error: null,
      bill,
      change: bill.change,
      remaining: Math.max(bill.total - bill.paidAmount, 0),
    };
  }
  logRpcRefusal(fn, data);
  return { error: paymentErrorMessage(data?.error as string | undefined) };
};

// Emissão best-effort do recibo após pagamento bem-sucedido (spec 2026-12-24):
// NUNCA altera `error` - pagamento já está no banco; no máximo acrescenta
// `receipt` (emitido) ou `receiptFailed: true` (a UI oferece "Emitir recibo").
const withReceipt = async (
  result: PaymentResult,
  billId: string | undefined,
): Promise<PaymentResult> => {
  if (result.error || !billId) return result;
  const receipt = await issueReceiptForBill(billId).catch(() => null);
  return receipt ? { ...result, receipt } : { ...result, receiptFailed: true };
};

// Fechar conta: RPC `private.close_bill` (migração 14) recalcula o total no
// servidor - o front não manda mais `total` (D4). Comportamento do caixa na
// S10: dinheiro, valor integral, aprovado na hora (drawer 2 etapas = Fase 2).
// Banco sem a 14 (ou schema `private` fora do expose) → caminho legado.
export async function closeBill(input: {
  restaurantId: string;
  tableUid: string;
  scope: BillScope;
  person?: string;
  // Fase 1 preserva o comportamento de hoje: a UI de taxa entra na Fase 2.
  serviceFeeEnabled?: boolean;
  discount?: number;
  tip?: number;
  couponCode?: string;
  method: PaymentMethod;
  amount?: number;
  received?: number;
  idempotencyKey?: string;
  status?: "approved" | "pending";
  integration?: string;
  closedBy?: string;
}): Promise<PaymentResult> {
  if (!supabase)
    return { error: "Serviço não configurado. Fale com o suporte.", unavailable: true };
  const { data, error } = await privateRpc<Record<string, unknown>>("close_bill", {
    p_table_id: input.tableUid,
    p_scope: input.scope,
    p_person: input.person ?? null,
    p_service_fee: input.serviceFeeEnabled !== false,
    p_discount: input.discount ?? 0,
    p_tip: input.tip ?? 0,
    p_coupon_code: input.couponCode ?? null,
    p_method: input.method,
    p_amount: input.amount ?? null,
    p_received: input.received ?? null,
    p_idem: input.idempotencyKey ?? null,
    p_status: input.status ?? "approved",
    p_integration: input.integration ?? null,
  });
  if (!error) {
    const result = readPaymentResponse("close_bill", data);
    return withReceipt(result, result.bill?.billId);
  }
  if (!isMissingRpc(error)) return { error: error.message };
  // Fase 4: o fluxo PENDENTE do PWA (status pending) não tem caminho legado -
  // o INSERT antigo marcava tudo como pago. Sem a migração 14 o Pix online
  // fica indisponível e a UI manda o cliente para o caixa (D3).
  if (input.status === "pending")
    return { error: paymentErrorMessage("unavailable"), unavailable: true };
  return legacyCloseBill(input);
}

export type CounterSaleItemInput = {
  product_id: string;
  quantity: number;
  note?: string;
  extras?: { extra_id: string }[];
};

export type CounterSaleInput = {
  restaurantId: string;
  items: CounterSaleItemInput[];
  method: PaymentMethod;
  received?: number;
  idempotencyKey?: string;
  customerName?: string;
};

// O card do caixa não conhece o restaurantId (o App injeta no handler).
export type CounterSaleRequest = Omit<CounterSaleInput, "restaurantId">;

// Migração 47: venda de balcão atômica (pedido + conta + pagamento na mesma
// transação do servidor, sem taxa de serviço). Sem caminho legado - banco sem
// a migração responde indisponível com aviso claro para o operador.
export async function counterSale(input: CounterSaleInput): Promise<PaymentResult> {
  if (!supabase)
    return { error: "Serviço não configurado. Fale com o suporte.", unavailable: true };
  const idempotencyKey = input.idempotencyKey ?? crypto.randomUUID();
  const { data, error } = await privateRpc<Record<string, unknown>>("counter_sale", {
    p_restaurant_id: input.restaurantId,
    p_items: input.items,
    p_method: input.method,
    p_received: input.received ?? null,
    p_idem: idempotencyKey,
    p_customer_name: input.customerName ?? "Balcão",
    p_integration: null,
  });
  if (error) {
    if (isMissingRpc(error))
      return { error: paymentErrorMessage("counter_unavailable"), unavailable: true };
    return { error: error.message };
  }
  const result = readPaymentResponse("counter_sale", data);
  const orderId =
    data && typeof data.order_id === "string" && data.order_id ? data.order_id : undefined;
  if (result.error) {
    const unavailable = data?.error === "counter_unavailable";
    return {
      ...result,
      ...(orderId ? { orderId } : {}),
      ...(unavailable ? { unavailable: true } : {}),
    };
  }
  return withReceipt(orderId ? { ...result, orderId } : result, result.bill?.billId);
}

// Caminho legado (banco sem a migração 14): o comportamento de antes da S10 -
// total somado no aparelho, INSERT direto em `bills` (que a 14 não revogou)
// e baixa dos pedidos. Sem taxa/desconto/cupom: isso é S10 de verdade.
async function legacyCloseBill(input: {
  restaurantId: string;
  tableUid: string;
  scope: BillScope;
  person?: string;
  closedBy?: string;
}): Promise<PaymentResult> {
  const orders = await fetchTableOrders(input.tableUid);
  const target =
    input.scope === "pessoa" && input.person
      ? orders.filter((order) => order.name === input.person)
      : orders;
  if (!target.length) return { error: paymentErrorMessage("no_open_orders") };
  const total = target.reduce((sum, order) => sum + orderTotal(order), 0);

  const { data: inserted, error: billError } = await supabase!
    .from("bills")
    .insert({
      restaurant_id: input.restaurantId,
      table_id: input.tableUid,
      scope: input.scope,
      customer_name: input.person ?? null,
      total,
      closed_by: input.closedBy ?? null,
    })
    .select("id")
    .single();
  if (billError) return { error: billError.message };

  let query = supabase!
    .from("orders")
    .update({ status: "paid", paid_at: new Date().toISOString() })
    .eq("table_id", input.tableUid)
    .in("status", ["received", "preparing", "ready"]);
  if (input.scope === "pessoa" && input.person) query = query.eq("customer_name", input.person);
  const { error } = await query;
  if (error) return { error: error.message };

  // D5: fechar a conta da mesa também zera a sessão da comanda. Fecho por
  // PESSOA não libera - a mesa continua com gente nela.
  if (input.scope === "mesa") await releaseTableSession(input.tableUid);

  // Recibo funcional (spec 2026-12-24): emite para a conta recém-criada. O
  // caminho legado só roda sem a migração 14 - e quase sempre sem a 41 - então
  // a emissão costuma falhar de forma graciosa (receiptFailed), nunca dura.
  const newBillId = inserted ? String((inserted as { id?: unknown }).id ?? "") : "";
  if (!newBillId) return { error: null, receiptFailed: true };
  const receipt = await issueReceiptForBill(newBillId).catch(() => null);
  return receipt ? { error: null, receipt } : { error: null, receiptFailed: true };
}

// Conta de MESA ainda aberta na mesa (rateio interrompido: o drawer ao
// reabrir precisa saber quanto já entrou para não cobrar a mesma parcela
// duas vezes; o PWA do cliente usa a mesma leitura para o extrato - Fase 4).
// Escopo pessoa fica de fora - cada pessoa tem a sua bill. Banco sem a 14 /
// RLS / sem conta → null (o close_bill do servidor ainda reusa a bill aberta
// por baixo).
// D-6 (migração 20): com `qrKey` a leitura do PWA passa pela RPC
// `table_bill` (exige o segredo do QR); sem chave é a equipe logada lendo
// direto (policy membro) ou o caminho legado de banco antigo.
export async function fetchOpenBill(
  tableUid: string,
  qrKey?: string | null,
): Promise<{
  billId: string;
  subtotal: number;
  serviceFee: number;
  discount: number;
  tip: number;
  total: number;
  paidAmount: number;
} | null> {
  const client = supabase;
  if (!client) return null;
  const mapBill = (row: Record<string, unknown>) => ({
    billId: String(row.id ?? ""),
    subtotal: num(row.subtotal),
    serviceFee: num(row.service_fee),
    discount: num(row.discount_amount),
    tip: num(row.tip_amount),
    total: num(row.total),
    paidAmount: num(row.paid_amount),
  });
  if (qrKey) {
    const { data, error } = await client.schema("private").rpc("table_bill", {
      p_table_id: tableUid,
      p_qr_key: qrKey,
    });
    if (!error) {
      const raw = (data ?? {}) as {
        ok?: boolean;
        bill?: Record<string, unknown> | null;
      };
      const row = raw.ok === true ? (raw.bill ?? null) : null;
      return row ? mapBill(row) : null;
    }
    if (!isMissingRpc(error)) return null;
    // Banco sem a migração 20: cai no select direto (fail-open).
  }
  const { data, error } = await client
    .from("bills")
    .select("id, subtotal, service_fee, discount_amount, tip_amount, total, paid_amount")
    .eq("table_id", tableUid)
    .eq("scope", "mesa")
    .eq("status", "aberta")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  return mapBill(data as Record<string, unknown>);
}

// Cobrança Pix dinâmica (Mercado Pago) - edge function `pix-charge`. O token
// do gateway nunca passa por aqui (D8): a função lê private.payment_secrets
// com service_role e devolve o BR Code pronto. Erros da função chegam como
// código (bill_not_found, integration_not_configured…) ou texto pronto.
type PixChargeEnvelope = {
  ok?: boolean;
  transactionId?: string;
  qrPayload?: string;
  qrImage?: string | null;
  error?: string;
};

const translatePixChargeError = (raw: string): string =>
  raw in PAYMENT_ERROR_MESSAGES ? PAYMENT_ERROR_MESSAGES[raw] : raw;

export async function pixCharge(input: {
  restaurantId: string;
  billId: string;
  amount: number;
}): Promise<{ qrPayload: string | null; qrImage: string | null; error: string | null }> {
  const fail = (error: string) => ({ qrPayload: null, qrImage: null, error });
  if (!supabase) return fail("Serviço não configurado. Fale com o suporte.");
  try {
    const { data, error } = await supabase.functions.invoke("pix-charge", {
      body: { restaurantId: input.restaurantId, billId: input.billId, amount: input.amount },
    });
    if (error) {
      // Status não-2xx: o payload amigável vem no corpo (mesmo molde do
      // invoke do platform.ts), não em error.message.
      const context = (error as { context?: { json?: () => Promise<unknown> } }).context;
      if (context && typeof context.json === "function") {
        try {
          const payload = (await context.json()) as PixChargeEnvelope;
          if (payload?.error) return fail(translatePixChargeError(payload.error));
        } catch {
          // corpo ilegível: cai no aviso abaixo
        }
      }
      console.warn("[pix-charge] invocação falhou", error.message);
      return fail("Não foi possível gerar o Pix agora. Tente de novo em instantes.");
    }
    const payload = (data ?? {}) as PixChargeEnvelope;
    if (payload.ok !== true || !payload.qrPayload) {
      return fail(
        payload.error
          ? translatePixChargeError(payload.error)
          : "Não foi possível gerar o Pix agora. Tente de novo em instantes.",
      );
    }
    return { qrPayload: payload.qrPayload, qrImage: payload.qrImage ?? null, error: null };
  } catch (caught) {
    console.warn("[pix-charge]", caught);
    return fail("Não foi possível gerar o Pix agora. Tente de novo em instantes.");
  }
}

// Recebimento em conta já aberta (rateio, baixa posterior, Pix pendente da
// Fase 3). Sem caminho legado: recebimento auditado é S10 puro.
export async function registerPayment(input: {
  billId: string;
  method: PaymentMethod;
  amount?: number;
  received?: number;
  idempotencyKey?: string;
  status?: "approved" | "pending";
  integration?: string;
}): Promise<PaymentResult> {
  if (!supabase)
    return { error: "Serviço não configurado. Fale com o suporte.", unavailable: true };
  const { data, error } = await privateRpc<Record<string, unknown>>("register_payment", {
    p_bill_id: input.billId,
    p_method: input.method,
    p_amount: input.amount ?? null,
    p_received: input.received ?? null,
    p_idem: input.idempotencyKey ?? null,
    p_status: input.status ?? "approved",
    p_integration: input.integration ?? null,
  });
  if (!error) {
    const result = readPaymentResponse("register_payment", data);
    return withReceipt(result, input.billId);
  }
  if (isMissingRpc(error)) return { error: paymentErrorMessage("unavailable"), unavailable: true };
  return { error: error.message };
}

// Prévias do cupom no drawer do Caixa (D12): validade/mínimo/limite são
// conferidos no servidor. Só dono/gerente - a RPC tem o gate D7 dentro.
export type CouponPreview = {
  discountType: DiscountType;
  discountValue: number;
  maxDiscountAmount: number | null;
  minOrderValue: number;
};

export async function validateCoupon(input: {
  restaurantId: string;
  code: string;
  subtotal: number;
}): Promise<{ preview: CouponPreview | null; error: string | null }> {
  if (!supabase) return { preview: null, error: "Serviço não configurado. Fale com o suporte." };
  const { data, error } = await privateRpc<Record<string, unknown>>("validate_coupon", {
    p_restaurant_id: input.restaurantId,
    p_code: input.code,
    p_subtotal: input.subtotal,
  });
  if (error)
    return {
      preview: null,
      error: isMissingRpc(error) ? paymentErrorMessage("unavailable") : error.message,
    };
  if (data?.ok === true) {
    return {
      preview: {
        discountType: data.discount_type === "fixed" ? "fixed" : "percentage",
        discountValue: num(data.discount_value),
        maxDiscountAmount:
          data.max_discount_amount === null || data.max_discount_amount === undefined
            ? null
            : num(data.max_discount_amount),
        minOrderValue: num(data.min_order_value),
      },
      error: null,
    };
  }
  logRpcRefusal("validate_coupon", data);
  return { preview: null, error: paymentErrorMessage(data?.error as string | undefined) };
}

const PAYMENT_CONFIG_FIELDS =
  "active_integration, static_pix_key, static_pix_holder, static_pix_city, mp_public_key, service_fee_enabled, service_fee_percentage, tip_enabled";
// Migração 48: colunas da maquininha. Banco sem a 48 → o select cai no de
// cima (mesma cadeia de fallback das demais colunas opcionais).
const PAYMENT_CONFIG_CARD_FIELDS = `${PAYMENT_CONFIG_FIELDS}, card_provider, card_terminal_id, card_device_serials`;

const normalizePaymentConfig = (raw: Record<string, unknown>): PaymentConfig => ({
  activeIntegration: (raw.active_integration as IntegrationType) ?? "static_pix",
  staticPixKey: (raw.static_pix_key as string | null) ?? null,
  staticPixHolder: (raw.static_pix_holder as string | null) ?? null,
  staticPixCity: (raw.static_pix_city as string | null) ?? null,
  mpPublicKey: (raw.mp_public_key as string | null) ?? null,
  serviceFeeEnabled: raw.service_fee_enabled !== false,
  serviceFeePercentage:
    raw.service_fee_percentage === null || raw.service_fee_percentage === undefined
      ? DEFAULT_PAYMENT_CONFIG.serviceFeePercentage
      : num(raw.service_fee_percentage),
  tipEnabled: raw.tip_enabled !== false,
  cardProvider:
    raw.card_provider === "mercadopago_point" || raw.card_provider === "pagarme_connect"
      ? raw.card_provider
      : null,
  cardTerminalId: (raw.card_terminal_id as string | null) ?? null,
  cardDeviceSerials: Array.isArray(raw.card_device_serials)
    ? (raw.card_device_serials as string[]).filter((serial) => typeof serial === "string")
    : [],
});

// Config da loja. Banco sem a migração 14 → null e o chamador cai em
// DEFAULT_PAYMENT_CONFIG (fail-open do mesmo tipo das cadeias de select).
export async function fetchPaymentConfig(restaurantId: string): Promise<PaymentConfig | null> {
  const client = supabase;
  if (!client) return null;
  // Com a 48 lê as colunas da maquininha; banco sem a 48 cai no select antigo.
  let { data, error } = await client
    .from("restaurant_payment_configs")
    .select(PAYMENT_CONFIG_CARD_FIELDS)
    .eq("restaurant_id", restaurantId)
    .maybeSingle();
  if (error) {
    ({ data, error } = await client
      .from("restaurant_payment_configs")
      .select(PAYMENT_CONFIG_FIELDS)
      .eq("restaurant_id", restaurantId)
      .maybeSingle());
  }
  if (error || !data) return null;
  return normalizePaymentConfig(data as Record<string, unknown>);
}

export async function savePaymentConfig(input: {
  restaurantId: string;
  config: PaymentConfig;
}): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const base = {
    restaurant_id: input.restaurantId,
    active_integration: input.config.activeIntegration,
    static_pix_key: input.config.staticPixKey,
    static_pix_holder: input.config.staticPixHolder,
    static_pix_city: input.config.staticPixCity,
    mp_public_key: input.config.mpPublicKey,
    service_fee_enabled: input.config.serviceFeeEnabled,
    service_fee_percentage: input.config.serviceFeePercentage,
    tip_enabled: input.config.tipEnabled,
  };
  const withCard = {
    ...base,
    card_provider: input.config.cardProvider,
    card_terminal_id: input.config.cardTerminalId,
    card_device_serials: input.config.cardDeviceSerials,
  };
  let { data, error } = await supabase
    .from("restaurant_payment_configs")
    .upsert(withCard)
    .select("restaurant_id");
  // Banco sem a migração 48: coluna inexistente → salva só o núcleo (a
  // maquininha fica desligada até a migração ser aplicada).
  if (error && /card_provider|card_terminal_id|card_device_serials|schema cache/i.test(error.message)) {
    ({ data, error } = await supabase
      .from("restaurant_payment_configs")
      .upsert(base)
      .select("restaurant_id"));
  }
  if (error) return error.message;
  // Escrita filtrada pelo RLS não devolve linha: fingir que salvou é pior.
  if (!data?.length) return "Você não tem permissão para editar os pagamentos.";
  return null;
}

// D19: só a PRESENÇA da credencial (o valor nunca sai de private.payment_secrets).
// null = sem migração 14 / função fora do ar / sem permissão → a UI segue
// "em homologação", que é o estado real de qualquer ambiente sem parceria.
export type OauthStatus = {
  itau: boolean;
  inter: boolean;
  mercadopago: boolean;
};

export async function fetchOauthStatus(restaurantId: string): Promise<OauthStatus | null> {
  const client = supabase;
  if (!client) return null;
  try {
    const { data, error } = await client.functions.invoke("pix-charge", {
      body: { action: "oauth_status", restaurantId },
    });
    if (error) return null;
    const raw = (data ?? {}) as Record<string, unknown>;
    if (raw.ok !== true) return null;
    return {
      itau: raw.itau === true,
      inter: raw.inter === true,
      mercadopago: raw.mercadopago === true,
    };
  } catch {
    return null;
  }
}

type CouponRow = {
  id: string;
  code: string;
  discount_type: string;
  discount_value: unknown;
  min_order_value: unknown;
  max_discount_amount: unknown;
  valid_from: string;
  valid_until: string;
  usage_limit: number | null;
  times_used: unknown;
  is_active: boolean;
};

// Cupons da loja (membro via RLS). Banco sem a 14 → null: sem UI de cupom.
export async function fetchCoupons(restaurantId: string): Promise<Coupon[] | null> {
  const client = supabase;
  if (!client) return null;
  const { data, error } = await client
    .from("coupons")
    .select(
      "id, code, discount_type, discount_value, min_order_value, max_discount_amount, valid_from, valid_until, usage_limit, times_used, is_active, created_at",
    )
    .eq("restaurant_id", restaurantId)
    .order("created_at", { ascending: false });
  if (error) return null;
  return ((data ?? []) as unknown as CouponRow[]).map((row) => ({
    id: row.id,
    code: row.code,
    discountType: row.discount_type === "fixed" ? "fixed" : "percentage",
    discountValue: num(row.discount_value),
    minOrderValue: num(row.min_order_value),
    maxDiscountAmount:
      row.max_discount_amount === null || row.max_discount_amount === undefined
        ? null
        : num(row.max_discount_amount),
    validFrom: row.valid_from,
    validUntil: row.valid_until,
    usageLimit: row.usage_limit,
    timesUsed: num(row.times_used),
    isActive: row.is_active !== false,
  }));
}

export async function saveCoupon(input: {
  id?: string;
  restaurantId: string;
  code: string;
  discountType: DiscountType;
  discountValue: number;
  minOrderValue: number;
  maxDiscountAmount?: number | null;
  validFrom: string;
  validUntil: string;
  usageLimit?: number | null;
  isActive: boolean;
}): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const payload = {
    restaurant_id: input.restaurantId,
    code: input.code.trim(),
    discount_type: input.discountType,
    discount_value: input.discountValue,
    min_order_value: input.minOrderValue,
    max_discount_amount: input.maxDiscountAmount ?? null,
    valid_from: input.validFrom,
    valid_until: input.validUntil,
    usage_limit: input.usageLimit ?? null,
    is_active: input.isActive,
  };
  const { data, error } = input.id
    ? await supabase.from("coupons").update(payload).eq("id", input.id).select("id")
    : await supabase.from("coupons").insert(payload).select("id");
  if (error) return error.message;
  if (!data?.length) return "Você não tem permissão para editar cupons.";
  return null;
}

// ---------------------------------------------------------------
// Assinatura da plataforma (Fase 4 do plano de produção - T7)
// Checkout hospedado do Mercado Pago (preapproval mensal). Daqui sai só
// { restaurantId, plan, backUrl }: o preço é decidido no servidor
// (supabase/functions/plans-checkout) - o cliente nunca manda valor.
// Banco sem a migração 15 / função não publicada → 404/409 traduzidos,
// nenhum travamento: a assinatura continua no estado que já estava.
// ---------------------------------------------------------------

const PLAN_CHECKOUT_STATUS_MESSAGES: Record<number, string> = {
  403: "Somente o dono do restaurante pode assinar o plano.",
  404: "A assinatura online ainda não foi publicada. Fale com o suporte.",
  409: "A assinatura online ainda está em homologação. Fale com o suporte para ativar seu plano.",
  502: "O gateway de pagamento recusou a solicitação. Tente novamente em instantes.",
};

const planCheckoutError = (status?: number): string =>
  (status && PLAN_CHECKOUT_STATUS_MESSAGES[status]) ||
  "Não foi possível abrir o checkout. Tente novamente em instantes.";

// Exclusão de conta (LGPD art. 18 - auditoria 2026-10-29, item D-4): o
// apagado real é server-side - a edge `account-delete` v2 chama a RPC
// `private.close_restaurant_account` (migração 26), que transforma a loja
// em TÚMULO anonimizado e retém só o financeiro (5 anos, sem dado pessoal);
// aqui só invocamos e traduzimos o erro (409 = loja com outros membros ou
// assinatura ativa).
export async function deleteAccount(): Promise<{ error: string | null }> {
  if (!supabase) return { error: "Serviço não configurado. Fale com o suporte." };
  try {
    const { data, error } = await supabase.functions.invoke("account-delete", {
      body: { confirm: "EXCLUIR" },
    });
    if (error) {
      const context = (error as { context?: Response }).context;
      if (context && typeof context.json === "function") {
        try {
          const body = (await context.json()) as { error?: string };
          if (typeof body.error === "string" && body.error) return { error: body.error };
        } catch {
          // corpo não é JSON legível - cai no genérico abaixo
        }
      }
      return { error: "Não foi possível excluir a conta. Tente novamente em instantes." };
    }
    const raw = (data ?? {}) as { ok?: boolean; error?: string };
    if (raw.ok !== true)
      return { error: raw.error ?? "Não foi possível excluir a conta. Tente novamente." };
    return { error: null };
  } catch {
    return { error: "Não foi possível excluir a conta. Tente novamente em instantes." };
  }
}

export async function startPlanCheckout(input: {
  restaurantId: string;
  plan: string;
}): Promise<{ initPoint: string | null; error: string | null }> {
  if (!supabase) return { initPoint: null, error: "Serviço não configurado. Fale com o suporte." };
  try {
    const { data, error } = await supabase.functions.invoke("plans-checkout", {
      body: {
        restaurantId: input.restaurantId,
        plan: input.plan,
        // O retorno do checkout cai na landing (/planos) - é a origem do
        // painel, então window.location.origin é o domínio certo em prod.
        backUrl: `${window.location.origin}/planos?assinatura=retorno`,
      },
    });
    if (error) {
      const status = (error as { context?: { status?: number } }).context?.status;
      return { initPoint: null, error: planCheckoutError(status) };
    }
    const raw = (data ?? {}) as Record<string, unknown>;
    if (raw.ok !== true || typeof raw.initPoint !== "string")
      return { initPoint: null, error: planCheckoutError() };
    return { initPoint: raw.initPoint, error: null };
  } catch {
    return { initPoint: null, error: planCheckoutError() };
  }
}

// ---------------------------------------------------------------
// Checkout transparente (spec 2026-10-23): o modal da landing tokeniza o
// cartão no browser (SDK oficial) e a edge function plans-subscribe cria a
// assinatura e religa na hora. A public key do SDK segue a MESMA regra do
// access token: vem do servidor (plans-checkout { action: "public-key" },
// verify-jwt) - nada de credencial do MP no .env.
// ---------------------------------------------------------------

export async function fetchPlanPublicKey(): Promise<{
  publicKey: string | null;
  error: string | null;
}> {
  if (!supabase) return { publicKey: null, error: "Serviço não configurado. Fale com o suporte." };
  try {
    const { data, error } = await supabase.functions.invoke("plans-checkout", {
      body: { action: "public-key" },
    });
    if (error) {
      const status = (error as { context?: { status?: number } }).context?.status;
      return { publicKey: null, error: planCheckoutError(status) };
    }
    const raw = (data ?? {}) as Record<string, unknown>;
    if (raw.ok !== true || typeof raw.publicKey !== "string")
      return { publicKey: null, error: planCheckoutError() };
    return { publicKey: raw.publicKey, error: null };
  } catch {
    return { publicKey: null, error: planCheckoutError() };
  }
}

const PLAN_SUBSCRIBE_STATUS_MESSAGES: Record<number, string> = {
  402: "O Mercado Pago recusou o pagamento. Confira os dados do cartão.",
  403: "Somente o dono do restaurante pode assinar o plano.",
  404: "A assinatura online ainda não foi publicada. Fale com o suporte.",
  409: "A assinatura online ainda está em homologação. Fale com o suporte para ativar seu plano.",
  502: "O gateway de pagamento não respondeu. Tente novamente em instantes.",
};

const subscribePlanError = (status?: number, serverMessage?: string): string =>
  serverMessage ||
  (status && PLAN_SUBSCRIBE_STATUS_MESSAGES[status]) ||
  "Não foi possível concluir a assinatura. Tente novamente em instantes.";

export async function subscribeWithCard(input: {
  restaurantId: string;
  plan: "basico" | "profissional";
  cardTokenId: string;
  holderEmail?: string;
}): Promise<{ activated: boolean; error: string | null }> {
  const fail = (status?: number, serverMessage?: string) => ({
    activated: false,
    error: subscribePlanError(status, serverMessage),
  });
  if (!supabase) return fail(undefined, "Serviço não configurado. Fale com o suporte.");
  try {
    const { data, error } = await supabase.functions.invoke("plans-subscribe", {
      body: {
        restaurantId: input.restaurantId,
        plan: input.plan,
        cardTokenId: input.cardTokenId,
        ...(input.holderEmail ? { holderEmail: input.holderEmail } : {}),
      },
    });
    if (error) {
      // No erro HTTP a causa em pt-BR vem no corpo (FunctionsHttpError ->
      // context = Response): a recusa real do cartão é a mensagem do
      // servidor; sem corpo legível, cai no mapa de status.
      const context = (
        error as {
          context?: { status?: number; json?: () => Promise<unknown> };
        }
      ).context;
      let serverMessage: string | undefined;
      try {
        const body = (await context?.json?.()) as { error?: unknown } | undefined;
        if (typeof body?.error === "string") serverMessage = body.error;
      } catch {
        // corpo não-JSON (relay/timeout): mapa de status resolve.
      }
      return fail(context?.status, serverMessage);
    }
    const raw = (data ?? {}) as Record<string, unknown>;
    if (raw.ok !== true)
      return fail(undefined, typeof raw.error === "string" ? raw.error : undefined);
    return { activated: raw.activated === true, error: null };
  } catch {
    return fail();
  }
}

// ---------------------------------------------------------------
// Reconciliação sob demanda (spec 2026-10-17): o webhook é otimização,
// não mais a única fonte. Um clique no gate/banner/Settings consulta o
// GET /preapproval/{id} pela edge function plans-verify, que reaplica o
// estado autoritativo do MP pela MESMA RPC idempotente (migração 15).
// O throttle é tentativa-base: gravar ANTES do invoke faz qualquer
// tentativa consumir a janela de 60s, protegendo a cota do MP mesmo
// quando a chamada falha. localStorage em try/catch (modo privado =
// fail-open: segue sem janela, nunca trava o usuário).
// ---------------------------------------------------------------

export type VerifySubscriptionResult = { outcome: VerifyOutcome; message: string };

const verifyKey = (restaurantId?: string) => `verify:${restaurantId ?? "all"}`;

const readVerifyStamp = (key: string): number | null => {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const writeVerifyStamp = (key: string, at: number): void => {
  try {
    window.localStorage.setItem(key, String(at));
  } catch {
    // Sem storage (modo privado/quota): segue sem janela - o servidor ainda valida.
  }
};

export async function verifySubscription(restaurantId?: string): Promise<VerifySubscriptionResult> {
  // Sem cliente não há invoke possível; não consome a janela por isso.
  if (!supabase) return { outcome: "erro", message: verifyMessage("erro") };

  const key = verifyKey(restaurantId);
  if (!canVerify(readVerifyStamp(key), Date.now()))
    return { outcome: "throttled", message: verifyMessage("throttled") };
  writeVerifyStamp(key, Date.now());

  try {
    const { data, error } = await supabase.functions.invoke("plans-verify", {
      body: restaurantId ? { restaurantId } : {},
    });
    if (error) {
      // 404 = função ainda não publicada; 409 = plataforma sem token; etc.
      // (mesmo padrão de startPlanCheckout: o status mora no context.)
      const status = (error as { context?: { status?: number } }).context?.status;
      return { outcome: "erro", message: verifyMessage("erro", status) };
    }
    const raw = (data ?? {}) as { ok?: boolean; results?: { status?: unknown }[] };
    if (raw.ok !== true) return { outcome: "erro", message: verifyMessage("erro") };
    // O shape checked:false não traz results - cai em [] e vira sem-cobranca.
    const statuses = Array.isArray(raw.results)
      ? raw.results.map((result) => String(result?.status ?? ""))
      : [];
    const outcome = verifyResultOutcome(statuses);
    return { outcome, message: verifyMessage(outcome) };
  } catch {
    return { outcome: "erro", message: verifyMessage("erro") };
  }
}

export type Bill = {
  id: string;
  createdAt: number;
  table: number | null;
  scope: "mesa" | "pessoa";
  customerName: string | null;
  total: number;
  // S10 (Fase 2): status da conta e quanto já entrou. Linha legada (banco
  // sem a 14 ou contas antigas) nasce quitada e paga por igual.
  status: "aberta" | "quitada" | "cancelled";
  paidAmount: number;
  // Métodos já aprovados nesta conta (rateio pode somar mais de um).
  methods: string[];
};

type BillRow = {
  id: string;
  created_at: string;
  scope: "mesa" | "pessoa";
  customer_name: string | null;
  total: unknown;
  status?: string | null;
  paid_amount?: unknown;
  table: { number: number } | { number: number }[] | null;
  payment_transactions?: { method: string; status: string }[] | null;
};

// Histórico de contas, recortado por período (índice
// idx_bills_restaurant_created). `range` em ISO; o fim é exclusivo.
// S10: traz status/paid_amount/métodos; banco sem a migração 14 (coluna
// `status` inexistente) cai na cadeia de select de antes - fail-open.
const BILL_FULL_FIELDS =
  "id, created_at, scope, customer_name, total, status, paid_amount, table:restaurant_tables(number), payment_transactions(method, status)";
const BILL_LEGACY_FIELDS =
  "id, created_at, scope, customer_name, total, table:restaurant_tables(number)";

const normalizeBillRow = (row: BillRow): Bill => {
  const embeddedTable = Array.isArray(row.table) ? row.table[0] : row.table;
  const methods = [
    ...new Set(
      (row.payment_transactions ?? [])
        .filter((txn) => txn.status === "approved")
        .map((txn) => txn.method),
    ),
  ];
  return {
    id: row.id,
    createdAt: new Date(row.created_at).getTime(),
    table: embeddedTable?.number ?? null,
    scope: row.scope,
    customerName: row.customer_name,
    total: num(row.total),
    status: row.status === "aberta" || row.status === "cancelled" ? row.status : "quitada",
    paidAmount: row.paid_amount === undefined ? num(row.total) : num(row.paid_amount),
    methods,
  };
};

export async function fetchBills(
  restaurantId: string,
  range: { from: string; to: string },
): Promise<Bill[] | null> {
  if (!supabase) return [];
  const client = supabase;
  const run = (fields: string) =>
    client
      .from("bills")
      .select(fields)
      .eq("restaurant_id", restaurantId)
      .gte("created_at", range.from)
      .lt("created_at", range.to)
      .order("created_at", { ascending: false })
      .limit(500);
  let { data, error } = await run(BILL_FULL_FIELDS);
  // Banco sem a migração 14 ainda: `status`/`paid_amount`/embed não existem.
  if (error) ({ data, error } = await run(BILL_LEGACY_FIELDS));
  if (error) return null;
  return ((data ?? []) as unknown as BillRow[]).map(normalizeBillRow);
}

// ------------------------------------------------------------
// Caixa do dia (migração 23) - página Fechamento & pagamentos.
// A página inteira funciona sem a migração; só a aba Caixa avisa.
// ------------------------------------------------------------
export type CashSession = {
  id: string;
  status: "aberta" | "fechada";
  openedAt: string;
  closedAt: string | null;
  openingAmount: number;
  countedAmount: number | null;
  expectedAmount: number | null;
  difference: number | null;
  notes: string | null;
};

// Sessão + quem abriu/fechou (conferência do dono/gerente).
export type CashSessionHistory = CashSession & {
  openedBy: string | null;
  closedBy: string | null;
};

export type CashMovement = {
  id: string;
  kind: "sangria" | "suprimento";
  amount: number;
  reason: string;
  createdAt: string;
};

export type CashSummary = {
  session: CashSession;
  byMethod: Record<string, number>;
  total: number;
  cash: number;
  bills: number;
  sangrias: number;
  suprimentos: number;
  expectedCash: number;
  movements: CashMovement[];
};

const CASH_SESSION_FIELDS =
  "id, status, opened_at, closed_at, opening_amount, counted_amount, expected_amount, difference, notes";

const CASH_ERROR_MESSAGES: Record<string, string> = {
  already_open: "Já existe um caixa aberto nesta loja. Feche o caixa atual antes de abrir outro.",
  invalid_amount: "Informe um valor válido.",
  session_closed: "Este caixa já foi fechado.",
  session_not_found: "Caixa não encontrado.",
  forbidden: "Você não tem permissão para mexer no caixa.",
  invalid_kind: "Movimento de caixa inválido.",
};

const isMissingTable = (error: { code?: string | null; message?: string | null }) =>
  error.code === "42P01" ||
  error.code === "PGRST205" ||
  /does not exist|could not find the table/i.test(error.message ?? "");

const normalizeCashSession = (row: Record<string, unknown>): CashSession => ({
  id: String(row.id ?? ""),
  status: row.status === "fechada" ? "fechada" : "aberta",
  openedAt: String(row.opened_at ?? ""),
  closedAt: row.closed_at ? String(row.closed_at) : null,
  openingAmount: num(row.opening_amount),
  countedAmount: row.counted_amount == null ? null : num(row.counted_amount),
  expectedAmount: row.expected_amount == null ? null : num(row.expected_amount),
  difference: row.difference == null ? null : num(row.difference),
  notes: (row.notes as string | null) ?? null,
});

const normalizeCashMovement = (row: Record<string, unknown>): CashMovement => ({
  id: String(row.id ?? ""),
  kind: row.kind === "suprimento" ? "suprimento" : "sangria",
  amount: num(row.amount),
  reason: String(row.reason ?? ""),
  createdAt: String(row.created_at ?? ""),
});

const CASH_UNAVAILABLE =
  "Caixa do dia indisponível: aplique a migração 23 e habilite as funções do caixa em Settings → API → Functions.";

const cashRefusal = (code: string | undefined) =>
  CASH_ERROR_MESSAGES[String(code ?? "")] ?? "Não foi possível concluir a operação do caixa.";

export async function fetchCashSession(restaurantId: string): Promise<{
  open: CashSession | null;
  movements: CashMovement[];
  lastClosed: CashSession | null;
  unavailable: boolean;
}> {
  const empty = {
    open: null,
    movements: [] as CashMovement[],
    lastClosed: null,
    unavailable: false,
  };
  const client = supabase;
  if (!client) return { ...empty, unavailable: true };

  const { data, error } = await client
    .from("cash_sessions")
    .select(CASH_SESSION_FIELDS)
    .eq("restaurant_id", restaurantId)
    .order("opened_at", { ascending: false })
    .limit(10);
  if (error) return { ...empty, unavailable: isMissingTable(error) };

  const sessions = (data ?? []).map((row) =>
    normalizeCashSession(row as unknown as Record<string, unknown>),
  );
  const open = sessions.find((session) => session.status === "aberta") ?? null;
  const lastClosed = sessions.find((session) => session.status === "fechada") ?? null;

  let movements: CashMovement[] = [];
  if (open) {
    const { data: rows } = await client
      .from("cash_movements")
      .select("id, kind, amount, reason, created_at")
      .eq("session_id", open.id)
      .order("created_at", { ascending: false });
    movements = (rows ?? []).map((row) =>
      normalizeCashMovement(row as unknown as Record<string, unknown>),
    );
  }

  return { open, movements, lastClosed, unavailable: false };
}

// Histórico de caixas do período (página Financeiro). A RLS da migração 23 já
// libera leitura para a equipe; sem a migração a seção avisa e degrada.
export async function fetchCashSessions(
  restaurantId: string,
  range: { from: string; to: string },
): Promise<{ rows: CashSessionHistory[]; unavailable: boolean }> {
  const client = supabase;
  if (!client) return { rows: [], unavailable: true };
  const { data, error } = await client
    .from("cash_sessions")
    .select(
      "id, status, opened_at, closed_at, opening_amount, counted_amount, expected_amount, difference, notes, opened_by, closed_by",
    )
    .eq("restaurant_id", restaurantId)
    .gte("opened_at", range.from)
    .lt("opened_at", range.to)
    .order("opened_at", { ascending: false })
    .limit(200);
  if (error) return { rows: [], unavailable: isMissingTable(error) };
  return {
    rows: (data ?? []).map((row) => ({
      ...normalizeCashSession(row as unknown as Record<string, unknown>),
      openedBy: (row.opened_by as string | null) ?? null,
      closedBy: (row.closed_by as string | null) ?? null,
    })),
    unavailable: false,
  };
}

export async function openCashSession(input: {
  restaurantId: string;
  amount: number;
}): Promise<{ ok: boolean; error?: string; unavailable?: boolean }> {
  if (!supabase)
    return { ok: false, unavailable: true, error: "Serviço não configurado. Fale com o suporte." };
  const { data, error } = await privateRpc<{ ok?: boolean; error?: string }>("open_cash_session", {
    p_restaurant: input.restaurantId,
    p_amount: round2(input.amount),
  });
  if (error) {
    return isMissingRpc(error)
      ? { ok: false, unavailable: true, error: CASH_UNAVAILABLE }
      : { ok: false, error: error.message };
  }
  if (data?.ok !== true) return { ok: false, error: cashRefusal(data?.error) };
  return { ok: true };
}

export async function registerCashMovement(input: {
  sessionId: string;
  kind: "sangria" | "suprimento";
  amount: number;
  reason?: string;
}): Promise<{ ok: boolean; error?: string; unavailable?: boolean }> {
  if (!supabase)
    return { ok: false, unavailable: true, error: "Serviço não configurado. Fale com o suporte." };
  const { data, error } = await privateRpc<{ ok?: boolean; error?: string }>(
    "register_cash_movement",
    {
      p_session: input.sessionId,
      p_kind: input.kind,
      p_amount: round2(input.amount),
      p_reason: input.reason ?? "",
    },
  );
  if (error) {
    return isMissingRpc(error)
      ? { ok: false, unavailable: true, error: CASH_UNAVAILABLE }
      : { ok: false, error: error.message };
  }
  if (data?.ok !== true) return { ok: false, error: cashRefusal(data?.error) };
  return { ok: true };
}

export async function closeCashSession(input: {
  sessionId: string;
  counted: number;
  notes?: string;
}): Promise<{
  ok: boolean;
  error?: string;
  unavailable?: boolean;
  expectedCash?: number;
  difference?: number;
}> {
  if (!supabase)
    return { ok: false, unavailable: true, error: "Serviço não configurado. Fale com o suporte." };
  const { data, error } = await privateRpc<{
    ok?: boolean;
    error?: string;
    expected_cash?: number;
    difference?: number;
  }>("close_cash_session", {
    p_session: input.sessionId,
    p_counted: round2(input.counted),
    p_notes: input.notes ?? null,
  });
  if (error) {
    return isMissingRpc(error)
      ? { ok: false, unavailable: true, error: CASH_UNAVAILABLE }
      : { ok: false, error: error.message };
  }
  if (data?.ok !== true) return { ok: false, error: cashRefusal(data?.error) };
  return {
    ok: true,
    expectedCash: num(data.expected_cash),
    difference: num(data.difference),
  };
}

export async function fetchCashSummary(
  sessionId: string,
): Promise<{ summary: CashSummary | null; unavailable: boolean }> {
  if (!supabase) return { summary: null, unavailable: true };
  const { data, error } = await privateRpc<Record<string, unknown>>("cash_summary", {
    p_session: sessionId,
  });
  if (error) return { summary: null, unavailable: isMissingRpc(error) };
  if (!data || data.ok !== true) return { summary: null, unavailable: false };
  const rawSession = data.session as Record<string, unknown> | undefined;
  if (!rawSession) return { summary: null, unavailable: false };
  const byMethodRaw = (data.by_method ?? {}) as Record<string, unknown>;
  const byMethod: Record<string, number> = {};
  for (const [method, value] of Object.entries(byMethodRaw)) byMethod[method] = num(value);
  const movements = Array.isArray(data.movements)
    ? (data.movements as Record<string, unknown>[]).map(normalizeCashMovement)
    : [];
  return {
    summary: {
      session: normalizeCashSession(rawSession),
      byMethod,
      total: num(data.total),
      cash: num(data.cash),
      bills: Number(data.bills ?? 0),
      sangrias: num(data.sangrias),
      suprimentos: num(data.suprimentos),
      expectedCash: num(data.expected_cash),
      movements,
    },
    unavailable: false,
  };
}

// Totais por forma de pagamento num período (histórico/fechamento).
export async function fetchPaymentTotals(
  restaurantId: string,
  range: { from: string; to: string },
): Promise<Record<string, number>> {
  const client = supabase;
  if (!client) return {};
  const { data, error } = await client
    .from("payment_transactions")
    .select("method, amount")
    .eq("restaurant_id", restaurantId)
    .eq("status", "approved")
    .gte("created_at", range.from)
    .lt("created_at", range.to)
    .limit(2000);
  if (error) return {};
  const totals: Record<string, number> = {};
  for (const row of data ?? []) {
    const method = String(row.method ?? "");
    totals[method] = num(totals[method]) + num(row.amount);
  }
  for (const method of Object.keys(totals)) totals[method] = round2(totals[method]!);
  return totals;
}

// Recebimentos de uma conta (histórico + reimpressão do recibo).
export type BillPayment = {
  method: string;
  status: string;
  amount: number;
  receivedAmount: number | null;
  changeAmount: number | null;
  paidAt: string | null;
};

export async function fetchBillPayments(billId: string): Promise<BillPayment[]> {
  const client = supabase;
  if (!client) return [];
  const { data, error } = await client
    .from("payment_transactions")
    .select("method, status, amount, received_amount, change_amount, paid_at")
    .eq("bill_id", billId)
    .order("created_at", { ascending: true });
  if (error) return [];
  return (data ?? []).map((row) => ({
    method: String(row.method ?? ""),
    status: String(row.status ?? ""),
    amount: num(row.amount),
    receivedAmount: row.received_amount == null ? null : num(row.received_amount),
    changeAmount: row.change_amount == null ? null : num(row.change_amount),
    paidAt: row.paid_at ? String(row.paid_at) : null,
  }));
}

// Itens de uma conta fechada (recibo reimpresso pelo histórico).
export type BillItemLine = { name: string; quantity: number; unitPrice: number };

export async function fetchBillItems(billId: string): Promise<BillItemLine[]> {
  const client = supabase;
  if (!client) return [];
  const { data, error } = await client
    .from("bill_orders")
    .select("orders(order_items(name, quantity, unit_price))")
    .eq("bill_id", billId);
  if (error) return [];
  const lines: BillItemLine[] = [];
  for (const row of (data ?? []) as unknown as Record<string, unknown>[]) {
    const embedded = row.orders;
    const orders = Array.isArray(embedded) ? embedded : embedded ? [embedded] : [];
    for (const order of orders as Record<string, unknown>[]) {
      const items = Array.isArray(order.order_items) ? order.order_items : [];
      for (const item of items as Record<string, unknown>[]) {
        lines.push({
          name: String(item.name ?? ""),
          quantity: Number(item.quantity ?? 0),
          unitPrice: num(item.unit_price),
        });
      }
    }
  }
  return lines;
}

// Conta fechada com a composição gravada (recibo fiel).
export type BillDetail = {
  id: string;
  // Dono da conta - a emissão do recibo usa para buscar o emitente sem uma
  // segunda query em `bills` (a RPC issue_receipt deriva no servidor).
  restaurantId: string;
  table: number | null;
  scope: "mesa" | "pessoa";
  customerName: string | null;
  subtotal: number;
  serviceFee: number;
  discount: number;
  tip: number;
  total: number;
  paidAmount: number;
  status: "aberta" | "quitada" | "cancelled";
  createdAt: string;
};

export async function fetchBillDetail(billId: string): Promise<BillDetail | null> {
  const client = supabase;
  if (!client) return null;
  const { data, error } = await client
    .from("bills")
    .select(
      "id, restaurant_id, scope, customer_name, subtotal, service_fee, discount_amount, tip_amount, total, paid_amount, status, created_at, table:restaurant_tables(number)",
    )
    .eq("id", billId)
    .maybeSingle();
  if (error || !data) return null;
  const row = data as unknown as Record<string, unknown>;
  const embedded = row.table;
  const table = Array.isArray(embedded) ? embedded[0] : embedded;
  return {
    id: String(row.id ?? ""),
    restaurantId: String(row.restaurant_id ?? ""),
    table: (table as { number?: number } | null)?.number ?? null,
    scope: row.scope === "pessoa" ? "pessoa" : "mesa",
    customerName: (row.customer_name as string | null) ?? null,
    subtotal: num(row.subtotal),
    serviceFee: num(row.service_fee),
    discount: num(row.discount_amount),
    tip: num(row.tip_amount),
    total: num(row.total),
    paidAmount: num(row.paid_amount),
    status:
      row.status === "aberta" || row.status === "cancelled"
        ? (row.status as BillDetail["status"])
        : "quitada",
    createdAt: String(row.created_at ?? ""),
  };
}

// --------------------------------------------------------------- Recibos (spec 2026-12-24)
// Um recibo por recebimento, numerado e guardado (migração 41). A emissão é
// best-effort dentro de closeBill/registerPayment - pagamento nunca falha por
// causa do recibo. O payload é o snapshot ReceiptData (imutável): a 2ª via
// sobrevive à exclusão/anonimização da conta (migrações 19/26).

export type ReceiptRow = {
  id: string;
  billId: string | null;
  number: number;
  amount: number;
  createdAt: string;
  receipt: ReceiptData;
};

// Defensivo: payload corrompido/incompleto vira recibo mínimo - a listagem
// nunca quebra por uma linha ruim.
const normalizeReceiptPayload = (raw: unknown): ReceiptData => {
  const source = (raw ?? {}) as Record<string, unknown>;
  return {
    restaurantName: typeof source.restaurantName === "string" ? source.restaurantName : "",
    issuer: normalizeIssuer(source.issuer),
    number: typeof source.number === "number" ? source.number : null,
    table: typeof source.table === "number" ? source.table : null,
    person: typeof source.person === "string" ? source.person : null,
    billId: typeof source.billId === "string" ? source.billId : undefined,
    closedAt: typeof source.closedAt === "string" ? source.closedAt : new Date().toISOString(),
    items: Array.isArray(source.items) ? (source.items as ReceiptData["items"]) : [],
    subtotal: num(source.subtotal),
    serviceFee: num(source.serviceFee),
    discount: num(source.discount),
    tip: num(source.tip),
    total: num(source.total),
    paid: num(source.paid),
    remaining: typeof source.remaining === "number" ? source.remaining : null,
    payments: Array.isArray(source.payments) ? (source.payments as ReceiptData["payments"]) : [],
    change: typeof source.change === "number" ? source.change : undefined,
    notes: typeof source.notes === "string" ? source.notes : null,
  };
};

const mapReceiptRow = (row: Record<string, unknown>): ReceiptRow => {
  const number = Number(row.number ?? 0);
  return {
    id: String(row.id ?? ""),
    billId: row.bill_id == null ? null : String(row.bill_id),
    number,
    amount: num(row.amount),
    createdAt: String(row.created_at ?? ""),
    // A coluna `number` é a fonte da verdade (o payload não a carrega).
    receipt: { ...normalizeReceiptPayload(row.payload), number },
  };
};

const RECEIPT_FIELDS = "id, bill_id, number, amount, created_at, payload";

export async function fetchReceipts(restaurantId: string): Promise<ReceiptRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("receipts")
    .select(RECEIPT_FIELDS)
    .eq("restaurant_id", restaurantId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) return [];
  return ((data ?? []) as Record<string, unknown>[]).map(mapReceiptRow);
}

export async function fetchReceiptByBill(billId: string): Promise<ReceiptRow | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("receipts")
    .select(RECEIPT_FIELDS)
    .eq("bill_id", billId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  return mapReceiptRow(data as Record<string, unknown>);
}

export async function fetchIssuer(restaurantId: string): Promise<Issuer> {
  if (!supabase) return normalizeIssuer(null);
  const { data, error } = await supabase
    .from("restaurants")
    .select("issuer")
    .eq("id", restaurantId)
    .maybeSingle();
  if (error || !data) return normalizeIssuer(null);
  return normalizeIssuer((data as Record<string, unknown>).issuer);
}

export async function updateIssuer(restaurantId: string, issuer: Issuer): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const { error } = await supabase.from("restaurants").update({ issuer }).eq("id", restaurantId);
  return error ? error.message : null;
}

// Monta o recibo a partir do estado ATUAL da conta e o emite via RPC. Nunca
// lança: devolve `null` quando falha (o chamador marca receiptFailed). O
// amount é o valor recebido NESTE recebimento (último pagamento aprovado) -
// quitação integral = total; parcela = o valor da parcela.
export async function issueReceiptForBill(
  billId: string,
): Promise<{ id: string; number: number } | null> {
  if (!supabase) return null;
  const [detail, items, payments] = await Promise.all([
    fetchBillDetail(billId),
    fetchBillItems(billId),
    fetchBillPayments(billId),
  ]);
  if (!detail) return null;

  const restaurant = await supabase
    .from("restaurants")
    .select("name, issuer")
    .eq("id", detail.restaurantId)
    .maybeSingle();
  const restRow = (restaurant.data ?? null) as Record<string, unknown> | null;
  const issuer = normalizeIssuer(restRow?.issuer);
  const restaurantName = typeof restRow?.name === "string" ? restRow.name : "";

  const approved = payments.filter((payment) => payment.status === "approved");
  const lastPaidAt = [...approved].reverse().find((payment) => payment.paidAt)?.paidAt;
  const remaining = Math.max(detail.total - detail.paidAmount, 0);
  const amount = approved.length ? num(approved[approved.length - 1].amount) : detail.paidAmount;

  const receipt: ReceiptData = {
    restaurantName,
    issuer,
    table: detail.table,
    person: detail.customerName,
    billId: detail.id,
    closedAt: lastPaidAt ?? detail.createdAt,
    items,
    subtotal: detail.subtotal,
    serviceFee: detail.serviceFee,
    discount: detail.discount,
    tip: detail.tip,
    total: detail.total,
    paid: detail.paidAmount,
    remaining,
    payments: approved.map((payment) => ({ method: payment.method, amount: payment.amount })),
    change: approved.reduce((sum, payment) => sum + (payment.changeAmount ?? 0), 0),
  };

  const { data, error } = await privateRpc<Record<string, unknown>>("issue_receipt", {
    p_bill_id: billId,
    p_amount: amount,
    p_payload: receipt,
  });
  if (error || data?.ok !== true) return null;
  return { id: String(data.id ?? ""), number: Number(data.number ?? 0) };
}

export async function syncProducts(
  next: Product[],
  ctx: { restaurantId: string; current: Product[]; categories: Category[] },
): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const categoryIdOf = (name: string) =>
    ctx.categories.find((category) => category.name === name)?.id ?? null;

  const currentById = new Map(ctx.current.map((product) => [product.id, product]));
  const nextIds = new Set(next.map((product) => product.id));
  const removed = ctx.current.filter((product) => !nextIds.has(product.id));

  if (removed.length) {
    const { error } = await supabase
      .from("products")
      .delete()
      .in(
        "id",
        removed.map((product) => product.id),
      );
    if (error) return error.message;
  }

  for (const [index, product] of next.entries()) {
    const isNew = !currentById.has(product.id);
    const old = currentById.get(product.id);
    const categoryId = categoryIdOf(product.category);
    if (isNew && !categoryId) return `Categoria "${product.category}" não existe.`;
    const payload: Record<string, unknown> = {
      name: product.name,
      description: product.description,
      price: product.price,
      image: product.image,
      popular: Boolean(product.popular),
      available: product.available,
      position: index,
      // S4: estoque e agenda entram no INSERT e no UPDATE. `schedule` vira
      // null quando não há janela (D2: null/[] = sempre à venda) e a comparação
      // no diff é por JSON, porque o array é ordenado pelo normalizeWindows.
      stock_qty: product.stockQty,
      schedule: product.windows.length ? product.windows : null,
      // Migração 34: preço "de"/riscado (display only). `null` = sem promo.
      compare_at_price: product.compareAtPrice ?? null,
      // P2 (migração 40): rota do produto (cozinha/balcao).
      route: product.route === "balcao" ? "balcao" : "cozinha",
    };
    if (categoryId) payload.category_id = categoryId;
    if (isNew) {
      const { error } = await supabase
        .from("products")
        .insert({ id: product.id, restaurant_id: ctx.restaurantId, ...payload });
      if (error) return error.message;
      continue;
    }
    const changed =
      old!.name !== product.name ||
      old!.description !== product.description ||
      old!.price !== product.price ||
      old!.image !== product.image ||
      old!.available !== product.available ||
      Boolean(old!.popular) !== Boolean(product.popular) ||
      old!.category !== product.category ||
      (old!.stockQty ?? null) !== (product.stockQty ?? null) ||
      (old!.compareAtPrice ?? null) !== (product.compareAtPrice ?? null) ||
      (old!.route ?? "cozinha") !== (product.route ?? "cozinha") ||
      JSON.stringify(old!.windows ?? []) !== JSON.stringify(product.windows);
    if (!changed) continue;
    const { error } = await supabase.from("products").update(payload).eq("id", product.id);
    if (error) return error.message;
  }
  return null;
}

// S5 (D15): reescreve os pares de UM produto - apaga todas as linhas de origem
// e reinsere as novas com `position` = índice. Poucas linhas por save, sem diff.
// Roda SÓ depois do syncProducts dar certo (a FK do produto recém-criado, cujo
// id nasce no cliente, precisa existir).
export async function saveProductSuggestions(input: {
  restaurantId: string;
  productId: string;
  ids: string[];
}): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const { error: deleteError } = await supabase
    .from("product_suggestions")
    .delete()
    .eq("product_id", input.productId);
  if (deleteError) return deleteError.message;
  if (!input.ids.length) return null;
  const { error } = await supabase.from("product_suggestions").insert(
    input.ids.map((suggestedId, index) => ({
      restaurant_id: input.restaurantId,
      product_id: input.productId,
      suggested_id: suggestedId,
      position: index,
    })),
  );
  return error ? error.message : null;
}

// Fase 1 (item 1): reescreve os vínculos adicional↔produto de UM produto
// (molde de saveProductSuggestions). Roda SÓ depois do syncProducts dar
// certo - o id do produto novo nasce no cliente e a FK precisa existir.
export async function saveProductExtras(input: {
  restaurantId: string;
  productId: string;
  ids: string[];
}): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const { error: deleteError } = await supabase
    .from("product_extra_links")
    .delete()
    .eq("product_id", input.productId);
  if (deleteError) return deleteError.message;
  if (!input.ids.length) return null;
  const { error } = await supabase.from("product_extra_links").insert(
    input.ids.map((extraId) => ({
      restaurant_id: input.restaurantId,
      product_id: input.productId,
      extra_id: extraId,
    })),
  );
  return error ? error.message : null;
}

export async function syncCategories(
  next: string[],
  ctx: { restaurantId: string; current: Category[] },
): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const removed = ctx.current.filter((category) => !next.includes(category.name));
  const added = next.filter((name) => !ctx.current.some((category) => category.name === name));

  const pairs = Math.min(removed.length, added.length);
  for (let index = 0; index < pairs; index += 1) {
    const { error } = await supabase
      .from("categories")
      .update({ name: added[index], position: index })
      .eq("id", removed[index].id);
    if (error) return error.message;
  }
  if (removed.length > pairs) {
    const { error } = await supabase
      .from("categories")
      .delete()
      .in(
        "id",
        removed.slice(pairs).map((category) => category.id),
      );
    if (error) return error.message;
  }
  for (let index = pairs; index < added.length; index += 1) {
    const { error } = await supabase.from("categories").insert({
      restaurant_id: ctx.restaurantId,
      name: added[index],
      position: next.indexOf(added[index]),
    });
    if (error) return error.message;
  }
  return null;
}

// Resultado tipado de syncTables (D9): o App abre o PlanLimitModal quando o
// código for `table_limit`, em vez de um alert() genérico.
export type SyncTablesResult = {
  code: "table_limit" | "table_has_orders" | "db";
  message: string;
} | null;

export async function syncTables(
  next: Table[],
  ctx: { restaurantId: string; current: Table[]; plan: string },
): Promise<SyncTablesResult> {
  if (!supabase) return { code: "db", message: "Serviço não configurado. Fale com o suporte." };
  // A linha técnica do balcão (migração 47) nunca é criada, editada ou
  // removida pelo editor de mesas - mesmo que chegue misturada em `current`.
  const nextTables = next.filter((table) => !table.isCounter);
  const currentTables = ctx.current.filter((table) => !table.isCounter);
  const activeNow = nextTables.filter((table) => table.active).length;
  const activeBefore = currentTables.filter((table) => table.active).length;
  // Guarda do limite em duas camadas (D8): a UI já bloqueou, aqui pegamos a
  // segunda aba. Só barra quem está AUMENTANDO - quem já está acima do limite
  // não é travado ao editar/desativar mesas. `null` (Profissional) não trava.
  const limit = tableLimit(ctx.plan);
  if (limit !== null && activeNow > limit && activeNow > activeBefore)
    return { code: "table_limit", message: tableLimitMessage(limit) };
  const currentByNumber = new Map(currentTables.map((table) => [table.id, table]));
  const nextNumbers = new Set(nextTables.map((table) => table.id));
  const removed = currentTables.filter((table) => !nextNumbers.has(table.id));

  if (removed.length) {
    const ids = removed.map((table) => table.uid).filter((uid): uid is string => Boolean(uid));
    if (ids.length) {
      const { error } = await supabase.from("restaurant_tables").delete().in("id", ids);
      if (error) {
        // FK restrict: mesa com pedidos/comandas no histórico não pode sumir.
        if (error.code === "23503")
          return {
            code: "table_has_orders",
            message: "Essa mesa tem pedidos no histórico. Desative a mesa em vez de apagá-la.",
          };
        return { code: "db", message: error.message };
      }
    }
  }

  for (const table of nextTables) {
    const old = currentByNumber.get(table.id);
    if (!old) {
      const { error } = await supabase.from("restaurant_tables").insert({
        restaurant_id: ctx.restaurantId,
        number: table.id,
        seats: table.seats,
        location: table.location,
        active: table.active,
      });
      if (error) return { code: "db", message: error.message };
      continue;
    }
    if (!old.uid) continue;
    const changed =
      old.seats !== table.seats || old.location !== table.location || old.active !== table.active;
    if (!changed) continue;
    const { error } = await supabase
      .from("restaurant_tables")
      .update({
        seats: table.seats,
        location: table.location,
        active: table.active,
      })
      .eq("id", old.uid);
    if (error) return { code: "db", message: error.message };
  }
  return null;
}

export async function fetchTeam(restaurantId: string, selfId: string): Promise<TeamMember[]> {
  if (!supabase) return [];
  const { data: memberRows, error } = await supabase
    .from("restaurant_members")
    .select("user_id, role, created_at")
    .eq("restaurant_id", restaurantId)
    .order("created_at");
  if (error || !memberRows?.length) return [];
  const ids = (memberRows as { user_id: string; role: Role }[]).map((row) => row.user_id);
  const { data: profileRows } = await supabase
    .from("profiles")
    .select("id, name, email")
    .in("id", ids);
  const profileById = new Map(
    (
      (profileRows ?? []) as {
        id: string;
        name: string | null;
        email: string | null;
      }[]
    ).map((profile) => [profile.id, profile]),
  );
  return (memberRows as { user_id: string; role: Role }[]).map((row) => {
    const profile = profileById.get(row.user_id);
    const email = profile?.email ?? "";
    return {
      userId: row.user_id,
      name: profile?.name || email.split("@")[0] || "Membro",
      email,
      role: row.role,
      self: row.user_id === selfId,
    };
  });
}

export async function addTeamMember(input: {
  restaurantId: string;
  email: string;
  role: Role;
}): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  // D-9 (auditoria 2026-10-29 / migração 21): o "diretório" de perfis virou
  // a RPC private.find_profile_by_email - só dono/gerente consulta, match
  // exato case-insensitive (sem curinga). Banco ainda sem a RPC (ou sem a
  // função habilitada), cai no select direto, que vale ANTES da migração 21
  // (fail-open, mesmo molde do fetchTableOrders / D-6).
  const { data: found, error: rpcError } = await supabase
    .schema("private")
    .rpc("find_profile_by_email", { p_email: input.email });
  let profileId: string | null = null;
  if (rpcError) {
    if (!isMissingRpc(rpcError)) return rpcError.message;
    const { data: profile, error } = await supabase
      .from("profiles")
      .select("id")
      .ilike("email", input.email)
      .maybeSingle();
    if (error) return error.message;
    profileId = (profile as { id: string } | null)?.id ?? null;
  } else {
    // 0 linhas também quando o caller não é dono/gerente de loja nenhuma -
    // a UI só chega aqui com perfil de equipe, então a mensagem abaixo
    // continua certa no fluxo real.
    profileId = ((found as { id: string }[] | null) ?? [])[0]?.id ?? null;
  }
  if (!profileId)
    return "Nenhuma conta encontrada com esse e-mail. Peça para a pessoa se cadastrar em /cadastro primeiro.";
  const { error: insertError } = await supabase.from("restaurant_members").insert({
    restaurant_id: input.restaurantId,
    user_id: profileId,
    role: input.role,
  });
  if (insertError) {
    if (/duplicate/i.test(insertError.message)) return "Essa pessoa já é membro da equipe.";
    return insertError.message;
  }
  return null;
}

export async function updateTeamRole(input: {
  restaurantId: string;
  userId: string;
  role: Role;
}): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const { error } = await supabase
    .from("restaurant_members")
    .update({ role: input.role })
    .eq("restaurant_id", input.restaurantId)
    .eq("user_id", input.userId);
  if (error) return error.message;
  return null;
}

export async function removeTeamMember(input: {
  restaurantId: string;
  userId: string;
}): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const { error } = await supabase
    .from("restaurant_members")
    .delete()
    .eq("restaurant_id", input.restaurantId)
    .eq("user_id", input.userId);
  if (error) return error.message;
  return null;
}

export type AdminRestaurant = {
  uid: string;
  name: string;
  slug?: string;
  city: string;
  plan: string;
  status: "Ativo" | "Inadimplente" | "Teste";
  revenue: number;
  // `undefined` = coluna nem selecionada (banco sem a migração 04);
  // `null` = selecionada e vazia. `subscriptionState()` lê essa diferença.
  trialEndsAt: string | null | undefined;
};

export async function fetchAdminRestaurants(): Promise<AdminRestaurant[] | null> {
  const client = supabase;
  if (!client) return null;
  type Row = {
    id: string;
    name: string;
    slug?: string | null;
    city: string | null;
    plan: string;
    status: string;
    monthly_price: number;
    trial_ends_at?: string | null;
  };
  const map = (rows: Row[]): AdminRestaurant[] =>
    rows.map((row) => ({
      uid: row.id,
      name: row.name,
      slug: row.slug ?? undefined,
      city: row.city ?? "—",
      plan: row.plan === "profissional" ? "Profissional" : "Básico",
      status:
        row.status === "ativo" ? "Ativo" : row.status === "inadimplente" ? "Inadimplente" : "Teste",
      revenue: num(row.monthly_price),
      trialEndsAt: row.trial_ends_at,
    }));

  const select = (fields: string) => client.from("restaurants").select(fields).order("name");
  let { data, error } = await select("id, name, slug, city, plan, status, monthly_price, trial_ends_at");
  // Banco sem a migração 04_trial_assinatura.sql: repete sem a coluna, senão o
  // SuperAdmin inteiro fica numa tela de erro "Tentar novamente" infinita.
  if (error) ({ data, error } = await select("id, name, slug, city, plan, status, monthly_price"));
  if (error) ({ data, error } = await select("id, name, city, plan, status, monthly_price"));
  if (error) return null;
  return map((data ?? []) as unknown as Row[]);
}

export async function updateAdminRestaurantStatus(
  uid: string,
  status: "Ativo" | "Inadimplente" | "Teste",
): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const value = status === "Ativo" ? "ativo" : status === "Inadimplente" ? "inadimplente" : "teste";
  if (value !== "teste") {
    const { error } = await supabase.from("restaurants").update({ status: value }).eq("id", uid);
    return error ? error.message : null;
  }
  // D13: voltar para "Teste" reescreve a data (dar mais 7 dias é o botão
  // natural do suporte). Se o banco ainda não tem a coluna, repete só o status.
  let { error } = await supabase
    .from("restaurants")
    .update({ status: value, trial_ends_at: trialEndsIn() })
    .eq("id", uid);
  if (error)
    ({ error } = await supabase.from("restaurants").update({ status: value }).eq("id", uid));
  return error ? error.message : null;
}

// Endereço público do cardápio: /<slug> (na raiz do domínio)
export function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export async function updateRestaurantProfile(input: {
  restaurantId: string;
  name: string;
  slug: string;
  city: string;
}): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const name = input.name.trim();
  const slug = slugify(input.slug);
  if (!name) return "Informe o nome do restaurante.";
  if (!slug) return "Informe um endereço para o cardápio.";
  const { data: clash, error: clashError } = await supabase
    .from("restaurants")
    .select("id")
    .eq("slug", slug)
    .neq("id", input.restaurantId)
    .limit(1);
  if (clashError) return clashError.message;
  if (clash?.length) return "Já existe um cardápio com esse endereço.";
  // A policy de update aceita dono/gerente/super admin; sem .select() o
  // PostgREST devolve zero linhas sem erro e o salvar pareceria ter funcionado.
  const { data, error } = await supabase
    .from("restaurants")
    .update({ name, slug, city: input.city.trim() || null })
    .eq("id", input.restaurantId)
    .select("id");
  if (error) return error.message;
  if (!data?.length) return "Você não tem permissão para editar este restaurante.";
  return null;
}
