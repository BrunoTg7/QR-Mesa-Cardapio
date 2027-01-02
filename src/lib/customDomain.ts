// Utilitários e APIs de domínio próprio por restaurante (migração 49).
// Permite servir /, /delivery, /mesa/:n direto no domínio do restaurante
// (ex.: cardapio.seurestaurante.com.br).
import { supabase } from "./backend";
import type { PublicRoute } from "./routes";

export const VERCEL_CNAME_TARGET = "cname.vercel-dns.com";
export const VERCEL_A_RECORD_IP = "76.76.21.21";

const PLATFORM_DOMAIN_SUFFIXES = [
  "qrmesacardapio.com.br",
  "vercel.app",
  "localhost",
  "local",
];

const FQDN_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/** Limpa protocolo, caminho, query, porta e barra/ponto final. */
export function normalizeDomain(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.+$/, "");
}

/** Valida se é um domínio público válido para restaurante (não IP nem plataforma). */
export function isValidCustomDomain(raw: string): boolean {
  const domain = normalizeDomain(raw);
  if (!domain || domain.length > 253) return false;
  if (IPV4_RE.test(domain)) return false;
  if (!FQDN_RE.test(domain)) return false;
  if (isPlatformHost(domain)) return false;
  return true;
}

/** Indica se o hostname pertence à plataforma principal (ou ambiente local). */
export function isPlatformHost(hostname: string): boolean {
  const host = normalizeDomain(hostname);
  if (!host) return true;
  if (host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0") return true;
  if (IPV4_RE.test(host)) return true;

  const extra = (
    typeof import.meta !== "undefined" && import.meta.env?.VITE_PLATFORM_HOSTS
      ? String(import.meta.env.VITE_PLATFORM_HOSTS)
      : ""
  )
    .split(",")
    .map((item) => normalizeDomain(item))
    .filter(Boolean);

  for (const suffix of [...PLATFORM_DOMAIN_SUFFIXES, ...extra]) {
    if (host === suffix || host.endsWith(`.${suffix}`)) return true;
  }
  return false;
}

/**
 * Converte rotas sem prefixo de slug (em domínio próprio do restaurante):
 *   /                    -> cardápio principal
 *   /delivery            -> delivery
 *   /delivery/track/:tok -> acompanhamento do delivery
 *   /mesa                -> escolha de mesa
 *   /mesa/:n?chave=...   -> mesa específica
 */
export function parseCustomDomainRoute(slug: string, fullPath: string): PublicRoute | null {
  const cleanSlug = slug.trim().toLowerCase();
  if (!cleanSlug) return null;
  const [rawPath, rawQuery = ""] = fullPath.split("?", 2);
  const path = rawPath.length > 1 ? rawPath.replace(/\/+$/, "") : rawPath || "/";
  const queryParams = new URLSearchParams(rawQuery);
  const secret = queryParams.get("chave")?.trim() || null;

  if (path === "/" || path === "") {
    return { slug: cleanSlug, mode: "menu", table: null, secret: null };
  }
  if (path === "/mesa") {
    return { slug: cleanSlug, mode: "mesaList", table: null, secret: null };
  }
  const order = path.match(/^\/mesa\/(\d+)$/);
  if (order) {
    return { slug: cleanSlug, mode: "order", table: Number(order[1]), secret };
  }
  if (path === "/delivery") {
    return { slug: cleanSlug, mode: "delivery", table: null, secret: null };
  }
  const track = path.match(/^\/delivery\/track\/([A-Za-z0-9-]+)$/);
  if (track) {
    return { slug: track[1], mode: "deliveryTrack", table: null, secret: null };
  }
  // Também aceita links antigos /<slug>/... no próprio domínio
  if (path === `/${cleanSlug}`) {
    return { slug: cleanSlug, mode: "menu", table: null, secret: null };
  }
  if (path.startsWith(`/${cleanSlug}/`)) {
    return parseCustomDomainRoute(cleanSlug, `${path.slice(cleanSlug.length + 1)}${rawQuery ? `?${rawQuery}` : ""}`);
  }
  return null;
}

export type CustomDomainInfo = {
  domain: string | null;
  verified: boolean;
  verifiedAt: string | null;
};

/** Busca no Supabase qual restaurante é dono do hostname acessado. */
export async function resolveRestaurantByDomain(
  hostname: string,
): Promise<{ slug: string; name: string } | null> {
  if (!supabase) return null;
  const host = normalizeDomain(hostname);
  if (!host || isPlatformHost(host)) return null;
  try {
    const { data, error } = await supabase.rpc("resolve_restaurant_by_domain", {
      p_domain: host,
    });
    if (error || !data) return null;
    const row = Array.isArray(data) ? data[0] : data;
    if (!row || typeof row.slug !== "string") return null;
    return { slug: row.slug, name: String(row.name ?? row.slug) };
  } catch {
    return null;
  }
}

export async function fetchCustomDomain(restaurantId: string): Promise<CustomDomainInfo> {
  if (!supabase || !restaurantId) return { domain: null, verified: false, verifiedAt: null };
  try {
    const { data, error } = await supabase
      .from("restaurants")
      .select("custom_domain, custom_domain_verified, custom_domain_verified_at")
      .eq("id", restaurantId)
      .maybeSingle();
    if (error || !data) return { domain: null, verified: false, verifiedAt: null };
    const row = data as {
      custom_domain?: string | null;
      custom_domain_verified?: boolean | null;
      custom_domain_verified_at?: string | null;
    };
    return {
      domain: row.custom_domain || null,
      verified: Boolean(row.custom_domain_verified),
      verifiedAt: row.custom_domain_verified_at || null,
    };
  } catch {
    return { domain: null, verified: false, verifiedAt: null };
  }
}

export async function saveCustomDomain(
  restaurantId: string,
  rawDomain: string,
): Promise<{ ok: boolean; domain?: string | null; error?: string }> {
  if (!supabase) return { ok: false, error: "Serviço não configurado." };
  const cleaned = normalizeDomain(rawDomain);
  if (cleaned && !isValidCustomDomain(cleaned)) {
    return {
      ok: false,
      error: "Informe um domínio válido (ex.: cardapio.seurestaurante.com.br).",
    };
  }
  const { data, error } = await supabase.rpc("set_restaurant_custom_domain", {
    p_restaurant_id: restaurantId,
    p_domain: cleaned,
  });
  if (error) {
    return {
      ok: false,
      error: `${error.message} (confira se a migração 49 foi aplicada no Supabase).`,
    };
  }
  const payload = (data ?? {}) as { ok?: boolean; domain?: string | null; error?: string };
  if (!payload.ok) {
    return { ok: false, error: payload.error || "Não foi possível salvar o domínio." };
  }
  return { ok: true, domain: payload.domain ?? null };
}

export async function syncDomainWithVercel(input: {
  restaurantId: string;
  domain: string;
  action: "add" | "verify" | "remove";
}): Promise<{ ok: boolean; verified?: boolean; configured?: boolean; message?: string; error?: string }> {
  if (!supabase) return { ok: false, error: "Serviço não configurado." };
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    if (!token) return { ok: false, error: "Sessão expirada. Entre novamente." };
    const response = await fetch("/api/custom-domain", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(input),
    });
    const payload = (await response.json().catch(() => null)) as {
      ok?: boolean;
      verified?: boolean;
      configured?: boolean;
      message?: string;
      error?: string;
    } | null;
    if (!response.ok || !payload?.ok) {
      return {
        ok: false,
        configured: response.status !== 501,
        error: payload?.error || `Falha ao comunicar com o servidor (HTTP ${response.status}).`,
      };
    }
    return {
      ok: true,
      configured: true,
      verified: payload.verified,
      message: payload.message,
    };
  } catch {
    return {
      ok: false,
      error: "Não foi possível conectar ao endpoint /api/custom-domain.",
    };
  }
}
