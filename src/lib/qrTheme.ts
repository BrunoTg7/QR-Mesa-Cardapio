import type { QrDisplayFormat, QrStyle } from "../data";

export type QrDotsType =
  | "square"
  | "dots"
  | "rounded"
  | "classy"
  | "classy-rounded"
  | "extra-rounded";

export type QrCornerSquareType = "square" | "dot" | "extra-rounded";
export type QrCornerDotType = "square" | "dot";

export type QrGradient = {
  type: "linear";
  rotation: number;
  colorStops: { offset: number; color: string }[];
};

/**
 * Tema visual completo de cada "Modelo do QR Code".
 * É a única fonte de verdade: prévia (QrStyled), cartão (Placemat) e
 * exportação em 300 DPI (qrExport) usam exatamente a mesma definição.
 */
export type QrVisual = {
  dotsType: QrDotsType;
  cornerSquare: QrCornerSquareType;
  cornerDot: QrCornerDotType;
  gradient?: QrGradient;
  // Campos "panel*": o painel/moldura que existia ao redor do QR. Hoje NÃO é
  // renderizado — o dono não quer a "área redonda": o código fica sozinho na
  // faixa central, com o quiet zone próprio (4 módulos) que garante a leitura.
  /** Aro decorativo desenhado ao redor do painel do QR (CSS background). */
  panelRing?: string;
  /** Mesmo aro em modelo estruturado, para o renderizador de exportação. */
  panelRingGradient?: QrGradient;
  /** Borda do painel interno (usa `none` quando existe aro). */
  panelBorder: string;
  panelGlow?: string;
  panelPadding: number;
  panelRadius: number;
  /** Respiro extra do bloco branco (quiet zone) em px. */
  quietBoost: number;
  /** Quando true, o fundo do QR fica transparente (exportação PNG/SVG). */
  transparentBg?: boolean;
};

export function hexAlpha(hex: string, alpha: number): string {
  const match = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hex || "");
  if (!match) return `rgba(30, 68, 51, ${alpha})`;
  let clean = match[1];
  if (clean.length === 3) {
    clean = clean
      .split("")
      .map((c) => c + c)
      .join("");
  }
  const num = parseInt(clean, 16);
  return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${alpha})`;
}

export function shiftColor(hex: string, amount: number): string {
  if (!hex || hex[0] !== "#" || (hex.length !== 7 && hex.length !== 4)) {
    return "#38bdf8";
  }
  const clean = hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex;
  const num = parseInt(clean.slice(1), 16);
  const R = Math.min(255, Math.max(0, (num >> 16) + amount));
  const G = Math.min(255, Math.max(0, ((num >> 8) & 0x00ff) + amount));
  const B = Math.min(255, Math.max(0, (num & 0x0000ff) + amount));
  return `#${((1 << 24) + (R << 16) + (G << 8) + B).toString(16).slice(1)}`;
}

export function getQrVisual(style: QrStyle): QrVisual {
  const fg = style.fg || "#1e4433";

  switch (style.dots) {
    // Matrix de Pontos — círculos puros, aro pontilhado e brilho suave.
    case "dots":
      return {
        dotsType: "dots",
        cornerSquare: "dot",
        cornerDot: "dot",
        panelBorder: `2.5px dotted ${fg}`,
        panelGlow: `0 7px 20px ${hexAlpha(fg, 0.2)}`,
        panelPadding: 9,
        panelRadius: 30,
        quietBoost: 2,
      };

    // Fluido Orgânico — curvas contínuas, cantos em gota e aro degradê.
    case "classy":
      return {
        dotsType: "classy-rounded",
        cornerSquare: "extra-rounded",
        cornerDot: "dot",
        gradient: {
          type: "linear",
          rotation: 135,
          colorStops: [
            { offset: 0, color: shiftColor(fg, 34) },
            { offset: 1, color: fg },
          ],
        },
        panelRing: `linear-gradient(140deg, ${shiftColor(fg, 48)}, ${fg} 55%, ${shiftColor(
          fg,
          -22,
        )})`,
        panelRingGradient: {
          type: "linear",
          rotation: 140,
          colorStops: [
            { offset: 0, color: shiftColor(fg, 48) },
            { offset: 0.55, color: fg },
            { offset: 1, color: shiftColor(fg, -22) },
          ],
        },
        panelBorder: "none",
        panelGlow: `0 9px 24px ${hexAlpha(fg, 0.24)}`,
        panelPadding: 7,
        panelRadius: 34,
        quietBoost: 4,
      };

    // Degradê Vibrante — módulos redondos com transição luminosa em 45º.
    case "gradient":
      return {
        dotsType: "rounded",
        cornerSquare: "extra-rounded",
        cornerDot: "dot",
        gradient: {
          type: "linear",
          rotation: 45,
          colorStops: [
            { offset: 0, color: shiftColor(fg, 52) },
            { offset: 0.5, color: fg },
            { offset: 1, color: shiftColor(fg, -28) },
          ],
        },
        panelRing: `linear-gradient(45deg, ${shiftColor(fg, 70)}, ${fg} 45%, ${shiftColor(
          fg,
          -45,
        )})`,
        panelRingGradient: {
          type: "linear",
          rotation: 45,
          colorStops: [
            { offset: 0, color: shiftColor(fg, 70) },
            { offset: 0.45, color: fg },
            { offset: 1, color: shiftColor(fg, -45) },
          ],
        },
        panelBorder: "none",
        panelGlow: `0 12px 30px ${hexAlpha(fg, 0.32)}`,
        panelPadding: 7,
        panelRadius: 32,
        quietBoost: 5,
      };

    // Clean Minimal — módulos sutis, aro capilar e respiro generoso.
    case "minimal":
      return {
        dotsType: "extra-rounded",
        cornerSquare: "extra-rounded",
        cornerDot: "dot",
        panelBorder: `1px solid ${hexAlpha(fg, 0.3)}`,
        panelGlow: "0 3px 10px rgba(0,0,0,0.05)",
        panelPadding: 12,
        panelRadius: 18,
        quietBoost: 3,
      };

    case "rounded":
    case "extra-rounded":
      return {
        dotsType: style.dots === "rounded" ? "rounded" : "extra-rounded",
        cornerSquare: "extra-rounded",
        cornerDot: "dot",
        panelBorder: `1.5px solid ${hexAlpha(fg, 0.22)}`,
        panelGlow: "0 5px 14px rgba(0,0,0,0.07)",
        panelPadding: 9,
        panelRadius: 22,
        quietBoost: 2,
      };

    // Dotted Minimal — pontos pequenos e espaçados, aro capilar.
    case "dotted":
      return {
        dotsType: "dots",
        cornerSquare: "dot",
        cornerDot: "dot",
        panelBorder: `1.5px dotted ${hexAlpha(fg, 0.55)}`,
        panelGlow: "0 4px 12px rgba(0,0,0,0.05)",
        panelPadding: 6,
        panelRadius: 10,
        quietBoost: 2,
      };

    // Rounded Blocks — módulos grandes e arredondados com cantos retos.
    case "rounded-blocks":
      return {
        dotsType: "rounded",
        cornerSquare: "square",
        cornerDot: "dot",
        panelBorder: "none",
        panelGlow: "0 6px 16px rgba(0,0,0,0.08)",
        panelPadding: 8,
        panelRadius: 20,
        quietBoost: 3,
      };

    // Pixel Art — módulos retos, sem borda, visual retrô/geométrico.
    case "pixel":
      return {
        dotsType: "square",
        cornerSquare: "square",
        cornerDot: "square",
        panelBorder: "none",
        panelGlow: "0 4px 10px rgba(0,0,0,0.06)",
        panelPadding: 6,
        panelRadius: 0,
        quietBoost: 2,
      };

    // Gradient Fade — o degradê "desaparece" do centro para as bordas.
    case "fade":
      return {
        dotsType: "rounded",
        cornerSquare: "extra-rounded",
        cornerDot: "dot",
        gradient: {
          type: "linear",
          rotation: 90,
          colorStops: [
            { offset: 0, color: shiftColor(fg, 90) },
            { offset: 0.45, color: shiftColor(fg, 20) },
            { offset: 1, color: fg },
          ],
        },
        panelBorder: `1px solid ${hexAlpha(fg, 0.16)}`,
        panelGlow: `0 8px 20px ${hexAlpha(fg, 0.18)}`,
        panelPadding: 9,
        panelRadius: 24,
        quietBoost: 4,
      };

    // Transparent Background — fundo 100% transparente (PNG/SVG vetorial).
    case "transparent":
      return {
        dotsType: "square",
        cornerSquare: "square",
        cornerDot: "square",
        panelBorder: "none",
        panelGlow: "0 4px 12px rgba(0,0,0,0.06)",
        panelPadding: 4,
        panelRadius: 0,
        quietBoost: 0,
        transparentBg: true,
      };

    // Quadrado Clássico — módulos e cantos angulares tradicionais.
    case "square":
    default:
      return {
        dotsType: "square",
        cornerSquare: "square",
        cornerDot: "square",
        panelBorder: `1.5px solid ${hexAlpha(fg, 0.28)}`,
        panelGlow: "0 4px 12px rgba(0,0,0,0.07)",
        panelPadding: 8,
        panelRadius: 14,
        quietBoost: 0,
      };
  }
}

/**
 * Dimensões físicas de cada suporte (fonte única de verdade).
 * Morava em `lib/qrExport.ts` — foi movido para cá para que a regra do QR
 * (`getQrMm`) use exatamente a mesma largura sem importar o módulo de
 * exportação (evita ciclo de import).
 */
export const DISPLAY_FORMAT_DIMENSIONS: Record<
  QrDisplayFormat,
  {
    widthMm: number;
    heightMm: number;
    label: string;
    ratio: string;
    widthPx300: number;
    heightPx300: number;
    /**
     * Altura reservada (mm) para o cabeçalho e o rodapé — o resto da folha
     * é do QR. O tamanho do QR em mm mora em `getQrMm()` (lib/qrTheme.ts).
     */
    headerMm: number;
    footerMm: number;
  }
> = {
  tstand: {
    widthMm: 100,
    heightMm: 150,
    label: "Display T-Stand / Acrílico (10 × 15 cm - A6)",
    ratio: "10/15",
    widthPx300: 1181,
    heightPx300: 1772,
    headerMm: 38,
    footerMm: 42,
  },
  quadrado: {
    widthMm: 100,
    heightMm: 100,
    label: "Adesivo / Mini Display (10 × 10 cm)",
    ratio: "1/1",
    widthPx300: 1181,
    heightPx300: 1181,
    headerMm: 22,
    footerMm: 27,
  },
  compacto: {
    widthMm: 80,
    heightMm: 120,
    label: "Mini Display L Compacto (8 × 12 cm)",
    ratio: "8/12",
    widthPx300: 945,
    heightPx300: 1417,
    headerMm: 30,
    footerMm: 36,
  },
  a5: {
    widthMm: 148,
    heightMm: 210,
    label: "Folha Completa / Cardápio (15 × 21 cm - A5)",
    ratio: "148/210",
    widthPx300: 1748,
    heightPx300: 2480,
    headerMm: 42,
    footerMm: 46,
  },
};

/**
 * Proporção do QR Code em relação à LARGURA do cartão.
 *
 * Regra única para TODOS os suportes: o QR ocupa sempre 45% da largura do
 * cartão. Antes cada formato tinha uma medida solta (56 / 45 / 42 / 82 mm) e
 * o dono via um card com o QR enorme e outro com o QR pequeno — não fazia
 * sentido. Com a proporção fixa, todos os formatos mostram o MESMO QR
 * (relativo ao cartão) e o 10 × 10 continua exatamente como ele aprovou.
 */
export const QR_WIDTH_RATIO = 0.45;

/**
 * Largura do QR Code em MILÍMETROS por suporte (fonte única).
 *
 * Medir em mm garante: (1) QR grande o bastante para ler de longe, (2) o
 * mesmo tamanho físico na tela e no arquivo exportado, (3) espaço para o
 * texto SEM cortar frase.
 *
 * Regra: `qrMm` é sempre 45% da largura do cartão — o QR nunca invade o
 * cabeçalho/rodapé e nunca fica "do tamanho do mundo".
 */
export function getQrMm(format: QrDisplayFormat): number {
  const dims = DISPLAY_FORMAT_DIMENSIONS[format] || DISPLAY_FORMAT_DIMENSIONS.tstand;
  return Math.round(dims.widthMm * QR_WIDTH_RATIO);
}

/** Cria um gradiente linear em canvas a partir do mesmo modelo usado na tela. */
export function canvasGradient(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  gradient: QrGradient,
): CanvasGradient {
  const rad = (gradient.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const half = (Math.abs(cos) + Math.abs(sin)) * (size / 2);
  const cx = x + size / 2;
  const cy = y + size / 2;
  const grad = ctx.createLinearGradient(
    cx - cos * half,
    cy + sin * half,
    cx + cos * half,
    cy - sin * half,
  );
  for (const stop of gradient.colorStops) {
    grad.addColorStop(stop.offset, stop.color);
  }
  return grad;
}
