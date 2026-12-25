// Recibo A4 para empresa (spec 2026-12-24, follow-up do recibo funcional):
// o MESMO ReceiptData do térmico vira um PDF com timbrado do emitente, nº do
// recibo, itens, resumo financeiro, formas de pagamento, assinatura e aviso
// "sem valor fiscal". jsPDF vetorial (mesmo motor do menuPdf.ts) — não
// depende de canvas, então funciona em qualquer navegador.
//
// Regra de ouro: nunca lança. PDF mal formado vira um jsPDF vazio; share
// cancelado vira false; sem Web Share o usuário recebe o download.
import { jsPDF } from "jspdf";
import { money } from "../data";
import { methodLabel } from "./closing";
import { formatCep, formatDocumento, isIssuerConfigured, normalizeIssuer } from "./issuer";
import type { ReceiptData } from "./receipt";

const when = (value: string | number | Date): string => {
  const date = value instanceof Date ? value : new Date(value);
  const valid = Number.isFinite(date.getTime()) ? date : new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(valid.getDate())}/${pad(valid.getMonth() + 1)}/${valid.getFullYear()} ${pad(
    valid.getHours(),
  )}:${pad(valid.getMinutes())}`;
};

/**
 * PDF A4 do recibo. Sempre devolve um jsPDF utilizável — falhas internas
 * (texto estourando página, emitente malformado) não derrubam a exportação.
 */
export function buildReceiptA4(data: ReceiptData): jsPDF {
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  try {
    const pageWidth = pdf.internal.pageSize.getWidth(); // 210
    const pageHeight = pdf.internal.pageSize.getHeight(); // 297
    const margin = 18;
    const contentWidth = pageWidth - margin * 2;
    const issuer = normalizeIssuer(data.issuer);
    const configured = isIssuerConfigured(issuer);
    let y = margin;

    // --- Timbrado do emitente (ou nome da loja + aviso quando não configurado)
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(13);
    pdf.setTextColor(20, 20, 20);
    const head = configured
      ? issuer.razaoSocial.trim() || data.restaurantName.trim() || "RECIBO"
      : data.restaurantName.trim() || "RECIBO";
    pdf.text(head.toUpperCase(), margin, y, { maxWidth: contentWidth });
    y += 5.5;

    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    pdf.setTextColor(90, 90, 90);
    if (configured) {
      pdf.text(
        `${issuer.docType.toUpperCase()}: ${formatDocumento(issuer.docType, issuer.documento)}`,
        margin,
        y,
      );
      y += 4.2;
      if (issuer.ie.trim()) {
        pdf.text(`IE: ${issuer.ie.trim()}`, margin, y);
        y += 4.2;
      }
      const street = [issuer.rua, issuer.numero].filter(Boolean).join(", ");
      const cityUf = [issuer.cidade, issuer.uf].filter(Boolean).join("/");
      const place = [issuer.bairro, cityUf].filter(Boolean).join(" - ");
      const addr = [street, place, issuer.cep.trim() ? `CEP ${formatCep(issuer.cep)}` : ""]
        .filter(Boolean)
        .join(" · ");
      if (addr) {
        pdf.text(addr, margin, y, { maxWidth: contentWidth });
        y += 4.2;
      }
      if (issuer.telefone.trim()) {
        pdf.text(`Tel: ${issuer.telefone.trim()}`, margin, y);
        y += 4.2;
      }
    } else {
      pdf.text("Configure os dados do emitente (recibo) nas Configurações do painel.", margin, y, {
        maxWidth: contentWidth,
      });
      y += 4.2;
    }

    // --- Filete + nº do recibo (a fonte "nº" é WinAnsi — o "№" viraria quadrado)
    y += 2;
    pdf.setDrawColor(200, 200, 200);
    pdf.setLineWidth(0.3);
    pdf.line(margin, y, pageWidth - margin, y);
    y += 8;
    if (data.number != null && data.number > 0) {
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(14);
      pdf.setTextColor(20, 20, 20);
      pdf.text(`RECIBO nº ${String(data.number).padStart(6, "0")}`, pageWidth - margin, y, {
        align: "right",
      });
      y += 8;
    }

    // --- Recebi de
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);
    pdf.setTextColor(30, 30, 30);
    const who = data.person?.trim() || "Consumidor final";
    const place2 = data.table
      ? ` — Mesa ${data.table}`
      : data.billId
        ? ` — Conta ${data.billId.slice(0, 8)}`
        : "";
    pdf.text(`Recebi de: ${who}${place2}`, margin, y, { maxWidth: contentWidth });
    y += 7;

    // --- Itens
    if (data.items.length) {
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(8.5);
      pdf.setTextColor(110, 110, 110);
      pdf.text("QTD", margin, y);
      pdf.text("DESCRIÇÃO", margin + 13, y);
      pdf.text("VALOR UNIT.", pageWidth - margin - 52, y);
      pdf.text("TOTAL", pageWidth - margin, y, { align: "right" });
      y += 1.8;
      pdf.setDrawColor(220, 220, 220);
      pdf.line(margin, y, pageWidth - margin, y);
      y += 4.5;

      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(9.5);
      pdf.setTextColor(30, 30, 30);
      for (const item of data.items) {
        const nameLines = pdf.splitTextToSize(item.name, contentWidth - 46) as string[];
        pdf.text(String(item.quantity), margin, y);
        pdf.text(nameLines, margin + 13, y);
        pdf.text(money(item.unitPrice), pageWidth - margin - 52, y);
        pdf.text(money(item.unitPrice * item.quantity), pageWidth - margin, y, {
          align: "right",
        });
        y += Math.max(5, nameLines.length * 4.2 + 1);
      }
      y += 1.5;
      pdf.setDrawColor(220, 220, 220);
      pdf.line(margin, y, pageWidth - margin, y);
      y += 5.5;
    }

    // --- Resumo financeiro
    const row = (label: string, value: string, bold = false): void => {
      pdf.setFont("helvetica", bold ? "bold" : "normal");
      pdf.setFontSize(bold ? 11 : 9.5);
      pdf.setTextColor(bold ? 20 : 70, bold ? 20 : 70, bold ? 20 : 70);
      pdf.text(label, margin, y);
      pdf.text(value, pageWidth - margin, y, { align: "right" });
      y += bold ? 6.2 : 4.8;
    };
    row("Subtotal", money(data.subtotal));
    if (data.serviceFee > 0) row("Taxa de serviço", money(data.serviceFee));
    if (data.discount > 0) row("Desconto", `- ${money(data.discount)}`);
    if (data.tip > 0) row("Gorjeta", money(data.tip));
    row("TOTAL", money(data.total), true);
    if (data.paid > 0) row("Total pago", money(data.paid));
    if ((data.remaining ?? 0) > 0) row("Saldo pendente", money(data.remaining ?? 0));
    if (data.change && data.change > 0) row("Troco", money(data.change));

    // --- Formas de pagamento
    if (data.payments.length) {
      y += 2;
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(8.5);
      pdf.setTextColor(110, 110, 110);
      pdf.text("FORMAS DE PAGAMENTO", margin, y);
      y += 4.6;
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(9.5);
      pdf.setTextColor(70, 70, 70);
      for (const payment of data.payments) {
        pdf.text(methodLabel(payment.method), margin, y);
        pdf.text(money(payment.amount), pageWidth - margin, y, { align: "right" });
        y += 4.8;
      }
    }

    // --- Quitação + data/local + assinatura
    y += 6;
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9.5);
    pdf.setTextColor(30, 30, 30);
    pdf.text("Por ser verdade, firmo o presente.", margin, y, { maxWidth: contentWidth });
    y += 9;
    const cityUf = [issuer.cidade, issuer.uf].filter(Boolean).join(" / ");
    pdf.text(`${cityUf ? `${cityUf}, ` : ""}${when(data.closedAt)}`, margin, y, {
      maxWidth: contentWidth,
    });
    y += 14;
    const sigW = 60;
    const sigX = (pageWidth - sigW) / 2;
    pdf.setDrawColor(120, 120, 120);
    pdf.setLineWidth(0.2);
    pdf.line(sigX, y, sigX + sigW, y);
    y += 4;
    pdf.setFontSize(8);
    pdf.setTextColor(120, 120, 120);
    const signer = configured
      ? issuer.razaoSocial.trim() || data.restaurantName.trim()
      : data.restaurantName.trim();
    pdf.text(signer || "Assinatura", pageWidth / 2, y, { align: "center" });

    // --- Rodapé fiscal
    pdf.setFontSize(8);
    pdf.setTextColor(150, 150, 150);
    pdf.text("Documento sem valor fiscal.", pageWidth / 2, pageHeight - 12, { align: "center" });
  } catch {
    // PDF é best-effort: qualquer falha de layout devolve o jsPDF parcial.
  }
  return pdf;
}

/** Baixa o PDF (mesmo molde do downloadMenuPdf). Nunca lança. */
export function downloadReceiptPdf(pdf: jsPDF, filename: string): void {
  try {
    const blob = pdf.output("blob");
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  } catch {
    // download é best-effort
  }
}

/**
 * Compartilha o PDF via Web Share API (celular). Devolve true quando o sheet
 * foi exibido; false quando caiu no download (sem suporte, outro erro) ou o
 * usuário cancelou (AbortError — nesse caso NÃO baixa de volta).
 */
export async function shareReceiptPdf(pdf: jsPDF, filename: string): Promise<boolean> {
  try {
    const blob = pdf.output("blob");
    const file = new File([blob], filename, { type: "application/pdf" });
    const nav = navigator as Navigator & { canShare?: (data: { files: File[] }) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      await nav.share({ files: [file], title: filename });
      return true;
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return false;
  }
  downloadReceiptPdf(pdf, filename);
  return false;
}
