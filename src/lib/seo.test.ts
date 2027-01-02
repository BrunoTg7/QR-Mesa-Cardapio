// Meta por rota (SEO, 2026-10-23): o site é SPA e o <head> inicial vem do
// build (site.json → vite.config). Como o Google executa JS, gravar
// título/descrição/canonical/robots POR ROTA deixa cada página indexável
// com o texto certo; rota desconhecida devolve null e NÃO mexe no head do
// build (o fallback continua sendo o site.json).
import { afterEach, describe, expect, it } from "vitest";
import { applyPageMeta, pageMeta } from "./seo";

describe("pageMeta", () => {
  it("a home fala o que é o produto", () => {
    const meta = pageMeta("/");
    expect(meta?.title).toContain("cardápio digital por QR Code");
    expect(meta?.description).toContain("QR Code");
  });

  it("/planos e /cadastro têm título e chamada próprios", () => {
    expect(pageMeta("/planos")?.title).toBe("Planos e preços | QR Mesa Cardápio");
    expect(pageMeta("/planos")?.description).toMatch(/R\$ 49,90/);
    expect(pageMeta("/cadastro")?.title).toBe("Criar conta grátis | QR Mesa Cardápio");
    expect(pageMeta("/cadastro")?.description).toMatch(/7 dias/i);
  });

  it("páginas institucionais têm título próprio", () => {
    expect(pageMeta("/termos")?.title).toBe("Termos de uso | QR Mesa Cardápio");
    expect(pageMeta("/privacidade")?.title).toBe("Política de privacidade | QR Mesa Cardápio");
    expect(pageMeta("/login")?.title).toBe("Entrar | QR Mesa Cardápio");
  });

  it("cardápio do restaurante usa o nome do restaurante", () => {
    const meta = pageMeta("/casa-do-patio", "Casa do Pátio");
    expect(meta?.title).toContain("Casa do Pátio");
    expect(meta?.description).toContain("Casa do Pátio");
  });

  it("rota de mesa do QR (novo formato) sai como noindex", () => {
    const meta = pageMeta("/casa-do-patio/mesa/4", "Casa do Pátio");
    expect(meta?.robots).toBe("noindex, nofollow");
  });

  it("rota de mesa do QR (formato legado) sai como noindex", () => {
    const meta = pageMeta("/mesa/4");
    expect(meta?.robots).toBe("noindex, nofollow");
  });

  it("rota /app/* sai como noindex", () => {
    expect(pageMeta("/app/cardapio")?.robots).toBe("noindex, nofollow");
    expect(pageMeta("/app")?.robots).toBe("noindex, nofollow");
  });

  it("rota /super-admin sai como noindex", () => {
    expect(pageMeta("/super-admin")?.robots).toBe("noindex, nofollow");
  });

  it("login tem noindex, follow", () => {
    const meta = pageMeta("/login");
    expect(meta?.robots).toBe("noindex, follow");
    expect(meta?.description).toBeNull();
  });

  it("cadastro tem noindex, follow", () => {
    const meta = pageMeta("/cadastro");
    expect(meta?.robots).toBe("noindex, follow");
  });

  it("esqueci-senha e redefinir-senha têm noindex, follow", () => {
    expect(pageMeta("/esqueci-senha")?.robots).toBe("noindex, follow");
    expect(pageMeta("/redefinir-senha")?.robots).toBe("noindex, follow");
  });

  it("404 também sai como noindex", () => {
    expect(pageMeta("/404")?.robots).toBe("noindex, nofollow");
    expect(pageMeta("/pagina-nao-encontrada")?.robots).toBe("noindex, nofollow");
  });

  it("query string não muda a rota (retorno do checkout)", () => {
    expect(pageMeta("/planos?assinatura=retorno")?.title).toBe(
      "Planos e preços | QR Mesa Cardápio",
    );
  });

  it("rota desconhecida sem restaurante devolve null (head do build fica)", () => {
    expect(pageMeta("/qualquer-coisa")).toBeNull();
    expect(pageMeta("/qualquer-coisa")).toBeNull();
  });

  it("sem nome de restaurante ainda carregado, não decide nada", () => {
    expect(pageMeta("/casa-do-patio", null)).toBeNull();
  });
});

describe("applyPageMeta", () => {
  afterEach(() => {
    document.title = "";
    document.head
      .querySelectorAll(
        'meta[name="description"], meta[property="og:title"], meta[property="og:url"], link[rel="canonical"], meta[name="robots"]',
      )
      .forEach((el) => el.remove());
  });

  it("grava título, descrição (upsert sem duplicar) e canonical", () => {
    // Head inicial do build: descrição genérica já existe.
    const existing = document.createElement("meta");
    existing.setAttribute("name", "description");
    existing.setAttribute("content", "do build");
    document.head.appendChild(existing);

    window.history.pushState({}, "", "/planos?assinatura=retorno");
    applyPageMeta({ title: "Planos e preços | QR Mesa Cardápio", description: "Assine agora" });

    expect(document.title).toBe("Planos e preços | QR Mesa Cardápio");
    const descriptions = document.head.querySelectorAll('meta[name="description"]');
    expect(descriptions).toHaveLength(1);
    expect(descriptions[0].getAttribute("content")).toBe("Assine agora");
    expect(document.head.querySelector('meta[property="og:title"]')?.getAttribute("content")).toBe(
      "Planos e preços | QR Mesa Cardápio",
    );
    // Canonical ignora a query - /planos?x=1 e /planos não viram 2 páginas.
    expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe(
      `${window.location.origin}/planos`,
    );
    // og:url acompanha o canonical (card de compartilhamento).
    expect(document.head.querySelector('meta[property="og:url"]')?.getAttribute("content")).toBe(
      `${window.location.origin}/planos`,
    );
    window.history.pushState({}, "", "/");
  });

  it("com description null mantém a descrição do build", () => {
    const existing = document.createElement("meta");
    existing.setAttribute("name", "description");
    existing.setAttribute("content", "do build");
    document.head.appendChild(existing);

    applyPageMeta({ title: "Entrar | QR Mesa Cardápio", description: null });
    expect(document.title).toBe("Entrar | QR Mesa Cardápio");
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute("content")).toBe(
      "do build",
    );
  });

  it("robots noindex é gravado no head", () => {
    applyPageMeta({ title: "QR Mesa Cardápio", description: null, robots: "noindex, nofollow" });
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe(
      "noindex, nofollow",
    );
    document.head.querySelector('meta[name="robots"]')?.remove();
  });

  it("robots index follow é gravado quando não há noindex", () => {
    applyPageMeta({ title: "Test", description: "Desc" });
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe(
      "index, follow",
    );
  });

  it("navegar de noindex para indexável escreve index follow", () => {
    applyPageMeta({ title: "NoIndex Page", description: null, robots: "noindex, nofollow" });
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe(
      "noindex, nofollow",
    );
    applyPageMeta({ title: "Index Page", description: "Desc" });
    expect(document.head.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe(
      "index, follow",
    );
  });
});
