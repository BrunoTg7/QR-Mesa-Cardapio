// Capa do PDF do cardápio (spec 2026-12-23): fundo inteiro com a moldura
// temática salva no QR (`qr_style`), logo opcional, nome do restaurante e a
// chamada "CARDÁPIO" — tudo pintado no canvas com a MESMA linguagem visual do
// designer (`paintFrameCanvas` + `frameTextColors`), o dono vê no preview
// exatamente o que sai impresso.
//
// Regra de ouro: NUNCA lança. Sem canvas 2D (jsdom/SSR), com logo que não
// carrega ou com `toDataURL` bloqueado (canvas "tainted"), devolve `null` e o
// `generateMenuPdf` cai na capa vetorial de fallback — exportar não pode falhar.
import type { QrStyle } from "../data";
import { qrFontStack } from "../data";
import { frameTextColors, paintFrameCanvas } from "./qrFrames";

/** A4 a 300 DPI. Se o PDF pesar demais, baixar para 200 (1654 × 2339). */
const COVER_W = 2480;
const COVER_H = 3508;

export async function renderMenuCover(input: {
  style: QrStyle;
  restaurantName: string;
  logoUrl?: string;
}): Promise<string | null> {
  const { style, restaurantName, logoUrl } = input;

  const canvas = document.createElement("canvas");
  canvas.width = COVER_W;
  canvas.height = COVER_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  // A fonte do cartão só pinta depois de carregada; 2 s de teto para não
  // segurar a exportação (cai no fallback da pilha CSS).
  await Promise.race([
    document.fonts ? document.fonts.ready : Promise.resolve(),
    new Promise((resolve) => setTimeout(resolve, 2000)),
  ]);

  paintFrameCanvas(ctx, style.frame, style.fg, COVER_W, COVER_H);
  const colors = frameTextColors(style.frame, style.fg);
  const font = qrFontStack(style.font);

  if (logoUrl) {
    const img = await loadImage(logoUrl);
    if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
      const boxW = COVER_W * 0.4;
      const boxH = COVER_H * 0.18;
      const scale = Math.min(boxW / img.naturalWidth, boxH / img.naturalHeight);
      const w = img.naturalWidth * scale;
      const h = img.naturalHeight * scale;
      ctx.drawImage(img, (COVER_W - w) / 2, COVER_H * 0.14, w, h);
    }
  }

  // Nome em caixa alta: quebra em até 4 linhas encolhendo a fonte até caber.
  const upperName = (restaurantName || "").trim().toUpperCase();
  let nameSize = Math.round(COVER_W * 0.075);
  const minSize = Math.round(COVER_W * 0.04);
  let nameLines: string[] = [];
  for (;;) {
    ctx.font = `700 ${nameSize}px ${font}`;
    nameLines = wrapLines(ctx, upperName, COVER_W * 0.72);
    if (nameLines.length <= 4 || nameSize <= minSize) break;
    nameSize = Math.round(nameSize * 0.9);
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const lineHeight = Math.round(nameSize * 1.15);
  let y = Math.round(COVER_H * 0.44);
  ctx.fillStyle = colors.primary;
  for (const line of nameLines) {
    ctx.fillText(line, COVER_W / 2, y);
    y += lineHeight;
  }

  // Filete + "CARDÁPIO" com letter-spacing (corrigido o desvio do centrado).
  y += Math.round(COVER_H * 0.024);
  ctx.strokeStyle = colors.badgeBg;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(COVER_W / 2 - COVER_W * 0.15, y);
  ctx.lineTo(COVER_W / 2 + COVER_W * 0.15, y);
  ctx.stroke();

  y += Math.round(COVER_H * 0.042);
  const taglineSize = Math.round(COVER_W * 0.032);
  const spacing = Math.round(COVER_W * 0.012);
  ctx.font = `600 ${taglineSize}px ${font}`;
  ctx.fillStyle = colors.secondary;
  setLetterSpacing(ctx, spacing);
  ctx.fillText("CARDÁPIO", COVER_W / 2 + spacing / 2, y);
  setLetterSpacing(ctx, 0);

  try {
    return canvas.toDataURL("image/png");
  } catch {
    // Canvas tainted (imagem cross-origin sem CORS) → fallback vetorial.
    return null;
  }
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    // `!current` aceita palavra única maior que a caixa (estoura, mas nome de
    // restaurante não tem hipenização — manter legível > perfeito).
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function loadImage(src: string, timeoutMs = 5000): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    // Teto para logo que "pendura" (nem onload nem onerror): a exportação
    // segue sem logo em vez de segurar o botão indefinidamente.
    const timer = setTimeout(() => resolve(null), timeoutMs);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function setLetterSpacing(ctx: CanvasRenderingContext2D, value: number): void {
  const target = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ("letterSpacing" in target) target.letterSpacing = `${value}px`;
}
