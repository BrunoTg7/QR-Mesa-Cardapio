import { domToPng } from "modern-screenshot";
import { jsPDF } from "jspdf";
import QRCodeStyling from "qr-code-styling";
import type { QrDisplayFormat, QrPrintSheet, QrStyle } from "../data";
import { canvasGradient, getQrRatio, getQrVisual } from "./qrTheme";

export const DISPLAY_FORMAT_DIMENSIONS: Record<
  QrDisplayFormat,
  {
    widthMm: number;
    heightMm: number;
    label: string;
    ratio: string;
    widthPx300: number;
    heightPx300: number;
  }
> = {
  tstand: {
    widthMm: 100,
    heightMm: 150,
    label: "Display T-Stand / Acrílico (10 × 15 cm - A6)",
    ratio: "10/15",
    widthPx300: 1181,
    heightPx300: 1772,
  },
  quadrado: {
    widthMm: 100,
    heightMm: 100,
    label: "Adesivo / Mini Display (10 × 10 cm)",
    ratio: "1/1",
    widthPx300: 1181,
    heightPx300: 1181,
  },
  compacto: {
    widthMm: 80,
    heightMm: 120,
    label: "Mini Display L Compacto (8 × 12 cm)",
    ratio: "8/12",
    widthPx300: 945,
    heightPx300: 1417,
  },
  a5: {
    widthMm: 148,
    heightMm: 210,
    label: "Folha Completa / Cardápio (15 × 21 cm - A5)",
    ratio: "148/210",
    widthPx300: 1748,
    heightPx300: 2480,
  },
};

/** Folhas disponíveis para a impressão do salão. */
export const PRINT_SHEETS: Record<
  QrPrintSheet,
  { widthMm: number; heightMm: number; label: string }
> = {
  a4: { widthMm: 210, heightMm: 297, label: "A4 (210 × 297 mm)" },
  a5: { widthMm: 148, heightMm: 210, label: "A5 (148 × 210 mm)" },
};

export const PRINT_MARGIN_MM = 3;
export const PRINT_GAP_MM = 4;

export type PrintLayout = {
  sheet: { widthMm: number; heightMm: number; label: string };
  cols: number;
  rows: number;
  perSheet: number;
  card: { widthMm: number; heightMm: number; label: string };
};

/**
 * Calcula quantos cartões cabem na folha a partir do tamanho físico do
 * suporte escolhido — assim nunca se imprime "8 por folha" de um cartão
 * que não cabe, evitando papel desperdiçado.
 */
export function computePrintLayout(
  format: QrDisplayFormat,
  sheet: QrPrintSheet = "a4",
): PrintLayout {
  const card = DISPLAY_FORMAT_DIMENSIONS[format] || DISPLAY_FORMAT_DIMENSIONS.tstand;
  const s = PRINT_SHEETS[sheet] || PRINT_SHEETS.a4;
  const usableW = s.widthMm - PRINT_MARGIN_MM * 2;
  const usableH = s.heightMm - PRINT_MARGIN_MM * 2;
  const cols = Math.max(1, Math.floor((usableW + PRINT_GAP_MM) / (card.widthMm + PRINT_GAP_MM)));
  const rows = Math.max(1, Math.floor((usableH + PRINT_GAP_MM) / (card.heightMm + PRINT_GAP_MM)));
  return { sheet: s, cols, rows, perSheet: cols * rows, card };
}

/** Define o tamanho do papel (@page) usado pelo diálogo de impressão. */
export function setPrintPageRule(sheet: QrPrintSheet = "a4"): void {
  const s = PRINT_SHEETS[sheet] || PRINT_SHEETS.a4;
  let el = document.getElementById("qr-print-page-rule") as HTMLStyleElement | null;
  if (!el) {
    el = document.createElement("style");
    el.id = "qr-print-page-rule";
    document.head.appendChild(el);
  }
  el.textContent = `@page { size: ${s.widthMm}mm ${s.heightMm}mm; margin: 0; }`;
}

/**
 * Espera todos os QR do seletor terminarem de desenhar antes de chamar
 * `window.print()`.
 *
 * O QRCodeStyling injeta o <svg> vazio na hora e só desenha os módulos
 * depois (se houver logo, depois que a imagem carregar). Disparar a
 * impressão logo após montar o portal faz a ficha sair SEM o QR Code.
 */
export function waitForQrReady(selector: string, timeoutMs = 2500): Promise<void> {
  const isDrawn = (svg: SVGSVGElement) => Boolean(svg.querySelector("rect, path, circle, image"));
  return new Promise((resolve) => {
    const deadline = Date.now() + timeoutMs;
    const check = () => {
      const nodes = Array.from(document.querySelectorAll<SVGSVGElement>(selector));
      if (nodes.length > 0 && nodes.every(isDrawn)) {
        resolve();
        return;
      }
      if (Date.now() >= deadline) {
        resolve();
        return;
      }
      window.setTimeout(check, 60);
    };
    // Dois frames: garante que o portal do React já montou e o efeito do
    // QrStyled já rodou antes da primeira conferência.
    requestAnimationFrame(() => requestAnimationFrame(check));
  });
}

export type QrCardExportData = {
  restaurantName: string;
  tableNumber?: number;
  value: string;
  style: QrStyle;
  logoSrc?: string | null;
  titleCallout?: string;
  instruction?: string;
  wifiInfo?: string;
  url?: string;
  displayFormat: QrDisplayFormat;
};

// Converte dataURL em Blob para evitar o limite de tamanho dos data: URLs do
// Chrome (que silenciosamente bloqueia downloads grandes).
function dataUrlToBlob(dataUrl: string): Blob | null {
  const comma = dataUrl.indexOf(",");
  if (!dataUrl.startsWith("data:") || comma < 0) return null;
  const header = dataUrl.slice(0, comma);
  const mime = /^data:([^;,]+)/.exec(header)?.[1] || "application/octet-stream";
  const payload = dataUrl.slice(comma + 1);
  try {
    if (/;base64/.test(header)) {
      const binary = atob(payload);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return new Blob([bytes], { type: mime });
    }
    return new Blob([decodeURIComponent(payload)], { type: mime });
  } catch {
    return null;
  }
}

// Dispara download garantido via Blob (objeto temporário), que é o caminho
// aceito pelo navegador para arquivos grandes em 300 DPI.
function triggerDownload(dataUrl: string, filename: string) {
  let href = dataUrl;
  let objectUrl: string | null = null;
  try {
    const blob = dataUrlToBlob(dataUrl);
    if (blob) {
      objectUrl = URL.createObjectURL(blob);
      href = objectUrl;
    }
  } catch {
    objectUrl = null;
    href = dataUrl;
  }

  const link = document.createElement("a");
  link.style.display = "none";
  link.href = href;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();

  window.setTimeout(() => {
    if (document.body.contains(link)) document.body.removeChild(link);
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }, 30_000);
}

// Mesmo caminho, porém já partindo de um Blob (usado pelo PDF).
function triggerDownloadBlob(blob: Blob, filename: string) {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.style.display = "none";
  link.href = objectUrl;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    if (document.body.contains(link)) document.body.removeChild(link);
    URL.revokeObjectURL(objectUrl);
  }, 30_000);
}

// Utilitário para cantos arredondados no Canvas
function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// RENDERIZADOR NATIVO EM CANVAS 2D (Verdadeiro 300 DPI gráfico, infalível e livre de erros de CORS)

function formatLink(url: string): string {
  return String(url || "")
    .replace(/^https?:\/\//i, "")
    .replace(/^localhost:\d+/i, "qrmesacardapio.com.br")
    .replace(/^\d+\.\d+\.\d+\.\d+(:\d+)?/i, "qrmesacardapio.com.br")
    .replace(/\/$/, "");
}

// Quebra texto em no máximo `maxLines` linhas que cabem em `maxWidth`.
function fitLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const source = String(text || "").trim();
  if (!source) return [];
  const lines: string[] = [];
  let current = "";
  const flush = () => {
    if (current) {
      lines.push(current);
      current = "";
    }
  };

  for (const word of source.split(/\s+/)) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }
    flush();
    if (ctx.measureText(word).width <= maxWidth) {
      current = word;
      continue;
    }
    let chunk = "";
    for (const ch of word) {
      if (chunk && ctx.measureText(chunk + ch).width > maxWidth) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk += ch;
      }
    }
    current = chunk;
  }
  flush();

  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
    last = last.slice(0, -1);
  }
  kept[maxLines - 1] = `${last}…`;
  return kept;
}

function drawLines(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  x: number,
  yCenter: number,
  lineHeight: number,
) {
  if (!lines.length) return;
  let y = yCenter - (lines.length * lineHeight) / 2 + lineHeight / 2;
  for (const line of lines) {
    ctx.fillText(line, x, y);
    y += lineHeight;
  }
}

/**
 * Reproduz no canvas o mesmo layout (em px da referência de 280px) que o
 * cartão tem na tela — cabeçalho, rodapé, badge, instrução e link.
 */
function buildTextLayout(
  ctx: CanvasRenderingContext2D,
  data: QrCardExportData,
  frame: QrStyle["frame"],
  refW: number,
  refH: number,
) {
  const hasDecor = frame !== "nenhuma";
  const isOrnate = frame === "floral" || frame === "vintage";
  const extra = hasDecor ? (isOrnate ? 12 : 6) : 0;
  const padX = 16 + extra;
  const padTop = 16 + extra;
  const padBottom = 16 + (hasDecor ? (isOrnate ? 12 : 8) : 0);
  const headerPadTop = hasDecor ? 14 : 24;
  const maxW = (refW - padX * 2) * 0.94;
  const stack = '"DM Sans", "Segoe UI", sans-serif';
  const isSquare = data.displayFormat === "quadrado";
  const footerSub = data.wifiInfo || formatLink(data.url || "");
  const instruction = data.instruction || "Aponte a câmera do celular para pedir";
  const badgeText =
    data.tableNumber !== undefined
      ? `MESA ${String(data.tableNumber).padStart(2, "0")}`
      : isSquare
        ? "Cardápio"
        : "Cardápio Oficial";

  ctx.font = `500 ${isSquare ? 8 : 8.5}px ${stack}`;
  const linkLines = footerSub ? fitLines(ctx, footerSub, maxW, 2) : [];
  ctx.font = "600 10px " + stack;
  const instrLines = fitLines(ctx, instruction, maxW, 1);
  const linkLineH = isSquare ? 11 : 11.5;
  const linkBlockH = linkLines.length ? linkLines.length * linkLineH + 4 : 0;
  const instrH = 13;

  if (isSquare) {
    const headerH = 30;
    ctx.font = "900 10.5px " + stack;
    const badgeW = ctx.measureText(badgeText).width + 20;
    const badgeH = 19;
    const footerTop = refH - padBottom - 6 - instrH - (linkBlockH ? 4 + linkBlockH : 0);
    return {
      refW,
      refH,
      padX,
      padTop,
      padBottom,
      maxW,
      stack,
      isSquare: true as const,
      nameY: padTop + headerH / 2,
      nameX: padX,
      nameAlign: "left" as const,
      nameFont: 12,
      calloutY: undefined,
      badge: {
        x: refW - padX - badgeW,
        y: padTop + headerH / 2 - badgeH / 2,
        w: badgeW,
        h: badgeH,
        text: badgeText,
        font: 10.5,
      },
      instrY: refH - padBottom - (linkBlockH ? 4 + linkBlockH : 0) - instrH / 2,
      instrLines,
      linkY: linkLines.length ? refH - padBottom - linkBlockH / 2 : undefined,
      linkLines,
      linkLineH,
      headerBottom: padTop + headerH,
      footerTop,
    };
  }

  const logoH = data.style.logo && data.logoSrc ? 38 : 32;
  const nameY = padTop + headerPadTop + logoH + 8.5;
  const calloutY = nameY + 17;
  const headerBottom = padTop + headerPadTop + logoH + 17 + 2 + 13;

  ctx.font = "900 11.5px " + stack;
  const badgeW = ctx.measureText(badgeText).width + 24;
  const badgeH = 22;
  const linkTop = refH - padBottom - 32 - linkBlockH;
  const instrTop = linkTop - 4 - instrH;
  const badgeTop = instrTop - 4 - badgeH;

  return {
    refW,
    refH,
    padX,
    padTop,
    padBottom,
    maxW,
    stack,
    isSquare: false as const,
    nameY,
    nameX: refW / 2,
    nameAlign: "center" as const,
    nameFont: 13.5,
    calloutY,
    badge: {
      x: (refW - badgeW) / 2,
      y: badgeTop,
      w: badgeW,
      h: badgeH,
      text: badgeText,
      font: 11.5,
    },
    instrY: instrTop + instrH / 2,
    instrLines,
    linkY: linkLines.length ? linkTop + linkBlockH / 2 : undefined,
    linkLines,
    linkLineH,
    headerBottom,
    footerTop: badgeTop,
  };
}

export async function renderCardTo300DpiCanvas(data: QrCardExportData): Promise<HTMLCanvasElement> {
  const dims = DISPLAY_FORMAT_DIMENSIONS[data.displayFormat] || DISPLAY_FORMAT_DIMENSIONS.tstand;
  const canvas = document.createElement("canvas");
  canvas.width = dims.widthPx300;
  canvas.height = dims.heightPx300;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Contexto 2D do Canvas indisponível.");

  const W = dims.widthPx300;
  const H = dims.heightPx300;
  const isSquare = data.displayFormat === "quadrado";
  const frame = data.style.frame || "nenhuma";
  const fg = data.style.fg || "#1e4433";
  const bg = data.style.bg || "#ffffff";

  // 1. FUNDO BASE
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // 2. MOLDURAS TEMÁTICAS DESENHADAS EM VETOR DE ALTA RESOLUÇÃO
  if (frame === "solido") {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, fg);
    grad.addColorStop(1, "#0d1f16");
    ctx.fillStyle = grad;
    roundRect(ctx, 0, 0, W, H, 36);
    ctx.fill();

    ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
    ctx.lineWidth = 4;
    roundRect(ctx, 30, 30, W - 60, H - 60, 24);
    ctx.stroke();
  } else if (frame === "floral") {
    // Fundo linho francês
    ctx.fillStyle = "#fbf7f0";
    roundRect(ctx, 0, 0, W, H, 36);
    ctx.fill();

    // Filetes clássicos
    ctx.strokeStyle = fg;
    ctx.lineWidth = 4;
    ctx.globalAlpha = 0.55;
    roundRect(ctx, 36, 36, W - 72, H - 72, 24);
    ctx.stroke();

    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.35;
    roundRect(ctx, 52, 52, W - 104, H - 104, 18);
    ctx.stroke();
    ctx.globalAlpha = 1.0;

    // Arabescos botânicos decorativos nos 4 cantos
    const drawFlowerCorner = (cx: number, cy: number, flipX: number, flipY: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(flipX, flipY);
      ctx.strokeStyle = fg;
      ctx.fillStyle = fg;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(40, 40, 16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(40, 40, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(10, 40);
      ctx.lineTo(70, 40);
      ctx.moveTo(40, 10);
      ctx.lineTo(40, 70);
      ctx.stroke();
      ctx.restore();
    };
    drawFlowerCorner(60, 60, 1, 1);
    drawFlowerCorner(W - 60, 60, -1, 1);
    drawFlowerCorner(60, H - 60, 1, -1);
    drawFlowerCorner(W - 60, H - 60, -1, -1);
  } else if (frame === "neon") {
    // Fundo Cyber Neon
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#050711");
    grad.addColorStop(1, "#020307");
    ctx.fillStyle = grad;
    roundRect(ctx, 0, 0, W, H, 36);
    ctx.fill();

    // Borda ciano com brilho
    ctx.strokeStyle = "#00f0ff";
    ctx.lineWidth = 6;
    ctx.shadowColor = "#00f0ff";
    ctx.shadowBlur = 18;
    roundRect(ctx, 36, 36, W - 72, H - 72, 24);
    ctx.stroke();

    // Borda interna magenta
    ctx.shadowColor = "#ff007f";
    ctx.shadowBlur = 14;
    ctx.strokeStyle = "#ff007f";
    ctx.lineWidth = 3;
    roundRect(ctx, 54, 54, W - 108, H - 108, 18);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Cantoneiras HUD cibernéticas
    ctx.strokeStyle = "#00f0ff";
    ctx.lineWidth = 8;
    const hudSize = 50;
    // Top-Left
    ctx.beginPath();
    ctx.moveTo(36, 36 + hudSize);
    ctx.lineTo(36, 36);
    ctx.lineTo(36 + hudSize, 36);
    ctx.stroke();
    // Top-Right
    ctx.beginPath();
    ctx.moveTo(W - 36 - hudSize, 36);
    ctx.lineTo(W - 36, 36);
    ctx.lineTo(W - 36, 36 + hudSize);
    ctx.stroke();
    // Bottom-Left
    ctx.beginPath();
    ctx.moveTo(36, H - 36 - hudSize);
    ctx.lineTo(36, H - 36);
    ctx.lineTo(36 + hudSize, H - 36);
    ctx.stroke();
    // Bottom-Right
    ctx.beginPath();
    ctx.moveTo(W - 36 - hudSize, H - 36);
    ctx.lineTo(W - 36, H - 36);
    ctx.lineTo(W - 36, H - 36 - hudSize);
    ctx.stroke();
  } else if (frame === "vintage") {
    // Fundo pergaminho retrô
    ctx.fillStyle = "#f4ece0";
    roundRect(ctx, 0, 0, W, H, 36);
    ctx.fill();

    // Borda dupla com cantoneiras de pub
    ctx.strokeStyle = "#7a4e22";
    ctx.lineWidth = 6;
    roundRect(ctx, 36, 36, W - 72, H - 72, 20);
    ctx.stroke();

    ctx.lineWidth = 2.5;
    ctx.setLineDash([12, 8]);
    roundRect(ctx, 52, 52, W - 104, H - 104, 14);
    ctx.stroke();
    ctx.setLineDash([]);

    // Cantoneiras triangulares
    ctx.fillStyle = "#7a4e22";
    const drawCornerTriangle = (x: number, y: number, dx: number, dy: number) => {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + dx * 28, y);
      ctx.lineTo(x, y + dy * 28);
      ctx.closePath();
      ctx.fill();
    };
    drawCornerTriangle(62, 62, 1, 1);
    drawCornerTriangle(W - 62, 62, -1, 1);
    drawCornerTriangle(62, H - 62, 1, -1);
    drawCornerTriangle(W - 62, H - 62, -1, -1);
  } else if (frame === "madeira") {
    // Madeira rústica steakhouse
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#422915");
    grad.addColorStop(1, "#281708");
    ctx.fillStyle = grad;
    roundRect(ctx, 0, 0, W, H, 36);
    ctx.fill();

    ctx.strokeStyle = "#a27844";
    ctx.lineWidth = 4;
    ctx.globalAlpha = 0.6;
    roundRect(ctx, 36, 36, W - 72, H - 72, 24);
    ctx.stroke();
    ctx.globalAlpha = 1.0;
  } else if (frame === "tropical") {
    // Tropical sunset / esmeralda
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#0e3722");
    grad.addColorStop(1, "#061c11");
    ctx.fillStyle = grad;
    roundRect(ctx, 0, 0, W, H, 36);
    ctx.fill();

    ctx.strokeStyle = "#10b981";
    ctx.lineWidth = 4;
    ctx.globalAlpha = 0.5;
    roundRect(ctx, 36, 36, W - 72, H - 72, 24);
    ctx.stroke();
    ctx.globalAlpha = 1.0;
  } else if (frame === "dourado") {
    // Ouro elegance para alta gastronomia
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#1a1b20");
    grad.addColorStop(1, "#0d0e12");
    ctx.fillStyle = grad;
    roundRect(ctx, 0, 0, W, H, 36);
    ctx.fill();

    ctx.strokeStyle = "#d4af37";
    ctx.lineWidth = 5;
    roundRect(ctx, 36, 36, W - 72, H - 72, 24);
    ctx.stroke();

    ctx.strokeStyle = "#f3e5ab";
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.6;
    roundRect(ctx, 50, 50, W - 100, H - 100, 18);
    ctx.stroke();
    ctx.globalAlpha = 1.0;
  } else {
    // Minimalista / Nenhuma
    ctx.fillStyle = "#ffffff";
    roundRect(ctx, 0, 0, W, H, 36);
    ctx.fill();

    ctx.strokeStyle = "#e0e5dd";
    ctx.lineWidth = 4;
    roundRect(ctx, 30, 30, W - 60, H - 60, 24);
    ctx.stroke();
  }

  // DEFINIÇÃO DAS CORES DE TEXTO CONFORME A MOLDURA
  const isDarkFrame =
    frame === "neon" ||
    frame === "solido" ||
    frame === "madeira" ||
    frame === "tropical" ||
    frame === "dourado";
  const isNeon = frame === "neon";
  const isVintage = frame === "vintage";

  const textColorPrimary = isNeon
    ? "#00f0ff"
    : isDarkFrame
      ? "#ffffff"
      : isVintage
        ? "#5c3814"
        : fg;
  const textColorSecondary = isNeon
    ? "#ff007f"
    : isDarkFrame
      ? "rgba(255,255,255,0.85)"
      : isVintage
        ? "#7a4e22"
        : "#445544";

  // 3. GERAÇÃO DO QR CODE EM ALTA RESOLUÇÃO NATIVA (mesmo tema da prévia)
  const visual = getQrVisual(data.style);
  // O cartão de referência tem 280px na tela; todo o restante é proporcional.
  const pxScale = W / 280;
  // Métricas do painel usam a mesma normalização do DOM (k = largura / 300).
  const refK = W / 300;
  const L = buildTextLayout(ctx, data, frame, W / pxScale, H / pxScale);
  const bandCenter = (L.headerBottom + L.footerTop) / 2;
  const qrPixelSize = Math.max(72, Math.round(W * getQrRatio(data.displayFormat || "tstand")));
  const qrStyling = new QRCodeStyling({
    width: qrPixelSize,
    height: qrPixelSize,
    type: "canvas",
    data: data.value || "https://qr.mesa.cardapio",
    margin: 4,
    qrOptions: { errorCorrectionLevel: "H" },
    dotsOptions: {
      type: visual.dotsType,
      color: fg,
      gradient: visual.gradient,
    },
    cornersSquareOptions: {
      type: visual.cornerSquare,
      color: fg,
      gradient: visual.gradient,
    },
    cornersDotOptions: {
      type: visual.cornerDot,
      color: fg,
      gradient: visual.gradient,
    },
    backgroundOptions: {
      color: bg,
    },
  });

  const qrBlob = await qrStyling.getRawData("png");
  if (qrBlob) {
    const finalBlob: Blob =
      qrBlob instanceof Blob ? qrBlob : new Blob([qrBlob as any], { type: "image/png" });
    const qrImg = new Image();
    const qrUrl = URL.createObjectURL(finalBlob);
    await new Promise<void>((resolve) => {
      qrImg.onload = () => {
        resolve();
      };
      qrImg.onerror = () => resolve();
      qrImg.src = qrUrl;
    });

    // Posição do QR: centralizada na faixa entre cabeçalho e rodapé
    const qrX = Math.round((W - qrPixelSize) / 2);
    const qrY = Math.round(bandCenter * pxScale - qrPixelSize / 2);

    // Painel do QR com Quiet Zone e tema visual (aro, brilho e cantos)
    const pad = (visual.panelPadding + visual.quietBoost) * refK;
    const ringW = visual.panelRing ? 3 * refK : 0;
    const radius = Math.max(8, visual.panelRadius * refK);
    const panelX = qrX - pad;
    const panelY = qrY - pad;
    const panelSize = qrPixelSize + pad * 2;

    ctx.save();
    if (isNeon) {
      ctx.shadowColor = "#00f0ff";
      ctx.shadowBlur = 34;
    } else {
      ctx.shadowColor = "rgba(0, 0, 0, 0.12)";
      ctx.shadowBlur = 26;
      ctx.shadowOffsetY = 8 * pxScale;
    }

    if (visual.panelRingGradient) {
      ctx.fillStyle = canvasGradient(ctx, panelX, panelY, panelSize, visual.panelRingGradient);
      roundRect(ctx, panelX, panelY, panelSize, panelSize, radius + ringW);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.fillStyle = bg;
      roundRect(
        ctx,
        panelX + ringW,
        panelY + ringW,
        panelSize - ringW * 2,
        panelSize - ringW * 2,
        radius,
      );
      ctx.fill();
    } else {
      ctx.fillStyle = bg;
      roundRect(ctx, panelX, panelY, panelSize, panelSize, radius);
      ctx.fill();
    }
    ctx.restore();

    ctx.drawImage(qrImg, qrX, qrY, qrPixelSize, qrPixelSize);
    URL.revokeObjectURL(qrUrl);
  }

  // 4. TEXTOS — mesma distribuição do cartão exibido na tela
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = textColorPrimary;

  ctx.font = `800 ${L.nameFont * pxScale}px ${L.stack}`;
  ctx.textAlign = L.nameAlign;
  ctx.fillStyle = textColorPrimary;
  ctx.fillText(data.restaurantName || "QR Mesa", L.nameX * pxScale, L.nameY * pxScale);
  ctx.textAlign = "center";

  if (!L.isSquare && L.calloutY !== undefined) {
    ctx.font = `500 ${10 * pxScale}px ${L.stack}`;
    ctx.fillStyle = textColorSecondary;
    const calloutLines = fitLines(
      ctx,
      data.titleCallout || "Acesse nosso Cardápio Digital",
      L.maxW * pxScale,
      1,
    );
    drawLines(ctx, calloutLines, (L.refW / 2) * pxScale, L.calloutY * pxScale, 13 * pxScale);
  }

  // Badge da mesa / cardápio
  {
    const b = L.badge;
    ctx.font = `900 ${b.font * pxScale}px ${L.stack}`;
    ctx.fillStyle = isNeon
      ? "#00f0ff"
      : isDarkFrame
        ? "rgba(255,255,255,0.22)"
        : isVintage
          ? "#7a4e22"
          : fg;
    roundRect(ctx, b.x * pxScale, b.y * pxScale, b.w * pxScale, b.h * pxScale, (b.h / 2) * pxScale);
    ctx.fill();
    ctx.fillStyle = isNeon ? "#050711" : "#ffffff";
    ctx.fillText(b.text, (b.x + b.w / 2) * pxScale, (b.y + b.h / 2) * pxScale);
  }

  // Instrução de leitura
  ctx.font = `600 ${10 * pxScale}px ${L.stack}`;
  ctx.fillStyle = textColorSecondary;
  drawLines(ctx, L.instrLines, (L.refW / 2) * pxScale, L.instrY * pxScale, 13 * pxScale);

  // Wi-Fi ou link da casa (quebra em até 2 linhas, sem cortar no meio)
  if (L.linkY !== undefined) {
    ctx.font = `500 ${(L.isSquare ? 8 : 8.5) * pxScale}px ${L.stack}`;
    ctx.fillStyle = textColorSecondary;
    ctx.globalAlpha = 0.85;
    drawLines(ctx, L.linkLines, (L.refW / 2) * pxScale, L.linkY * pxScale, L.linkLineH * pxScale);
    ctx.globalAlpha = 1;
  }

  return canvas;
}

// CAPTURA DO NÓ DOM COM FALLBACK ROBUSTO
async function getCardDataUrl(
  node: HTMLElement | null,
  exportData?: QrCardExportData,
): Promise<string> {
  // Se o nó DOM estiver disponível, captura em 300 DPI reais do formato físico
  if (node) {
    try {
      const rect = node.getBoundingClientRect();
      const targetW = exportData
        ? (DISPLAY_FORMAT_DIMENSIONS[exportData.displayFormat] || DISPLAY_FORMAT_DIMENSIONS.tstand)
            .widthPx300
        : 0;
      const scale = targetW > 0 && rect.width > 0 ? targetW / rect.width : 3;
      const dataUrl = await domToPng(node, {
        scale,
        backgroundColor: "#ffffff",
        features: { copyScrollbar: false },
        filter: (el) => {
          if (el instanceof HTMLElement && el.classList.contains("print-hidden")) {
            return false;
          }
          return true;
        },
      });
      if (dataUrl && dataUrl.startsWith("data:image/")) {
        return dataUrl;
      }
    } catch (domErr) {
      console.warn("domToPng falhou, acionando renderizador nativo 300 DPI...", domErr);
    }
  }

  // Fallback garantido: Renderizador Canvas 2D nativo
  if (exportData) {
    const canvas = await renderCardTo300DpiCanvas(exportData);
    return canvas.toDataURL("image/png");
  }

  throw new Error("Não foi possível gerar a imagem de exportação.");
}

// EXPORTAÇÃO INDIVIDUAL EM PNG (300 DPI)
export async function exportCardPng(
  node: HTMLElement | null,
  filename: string,
  exportData?: QrCardExportData,
): Promise<void> {
  const dataUrl = await getCardDataUrl(node, exportData);
  triggerDownload(dataUrl, filename);
}

// EXPORTAÇÃO INDIVIDUAL EM PDF GRÁFICA (Dimensões Milimétricas Exatas)
export async function exportCardPdf(
  node: HTMLElement | null,
  filename: string,
  displayFormat: QrDisplayFormat = "tstand",
  exportData?: QrCardExportData,
): Promise<void> {
  const dims = DISPLAY_FORMAT_DIMENSIONS[displayFormat] || DISPLAY_FORMAT_DIMENSIONS.tstand;
  const dataUrl = await getCardDataUrl(node, exportData);

  const pdf = new jsPDF({
    unit: "mm",
    format: [dims.widthMm, dims.heightMm],
    orientation: dims.heightMm >= dims.widthMm ? "portrait" : "landscape",
  });

  pdf.addImage(dataUrl, "PNG", 0, 0, dims.widthMm, dims.heightMm, undefined, "FAST");
  const blob = pdf.output("blob");
  triggerDownloadBlob(blob, filename);
}
