// Meta por rota (SEO, 2026-10-23): o site é SPA e o <head> inicial vem do
// build (.figma/make/site.json → plugin em vite.config.ts). O Google
// executa JS, então gravar título/descrição/canonical/robots POR ROTA deixa
// cada página indexável com o texto certo - e evita que /planos?retorno,
// rotas de mesa do QR e 404 virem páginas duplicadas no índice.
//
// Regras:
//   - rota conhecida (plataforma) → meta própria;
//   - rota de mesa/404            → noindex (QR de mesa não é conteúdo);
//   - slug de restaurante         → usa o nome quando ele já carregou;
//   - desconhecida / ainda sem nome → null: o head do build continua
//     intacto (nada de apagar a descrição do site.json).
import { useEffect } from "react";

const SITE = "QR Mesa Cardápio";
const DEFAULT_DESCRIPTION =
  "Cardápio digital por QR Code: pedidos direto da mesa para a cozinha, comanda compartilhada, caixa e gestão do restaurante em tempo real.";

export type PageMeta = {
  title: string;
  description: string | null;
  /** meta[name=robots] - quando presente (ex.: noindex), é gravada. */
  robots?: string;
};

// QR de mesa (legado /mesa/N e novo /slug/mesa/N), painel e super-admin: fora do índice.
// /login, /cadastro, /esqueci-senha, /redefinir-senha são indexáveis (com noindex, follow no switch).
const NOINDEX_RE = /^\/(mesa\/\d+|[^/]+\/mesa\/\d+|app(\/.*)?|super-admin(\/.*)?)(\/|$)/;

export function pageMeta(path: string, restaurantName?: string | null): PageMeta | null {
  const clean = path.split("?", 1)[0] ?? "/";

  if (clean === "/404" || clean === "/pagina-nao-encontrada" || NOINDEX_RE.test(clean))
    return { title: SITE, description: null, robots: "noindex, nofollow" };

  switch (clean) {
    case "/":
      return {
        title: `${SITE} - cardápio digital por QR Code para restaurantes`,
        description: DEFAULT_DESCRIPTION,
      };
    case "/planos":
      return {
        title: `Planos e preços | ${SITE}`,
        description:
          "Assine o QR Mesa Cardápio: cardápio digital no QR Code, pedidos da mesa, comanda e caixa a partir de R$ 49,90/mês. 7 dias de teste grátis.",
      };
    case "/cadastro":
      return {
        title: `Criar conta grátis | ${SITE}`,
        description:
          "Crie a conta do seu restaurante em minutos: cardápio digital por QR Code com 7 dias de teste grátis, sem cartão de crédito.",
        robots: "noindex, follow",
      };
    case "/login":
      return { title: `Entrar | ${SITE}`, description: null, robots: "noindex, follow" };
    case "/esqueci-senha":
    case "/redefinir-senha":
      return { title: `Recuperar senha | ${SITE}`, description: null, robots: "noindex, follow" };
    case "/termos":
      return { title: `Termos de uso | ${SITE}`, description: null };
    case "/privacidade":
      return { title: `Política de privacidade | ${SITE}`, description: null };
    default:
      if (!restaurantName) return null;
      return {
        title: `${restaurantName} - cardápio digital | ${SITE}`,
        description: `Cardápio digital de ${restaurantName} no QR Mesa Cardápio: veja pratos e preços e faça o pedido direto da mesa.`,
      };
  }
}

const upsertMeta = (attr: "name" | "property", key: string, content: string | null): void => {
  if (!content) return;
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
};

export function applyPageMeta(meta: PageMeta): void {
  document.title = meta.title;
  upsertMeta("name", "description", meta.description);
  upsertMeta("property", "og:title", meta.title);
  upsertMeta("property", "og:description", meta.description);
  // Canonical por caminho: a query (?assinatura=retorno etc.) não pode
  // virar uma segunda página para o buscador.
  let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) {
    canonical = document.createElement("link");
    canonical.rel = "canonical";
    document.head.appendChild(canonical);
  }
  canonical.href = `${window.location.origin}${window.location.pathname}`;
  // og:url acompanha o canonical - WhatsApp/LinkedIn compartilham a rota
  // certa em vez da raiz.
  upsertMeta("property", "og:url", canonical.href);
  // Sempre escreve robots (index, follow ou noindex) para evitar persistência
  // de noindex ao navegar de rota bloqueada para indexável.
  upsertMeta("name", "robots", meta.robots ?? "index, follow");
}

// Aplica o meta da rota atual; noindex é reaplicado, mas nunca é removido
// aqui (sair da rota de mesa volta ao head padrão na navegação seguinte -
// o buscador só lê o HTML inicial, onde o SPA cai no fallback do build).
export function usePageMeta(path: string, restaurantName?: string | null): void {
  const meta = pageMeta(path, restaurantName);
  const key = meta ? `${meta.title}\u0000${meta.description ?? ""}\u0000${meta.robots ?? ""}` : "";
  useEffect(() => {
    if (meta) applyPageMeta(meta);
    // O conteúdo é a identidade: re-render com o mesmo meta não reescreve.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
