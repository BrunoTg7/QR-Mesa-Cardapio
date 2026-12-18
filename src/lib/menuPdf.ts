import { jsPDF } from "jspdf";
import type { Product, CatalogExtra } from "../data";

/**
 * Linha pura do cardápio para PDF — separa dados de apresentação.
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

/**
 * Gera o PDF do cardápio com layout A4, fonte padrão do jsPDF (Helvetica).
 * @param lines Resultado de `buildMenuLines`
 * @param restaurantName Nome do restaurante para o cabeçalho
 * @param accent Cor de destaque (hex, ex: "#1e4433")
 * @param logoDataUrl Data URL do logo (opcional)
 * @param bannerDataUrl Data URL do banner (opcional)
 */
export function generateMenuPdf(
  lines: { category: string; lines: MenuLine[] }[],
  restaurantName: string,
  accent: string,
  logoDataUrl?: string,
  bannerDataUrl?: string,
): jsPDF {
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth(); // 210mm
  const pageHeight = pdf.internal.pageSize.getHeight(); // 297mm
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;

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
      if (y + lineHeight > pageHeight - margin) {
        pdf.addPage();
        y = margin;
      }
      pdf.text(line, x, y);
      y += lineHeight;
    }
    return y;
  };

  // --- Helper: hex para rgb ---
  const hexToRgb = (hex: string): [number, number, number] => {
    const clean = hex.replace("#", "");
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return [r, g, b];
  };

  const accentRgb = hexToRgb(accent);

  // === CAPA / CABEÇALHO ===
  // Banner (se tiver) - ocupa topo da página
  if (bannerDataUrl) {
    try {
      const bannerHeight = 50;
      pdf.addImage(bannerDataUrl, "JPEG", margin, y, contentWidth, bannerHeight);
      y += bannerHeight + 4;
    } catch {
      // ignora erro de imagem
    }
  }

  // Logo + Nome
  if (logoDataUrl) {
    try {
      const logoSize = 18;
      pdf.addImage(logoDataUrl, "PNG", margin, y, logoSize, logoSize);
      drawText(restaurantName, margin + logoSize + 3, {
        fontSize: 20,
        fontStyle: "bold",
        color: accentRgb,
        maxWidth: contentWidth - logoSize - 3,
      });
      y += logoSize + 6;
    } catch {
      drawText(restaurantName, margin, { fontSize: 20, fontStyle: "bold", color: accentRgb });
      y += 10;
    }
  } else {
    drawText(restaurantName, margin, { fontSize: 20, fontStyle: "bold", color: accentRgb });
    y += 10;
  }

  // Linha divisória decorativa
  pdf.setDrawColor(...accentRgb);
  pdf.setLineWidth(0.5);
  pdf.line(margin, y, pageWidth - margin, y);
  y += 6;

  // === CORPO DO CARDÁPIO ===
  for (const { category, lines: categoryLines } of lines) {
    // Verifica se precisa de nova página (pelo menos 20mm livres)
    if (y > pageHeight - 30) {
      pdf.addPage();
      y = margin;
    }

    // Cabeçalho da categoria
    drawText(category.toUpperCase(), margin, {
      fontSize: 13,
      fontStyle: "bold",
      color: accentRgb,
    });
    y += 2;

    // Linha fina
    pdf.setDrawColor(200, 210, 200);
    pdf.setLineWidth(0.3);
    pdf.line(margin, y, pageWidth - margin, y);
    y += 5;

    // Produtos
    for (const product of categoryLines) {
      // Verifica espaço (produto + descrição + extras = ~18mm mínimo)
      if (y > pageHeight - 25) {
        pdf.addPage();
        y = margin;
      }

      // Nome + Preço na mesma linha
      pdf.setFontSize(11);
      pdf.setFont("helvetica", "bold");
      pdf.setTextColor(30, 30, 30);
      const nameX = margin;
      const priceText = `R$ ${product.price.toFixed(2).replace(".", ",")}`;
      const priceWidth = pdf.getTextWidth(priceText);
      pdf.text(product.name, nameX, y);

      // Preço alinhado à direita
      pdf.setFont("helvetica", "normal");
      pdf.setTextColor(...accentRgb);
      pdf.text(priceText, pageWidth - margin - priceWidth, y);

      y += 5.5;

      // Descrição
      if (product.description) {
        drawText(product.description, margin, {
          fontSize: 9,
          fontStyle: "italic",
          color: [100, 110, 100],
          lineHeight: 4.2,
        });
      }

      // Extras (adicionais)
      if (product.extras.length > 0) {
        for (const extra of product.extras) {
          drawText(`+ ${extra.name} — R$ ${extra.price.toFixed(2).replace(".", ",")}`, margin + 4, {
            fontSize: 9,
            fontStyle: "normal",
            color: [120, 130, 120],
            lineHeight: 4,
          });
        }
      }

      y += 3; // espaçamento entre produtos
    }

    y += 4; // espaçamento extra entre categorias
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
