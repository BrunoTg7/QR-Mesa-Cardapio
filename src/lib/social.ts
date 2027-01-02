// Camada social do cardápio (migração 43):
// - galeria de múltiplas fotos e vídeos por prato (`product_media`);
// - curtidas deduplicadas por visitante (`toggle_product_like`);
// - métricas de visualizações e tempo médio de tela por prato (`record_product_view`);
// - tempo estimado de preparo (`products.prep_time_min`).
//
// Fail-open total: se a migração 43 ainda não foi aplicada no banco, as
// leituras devolvem vazio e as curtidas continuam funcionando localmente.
import { supabase } from "./backend";
import type { Product, ProductMediaItem, ProductSocialMetrics } from "../data";
import { isSafeStorageFolder, prepareProductMediaFile } from "./media";

const VISITOR_KEY = "qrmesa:visitor-id";
const LIKES_KEY = "qrmesa:liked-products";

export function getVisitorId(): string {
  try {
    const existing = window.localStorage.getItem(VISITOR_KEY);
    if (existing && existing.length >= 8) return existing;
    const generated =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `v-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(VISITOR_KEY, generated);
    return generated;
  } catch {
    return "visitor-temp";
  }
}

export function loadLocalLikes(): Set<string> {
  try {
    const raw = window.localStorage.getItem(LIKES_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}

export function saveLocalLikes(likes: Set<string>): void {
  try {
    window.localStorage.setItem(LIKES_KEY, JSON.stringify([...likes]));
  } catch {
    // ignore quota/private mode errors
  }
}

export function formatMetricCount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 1000) return `${(value / 1000).toFixed(1).replace(".", ",")} mil`;
  return String(Math.round(value));
}

export function formatDwellTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "—";
  const rounded = Math.round(seconds);
  if (rounded < 60) return `${rounded}s`;
  const m = Math.floor(rounded / 60);
  const s = rounded % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

/** Monta a lista unificada de mídias do card (capa principal + galeria extra). */
export function buildProductGallery(
  product: Product,
  extraMedia?: ProductMediaItem[],
): { id: string; kind: "image" | "video"; url: string }[] {
  const list: { id: string; kind: "image" | "video"; url: string }[] = [];
  const seen = new Set<string>();
  const extras = extraMedia ?? product.media ?? [];
  if (product.image) {
    seen.add(product.image);
    list.push({ id: `cover-${product.id}`, kind: "image", url: product.image });
  }
  for (const item of extras) {
    if (!item.url || seen.has(item.url)) continue;
    seen.add(item.url);
    list.push({ id: item.id, kind: item.kind, url: item.url });
  }
  return list;
}

export async function fetchProductMediaMap(
  restaurantId: string,
): Promise<Record<string, ProductMediaItem[]>> {
  if (!supabase || !restaurantId) return {};
  try {
    const { data, error } = await supabase
      .from("product_media")
      .select("id, product_id, kind, url, position")
      .eq("restaurant_id", restaurantId)
      .order("position", { ascending: true });
    if (error || !data) return {};
    const map: Record<string, ProductMediaItem[]> = {};
    for (const row of data as {
      id: string;
      product_id: string;
      kind: string;
      url: string;
      position: number;
    }[]) {
      const list = map[row.product_id] ?? [];
      list.push({
        id: row.id,
        productId: row.product_id,
        kind: row.kind === "video" ? "video" : "image",
        url: row.url,
        position: row.position ?? 0,
      });
      map[row.product_id] = list;
    }
    return map;
  } catch {
    return {};
  }
}

export async function fetchProductMetricsMap(
  restaurantId: string,
): Promise<Record<string, ProductSocialMetrics>> {
  if (!supabase || !restaurantId) return {};
  try {
    const { data, error } = await supabase
      .from("product_metrics")
      .select("product_id, likes_count, views_count, total_view_ms")
      .eq("restaurant_id", restaurantId);
    if (error || !data) return {};
    const map: Record<string, ProductSocialMetrics> = {};
    for (const row of data as {
      product_id: string;
      likes_count: number;
      views_count: number;
      total_view_ms: number;
    }[]) {
      const views = Number(row.views_count ?? 0);
      const totalMs = Number(row.total_view_ms ?? 0);
      map[row.product_id] = {
        productId: row.product_id,
        likesCount: Number(row.likes_count ?? 0),
        viewsCount: views,
        avgViewSeconds: views > 0 ? totalMs / views / 1000 : 0,
      };
    }
    return map;
  } catch {
    return {};
  }
}

export async function toggleProductLikeRemote(
  productId: string,
): Promise<{ liked: boolean; likesCount: number } | null> {
  if (!supabase || !productId) return null;
  try {
    const { data, error } = await supabase.rpc("toggle_product_like", {
      p_product_id: productId,
      p_visitor_id: getVisitorId(),
    });
    if (error || !data || data.ok !== true) return null;
    return {
      liked: Boolean(data.liked),
      likesCount: Number(data.likes_count ?? 0),
    };
  } catch {
    return null;
  }
}

export const VIEW_DEDUP_WINDOW_MS = 30 * 60 * 1000;
const PRODUCT_SESSION_KEY = "qrmesa:product-view-sessions";
const SITE_SESSION_KEY = "qrmesa:site-view-sessions";

export type RestaurantSiteMetrics = {
  restaurantId: string;
  viewsCount: number;
  uniqueVisitors: number;
};

function readTimestampMap(key: string): Record<string, number> {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function writeTimestampMap(key: string, map: Record<string, number>): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

/**
 * Registra visualização do prato com janela de 30 min por pessoa:
 * - Dentro de 30 min: `counted = false`, soma só o tempo (`durationMs`)!
 * - Após 30 min: `counted = true`, soma `+1` view + o tempo.
 */
export async function recordProductViewRemote(
  productId: string,
  durationMs: number,
): Promise<{ counted: boolean }> {
  if (!productId || durationMs < 500) return { counted: false };
  const now = Date.now();
  const map = readTimestampMap(PRODUCT_SESSION_KEY);
  const last = map[productId] ?? 0;
  const shouldCountLocal = now - last >= VIEW_DEDUP_WINDOW_MS;
  if (shouldCountLocal) {
    map[productId] = now;
    writeTimestampMap(PRODUCT_SESSION_KEY, map);
  }
  if (!supabase) return { counted: shouldCountLocal };
  try {
    const { data, error } = await supabase.rpc("record_product_view_session", {
      p_product_id: productId,
      p_visitor_id: getVisitorId(),
      p_duration_ms: Math.round(durationMs),
    });
    if (!error && data && data.ok === true) {
      return { counted: Boolean(data.counted) };
    }
    // Fallback caso a migração 44 ainda não tenha sido aplicada.
    if (shouldCountLocal) {
      await supabase.rpc("record_product_view", {
        p_product_id: productId,
        p_duration_ms: Math.round(durationMs),
      });
    }
    return { counted: shouldCountLocal };
  } catch {
    return { counted: shouldCountLocal };
  }
}

/** Registra acesso ao site do restaurante (janela de 30 min por visitante). */
export async function recordSiteViewRemote(restaurantId: string): Promise<void> {
  if (!restaurantId) return;
  const now = Date.now();
  const map = readTimestampMap(SITE_SESSION_KEY);
  const last = map[restaurantId] ?? 0;
  if (now - last < VIEW_DEDUP_WINDOW_MS) return;
  map[restaurantId] = now;
  writeTimestampMap(SITE_SESSION_KEY, map);
  if (!supabase) return;
  try {
    await supabase.rpc("record_site_view", {
      p_restaurant_id: restaurantId,
      p_visitor_id: getVisitorId(),
    });
  } catch {
    // telemetry is best-effort
  }
}

export async function fetchSiteMetrics(
  restaurantId: string,
): Promise<RestaurantSiteMetrics | null> {
  if (!supabase || !restaurantId) return null;
  try {
    const { data, error } = await supabase
      .from("restaurant_site_metrics")
      .select("restaurant_id, views_count, unique_visitors")
      .eq("restaurant_id", restaurantId)
      .maybeSingle();
    if (error || !data) return null;
    return {
      restaurantId: String(data.restaurant_id),
      viewsCount: Number(data.views_count ?? 0),
      uniqueVisitors: Number(data.unique_visitors ?? 0),
    };
  } catch {
    return null;
  }
}

export async function uploadProductMediaFile(input: {
  restaurantId: string;
  productId: string;
  file: File;
  position: number;
}): Promise<{ item: ProductMediaItem; notice?: string } | { error: string }> {
  if (!supabase) return { error: "Serviço não configurado." };
  if (!isSafeStorageFolder(input.restaurantId)) {
    return { error: "Restaurante inválido para envio de mídia." };
  }
  const prepared = await prepareProductMediaFile(input.file);
  if ("error" in prepared) return { error: prepared.error };

  const kind: "image" | "video" = prepared.kind;
  const ext = prepared.kind === "image" ? "webp" : prepared.mime === "video/mp4" ? "mp4" : "webm";
  const path = `${input.restaurantId}/media-${crypto.randomUUID()}.${ext}`;
  const { error: uploadErr } = await supabase.storage.from("assets").upload(path, prepared.file, {
    cacheControl: "3600",
    upsert: false,
    contentType: prepared.mime,
  });
  if (uploadErr) {
    if (/row-level security|policy/i.test(uploadErr.message))
      return { error: "Você não tem permissão para enviar mídia deste restaurante." };
    if (/mime|not supported|invalid/i.test(uploadErr.message))
      return {
        error:
          "O Storage recusou o formato. Aplique a migração 46 no Supabase para liberar WebP/MP4/WebM.",
      };
    return { error: uploadErr.message };
  }
  const { data: publicData } = supabase.storage.from("assets").getPublicUrl(path);
  const { data: inserted, error: insertErr } = await supabase
    .from("product_media")
    .insert({
      restaurant_id: input.restaurantId,
      product_id: input.productId,
      kind,
      url: publicData.publicUrl,
      position: input.position,
    })
    .select("id, product_id, kind, url, position")
    .single();
  if (insertErr || !inserted) {
    // Falhou o registro no banco: remove o arquivo recém-enviado (best-effort)
    // para não deixar lixo público órfão.
    void supabase.storage
      .from("assets")
      .remove([path])
      .catch(() => null);
    return {
      error:
        insertErr?.message ??
        "Não foi possível salvar a mídia. Aplique a migração 43 no Supabase.",
    };
  }
  return {
    item: {
      id: inserted.id,
      productId: inserted.product_id,
      kind: inserted.kind === "video" ? "video" : "image",
      url: inserted.url,
      position: inserted.position ?? 0,
    },
    notice: prepared.notice || undefined,
  };
}

export async function deleteProductMedia(mediaId: string): Promise<string | null> {
  if (!supabase) return "Serviço não configurado.";
  const { error } = await supabase.from("product_media").delete().eq("id", mediaId);
  return error ? error.message : null;
}

export async function updateProductPrepTime(
  productId: string,
  prepTimeMin: number | null,
): Promise<string | null> {
  if (!supabase) return "Serviço não configurado.";
  const value =
    prepTimeMin !== null && Number.isFinite(prepTimeMin) && prepTimeMin > 0
      ? Math.max(1, Math.min(240, Math.round(prepTimeMin)))
      : null;
  const { error } = await supabase
    .from("products")
    .update({ prep_time_min: value })
    .eq("id", productId);
  return error ? error.message : null;
}
