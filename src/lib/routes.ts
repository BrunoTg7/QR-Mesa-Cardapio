// URLs públicas do cardápio ficam na RAIZ do domínio:
//   qrmesacardapio.com.br/<slug>              cardápio público
//   qrmesacardapio.com.br/<slug>/mesa         cliente sem mesa escolhida
//   qrmesacardapio.com.br/<slug>/mesa/<n>     pedido na mesa <n>
// O prefixo antigo "/cardapio/..." continua aceito (QR impresso, links
// compartilhados) e é canonicalizado para o formato novo em canonicalPath().

export const DEMO_SLUG = "casa-do-patio";

// Rotas da plataforma: nunca podem virar endereço de restaurante. Esta lista
// existe em um lugar só — acrescente aqui qualquer rota nova de topo.
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  "app",
  "super-admin",
  "mesa",
  // Fase 1 (item 2): TV de pedidos pública /tv/<token> — não pode virar
  // endereço de restaurante senão a rota da TV conflita com o cardápio.
  "tv",
  "cardapio",
  "login",
  "cadastro",
  "esqueci-senha",
  "redefinir-senha",
  "planos",
  "termos",
  "privacidade",
  "pagina-nao-encontrada",
  "404",
  "assets",
  // Fase 3: delivery próprio
  "delivery",
]);

// Slug bloqueado no cadastro: rotas da plataforma + o slug do cardápio demo
// (hardcoded no fluxo demo). O parsePublicRoute aceita o DEMO_SLUG porque o
// fluxo demo precisa continuar roteando por ele.
export function isReservedSlug(slug: string): boolean {
  const value = slug.trim().toLowerCase();
  return RESERVED_SLUGS.has(value) || value === DEMO_SLUG;
}

export type PublicRoute =
  | { slug: string; mode: "menu"; table: null; secret: null }
  | { slug: string; mode: "mesaList"; table: null; secret: null }
  | { slug: string; mode: "order"; table: number; secret: string | null }
  // Fase 3: delivery próprio
  | { slug: string; mode: "delivery"; table: null; secret: null }
  | { slug: string; mode: "deliveryTrack"; table: null; secret: string | null }; // token do tracking

const ROUTE_RE = /^\/([A-Za-z0-9-]+)(\/.*)?$/;

export function parsePublicRoute(fullPath: string): PublicRoute | null {
  // S11: o QR impresso carrega `?chave=<segredo>` na rota de mesa. Separava-
  // mos a query antes de casar o caminho, pra depois devolver o segredo junto.
  const [rawPath, rawQuery = ""] = fullPath.split("?", 2);
  const queryParams = new URLSearchParams(rawQuery);
  const secret = queryParams.get("chave")?.trim() || null;
  const match = canonicalPath(rawPath).match(ROUTE_RE);
  if (!match) return null;
  const slug = match[1].toLowerCase();
  if (RESERVED_SLUGS.has(slug)) return null;
  const suffix = match[2] ?? "";
  if (suffix === "") return { slug, mode: "menu", table: null, secret: null };
  if (suffix === "/mesa") return { slug, mode: "mesaList", table: null, secret: null };
  const order = suffix.match(/^\/mesa\/(\d+)$/);
  if (order) return { slug, mode: "order", table: Number(order[1]), secret };
  // Fase 3: delivery próprio
  if (suffix === "/delivery") return { slug, mode: "delivery", table: null, secret: null };
  // deliveryTrack: /delivery/track/:token (o token vem no slug, não no query)
  const track = suffix.match(/^\/delivery\/track\/([A-Za-z0-9-]+)$/);
  if (track) return { slug: track[1], mode: "deliveryTrack", table: null, secret: null };
  return null;
}

export function menuPath(slug: string): string {
  return `/${slug}`;
}

export function tableListPath(slug: string): string {
  return `/${slug}/mesa`;
}

export function tableQrPath(slug: string, table: number): string {
  return `/${slug}/mesa/${table}`;
}

// S11: URL do QR com o segredo da mesa embutido (`?chave=`). É o endereço que
// vai impresso no salão — só quem escaneou consegue abrir a mesa (a RPC de
// `open` exige esta chave). Sem segredo (banco antigo), cai no formato simples.
export function tableQrSecretPath(slug: string, table: number, secret?: string | null): string {
  const base = tableQrPath(slug, table);
  return secret ? `${base}?chave=${encodeURIComponent(secret)}` : base;
}

export function tableQrPrefix(slug: string): string {
  return `/${slug}/mesa/`;
}

export function deliveryPath(slug: string): string {
  return `/${slug}/delivery`;
}

export function deliveryTrackPath(token: string): string {
  return `/delivery/track/${token}`;
}

export function menuUrl(slug: string): string {
  return `${window.location.origin}${menuPath(slug)}`;
}

// Caminho legado "/cardapio/..." -> formato novo. Tudo que não é legado volta
// normalizado (barra final removida) para o chamador não precisar repetir.
export function canonicalPath(path: string): string {
  const clean = path.length > 1 ? path.replace(/\/+$/, "") : path;
  if (clean === "/cardapio") return menuPath(DEMO_SLUG);
  if (!clean.startsWith("/cardapio/")) return clean;
  return clean.slice("/cardapio".length);
}
