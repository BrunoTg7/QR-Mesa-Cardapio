export type ThemeSettings = {
  font: "inter" | "montserrat" | "poppins" | "playfair" | null;
  bg: { color: string; pattern: "listras" | "pontos" | "malha" | "grade" | null };
  buttonStyle: "pill" | "curved" | "square";
  buttonText: { auto: boolean; color: string };
  card: "borderless" | "elevated" | "outlined";
  text: { auto: boolean; color: string };
};

export const DEFAULT_THEME: ThemeSettings = {
  font: null,
  bg: { color: "#f8f8f5", pattern: null },
  buttonStyle: "curved",
  buttonText: { auto: true, color: "#ffffff" },
  card: "outlined",
  text: { auto: true, color: "#202a27" },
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
  const validPatterns = ["listras", "pontos", "malha", "grade"];
  const pattern =
    bgPattern && validPatterns.includes(bgPattern)
      ? (bgPattern as ThemeSettings["bg"]["pattern"])
      : null;

  const buttonStyle =
    typeof r.buttonStyle === "string" && ["pill", "curved", "square"].includes(r.buttonStyle)
      ? (r.buttonStyle as ThemeSettings["buttonStyle"])
      : defaults.buttonStyle;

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

  return {
    font,
    bg: { color: bgColor, pattern },
    buttonStyle,
    buttonText: { auto: buttonTextAuto, color: buttonTextColor },
    card,
    text: { auto: textAuto, color: textColor },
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

export function themeVars(style: ThemeSettings, accent: string): Record<string, string | number> {
  const bgLum = luminance(style.bg.color);
  const surface = bgLum < 0.35 ? mix(style.bg.color, 0.12, "#ffffff") : "#ffffff";
  const textColor = style.text.auto ? contrastInk(style.bg.color) : style.text.color;
  const muted = mix(textColor, 0.55, style.bg.color);
  const priceColor = accent;
  const softBg = mix(accent, 0.12, surface);
  const softFg = contrastInk(softBg);

  const btnBg = accent;
  const btnFg = style.buttonText.auto ? contrastInk(accent) : style.buttonText.color;
  const btnActive = mix(btnBg, 0.2, "#000000");
  const accentLum = luminance(accent);
  const btnHover = accentLum < 0.45 ? mix(btnBg, 0.14, "#ffffff") : mix(btnBg, 0.12, "#000000");

  const radiusMap: Record<ThemeSettings["buttonStyle"], string> = {
    pill: "999px",
    curved: "11px",
    square: "4px",
  };

  const cardBorder = style.card === "outlined" ? "#e9ece6" : "transparent";
  const cardShadow =
    style.card === "outlined"
      ? "0 0 0 0 rgba(0,0,0,0)"
      : style.card === "elevated"
        ? "0 10px 30px rgba(0,0,0,0.12)"
        : "none";
  const cardBg =
    style.card === "borderless" ? surface : style.card === "elevated" ? "#ffffff" : "#ffffff";

  const patternMap: Record<NonNullable<ThemeSettings["bg"]["pattern"]>, string> = {
    listras: "repeating-linear-gradient(45deg, transparent 0 12px, rgba(0,0,0,.04) 12px 24px)",
    pontos: "radial-gradient(circle, rgba(0,0,0,.05) 1.5px, transparent 1.5px)",
    malha:
      "linear-gradient(rgba(0,0,0,.04) 1px, transparent 1px), linear-gradient(90deg, rgba(0,0,0,.04) 1px, transparent 1px)",
    grade:
      "linear-gradient(rgba(0,0,0,.08) 1px, transparent 1px), linear-gradient(90deg, rgba(0,0,0,.08) 1px, transparent 1px)",
  };

  const fontFamily =
    style.font === null ? "DM Sans" : style.font.charAt(0).toUpperCase() + style.font.slice(1);
  const headingFamily = style.font === null ? "Manrope" : fontFamily;

  const menuPattern = style.bg.pattern ? patternMap[style.bg.pattern] : "none";
  if (style.bg.pattern === "malha") {
    // malha precisa de background-size
  }
  if (style.bg.pattern === "grade") {
    // grade precisa de background-size
  }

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
    "--card-bg": cardBg,
    "--surface": surface,
    "--text": textColor,
    "--muted": muted,
    "--price": priceColor,
    "--soft-bg": softBg,
    "--soft-fg": softFg,
    "--menu-bg": style.bg.color,
    "--menu-pattern": menuPattern,
  };

  if (style.bg.pattern === "pontos") {
    vars["--menu-pattern-size"] = "18px 18px";
  } else if (style.bg.pattern === "malha") {
    vars["--menu-pattern-size"] = "22px 22px";
  } else if (style.bg.pattern === "grade") {
    vars["--menu-pattern-size"] = "34px 34px";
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
