// Tema do cardápio (S2). O jsonb vem do banco (ou de versões antigas do painel),
// então normalizeTheme é a rede de segurança: lixo nunca pode virar CSS torto.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BG_PATTERNS,
  DEFAULT_THEME,
  contrastInk,
  fontLinkHref,
  luminance,
  mix,
  normalizeTheme,
  patternStyle,
  themeVars,
} from "./theme";

describe("normalizeTheme", () => {
  it("nada/lixo vira o tema padrão, sem lançar", () => {
    expect(normalizeTheme(null)).toEqual(DEFAULT_THEME);
    expect(normalizeTheme("torto")).toEqual(DEFAULT_THEME);
    expect(normalizeTheme(42)).toEqual(DEFAULT_THEME);
  });

  it("whitelist: fonte/padrão/botão/card fora da lista caem no padrão", () => {
    const normalized = normalizeTheme({
      font: "comic-sans",
      bg: { color: "#101010", pattern: "flores" },
      buttonStyle: "redondo",
      card: "flutuante",
    });
    expect(normalized.font).toBeNull();
    expect(normalized.bg.pattern).toBeNull();
    expect(normalized.buttonStyle).toBe("curved");
    expect(normalized.card).toBe("outlined");
  });

  it("estampas novas (ondas/xadrez) passam; cor fixa só vale com auto=false", () => {
    const ondas = normalizeTheme({ bg: { color: "#101010", pattern: "ondas" } });
    expect(ondas.bg.pattern).toBe("ondas");
    const xadrez = normalizeTheme({ bg: { color: "#101010", pattern: "xadrez" } });
    expect(xadrez.bg.pattern).toBe("xadrez");
    const auto = normalizeTheme({ text: { auto: true, color: "#123456" } });
    expect(auto.text).toEqual({ auto: true, color: "" });
    const fixo = normalizeTheme({ text: { auto: false, color: "#123456" } });
    expect(fixo.text).toEqual({ auto: false, color: "#123456" });
  });

  it("header: ausente vira auto; cor fixa preservada", () => {
    expect(normalizeTheme({}).header).toEqual({ auto: true, color: "" });
    expect(normalizeTheme({ header: { auto: false, color: "#123456" } }).header).toEqual({
      auto: false,
      color: "#123456",
    });
  });

  it("cardBg: ausente vira auto; cor fixa preservada; auto zera a cor", () => {
    expect(normalizeTheme({}).cardBg).toEqual({ auto: true, color: "" });
    expect(normalizeTheme({ cardBg: { auto: false, color: "#fbf7f0" } }).cardBg).toEqual({
      auto: false,
      color: "#fbf7f0",
    });
    expect(normalizeTheme({ cardBg: { auto: true, color: "#fbf7f0" } }).cardBg).toEqual({
      auto: true,
      color: "",
    });
  });

  it("button: ausente vira auto; cor fixa preservada; auto zera a cor", () => {
    expect(normalizeTheme({}).button).toEqual({ auto: true, color: "" });
    expect(normalizeTheme({ button: { auto: false, color: "#7a1f2b" } }).button).toEqual({
      auto: false,
      color: "#7a1f2b",
    });
    expect(normalizeTheme({ button: { auto: true, color: "#7a1f2b" } }).button).toEqual({
      auto: true,
      color: "",
    });
  });

  it("grid: ausente vira o padrão; fora da whitelist cai no default", () => {
    expect(normalizeTheme({}).grid).toEqual({ mobile: 2, desktop: 3 });
    expect(normalizeTheme({ grid: { mobile: 1, desktop: 4 } }).grid).toEqual({
      mobile: 1,
      desktop: 4,
    });
    expect(normalizeTheme({ grid: { mobile: 9, desktop: 7 } }).grid).toEqual({
      mobile: 2,
      desktop: 3,
    });
    expect(normalizeTheme({ grid: "quatro" }).grid).toEqual({ mobile: 2, desktop: 3 });
  });

  it("valores válidos passam", () => {
    const normalized = normalizeTheme({
      font: "playfair",
      bg: { color: "#123456", pattern: "grade" },
      buttonStyle: "pill",
      buttonText: { auto: false, color: "#ffffff" },
      card: "elevated",
      text: { auto: true, color: "#000000" },
    });
    expect(normalized.font).toBe("playfair");
    expect(normalized.bg).toEqual({ color: "#123456", pattern: "grade" });
    expect(normalized.buttonStyle).toBe("pill");
    expect(normalized.buttonText).toEqual({ auto: false, color: "#ffffff" });
    expect(normalized.card).toBe("elevated");
  });

  it("estrutura torta (auto não-booleano, bg string) não estoura", () => {
    const normalized = normalizeTheme({
      bg: "azul",
      buttonText: { auto: "sim", color: 123 },
      text: { auto: 0, color: false },
    });
    expect(normalized.bg).toEqual(DEFAULT_THEME.bg);
    expect(normalized.buttonText.auto).toBe(true);
    expect(normalized.text.auto).toBe(true);
  });
});

describe("contraste", () => {
  it("luminance: preto é 0, branco é 1", () => {
    expect(luminance("#000000")).toBeCloseTo(0);
    expect(luminance("#ffffff")).toBeCloseTo(1);
  });

  it("contrastInk escolhe tinta escura em fundo claro e vice-versa", () => {
    expect(contrastInk("#ffffff")).toBe("#16211c");
    expect(contrastInk("#f8f8f5")).toBe("#16211c");
    expect(contrastInk("#1e4433")).toBe("#ffffff");
    expect(contrastInk("#000000")).toBe("#ffffff");
  });

  it("mix interpola entre as duas cores", () => {
    expect(mix("#000000", 0.5, "#ffffff")).toBe("#808080");
    expect(mix("#ff0000", 1, "#0000ff")).toBe("#0000ff");
    expect(mix("#ff0000", 0, "#0000ff")).toBe("#ff0000");
  });
});

describe("patternStyle", () => {
  it("todo padrão da whitelist devolve image/size/position", () => {
    for (const pattern of BG_PATTERNS) {
      const css = patternStyle(pattern, "#f8f8f5");
      expect(css.image.length).toBeGreaterThan(0);
      expect(css.size.length).toBeGreaterThan(0);
      expect(css.position.length).toBeGreaterThan(0);
    }
  });

  it("tinta escura em fundo claro e clara em fundo escuro", () => {
    expect(patternStyle("pontos", "#ffffff").image).toContain("rgba(0,0,0,");
    expect(patternStyle("pontos", "#101010").image).toContain("rgba(255,255,255,");
  });
});

describe("themeVars", () => {
  it("expõe header próprio (auto contrasta com o fundo; fixo respeita a cor)", () => {
    const light = themeVars(DEFAULT_THEME, "#1e4433");
    expect(light["--header-bg"]).toBe("#ffffff");
    expect(light["--header-fg"]).toBe("#16211c");

    const dark = themeVars(
      { ...DEFAULT_THEME, bg: { color: "#101c17", pattern: null } },
      "#1e4433",
    );
    expect(dark["--header-bg"]).not.toBe(dark["--menu-bg"]);

    const fixed = themeVars(
      { ...DEFAULT_THEME, header: { auto: false, color: "#7a1f2b" } },
      "#1e4433",
    );
    expect(fixed["--header-bg"]).toBe("#7a1f2b");
  });

  it("header-accent: accent sem contraste com o header vira a tinta do header", () => {
    // Tema verde clássico: accent escuro em header branco mantém o accent.
    expect(themeVars(DEFAULT_THEME, "#1e4433")["--header-accent"]).toBe("#1e4433");
    // Tema vinho (ex.: Santa Terezinha): o accent vinho sobre o header vinho
    // clareado deixava o "Cardápio digital" invisível - agora usa a tinta
    // de contraste do header (branca).
    const vinho = themeVars(
      { ...DEFAULT_THEME, bg: { color: "#7a1f2b", pattern: null } },
      "#7a1f2b",
    );
    expect(vinho["--header-accent"]).toBe("#ffffff");
  });

  it("estampa vira --menu-pattern com size próprio", () => {
    const vars = themeVars(
      { ...DEFAULT_THEME, bg: { color: "#f8f8f5", pattern: "grade" } },
      "#1e4433",
    );
    expect(String(vars["--menu-pattern"])).toContain("linear-gradient");
    expect(vars["--menu-pattern-size"]).toContain("70px 70px");
    const semEstampa = themeVars(DEFAULT_THEME, "#1e4433");
    expect(semEstampa["--menu-pattern"]).toBe("none");
  });

  it("texto/botão automáticos ganham tinta de contraste; fixos usam a cor", () => {
    const auto = themeVars(DEFAULT_THEME, "#1e4433");
    expect(auto["--text"]).toBe("#16211c");
    expect(auto["--btn-fg"]).toBe("#ffffff");
    const fixo = themeVars(
      {
        ...DEFAULT_THEME,
        text: { auto: false, color: "#ff0000" },
        buttonText: { auto: false, color: "#00ff00" },
      },
      "#1e4433",
    );
    expect(fixo["--text"]).toBe("#ff0000");
    expect(fixo["--btn-fg"]).toBe("#00ff00");
  });

  it("cards: elevado ganha sombra, sem borda fica flat", () => {
    const elevado = themeVars({ ...DEFAULT_THEME, card: "elevated" }, "#1e4433");
    expect(elevado["--card-shadow"]).toContain("45px");
    expect(elevado["--card-border"]).toBe("transparent");
    const semBorda = themeVars({ ...DEFAULT_THEME, card: "borderless" }, "#1e4433");
    expect(semBorda["--card-shadow"]).toBe("none");
    const comBorda = themeVars({ ...DEFAULT_THEME, card: "outlined" }, "#1e4433");
    expect(comBorda["--card-border"]).not.toBe("transparent");
  });

  it("botão: cor fixa vence o accent; a tinta auto deriva da cor final", () => {
    // Auto → botão herda o accent.
    const auto = themeVars(DEFAULT_THEME, "#1e4433");
    expect(auto["--btn-bg"]).toBe("#1e4433");
    expect(auto["--btn-fg"]).toBe("#ffffff");
    // Cor fixa → o botão sai do accent (cardápio verde, botão vinho)…
    const fixo = themeVars(
      { ...DEFAULT_THEME, button: { auto: false, color: "#7a1f2b" } },
      "#1e4433",
    );
    expect(fixo["--btn-bg"]).toBe("#7a1f2b");
    // …e a tinta automática acompanha a cor FINAL (branco no vinho), não o accent.
    expect(fixo["--btn-fg"]).toBe("#ffffff");
    const fixoClaro = themeVars(
      { ...DEFAULT_THEME, button: { auto: false, color: "#f5e9c9" } },
      "#1e4433",
    );
    expect(fixoClaro["--btn-fg"]).toBe("#16211c");
  });

  it("grade: colunas viram --grid-mobile/--grid-desktop", () => {
    const padrao = themeVars(DEFAULT_THEME, "#1e4433");
    expect(padrao["--grid-mobile"]).toBe("2");
    expect(padrao["--grid-desktop"]).toBe("3");
    const quatro = themeVars({ ...DEFAULT_THEME, grid: { mobile: 1, desktop: 4 } }, "#1e4433");
    expect(quatro["--grid-mobile"]).toBe("1");
    expect(quatro["--grid-desktop"]).toBe("4");
  });

  it("cards: cor de fundo customizada vence a derivação do tema", () => {
    // Tema claro + "com borda" → branco derivado.
    expect(themeVars(DEFAULT_THEME, "#1e4433")["--card-bg"]).toBe("#ffffff");
    const fixo = themeVars(
      { ...DEFAULT_THEME, cardBg: { auto: false, color: "#fbf7f0" } },
      "#1e4433",
    );
    expect(fixo["--card-bg"]).toBe("#fbf7f0");
    // Tema escuro sem cor fixa: superfície clareada (nunca branco puro).
    const escuro = themeVars(
      { ...DEFAULT_THEME, bg: { color: "#101c17", pattern: null } },
      "#1e4433",
    );
    expect(escuro["--card-bg"]).not.toBe("#ffffff");
  });
});

describe("fontLinkHref", () => {
  it("sem fonte escolhida não carrega CSS externo", () => {
    expect(fontLinkHref(DEFAULT_THEME)).toBeNull();
  });

  it("cada fonte aponta para o próprio arquivo do Google Fonts", () => {
    const inter = fontLinkHref({ ...DEFAULT_THEME, font: "inter" });
    expect(inter).toContain("family=Inter");
    const playfair = fontLinkHref({ ...DEFAULT_THEME, font: "playfair" });
    expect(playfair).toContain("family=Playfair+Display");
  });
});

// O CSS do .menu é a outra metade do contrato: themeVars emite as variáveis,
// index.css consome. Regressão de 2026-12-24: o shorthand `background: cor
// imagem-multi-camada` é INVÁLIDO (a cor só é permitida na camada final -
// css-backgrounds-3 §2.10) e a declaração inteira caía no computed-value time:
// a cor do fundo sumia e as estampas Pontos/Malha/Grade/Ondas (2+ camadas)
// não renderizavam - Listras/Xadrez (1 camada) continuavam funcionando.
describe("CSS .menu (contrato com themeVars)", () => {
  it("fundo e estampa aplicados com longhands, nunca pelo shorthand com cor", () => {
    const css = readFileSync(resolve(process.cwd(), "src/index.css"), "utf8");
    const menuRule = css.match(/\.menu \{[^}]*\}/)?.[0] ?? "";
    expect(menuRule).toContain("background-color: var(--menu-bg)");
    expect(menuRule).toContain("background-image: var(--menu-pattern)");
    expect(menuRule).not.toMatch(/background:\s*var\(--menu-bg\)/);
  });
});
