import { domToPng } from "modern-screenshot";
import { jsPDF } from "jspdf";
import QRCodeStyling from "qr-code-styling";
import type { QrDisplayFormat, QrPrintSheet, QrStyle } from "../data";
import { qrFontStack } from "../data";
import { canvasGradient, DISPLAY_FORMAT_DIMENSIONS, getQrMm, getQrVisual } from "./qrTheme";
import { frameTextColors, paintFrameCanvas } from "./qrFrames";
import { buildThemedFrameSvg } from "./qrThemedSvg";
import { createZip, type ZipEntry } from "./zip";

// As dimensões físicas dos suportes moram em `lib/qrTheme.ts` (fonte única,
// junto da regra do QR). Reexportado aqui para não quebrar os imports.
export { DISPLAY_FORMAT_DIMENSIONS };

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
 * suporte escolhido - assim nunca se imprime "8 por folha" de um cartão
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
    .replace(/\?.*$/, "") // remove query string (ex.: ?chave=...)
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
 * cartão tem na tela - cabeçalho, rodapé, badge, instrução e link.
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
  const stack = qrFontStack(data.style.font);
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
  // A instrução pode ocupar 2 linhas - cortar a frase no meio ("...") fica
  // feio no cartão impresso. O rodapé se ajusta ao número de linhas.
  const instrLines = fitLines(ctx, instruction, maxW, 2);
  const linkLineH = isSquare ? 11 : 11.5;
  const linkBlockH = linkLines.length ? linkLines.length * linkLineH + 4 : 0;
  const instrH = instrLines.length * 13;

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

const QR_LOGO_OPTIONS = {
  hideBackgroundDots: true,
  imageSize: 0.26,
  margin: 4,
  crossOrigin: "anonymous" as const,
};

// Converte URL remota (ex.: Supabase Storage) em data URL para que a logo
// apareça dentro do QR Code tanto no Canvas (PNG/PDF) quanto no SVG exportado.
async function resolveLogoForExport(logoSrc?: string | null): Promise<string | undefined> {
  if (!logoSrc) return undefined;
  const trimmed = logoSrc.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith("data:")) return trimmed;
  try {
    const response = await fetch(trimmed, { mode: "cors" });
    if (!response.ok) return trimmed;
    const blob = await response.blob();
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : trimmed);
      reader.onerror = () => resolve(trimmed);
      reader.readAsDataURL(blob);
    });
  } catch {
    return trimmed;
  }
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

  // 1. FUNDO + MOLDURA (SVG exato das 20 molduras novas ou paintFrameCanvas / foto custom)
  const themedSvg = buildThemedFrameSvg(frame, W, H);
  if (themedSvg) {
    const svgImg = new Image();
    const svgDataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(themedSvg)}`;
    await new Promise<void>((resolve) => {
      svgImg.onload = () => resolve();
      svgImg.onerror = () => resolve();
      svgImg.src = svgDataUrl;
    });
    if (svgImg.naturalWidth > 0 && svgImg.naturalHeight > 0) {
      ctx.drawImage(svgImg, 0, 0, W, H);
    } else {
      paintFrameCanvas(ctx, frame, fg, W, H);
    }
  } else {
    paintFrameCanvas(ctx, frame, fg, W, H);
  }
  if (data.style.customFrameImage) {
    const bgDataUrl = await resolveLogoForExport(data.style.customFrameImage);
    if (bgDataUrl) {
      const bgImg = new Image();
      bgImg.crossOrigin = "anonymous";
      await new Promise<void>((resolve) => {
        bgImg.onload = () => resolve();
        bgImg.onerror = () => resolve();
        bgImg.src = bgDataUrl;
      });
      if (bgImg.naturalWidth > 0 && bgImg.naturalHeight > 0) {
        const scale = Math.max(W / bgImg.naturalWidth, H / bgImg.naturalHeight);
        const drawW = bgImg.naturalWidth * scale;
        const drawH = bgImg.naturalHeight * scale;
        ctx.drawImage(bgImg, (W - drawW) / 2, (H - drawH) / 2, drawW, drawH);
        ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
        ctx.fillRect(0, 0, W, H);
      }
    }
  }

  // DEFINIÇÃO DAS CORES DE TEXTO CONFORME A MOLDURA
  // (mesma fonte de verdade da prévia - lib/qrFrames.ts)
  const isNeon = frame === "neon";
  const colors = frameTextColors(frame, fg);
  const textColorPrimary = colors.primary;
  const textColorSecondary = colors.secondary;

  // 3. GERAÇÃO DO QR CODE EM ALTA RESOLUÇÃO NATIVA (mesmo tema da prévia)
  const visual = getQrVisual(data.style);
  // O cartão de referência tem 280px na tela; todo o restante é proporcional.
  const pxScale = W / 280;
  // Métricas do painel usam a mesma normalização do DOM (k = largura / 300).
  const refK = W / 300;
  const L = buildTextLayout(ctx, data, frame, W / pxScale, H / pxScale);
  const bandCenter = (L.headerBottom + L.footerTop) / 2;
  // Tamanho do QR: medida FÍSICA (mm) do suporte × ajuste do dono (80%–130%).
  // O mesmo cálculo roda na prévia (DOM) - o PDF sai do mesmo tamanho que a
  // tela, e o QR ocupa a faixa central sem sobra e sem estourar o cartão.
  const scaleFactor = (data.style.qrScale ?? 100) / 100;
  const bandPx = Math.max(80, (L.footerTop - L.headerBottom) * pxScale);
  let qrPixelSize = Math.max(
    72,
    Math.round((getQrMm(data.displayFormat || "tstand") / dims.widthMm) * W * scaleFactor),
  );
  // Segurança: se o texto ocupa mais espaço do que o previsto, o QR encolhe
  // para NUNCA invadir o cabeçalho/rodapé (nada de cortar frase).
  // O deslocamento vertical também consome espaço da faixa central.
  const offsetBandPx = Math.abs((data.style.qrOffsetY ?? 0) / 100) * bandPx;
  qrPixelSize = Math.min(qrPixelSize, Math.max(72, Math.round(bandPx - offsetBandPx)));
  const logoForQr = data.style.logo ? await resolveLogoForExport(data.logoSrc) : undefined;
  const qrStyling = new QRCodeStyling({
    width: qrPixelSize,
    height: qrPixelSize,
    type: "canvas",
    data: data.value || "https://qr.mesa.cardapio",
    margin: 4,
    qrOptions: { errorCorrectionLevel: "H" },
    image: logoForQr,
    imageOptions: QR_LOGO_OPTIONS,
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
      color: visual.transparentBg ? "transparent" : bg,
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

    // Posição do QR: centralizada na faixa entre cabeçalho e rodapé,
    // com o deslocamento vertical escolhido pelo dono (% da faixa).
    const offsetFactor = (data.style.qrOffsetY ?? 0) / 100;
    const bandHeight = Math.max(1, L.footerTop - L.headerBottom);
    const qrX = Math.round((W - qrPixelSize) / 2);
    const qrY = Math.round(
      bandCenter * pxScale - qrPixelSize / 2 + bandHeight * offsetFactor * pxScale,
    );

    // O QR fica SOZINHO na faixa central: SEM "área" branca/redonda ao redor.
    // O próprio QR Code já tem o quiet zone (4 módulos) que garante a leitura.
    ctx.drawImage(qrImg, qrX, qrY, qrPixelSize, qrPixelSize);
    URL.revokeObjectURL(qrUrl);
  }

  // 4. TEXTOS - mesma distribuição do cartão exibido na tela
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
    ctx.fillStyle = colors.badgeBg;
    roundRect(ctx, b.x * pxScale, b.y * pxScale, b.w * pxScale, b.h * pxScale, (b.h / 2) * pxScale);
    ctx.fill();
    ctx.fillStyle = colors.badgeText;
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
  // Para exportação física (PNG 300 DPI / PDF gráfica), SEMPRE usa o
  // renderizador nativo Canvas 2D - ele desenha nas dimensões milimétricas
  // exatas do formato (A6, A5, 10×10, 8×12) sem depender do DOM escalado
  // da prévia (que usa fator k para caber na tela).
  if (exportData) {
    const canvas = await renderCardTo300DpiCanvas(exportData);
    return canvas.toDataURL("image/png");
  }

  // Fallback só para uso sem exportData (ex.: impressão via @page)
  if (node) {
    try {
      const dataUrl = await domToPng(node, {
        scale: 3,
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
      console.warn("domToPng falhou:", domErr);
    }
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

  // Cria PDF com tamanho de página EXATO do formato escolhido
  const pdf = new jsPDF({
    unit: "mm",
    format: [dims.widthMm, dims.heightMm],
    orientation: dims.heightMm >= dims.widthMm ? "portrait" : "landscape",
  });

  // IMPORTANTE: addImage com as mesmas dimensões da página evita estiramento
  pdf.addImage(dataUrl, "PNG", 0, 0, dims.widthMm, dims.heightMm, undefined, "FAST");
  const blob = pdf.output("blob");
  triggerDownloadBlob(blob, filename);
}

// EXPORTAÇÃO EM LOTE: todos os cards em UM PDF (múltiplos por página)
// Usa o layout de impressão (computePrintLayout) para posicionar os cards
// nas folhas A4/A5 respeitando margens e gaps.
export async function exportAllCardsPdf(
  cards: Array<{
    exportData: QrCardExportData;
    filename: string; // ex: "mesa-01"
  }>,
  filename: string,
  sheet: QrPrintSheet = "a4",
): Promise<void> {
  if (!cards.length) return;

  // Todos os cards devem ter o mesmo displayFormat (o do Manager)
  const displayFormat = cards[0].exportData.displayFormat;
  const dims = DISPLAY_FORMAT_DIMENSIONS[displayFormat] || DISPLAY_FORMAT_DIMENSIONS.tstand;
  const layout = computePrintLayout(displayFormat, sheet);
  const sheetDims = PRINT_SHEETS[sheet] || PRINT_SHEETS.a4;

  const pdf = new jsPDF({
    unit: "mm",
    format: [sheetDims.widthMm, sheetDims.heightMm],
    orientation: sheetDims.heightMm >= sheetDims.widthMm ? "portrait" : "landscape",
  });

  const margin = PRINT_MARGIN_MM;
  const gap = PRINT_GAP_MM;

  for (let i = 0; i < cards.length; i++) {
    const { exportData, filename: cardName } = cards[i];
    const dataUrl = await getCardDataUrl(null, exportData);

    const pageIndex = Math.floor(i / layout.perSheet);
    const indexInPage = i % layout.perSheet;
    const col = indexInPage % layout.cols;
    const row = Math.floor(indexInPage / layout.cols);

    // Nova página se necessário
    if (pageIndex > 0 && indexInPage === 0) {
      pdf.addPage();
    }

    const x = margin + col * (dims.widthMm + gap);
    const y = margin + row * (dims.heightMm + gap);

    pdf.addImage(dataUrl, "PNG", x, y, dims.widthMm, dims.heightMm, undefined, "FAST");

    // Opcional: nome do arquivo como caption pequeno
    pdf.setFontSize(5);
    pdf.setTextColor(150);
    pdf.text(cardName, x, y + dims.heightMm + 2);
  }

  const blob = pdf.output("blob");
  triggerDownloadBlob(blob, filename);
}

// ---------------------------------------------------------------------------
// EXPORTAÇÕES VETORIAIS / TRANSPARENTES / PACOTE COMPLETO
// ---------------------------------------------------------------------------

function canvasToBlob(canvas: HTMLCanvasElement, type = "image/png"): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob !== "function") {
      reject(new Error("Este navegador não suporta exportar canvas."));
      return;
    }
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Falha ao gerar a imagem."));
    }, type);
  });
}

/** QR Code isolado em SVG vetorial (ideal para gráfica / design). */
export async function exportQrSvg(
  data: QrCardExportData,
  filename: string,
  transparent = false,
): Promise<void> {
  const visual = getQrVisual(data.style);
  const fg = data.style.fg || "#1e4433";
  const bg = data.style.bg || "#ffffff";
  const qr = new QRCodeStyling({
    width: 1200,
    height: 1200,
    type: "svg",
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
      color: transparent ? "transparent" : bg,
    },
    // Embute a logo como data URL para aparecer também no SVG offline/gráfica.
    image: data.style.logo ? await resolveLogoForExport(data.logoSrc) : undefined,
    imageOptions: QR_LOGO_OPTIONS,
  });

  const raw = await qr.getRawData("svg");
  const blob = raw instanceof Blob ? raw : new Blob([raw as any], { type: "image/svg+xml" });
  triggerDownloadBlob(blob, filename);
}

/** PNG do QR Code com fundo 100% transparente (para montar no layout). */
export async function exportQrPngTransparent(
  data: QrCardExportData,
  filename: string,
): Promise<void> {
  const visual = getQrVisual(data.style);
  const fg = data.style.fg || "#1e4433";
  const qr = new QRCodeStyling({
    width: 1600,
    height: 1600,
    type: "canvas",
    data: data.value || "https://qr.mesa.cardapio",
    margin: 8,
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
    backgroundOptions: { color: "transparent" },
    image: data.style.logo ? await resolveLogoForExport(data.logoSrc) : undefined,
    imageOptions: QR_LOGO_OPTIONS,
  });

  const raw = await qr.getRawData("png");
  const blob = raw instanceof Blob ? raw : new Blob([raw as any], { type: "image/png" });
  triggerDownloadBlob(blob, filename);
}

/**
 * PACOTE COMPLETO (ZIP) de todos os cartões:
 *   png/  → cartão completo em PNG 300 DPI (dimensões físicas do suporte)
 *   svg/  → QR Code vetorial de cada mesa
 *   LEIA-ME.txt → instruções de impressão
 */
export async function exportPackZip(
  cards: Array<{ exportData: QrCardExportData; filename: string }>,
  filename: string,
): Promise<void> {
  if (!cards.length) return;

  const entries: ZipEntry[] = [];

  for (const card of cards) {
    const canvas = await renderCardTo300DpiCanvas(card.exportData);
    const pngBlob = await canvasToBlob(canvas);
    entries.push({
      name: `png/${card.filename}.png`,
      data: new Uint8Array(await pngBlob.arrayBuffer()),
    });

    const visual = getQrVisual(card.exportData.style);
    const fg = card.exportData.style.fg || "#1e4433";
    const logoForSvg = card.exportData.style.logo
      ? await resolveLogoForExport(card.exportData.logoSrc)
      : undefined;
    const qr = new QRCodeStyling({
      width: 1200,
      height: 1200,
      type: "svg",
      data: card.exportData.value || "https://qr.mesa.cardapio",
      margin: 4,
      qrOptions: { errorCorrectionLevel: "H" },
      image: logoForSvg,
      imageOptions: QR_LOGO_OPTIONS,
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
      backgroundOptions: { color: card.exportData.style.bg || "#ffffff" },
    });
    const svgRaw = await qr.getRawData("svg");
    const svgBlob =
      svgRaw instanceof Blob ? svgRaw : new Blob([svgRaw as any], { type: "image/svg+xml" });
    entries.push({
      name: `svg/${card.filename}.svg`,
      data: new Uint8Array(await svgBlob.arrayBuffer()),
    });
  }

  const readme = [
    "PACK COMPLETO - QR MESA CARDÁPIO",
    "",
    `Gerado em: ${new Date().toLocaleString("pt-BR")}`,
    `Cartões: ${cards.length}`,
    "",
    "png/ - cartão completo em PNG 300 DPI, já no tamanho físico do suporte.",
    "svg/ - QR Code em SVG vetorial (escala sem perda, ideal para gráfica).",
    "",
    "Dica de impressão: configure o papel como 'tamanho real' (100%) no",
    "diálogo de impressão para respeitar as medidas físicas.",
  ].join("\n");
  entries.push({
    name: "LEIA-ME.txt",
    data: new TextEncoder().encode(readme),
  });

  const zip = createZip(entries);
  triggerDownloadBlob(zip, filename);
}
