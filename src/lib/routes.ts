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
]);

// Slug bloqueado no cadastro: rotas da plataforma + o slug do cardápio demo
// (hardcoded no fluxo demo). O parsePublicRoute aceita o DEMO_SLUG porque o
// fluxo demo precisa continuar roteando por ele.
export function isReservedSlug(slug: string): boolean {
  const value = slug.trim().toLowerCase();
  return RESERVED_SLUGS.has(value) || value === DEMO_SLUG;
}

export type PublicRoute =
  | { slug: string; mode: "menu"; table: null }
  | { slug: string; mode: "mesaList"; table: null }
  | { slug: string; mode: "order"; table: number };

const ROUTE_RE = /^\/([A-Za-z0-9-]+)(\/.*)?$/;

export function parsePublicRoute(path: string): PublicRoute | null {
  const match = canonicalPath(path).match(ROUTE_RE);
  if (!match) return null;
  const slug = match[1].toLowerCase();
  if (RESERVED_SLUGS.has(slug)) return null;
  const suffix = match[2] ?? "";
  if (suffix === "") return { slug, mode: "menu", table: null };
  if (suffix === "/mesa") return { slug, mode: "mesaList", table: null };
  const order = suffix.match(/^\/mesa\/(\d+)$/);
  if (order) return { slug, mode: "order", table: Number(order[1]) };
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

export function tableQrPrefix(slug: string): string {
  return `/${slug}/mesa/`;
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
