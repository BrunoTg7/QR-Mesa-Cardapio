// Tema do cardápio (S2). O jsonb vem do banco (ou de versões antigas do painel),
// então normalizeTheme é a rede de segurança: lixo nunca pode virar CSS torto.
import { describe, expect, it } from "vitest";
import { DEFAULT_THEME, contrastInk, fontLinkHref, luminance, mix, normalizeTheme } from "./theme";

describe("normalizeTheme", () => {
  it("nada/lixo vira o tema padrão, sem lançar", () => {
    expect(normalizeTheme(null)).toEqual(DEFAULT_THEME);
    expect(normalizeTheme("torto")).toEqual(DEFAULT_THEME);
    expect(normalizeTheme(42)).toEqual(DEFAULT_THEME);
  });

  it("whitelist: fonte/padrão/botão/card fora da lista caem no padrão", () => {
    const normalized = normalizeTheme({
      font: "comic-sans",
      bg: { color: "#101010", pattern: "xadrez" },
      buttonStyle: "redondo",
      card: "flutuante",
    });
    expect(normalized.font).toBeNull();
    expect(normalized.bg.pattern).toBeNull();
    expect(normalized.buttonStyle).toBe("curved");
    expect(normalized.card).toBe("outlined");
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
