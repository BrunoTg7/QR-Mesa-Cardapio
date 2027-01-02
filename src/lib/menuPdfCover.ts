// Capa do PDF do cardápio (spec 2026-12-23): fundo inteiro com a moldura
// temática salva no QR (`qr_style`), logo opcional, nome do restaurante e a
// chamada "CARDÁPIO" - tudo pintado no canvas com a MESMA linguagem visual do
// designer (`paintFrameCanvas` + `frameTextColors`), o dono vê no preview
// exatamente o que sai impresso.
//
// Regra de ouro: NUNCA lança. Sem canvas 2D (jsdom/SSR), com logo que não
// carrega ou com `toDataURL` bloqueado (canvas "tainted"), devolve `null` e o
// `generateMenuPdf` cai na capa vetorial de fallback - exportar não pode falhar.
import QRCodeStyling from "qr-code-styling";
import type { QrStyle } from "../data";
import { qrFontStack } from "../data";
import { frameTextColors, paintFrameCanvas } from "./qrFrames";
import { buildThemedFrameSvg } from "./qrThemedSvg";

async function drawMenuFrameBackground(
  ctx: CanvasRenderingContext2D,
  style: QrStyle,
  width: number,
  height: number,
): Promise<void> {
  const themedSvg = buildThemedFrameSvg(style.frame, width, height);
  if (themedSvg) {
    const svgImg = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(themedSvg)}`);
    if (svgImg && svgImg.naturalWidth > 0 && svgImg.naturalHeight > 0) {
      ctx.drawImage(svgImg, 0, 0, width, height);
    } else {
      paintFrameCanvas(ctx, style.frame, style.fg, width, height);
    }
  } else {
    paintFrameCanvas(ctx, style.frame, style.fg, width, height);
  }
  if (style.customFrameImage) {
    const bgImg = await loadImage(style.customFrameImage);
    if (bgImg && bgImg.naturalWidth > 0 && bgImg.naturalHeight > 0) {
      const scale = Math.max(width / bgImg.naturalWidth, height / bgImg.naturalHeight);
      const drawW = bgImg.naturalWidth * scale;
      const drawH = bgImg.naturalHeight * scale;
      ctx.drawImage(bgImg, (width - drawW) / 2, (height - drawH) / 2, drawW, drawH);
      ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
      ctx.fillRect(0, 0, width, height);
    }
  }
}

/** A4 a 300 DPI. Se o PDF pesar demais, baixar para 200 (1654 × 2339). */
const COVER_W = 2480;
const COVER_H = 3508;

/**
 * Páginas internas A4 a 150 DPI em JPEG (follow-up 2026-12-24): o fundo da
 * moldura SEM texto - o conteúdo do cardápio é desenhado por cima, em
 * vetorial. JPEG porque o jsPDF NÃO deduplica imagens (cada página embute a
 * sua cópia - verificado empiricamente): 150 DPI + JPEG mantém o PDF leve
 * mesmo com 6+ páginas de moldura.
 */
const FRAME_W = 1240;
const FRAME_H = 1754;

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

  await drawMenuFrameBackground(ctx, style, COVER_W, COVER_H);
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

/**
 * Fundo A4 da moldura (sem texto) para as páginas internas do PDF - a mesma
 * `paintFrameCanvas` da capa/preview. Nunca lança: sem canvas 2D (jsdom) ou
 * com `toDataURL` bloqueado devolve `null` e o `generateMenuPdf` mantém o
 * desenho vetorial atual (borda + títulos no acento).
 */
export async function renderFramePage(input: { style: QrStyle }): Promise<string | null> {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = FRAME_W;
    canvas.height = FRAME_H;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    await drawMenuFrameBackground(ctx, input.style, FRAME_W, FRAME_H);
    return canvas.toDataURL("image/jpeg", 0.85);
  } catch {
    return null;
  }
}

/**
 * QR do cardápio (capa do PDF - follow-up 2026-12-24): PNG do link público
 * do menu, tinta escura sobre branco para escanear em QUALQUER moldura.
 * Nunca lança: sem canvas (jsdom) ou com falha do gerador devolve `null` e a
 * capa sai sem QR.
 */
export async function renderMenuQr(url: string): Promise<string | null> {
  try {
    // jsdom não tem canvas 2D - sai antes de instanciar o gerador.
    const probe = document.createElement("canvas");
    if (!probe.getContext("2d")) return null;

    const qr = new QRCodeStyling({
      width: 512,
      height: 512,
      type: "canvas",
      data: url,
      margin: 2,
      qrOptions: { errorCorrectionLevel: "H" },
      dotsOptions: { type: "rounded", color: "#16211c" },
      cornersSquareOptions: { type: "extra-rounded", color: "#16211c" },
      cornersDotOptions: { type: "dot", color: "#16211c" },
      backgroundOptions: { color: "#ffffff" },
    });
    const raw = await qr.getRawData("png");
    if (!raw) return null;
    const blob = raw instanceof Blob ? raw : new Blob([raw as BlobPart], { type: "image/png" });
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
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
    // restaurante não tem hipenização - manter legível > perfeito).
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
