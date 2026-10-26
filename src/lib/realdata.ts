import { supabase } from "./backend";
import {
  DEFAULT_PAYMENT_CONFIG,
  normalizeSecuritySettings,
  orderTotal,
  type BillScope,
  type BillSummary,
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

export type Category = { id: string; name: string; position: number };
export type TeamMember = {
  userId: string;
  name: string;
  email: string;
  role: Role;
  self: boolean;
};

const num = (value: unknown) => Number(value ?? 0);

const PUBLIC_RESTAURANT_FIELDS = "id, name, slug, city";
const PUBLIC_IDENTITY_FIELDS = "logo_url, banner_url, theme_color, published";
const PUBLIC_PROFILE_FIELDS = "description, hours, address, phone";
const PUBLIC_BRAND_FIELDS = `${PUBLIC_RESTAURANT_FIELDS}, ${PUBLIC_IDENTITY_FIELDS}, ${PUBLIC_PROFILE_FIELDS}, theme`;
const PUBLIC_LEGACY_FIELDS = `${PUBLIC_RESTAURANT_FIELDS}, ${PUBLIC_IDENTITY_FIELDS}`;
// S8 (D18): o visitante do cardápio enxerga a régua anti-fraude — o endereço já
// é público e a coordenada não acrescenta vazamento novo. Banco sem a 11 cai
// no tier de baixo e o cardápio segue com os defaults.
const PUBLIC_SECURITY_FIELDS = `${PUBLIC_BRAND_FIELDS}, security_settings`;

export async function fetchPublicRestaurant(slug: string): Promise<Restaurant | null> {
  const client = supabase;
  if (!client) return null;
  const query = (fields: string) =>
    client.from("restaurants_public").select(fields).eq("slug", slug).maybeSingle();
  let { data, error } = await query(PUBLIC_SECURITY_FIELDS);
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
  phone?: string;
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
  if (input.phone !== undefined) payload.phone = input.phone;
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
  const payload = {
    paperWidth: settings.paperWidth === 58 ? 58 : 80,
    autoPrint: settings.autoPrint === true,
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

const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
};

// Upload para o bucket público "assets" (caminho {restaurantId}/arquivo).
// Devolve a URL pública pra guardar em logo_url/banner_url/products.image.
export async function uploadRestaurantAsset(input: {
  restaurantId: string;
  file: File;
  kind: "logo" | "banner" | "product" | "avatar";
}): Promise<{ url: string } | { error: string }> {
  if (!supabase) return { error: "Serviço não configurado. Fale com o suporte." };
  const extension = IMAGE_EXTENSIONS[input.file.type];
  if (!extension) return { error: "Envie uma imagem PNG, JPG, WebP ou GIF." };
  if (input.file.size > 5 * 1024 * 1024) return { error: "A imagem pode ter no máximo 5 MB." };
  const path = `${input.restaurantId}/${input.kind}-${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from("assets").upload(path, input.file, {
    cacheControl: "3600",
    upsert: false,
  });
  if (error) {
    if (/row-level security|policy/i.test(error.message))
      return { error: "Você não tem permissão para enviar imagens deste restaurante." };
    return { error: error.message };
  }
  const { data } = supabase.storage.from("assets").getPublicUrl(path);
  return { url: data.publicUrl };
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
const PRODUCT_FIELDS = "id, name, description, price, image, popular, available, position";
const PRODUCT_STOCK_FIELDS = `${PRODUCT_FIELDS}, stock_qty, schedule`;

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
  // banco sem o 07 não pode deixar o cardápio inteiro em branco — só perde os
  // campos novos, que caem em `stockQty: null` / `windows: []` (D1/D2).
  let { data, error } = await run(PRODUCT_STOCK_FIELDS);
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
};

// S5: pares de venda cruzada, ordenados por `position` — a ordem é o que o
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

// S8 (D13): as 3 colunas de sessão entram só na frente da cadeia — banco sem a
// migração 11 perde o gate de PIN, não a lista de mesas. `session_active` vem
// pelo canal `menu-tables`/`panel-tables` que já existe (mesma tabela).
// S9 (D35): as 2 colunas do relógio entram na mesma cadeia — banco sem a
// migração 12 cai no fallback de 5 campos e desliga o gate (a ordem de
// publicação é migração primeiro, front depois).
const TABLE_FIELDS = "id, number, seats, location, active";
const TABLE_SESSION_FIELDS = `${TABLE_FIELDS}, session_active, session_opened_by, session_opened_at, session_expires_at, session_close_reason`;
// S11: `qr_secret` só existe depois da migração 16. Se o banco ainda não tem,
// o `run` abaixo cai no erro e a leitura recai para os campos antigos — o QR
// sai sem a chave e o `open` entra no modo legado (fail-open, como o gate).
const TABLE_QR_FIELDS = `${TABLE_SESSION_FIELDS}, qr_secret`;

export async function fetchTables(restaurantId: string): Promise<Table[]> {
  const client = supabase;
  if (!client) return [];
  const run = (fields: string) =>
    client
      .from("restaurant_tables")
      .select(fields)
      .eq("restaurant_id", restaurantId)
      .order("number");
  let { data, error } = await run(TABLE_QR_FIELDS);
  if (error) ({ data, error } = await run(TABLE_SESSION_FIELDS));
  if (error) ({ data } = await run(TABLE_FIELDS));
  return ((data ?? []) as unknown as TableRow[]).map((row) => ({
    uid: row.id,
    id: row.number,
    seats: row.seats,
    location: row.location,
    active: row.active,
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

export async function fetchExtras(restaurantId: string): Promise<(Extra & { id: string })[]> {
  if (!supabase) return [];
  const { data } = await supabase
    .from("product_extras")
    .select("id, name, price")
    .eq("restaurant_id", restaurantId)
    .eq("available", true);
  return ((data ?? []) as { id: string; name: string; price: number }[]).map((row) => ({
    id: row.id,
    label: row.name,
    price: num(row.price),
  }));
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
    order_item_extras: { name: string }[];
  }[];
  // S8: colunas novas só existem com a migração 11 (tier de fallback abaixo).
  requires_confirmation?: boolean;
  confirmation_reason?: string | null;
  gps_unverified?: boolean;
};

const ORDER_SELECT = `id, order_number, customer_name, customer_phone, status, created_at,
  table:restaurant_tables(number),
  order_items(id, product_id, name, unit_price, quantity, note, doneness,
    order_item_extras(name))`;

// S8 (módulo 3): o KDS precisa das flags de confirmação para acender o card
// amarelo. Banco sem a 11 cai no select de antes e os pedidos simplesmente
// continuam nascendo sem flag.
const ORDER_SELECT_SECURE = `${ORDER_SELECT}, requires_confirmation, confirmation_reason, gps_unverified`;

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
    })),
  };
}

async function runOrderQuery(
  run: (fields: string) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<Order[]> {
  let { data, error } = await run(ORDER_SELECT_SECURE);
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

export async function fetchTableOrders(tableUid: string): Promise<Order[]> {
  const client = supabase;
  if (!client) return [];
  return runOrderQuery((fields) =>
    client
      .from("orders")
      .select(fields)
      .eq("table_id", tableUid)
      .in("status", ["received", "preparing", "ready"])
      .order("created_at", { ascending: false }),
  );
}

// ---------------------------------------------------------------- S8 sessão/PIN

// As 4 funções moram no schema `private` (D11), então o client precisa dizer
// qual schema chamar. Se o schema não estiver exposto no Data API ou a função
// não existir (banco sem a migração 11), caímos no caminho antigo — é o mesmo
// fail-open das cadeias de select do repo.
const isMissingRpc = (error: { code?: string | null; message?: string | null }): boolean => {
  const code = error.code ?? "";
  const message = error.message ?? "";
  return (
    code === "PGRST202" ||
    code === "PGRST300" ||
    code === "PGRST303" ||
    // PGRST106 = "Invalid schema: private" — PostgREST só responde assim quando
    // o schema está fora do Data API. É o mesmo caso do "exposed schema".
    code === "PGRST106" ||
    code === "42883" ||
    /could not find the function|exposed schema|not in the exposed|accept-profile|does not exist/i.test(
      message,
    )
  );
};

// Erro cru do PostgREST. A UI só vê a tradução em pt-BR, então o console
// guarda `code` + `message` + `hint` — e é o `hint` que entrega a causa raiz,
// ex.: "Only the following schemas are exposed: public, graphql_public".
type RpcError = { code?: string; message: string; hint?: string | null };

// Segredos do S8: entram mascarados no log, nunca em claro (o PIN é o que
// destrava a comanda de terceiros).
const SECRET_RPC_KEYS = new Set(["p_pin", "p_customer_phone"]);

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
  const { data, error } = await privateRpc<{ ok?: boolean; error?: string; pin?: string }>(
    "open_table_session",
    {
      p_slug: input.slug,
      p_table_number: input.tableNumber,
      p_pin: input.pin || null,
      p_qr_key: input.qrSecret || null,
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

// Validar PIN (sempre conta a tentativa — spec: sem `count_failure`).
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
  // Devolve o passo que falta em vez do erro cru do PostgREST — e o `hint`
  // (ex.: "Only the following schemas are exposed: public, graphql_public")
  // diz quais schemas de fato estão no expose agora.
  if (error.code === "PGRST106")
    return (
      "o schema `private` não está exposto na API — Supabase → Settings → API → " +
      `Exposed schemas${error.hint ? ` (${error.hint})` : ""}`
    );
  return isMissingRpc(error) ? null : error.message;
}

// S10 (edge case): "Liberar mesa sem faturar" também marca as contas ABERTAS
// como canceladas e devolve os pedidos ao faturável — sem a migração 14 é
// no-op (a bill cancelada nem existe). Só equipe: sem grant para anon.
export async function cancelOpenBill(tableUid: string): Promise<void> {
  if (!supabase) return;
  const { error } = await privateRpc<null>("cancel_open_bill", { p_table_id: tableUid });
  if (error && !isMissingRpc(error)) logRpcError("cancel_open_bill", error);
}

// Regenerar PIN (D10: só o painel). É também como o Caixa destrava uma mesa
// bloqueada — zera `failed_attempts` e `locked_at` junto do código.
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
  no_session: "A comanda da mesa não está aberta. Chame o garçom.",
  pin_invalid: "PIN incorreto. Solicite o código a quem já está na mesa.",
  pin_locked: "Mesa bloqueada temporariamente por tentativas. Chame o garçom.",
  stock: "Estoque insuficiente para um ou mais itens.",
  db: "Não foi possível registrar o pedido.",
};

export function orderErrorMessage(code: string | undefined): string {
  return (code && ORDER_ERROR_MESSAGES[code]) || ORDER_ERROR_MESSAGES.db;
}

// Erros das 3 RPCs de sessão (D1–D4) em pt-BR. O QR não pode mostrar
// `table_inactive` cru para o cliente que acabou de escanear.
const SESSION_ERROR_MESSAGES: Record<string, string> = {
  table_inactive: "Esta mesa não está aceitando pedidos agora.",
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

// S10: recusas das RPCs de pagamento (migração 14) em pt-BR. É a mesma lista
// de códigos que o SQL devolve em {ok:false, error} — se a RPC mudar um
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
}): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  if (!input.items.length) return "Carrinho vazio.";

  const { data, error } = await privateRpc<{ ok?: boolean; error?: string; order_id?: string }>(
    "create_order",
    {
      p_table_id: input.tableUid,
      p_customer_name: input.name,
      p_customer_phone: input.phone ?? "",
      p_items: rpcItems(input.items, input.extraCatalog),
      p_pin: input.pin ?? "",
      p_gps_unverified: input.gpsUnverified === true,
    },
  );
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
  // fora do expose o insert abaixo é negado pelo RLS — registra os dois lados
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

export async function updateOrderStatus(orderUid: string, status: Status): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const { error } = await supabase.from("orders").update({ status }).eq("id", orderUid);
  return error ? error.message : null;
}

// --------------------------------------------------------------- S10 pagamentos
// Conta devolvida pela RPC (`private._bill_payload`): a composição gravada no
// servidor (D4) é a fonte da verdade — a UI corrige o rascunho local com ela.
export type PaymentResult = {
  error: string | null;
  bill?: BillSummary;
  change?: number;
  remaining?: number;
  unavailable?: boolean;
};

// Composição financeira que o drawer do Caixa manda para o closeBill (D4:
// o total NÃO vai aqui — o servidor recalcula). `amount` só existe no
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

// Fechar conta: RPC `private.close_bill` (migração 14) recalcula o total no
// servidor — o front não manda mais `total` (D4). Comportamento do caixa na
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
  if (!error) return readPaymentResponse("close_bill", data);
  if (!isMissingRpc(error)) return { error: error.message };
  // Fase 4: o fluxo PENDENTE do PWA (status pending) não tem caminho legado —
  // o INSERT antigo marcava tudo como pago. Sem a migração 14 o Pix online
  // fica indisponível e a UI manda o cliente para o caixa (D3).
  if (input.status === "pending")
    return { error: paymentErrorMessage("unavailable"), unavailable: true };
  return legacyCloseBill(input);
}

// Caminho legado (banco sem a migração 14): o comportamento de antes da S10 —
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

  const { error: billError } = await supabase!.from("bills").insert({
    restaurant_id: input.restaurantId,
    table_id: input.tableUid,
    scope: input.scope,
    customer_name: input.person ?? null,
    total,
    closed_by: input.closedBy ?? null,
  });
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
  // PESSOA não libera — a mesa continua com gente nela.
  if (input.scope === "mesa") await releaseTableSession(input.tableUid);
  return { error: null };
}

// Conta de MESA ainda aberta na mesa (rateio interrompido: o drawer ao
// reabrir precisa saber quanto já entrou para não cobrar a mesma parcela
// duas vezes; o PWA do cliente usa a mesma leitura para o extrato — Fase 4).
// Escopo pessoa fica de fora — cada pessoa tem a sua bill. Banco sem a 14 /
// RLS / sem conta → null (o close_bill do servidor ainda reusa a bill aberta
// por baixo).
export async function fetchOpenBill(tableUid: string): Promise<{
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
  const row = data as Record<string, unknown>;
  return {
    billId: String(row.id ?? ""),
    subtotal: num(row.subtotal),
    serviceFee: num(row.service_fee),
    discount: num(row.discount_amount),
    tip: num(row.tip_amount),
    total: num(row.total),
    paidAmount: num(row.paid_amount),
  };
}

// Cobrança Pix dinâmica (Mercado Pago) — edge function `pix-charge`. O token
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
  if (!error) return readPaymentResponse("register_payment", data);
  if (isMissingRpc(error)) return { error: paymentErrorMessage("unavailable"), unavailable: true };
  return { error: error.message };
}

// Prévias do cupom no drawer do Caixa (D12): validade/mínimo/limite são
// conferidos no servidor. Só dono/gerente — a RPC tem o gate D7 dentro.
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
});

// Config da loja. Banco sem a migração 14 → null e o chamador cai em
// DEFAULT_PAYMENT_CONFIG (fail-open do mesmo tipo das cadeias de select).
export async function fetchPaymentConfig(restaurantId: string): Promise<PaymentConfig | null> {
  const client = supabase;
  if (!client) return null;
  const { data, error } = await client
    .from("restaurant_payment_configs")
    .select(PAYMENT_CONFIG_FIELDS)
    .eq("restaurant_id", restaurantId)
    .maybeSingle();
  if (error || !data) return null;
  return normalizePaymentConfig(data as Record<string, unknown>);
}

export async function savePaymentConfig(input: {
  restaurantId: string;
  config: PaymentConfig;
}): Promise<string | null> {
  if (!supabase) return "Serviço não configurado. Fale com o suporte.";
  const { data, error } = await supabase
    .from("restaurant_payment_configs")
    .upsert({
      restaurant_id: input.restaurantId,
      active_integration: input.config.activeIntegration,
      static_pix_key: input.config.staticPixKey,
      static_pix_holder: input.config.staticPixHolder,
      static_pix_city: input.config.staticPixCity,
      mp_public_key: input.config.mpPublicKey,
      service_fee_enabled: input.config.serviceFeeEnabled,
      service_fee_percentage: input.config.serviceFeePercentage,
      tip_enabled: input.config.tipEnabled,
    })
    .select("restaurant_id");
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
// Assinatura da plataforma (Fase 4 do plano de produção — T7)
// Checkout hospedado do Mercado Pago (preapproval mensal). Daqui sai só
// { restaurantId, plan, backUrl }: o preço é decidido no servidor
// (supabase/functions/plans-checkout) — o cliente nunca manda valor.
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
        // O retorno do checkout cai na landing (/planos) — é a origem do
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
// verify-jwt) — nada de credencial do MP no .env.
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
    // Sem storage (modo privado/quota): segue sem janela — o servidor ainda valida.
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
    // O shape checked:false não traz results — cai em [] e vira sem-cobranca.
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
// `status` inexistente) cai na cadeia de select de antes — fail-open.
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
      JSON.stringify(old!.windows ?? []) !== JSON.stringify(product.windows);
    if (!changed) continue;
    const { error } = await supabase.from("products").update(payload).eq("id", product.id);
    if (error) return error.message;
  }
  return null;
}

// S5 (D15): reescreve os pares de UM produto — apaga todas as linhas de origem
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
  const activeNow = next.filter((table) => table.active).length;
  const activeBefore = ctx.current.filter((table) => table.active).length;
  // Guarda do limite em duas camadas (D8): a UI já bloqueou, aqui pegamos a
  // segunda aba. Só barra quem está AUMENTANDO — quem já está acima do limite
  // não é travado ao editar/desativar mesas. `null` (Profissional) não trava.
  const limit = tableLimit(ctx.plan);
  if (limit !== null && activeNow > limit && activeNow > activeBefore)
    return { code: "table_limit", message: tableLimitMessage(limit) };
  const currentByNumber = new Map(ctx.current.map((table) => [table.id, table]));
  const nextNumbers = new Set(next.map((table) => table.id));
  const removed = ctx.current.filter((table) => !nextNumbers.has(table.id));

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

  for (const table of next) {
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
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id")
    .ilike("email", input.email)
    .maybeSingle();
  if (error) return error.message;
  if (!profile)
    return "Nenhuma conta encontrada com esse e-mail. Peça para a pessoa se cadastrar em /cadastro primeiro.";
  const { error: insertError } = await supabase.from("restaurant_members").insert({
    restaurant_id: input.restaurantId,
    user_id: (profile as { id: string }).id,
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
      city: row.city ?? "—",
      plan: row.plan === "profissional" ? "Profissional" : "Básico",
      status:
        row.status === "ativo" ? "Ativo" : row.status === "inadimplente" ? "Inadimplente" : "Teste",
      revenue: num(row.monthly_price),
      trialEndsAt: row.trial_ends_at,
    }));

  const select = (fields: string) => client.from("restaurants").select(fields).order("name");
  let { data, error } = await select("id, name, city, plan, status, monthly_price, trial_ends_at");
  // Banco sem a migração 04_trial_assinatura.sql: repete sem a coluna, senão o
  // SuperAdmin inteiro fica numa tela de erro "Tentar novamente" infinita.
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
