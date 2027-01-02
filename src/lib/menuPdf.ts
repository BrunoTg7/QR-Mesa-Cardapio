import { jsPDF } from "jspdf";
import type { CatalogExtra, Product, QrFrame } from "../data";
import { frameAccent, frameTextColors, frameTone, readableOnLight } from "./qrFrames";

/**
 * Linha pura do cardápio para PDF - separa dados de apresentação.
 * @returns Array de categorias, cada uma com nome e produtos (nome, descrição, preço, extras).
 */
export function buildMenuLines(
  products: Product[],
  categories: string[],
  extras: CatalogExtra[],
): { category: string; lines: MenuLine[] }[] {
  // Filtra só produtos disponíveis e ordena por categoria + nome
  const available = products
    .filter((p) => p.available)
    .sort((a, b) => {
      const catA = categories.indexOf(a.category);
      const catB = categories.indexOf(b.category);
      if (catA !== catB) return catA - catB;
      return a.name.localeCompare(b.name, "pt-BR");
    });

  // Agrupa por categoria respeitando a ordem de `categories`
  const byCategory = new Map<string, Product[]>();
  for (const product of available) {
    const arr = byCategory.get(product.category) ?? [];
    arr.push(product);
    byCategory.set(product.category, arr);
  }

  // Constrói linhas no formato final
  return categories
    .filter((cat) => byCategory.has(cat))
    .map((category) => ({
      category,
      lines: byCategory.get(category)!.map((product) => {
        // Extras vinculados a este produto
        const productExtras = extras.filter((extra) => extra.productIds.includes(product.id));

        return {
          name: product.name,
          description: product.description,
          price: product.price,
          extras: productExtras.map((extra) => ({
            name: extra.label,
            price: extra.price,
          })),
        };
      }),
    }));
}

export type MenuLine = {
  name: string;
  description: string;
  price: number;
  extras: { name: string; price: number }[];
};

export type MenuPdfOptions = {
  /** dataURL PNG da capa (renderMenuCover). Sem ele, capa vetorial de fallback. */
  coverImage?: string;
  /** Moldura temática salva no QR - acentos e borda das páginas internas. */
  frame?: QrFrame;
  /** Cor da casa do estilo do QR. */
  fg?: string;
  /** Logo (dataURL) - usado SÓ na capa de fallback vetorial. */
  logoDataUrl?: string;
  /**
   * dataURL JPEG do fundo A4 da moldura, sem texto (renderFramePage) -
   * pintado full-bleed em TODA página interna; o conteúdo fica por cima,
   * em vetorial, recuado na zona segura do desenho. Sem ele (canvas
   * indisponível / frame "nenhuma"), as internas seguem com o desenho
   * vetorial atual (borda fina no acento).
   */
  framePage?: string;
  /** dataURL PNG do QR do cardápio (renderMenuQr) - azulejo na capa. */
  menuQr?: string;
};

/**
 * Gera o PDF do cardápio A4 (spec 2026-12-23 + follow-up 2026-12-24): capa
 * na moldura temática salva no QR (imagem pronta do canvas ou fallback
 * vetorial na cor de acento) com o QR do cardápio em azulejo branco;
 * internas com fundo full-bleed da moldura quando há `framePage` (texto nas
 * cores do cartão, recuado na zona segura) ou, sem ele, borda vetorial,
 * títulos e preços no acento da moldura; rodapé "Nome · Página X de Y" a
 * partir da página 2. Nunca lança: `coverImage`/`framePage`/`menuQr`
 * corrompidos caem nos fallbacks respectivos.
 */
export function generateMenuPdf(
  lines: { category: string; lines: MenuLine[] }[],
  restaurantName: string,
  accent: string,
  options: MenuPdfOptions = {},
): jsPDF {
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth(); // 210mm
  const pageHeight = pdf.internal.pageSize.getHeight(); // 297mm

  // --- Helper: hex para rgb ---
  const hexToRgb = (hex: string): [number, number, number] => {
    const clean = hex.replace("#", "");
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return [r, g, b];
  };

  // Cores do cartão da moldura (mesmo par `frameTextColors` do preview) e o
  // tom do fundo: moldura escura/neon pede texto claro; moldura clara,
  // tinta escura protegida contra o fundo claro.
  const colors = options.frame && options.fg ? frameTextColors(options.frame, options.fg) : null;
  const tone = options.frame ? frameTone(options.frame) : null;
  const onFrame = Boolean(options.framePage && colors);
  const brightBg = tone === "dark" || tone === "neon";

  // Com moldura de página inteira (framePage) o conteúdo recua para a zona
  // segura do desenho: margem 17 mm, base em 271 mm, rodapé em 278 mm.
  // Sem moldura, os valores originais do PDF (15 mm / rodapé na margem).
  const margin = onFrame ? 17 : 15;
  const contentWidth = pageWidth - margin * 2;
  const contentBottom = onFrame ? pageHeight - 26 : pageHeight - margin;
  const footerY = onFrame ? pageHeight - 19 : pageHeight - 5;

  // rgba() das molduras dark/neon vira rgb puro (jsPDF não tem alfa).
  const toRgb = (value: string): [number, number, number] => {
    if (value.startsWith("#")) return hexToRgb(value);
    const match = value.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
    if (match) return [Number(match[1]), Number(match[2]), Number(match[3])];
    return hexToRgb(accent);
  };

  // Com moldura, o acento das internas é o da moldura (legível no branco);
  // sem estilo, a cor de destaque de sempre.
  const accentRgb =
    options.frame && options.fg
      ? hexToRgb(frameAccent(options.frame, options.fg))
      : hexToRgb(accent);

  // Paleta por página: com fundo de moldura, cabeçalho/filete/preço na cor
  // do cartão (escurecida via readableOnLight em moldura clara), nome em
  // tinta neutra e descrição/extras/rodapé na cor secundária. Sem moldura,
  // o layout de sempre (acentos no accentRgb, cinzas fixos).
  const headingRgb: [number, number, number] =
    onFrame && colors
      ? toRgb(brightBg ? colors.primary : readableOnLight(colors.primary))
      : accentRgb;
  const nameRgb: [number, number, number] =
    onFrame && colors ? (brightBg ? toRgb(colors.primary) : [36, 42, 38]) : [34, 34, 34];
  const descRgb: [number, number, number] =
    onFrame && colors ? toRgb(colors.secondary) : [102, 102, 102];
  const extrasRgb: [number, number, number] =
    onFrame && colors ? toRgb(colors.secondary) : [136, 136, 136];
  const footerRgb: [number, number, number] =
    onFrame && colors
      ? toRgb(brightBg ? colors.secondary : readableOnLight(colors.secondary))
      : [120, 120, 120];

  // Toda página interna nasce com o fundo da moldura (framePage é opcional -
  // sem ele o jsPDF cai no desenho vetorial do passo final).
  const newContentPage = () => {
    pdf.addPage();
    if (options.framePage) {
      try {
        pdf.addImage(options.framePage, "JPEG", 0, 0, pageWidth, pageHeight, undefined, "FAST");
      } catch {
        // fundo é opcional - a página segue em branco
      }
    }
  };

  let y = margin;

  // --- Helper: desenha texto com wrap ---
  const drawText = (
    text: string,
    x: number,
    opts: {
      fontSize?: number;
      fontStyle?: "normal" | "bold" | "italic" | "bolditalic";
      color?: [number, number, number];
      maxWidth?: number;
      lineHeight?: number;
    } = {},
  ): number => {
    const {
      fontSize = 10,
      fontStyle = "normal",
      color = [30, 30, 30],
      maxWidth = contentWidth,
      lineHeight = 5,
    } = opts;

    pdf.setFontSize(fontSize);
    pdf.setFont("helvetica", fontStyle);
    pdf.setTextColor(...color);

    const split = pdf.splitTextToSize(text, maxWidth);
    for (const line of split) {
      if (y + lineHeight > contentBottom) {
        newContentPage();
        y = margin;
      }
      pdf.text(line, x, y);
      y += lineHeight;
    }
    return y;
  };

  // === CAPA (página 1 - sempre existe) ===
  let coverPlaced = false;
  if (options.coverImage) {
    try {
      // Mesmo padrão do qrExport: full-bleed nas dimensões da página.
      pdf.addImage(options.coverImage, "PNG", 0, 0, pageWidth, pageHeight, undefined, "FAST");
      coverPlaced = true;
    } catch {
      coverPlaced = false; // dataURL corrompido → capa vetorial
    }
  }
  if (!coverPlaced) {
    pdf.setFillColor(...accentRgb);
    pdf.rect(0, 0, pageWidth, pageHeight, "F");
    if (options.logoDataUrl) {
      try {
        pdf.addImage(options.logoDataUrl, "PNG", 95, 90, 20, 20);
      } catch {
        // logo é opcional na capa de fallback
      }
    }
    pdf.setTextColor(255, 255, 255);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(30);
    let coverY = 150;
    for (const line of pdf.splitTextToSize(restaurantName, 170)) {
      pdf.text(line, pageWidth / 2, coverY, { align: "center" });
      coverY += 12;
    }
    pdf.setFontSize(14);
    pdf.text("CARDÁPIO", pageWidth / 2, coverY + 4, { align: "center" });
  }

  // QR do cardápio na capa (follow-up 2026-12-24): azulejo branco com quiet
  // zone - escaneia sobre qualquer moldura - e legenda dentro do azulejo
  // (texto escuro em branco funciona em TODOS os tons). Azulejo em y=226 mm
  // para não colidir com o "CARDÁPIO" da capa de canvas no caso extremo de
  // nome em 4 linhas (~223 mm). Opcional: sem QR (gerador indisponível /
  // link ausente) a capa segue válida.
  if (options.menuQr) {
    try {
      const tileW = 40;
      const tileH = 48;
      const tileX = (pageWidth - tileW) / 2;
      const tileY = 226;
      pdf.setFillColor(255, 255, 255);
      pdf.roundedRect(tileX, tileY, tileW, tileH, 4, 4, "F");
      const qrSize = 30;
      pdf.addImage(
        options.menuQr,
        "PNG",
        tileX + (tileW - qrSize) / 2,
        tileY + 5,
        qrSize,
        qrSize,
        undefined,
        "FAST",
      );
      pdf.setTextColor(68, 85, 68);
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(8.5);
      pdf.text("CARDÁPIO DIGITAL", pageWidth / 2, tileY + 40, { align: "center" });
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(7);
      pdf.text("Escaneie para ver no celular", pageWidth / 2, tileY + 44, { align: "center" });
    } catch {
      // QR é opcional na capa
    }
  }

  newContentPage();
  y = margin;

  // === CORPO DO CARDÁPIO (internas) ===
  for (const { category, lines: categoryLines } of lines) {
    // Verifica se precisa de nova página (pelo menos 30mm livres)
    if (y > contentBottom - 15) {
      newContentPage();
      y = margin;
    }

    // Cabeçalho da categoria - no acento da moldura, com quebra de linha
    // (categoria longa não estoura a margem direita, como no PDF simples).
    pdf.setFontSize(14);
    pdf.setFont("helvetica", "bold");
    pdf.setTextColor(...headingRgb);
    for (const line of pdf.splitTextToSize(category.toUpperCase(), contentWidth)) {
      pdf.text(line, margin, y);
      y += 6.5;
    }
    y += 0.5;

    // Filete fino na cor de acento
    pdf.setDrawColor(...headingRgb);
    pdf.setLineWidth(0.3);
    pdf.line(margin, y, pageWidth - margin, y);
    y += 6;

    // Produtos
    for (const product of categoryLines) {
      // Verifica espaço (produto + descrição + extras = ~25mm mínimo)
      if (y > contentBottom - 10) {
        newContentPage();
        y = margin;
      }

      // Nome + preço na mesma linha (preço no acento da moldura)
      pdf.setFontSize(11.5);
      pdf.setFont("helvetica", "bold");
      pdf.setTextColor(...nameRgb);
      const priceText = `R$ ${product.price.toFixed(2).replace(".", ",")}`;
      const priceWidth = pdf.getTextWidth(priceText);
      pdf.text(product.name, margin, y);

      pdf.setTextColor(...headingRgb);
      pdf.text(priceText, pageWidth - margin - priceWidth, y);
      y += 6;

      // Descrição
      if (product.description) {
        drawText(product.description, margin, {
          fontSize: 9.5,
          fontStyle: "italic",
          color: descRgb,
          lineHeight: 4.4,
        });
      }

      // Extras (adicionais)
      for (const extra of product.extras) {
        drawText(`+ ${extra.name} - R$ ${extra.price.toFixed(2).replace(".", ",")}`, margin + 4, {
          fontSize: 9,
          color: extrasRgb,
          lineHeight: 4,
        });
      }

      y += 3.5; // espaçamento entre produtos
    }

    y += 4; // espaçamento extra entre categorias
  }

  // === PASSADA FINAL: borda da moldura + rodapé (páginas 2..N) ===
  const total = pdf.getNumberOfPages();
  for (let page = 2; page <= total; page++) {
    pdf.setPage(page);
    // Sem fundo de moldura (framePage), a borda vetorial é o desenho das
    // internas; com fundo, a própria moldura já é a borda - nada por cima.
    if (options.frame && options.fg && !onFrame) {
      pdf.setDrawColor(...accentRgb);
      pdf.setLineWidth(0.5);
      pdf.roundedRect(8, 8, pageWidth - 16, pageHeight - 16, 3, 3, "S");
    }
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.setTextColor(...footerRgb);
    pdf.text(`${restaurantName} · Página ${page} de ${total}`, pageWidth / 2, footerY, {
      align: "center",
    });
  }

  return pdf;
}

/**
 * Baixa o PDF gerado.
 */
export function downloadMenuPdf(pdf: jsPDF, filename: string = "cardapio.pdf"): void {
  const blob = pdf.output("blob");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
