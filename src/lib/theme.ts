export type BgPattern = "listras" | "pontos" | "malha" | "grade" | "ondas" | "xadrez";

export const BG_PATTERNS: BgPattern[] = ["listras", "pontos", "malha", "grade", "ondas", "xadrez"];

export type ThemeSettings = {
  font: "inter" | "montserrat" | "poppins" | "playfair" | null;
  bg: { color: string; pattern: BgPattern | null };
  buttonStyle: "pill" | "curved" | "square";
  // Cor de fundo dos botões. `auto` = herda a "Cor do cardápio" (accent);
  // com `auto: false` o dono crava uma cor só para os botões, independente
  // do accent (ex.: cardápio verde, botões vinho).
  button: { auto: boolean; color: string };
  buttonText: { auto: boolean; color: string };
  card: "borderless" | "elevated" | "outlined";
  // Cor de fundo do cartão. `auto` deriva do tema (branco no claro, superfície
  // clareada no escuro); com `auto: false` vale a cor fixa escolhida no estúdio.
  cardBg: { auto: boolean; color: string };
  text: { auto: boolean; color: string };
  // Cor do cabeçalho (header sticky da página pública). `auto` deriva do fundo
  // para garantir contraste com ele - o dono pode fixar uma cor diferente.
  header: { auto: boolean; color: string };
  // Grade de produtos (página pública e /mesa/n): colunas por dispositivo.
  grid: { mobile: 1 | 2; desktop: 2 | 3 | 4 };
  // Banner/hero overlay settings
  bannerOverlay: {
    enabled: boolean;
    color: string;
    opacity: number; // 0-100
  };
  // Entrance image for table page (/mesa/n)
  entranceImage: string | null;
};

export const DEFAULT_THEME: ThemeSettings = {
  font: null,
  bg: { color: "#f8f8f5", pattern: null },
  buttonStyle: "curved",
  button: { auto: true, color: "" },
  buttonText: { auto: true, color: "" },
  card: "outlined",
  cardBg: { auto: true, color: "" },
  text: { auto: true, color: "" },
  header: { auto: true, color: "#ffffff" },
  grid: { mobile: 2, desktop: 3 },
  bannerOverlay: { enabled: true, color: "#000000", opacity: 45 },
  entranceImage: null,
};

export function normalizeTheme(raw: unknown): ThemeSettings {
  const defaults = DEFAULT_THEME;
  if (!raw || typeof raw !== "object") return defaults;

  const r = raw as Record<string, unknown>;

  const font =
    typeof r.font === "string" && ["inter", "montserrat", "poppins", "playfair"].includes(r.font)
      ? (r.font as ThemeSettings["font"])
      : null;

  const bgColor =
    typeof r.bg === "object" && r.bg && typeof (r.bg as Record<string, unknown>).color === "string"
      ? String((r.bg as Record<string, unknown>).color)
      : defaults.bg.color;
  const bgPattern =
    typeof r.bg === "object" &&
    r.bg &&
    typeof (r.bg as Record<string, unknown>).pattern === "string"
      ? String((r.bg as Record<string, unknown>).pattern)
      : null;
  const pattern =
    bgPattern && (BG_PATTERNS as string[]).includes(bgPattern) ? (bgPattern as BgPattern) : null;

  const buttonStyle =
    typeof r.buttonStyle === "string" && ["pill", "curved", "square"].includes(r.buttonStyle)
      ? (r.buttonStyle as ThemeSettings["buttonStyle"])
      : defaults.buttonStyle;

  const buttonAuto =
    typeof r.button === "object" &&
    r.button &&
    typeof (r.button as Record<string, unknown>).auto === "boolean"
      ? Boolean((r.button as Record<string, unknown>).auto)
      : defaults.button.auto;
  const buttonColor =
    typeof r.button === "object" &&
    r.button &&
    typeof (r.button as Record<string, unknown>).color === "string"
      ? String((r.button as Record<string, unknown>).color)
      : defaults.button.color;

  const buttonTextAuto =
    typeof r.buttonText === "object" &&
    r.buttonText &&
    typeof (r.buttonText as Record<string, unknown>).auto === "boolean"
      ? Boolean((r.buttonText as Record<string, unknown>).auto)
      : defaults.buttonText.auto;
  const buttonTextColor =
    typeof r.buttonText === "object" &&
    r.buttonText &&
    typeof (r.buttonText as Record<string, unknown>).color === "string"
      ? String((r.buttonText as Record<string, unknown>).color)
      : defaults.buttonText.color;

  const card =
    typeof r.card === "string" && ["borderless", "elevated", "outlined"].includes(r.card)
      ? (r.card as ThemeSettings["card"])
      : defaults.card;

  const cardBgAuto =
    typeof r.cardBg === "object" &&
    r.cardBg &&
    typeof (r.cardBg as Record<string, unknown>).auto === "boolean"
      ? Boolean((r.cardBg as Record<string, unknown>).auto)
      : defaults.cardBg.auto;
  const cardBgColor =
    typeof r.cardBg === "object" &&
    r.cardBg &&
    typeof (r.cardBg as Record<string, unknown>).color === "string"
      ? String((r.cardBg as Record<string, unknown>).color)
      : defaults.cardBg.color;

  const textAuto =
    typeof r.text === "object" &&
    r.text &&
    typeof (r.text as Record<string, unknown>).auto === "boolean"
      ? Boolean((r.text as Record<string, unknown>).auto)
      : defaults.text.auto;
  const textColor =
    typeof r.text === "object" &&
    r.text &&
    typeof (r.text as Record<string, unknown>).color === "string"
      ? String((r.text as Record<string, unknown>).color)
      : defaults.text.color;

  const headerAuto =
    typeof r.header === "object" &&
    r.header &&
    typeof (r.header as Record<string, unknown>).auto === "boolean"
      ? Boolean((r.header as Record<string, unknown>).auto)
      : defaults.header.auto;
  const headerColor =
    typeof r.header === "object" &&
    r.header &&
    typeof (r.header as Record<string, unknown>).color === "string"
      ? String((r.header as Record<string, unknown>).color)
      : defaults.header.color;

  // Grade: só os valores que a UI oferece sobrevivem (1|2 no celular,
  // 2|3|4 no PC); qualquer outro lixo cai no default.
  const gridMobileRaw =
    typeof r.grid === "object" && r.grid ? Number((r.grid as Record<string, unknown>).mobile) : 0;
  const gridDesktopRaw =
    typeof r.grid === "object" && r.grid ? Number((r.grid as Record<string, unknown>).desktop) : 0;
  const grid = {
    mobile: (gridMobileRaw === 1 ? 1 : 2) as ThemeSettings["grid"]["mobile"],
    desktop: ([2, 3, 4].includes(gridDesktopRaw)
      ? gridDesktopRaw
      : 3) as ThemeSettings["grid"]["desktop"],
  };

  const bannerOverlay =
    typeof r.bannerOverlay === "object" && r.bannerOverlay
      ? {
          enabled:
            typeof (r.bannerOverlay as Record<string, unknown>).enabled === "boolean"
              ? Boolean((r.bannerOverlay as Record<string, unknown>).enabled)
              : defaults.bannerOverlay.enabled,
          color:
            typeof (r.bannerOverlay as Record<string, unknown>).color === "string"
              ? String((r.bannerOverlay as Record<string, unknown>).color)
              : defaults.bannerOverlay.color,
          opacity:
            typeof (r.bannerOverlay as Record<string, unknown>).opacity === "number"
              ? Number((r.bannerOverlay as Record<string, unknown>).opacity)
              : defaults.bannerOverlay.opacity,
        }
      : defaults.bannerOverlay;

  const entranceImage =
    typeof r.entranceImage === "string" ? String(r.entranceImage) : defaults.entranceImage;

  // Com `auto: true` a cor fixa é ignorada pelo themeVars - zerá-la mantém o
  // estado "selecionado" e o detector de alterações honestos (um tema salvo
  // com auto não vira "sujo" só por carregar uma cor antiga).
  return {
    font,
    bg: { color: bgColor, pattern },
    buttonStyle,
    button: { auto: buttonAuto, color: buttonAuto ? "" : buttonColor },
    buttonText: { auto: buttonTextAuto, color: buttonTextAuto ? "" : buttonTextColor },
    card,
    cardBg: { auto: cardBgAuto, color: cardBgAuto ? "" : cardBgColor },
    text: { auto: textAuto, color: textAuto ? "" : textColor },
    header: { auto: headerAuto, color: headerAuto ? "" : headerColor },
    grid,
    bannerOverlay,
    entranceImage,
  };
}

export function luminance(hex: string): number {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const srgb = [r, g, b].map((c) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4),
  );
  return 0.2126 * srgb[0] + 0.7152 * srgb[1] + 0.0722 * srgb[2];
}

export function contrastInk(bg: string): string {
  return luminance(bg) > 0.45 ? "#16211c" : "#ffffff";
}

export function mix(a: string, ratio: number, bColor: string): string {
  const cleanA = a.replace("#", "");
  const cleanB = bColor.replace("#", "");
  const ra = parseInt(cleanA.slice(0, 2), 16);
  const ga = parseInt(cleanA.slice(2, 4), 16);
  const ba = parseInt(cleanA.slice(4, 6), 16);
  const rb = parseInt(cleanB.slice(0, 2), 16);
  const gb = parseInt(cleanB.slice(2, 4), 16);
  const bb = parseInt(cleanB.slice(4, 6), 16);
  const r = Math.round(ra + (rb - ra) * ratio);
  const g = Math.round(ga + (gb - ga) * ratio);
  const bVal = Math.round(ba + (bb - ba) * ratio);
  const toHex = (v: number) => v.toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(bVal)}`;
}

// Estampas do fundo. A "tinta" (preto/branco) acompanha a luminância do fundo
// escolhido, então a estampa aparece bem em temas claros E escuros. Cada padrão
// devolve image/size/position prontos para CSS - o mesmo helper alimenta as
// páginas, os swatches do estúdio e a prévia (nada de cópias que divergem).
const PATTERN_DEFS: Record<
  BgPattern,
  { image: (ink: string) => string; size: string; position: string }
> = {
  listras: {
    image: (ink) =>
      `repeating-linear-gradient(45deg, transparent 0 13px, rgba(${ink}, 0.05) 13px 26px)`,
    size: "auto",
    position: "0 0",
  },
  pontos: {
    image: (ink) =>
      `radial-gradient(circle, rgba(${ink}, 0.10) 1.7px, transparent 1.9px), radial-gradient(circle, rgba(${ink}, 0.06) 1.3px, transparent 1.5px)`,
    size: "22px 22px, 22px 22px",
    position: "0 0, 11px 11px",
  },
  malha: {
    image: (ink) =>
      `repeating-linear-gradient(45deg, transparent 0 8px, rgba(${ink}, 0.06) 8px 9px), repeating-linear-gradient(-45deg, transparent 0 8px, rgba(${ink}, 0.06) 8px 9px)`,
    size: "auto",
    position: "0 0",
  },
  grade: {
    image: (ink) =>
      `linear-gradient(rgba(${ink}, 0.045) 1px, transparent 1px), linear-gradient(90deg, rgba(${ink}, 0.045) 1px, transparent 1px), linear-gradient(rgba(${ink}, 0.09) 1.5px, transparent 1.5px), linear-gradient(90deg, rgba(${ink}, 0.09) 1.5px, transparent 1.5px)`,
    size: "14px 14px, 14px 14px, 70px 70px, 70px 70px",
    position: "0 0",
  },
  ondas: {
    image: (ink) =>
      `radial-gradient(circle at 50% 115%, transparent 34%, rgba(${ink}, 0.055) 35% 41%, transparent 42%), radial-gradient(circle at 50% 115%, transparent 52%, rgba(${ink}, 0.045) 53% 59%, transparent 60%)`,
    size: "56px 28px",
    position: "0 0",
  },
  xadrez: {
    image: (ink) => `repeating-conic-gradient(rgba(${ink}, 0.05) 0% 25%, transparent 25% 50%)`,
    size: "28px 28px",
    position: "0 0",
  },
};

export function patternStyle(
  pattern: BgPattern,
  bgColor: string,
): { image: string; size: string; position: string } {
  const ink = luminance(bgColor) > 0.45 ? "0,0,0" : "255,255,255";
  const def = PATTERN_DEFS[pattern];
  return { image: def.image(ink), size: def.size, position: def.position };
}

export function themeVars(style: ThemeSettings, accent: string): Record<string, string | number> {
  const bgLum = luminance(style.bg.color);
  const surface = bgLum < 0.35 ? mix(style.bg.color, 0.12, "#ffffff") : "#ffffff";
  const textColor = style.text.auto ? contrastInk(style.bg.color) : style.text.color;
  const muted = mix(textColor, 0.55, style.bg.color);
  const priceColor = accent;
  const softBg = mix(accent, 0.12, surface);
  const softFg = contrastInk(softBg);

  // Cabeçalho: por padrão branco em fundo claro / fundo clareado em fundo
  // escuro - sempre visivelmente diferente do fundo da página.
  const headerBg = style.header.auto
    ? bgLum < 0.45
      ? mix(style.bg.color, 0.16, "#ffffff")
      : "#ffffff"
    : style.header.color;
  const headerFg = contrastInk(headerBg);
  const headerBorder = mix(headerBg, 0.88, bgLum < 0.45 ? "#ffffff" : "#16211c");
  // Subtítulo "Cardápio digital": o accent só sobrevive se tiver contraste
  // com o header (tema vinho sobre vinho clareado o deixava invisível); sem
  // contraste, usa a tinta do header.
  const headerAccent = Math.abs(luminance(accent) - luminance(headerBg)) < 0.22 ? headerFg : accent;

  // Botão: `auto` herda o accent; cor fixa do estúdio vence. A tinta, o
  // hover e o active derivam da cor FINAL do botão (não do accent).
  const btnBg = !style.button.auto && style.button.color ? style.button.color : accent;
  const btnFg = style.buttonText.auto ? contrastInk(btnBg) : style.buttonText.color;
  const btnActive = mix(btnBg, 0.2, "#000000");
  const btnLum = luminance(btnBg);
  const btnHover = btnLum < 0.45 ? mix(btnBg, 0.14, "#ffffff") : mix(btnBg, 0.12, "#000000");

  const radiusMap: Record<ThemeSettings["buttonStyle"], string> = {
    pill: "999px",
    curved: "11px",
    square: "4px",
  };

  // Borda do card "com borda": traço sutil (16% da tinta) - com 82% ela
  // virava um contorno quase preto em volta de todo card/chip (a "borda
  // feia"). Tema escuro ganha o mesmo tratamento com branco.
  const cardBorder =
    style.card === "outlined"
      ? mix(style.bg.color, 0.16, bgLum < 0.45 ? "#ffffff" : "#16211c")
      : "transparent";
  // Elevado: sombra forte o bastante para o card "flutuar" de verdade -
  // camada ampla (dessorra) + camada curta (contato com o fundo).
  const cardShadow =
    style.card === "elevated"
      ? "0 20px 45px rgba(0,0,0,0.20), 0 4px 12px rgba(0,0,0,0.10)"
      : "none";
  // Sombra de hover (cards do cardápio): flat continua flat; com borda ou
  // elevado o card "sobe" ao passar o mouse.
  const cardLiftShadow =
    style.card === "borderless"
      ? "none"
      : style.card === "elevated"
        ? "0 30px 60px rgba(0,0,0,0.26), 0 8px 18px rgba(0,0,0,0.12)"
        : "0 18px 34px rgba(0,0,0,0.14)";
  // Em tema escuro o cartão é o "surface" clareado (texto auto continua legível);
  // em tema claro, branco para elevado/com borda e surface para sem borda.
  const cardBgDerived = bgLum < 0.35 ? surface : style.card === "borderless" ? surface : "#ffffff";
  // A cor fixa escolhida no estúdio (MenuStudio → Cards) vence a derivação.
  const cardBg = style.cardBg.auto ? cardBgDerived : style.cardBg.color;

  const fontFamily =
    style.font === null ? "DM Sans" : style.font.charAt(0).toUpperCase() + style.font.slice(1);
  const headingFamily = style.font === null ? "Manrope" : fontFamily;

  const pattern = style.bg.pattern ? patternStyle(style.bg.pattern, style.bg.color) : null;

  const vars: Record<string, string | number> = {
    "--font-menu": fontFamily,
    "--font-heading": headingFamily,
    "--accent": accent,
    "--btn-bg": btnBg,
    "--btn-fg": btnFg,
    "--btn-hover": btnHover,
    "--btn-active": btnActive,
    "--btn-radius": radiusMap[style.buttonStyle],
    "--card-border": cardBorder,
    "--card-shadow": cardShadow,
    "--card-lift-shadow": cardLiftShadow,
    "--card-bg": cardBg,
    "--surface": surface,
    "--text": textColor,
    "--muted": muted,
    "--price": priceColor,
    "--soft-bg": softBg,
    "--soft-fg": softFg,
    "--menu-bg": style.bg.color,
    "--menu-pattern": pattern ? pattern.image : "none",
    // Grade de produtos: colunas por dispositivo (.product-grid no CSS).
    "--grid-mobile": String(style.grid.mobile),
    "--grid-desktop": String(style.grid.desktop),
    // Cabeçalho (sticky da página pública) - cor própria, diferente do fundo.
    "--header-bg": headerBg,
    "--header-fg": headerFg,
    "--header-accent": headerAccent,
    "--header-border": headerBorder,
    // Banner overlay variables
    "--banner-overlay-enabled": style.bannerOverlay.enabled ? 1 : 0,
    "--banner-overlay-color": style.bannerOverlay.color,
    "--banner-overlay-opacity": style.bannerOverlay.opacity / 100,
  };

  if (pattern) {
    vars["--menu-pattern-size"] = pattern.size;
    if (pattern.position !== "0 0") vars["--menu-pattern-position"] = pattern.position;
  }

  return vars;
}

const MENU_FONTS: Record<NonNullable<ThemeSettings["font"]>, string> = {
  inter: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap",
  montserrat:
    "https://fonts.googleapis.com/css2?family=Montserrat:wght@400;500;600;700;800&display=swap",
  poppins: "https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800&display=swap",
  playfair:
    "https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;500;600;700;800&display=swap",
};

export function fontLinkHref(style: ThemeSettings): string | null {
  if (style.font === null) return null;
  return MENU_FONTS[style.font];
}
