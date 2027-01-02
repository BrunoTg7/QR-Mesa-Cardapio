import { money } from "../data";
import { methodLabel } from "./closing";
import { issuerHeaderLines, normalizeIssuer, type Issuer } from "./issuer";

// Recibo de fechamento de conta. Mesmo molde do `printTicket` (largura de
// rolo + janela de impressão), mas com a composição financeira completa:
// itens, taxa, desconto, gorjeta, total e as formas recebidas.
//
// Follow-up 2026-12-24 (recibo funcional): o MESMO tipo é o snapshot jsonb
// guardado na tabela `receipts` (migração 41) - `issuer`, `number` e
// `remaining` são opcionais para recibo antigo/snapshot sem coluna. O nº
// NÃO vai no payload: a coluna `number` da tabela é a fonte (a leitura junta
// payload + coluna).

export type ReceiptItem = { name: string; quantity: number; unitPrice: number };
export type ReceiptPayment = { method: string; amount: number };

export type ReceiptData = {
  restaurantName: string;
  /** Emitente no momento da emissão (snapshot imutável). */
  issuer?: Issuer | null;
  /** Número sequencial do recibo (coluna `receipts.number`). */
  number?: number | null;
  table: number | null;
  person?: string | null;
  billId?: string;
  closedAt: string | number | Date;
  items: ReceiptItem[];
  subtotal: number;
  serviceFee: number;
  discount: number;
  tip: number;
  total: number;
  paid: number;
  /** Saldo restante APÓS este recebimento (parcelas parciais). */
  remaining?: number | null;
  payments: ReceiptPayment[];
  change?: number;
  notes?: string | null;
};

const pad2 = (value: number) => String(value).padStart(2, "0");

const fit = (value: string, width: number) =>
  value.length > width ? `${value.slice(0, Math.max(width - 1, 0))}…` : value;

const flush = (value: string, width: number) =>
  value + " ".repeat(Math.max(0, width - value.length));

const center = (value: string, width: number) => {
  const text = fit(value, width);
  return flush(" ".repeat(Math.max(0, Math.floor((width - text.length) / 2))) + text, width);
};

const leftRight = (leftText: string, rightText: string, width: number) => {
  const tail = fit(rightText, width);
  const head = fit(leftText, Math.max(0, width - tail.length - 1));
  const gap = Math.max(1, width - head.length - tail.length);
  return flush(head + " ".repeat(gap) + tail, width);
};

const when = (value: string | number | Date) => {
  const date = value instanceof Date ? value : new Date(value);
  const valid = Number.isFinite(date.getTime()) ? date : new Date();
  return `${pad2(valid.getDate())}/${pad2(valid.getMonth() + 1)}/${valid.getFullYear()} ${pad2(
    valid.getHours(),
  )}:${pad2(valid.getMinutes())}`;
};

export const receiptColumns = (paperWidth: 58 | 80) => (paperWidth === 58 ? 32 : 48);

export function buildReceipt(data: ReceiptData, columns = 48): string[] {
  const width = columns;
  const rule = "-".repeat(width);
  // Cabeçalho do emitente (razão social, doc, endereço) ou, sem config,
  // nome da loja + aviso - normalizeIssuer segura snapshot incompleto.
  const header = issuerHeaderLines(normalizeIssuer(data.issuer), data.restaurantName || "", width);
  const lines: string[] = header.length
    ? header.map((line) => center(line, width))
    : [center("RECIBO", width)];
  if (data.number != null && data.number > 0) {
    lines.push(center(`RECIBO nº ${String(data.number).padStart(6, "0")}`, width));
  }
  lines.push(center("COMPROVANTE DE PAGAMENTO", width));
  lines.push(leftRight(when(data.closedAt), data.table ? `Mesa ${data.table}` : "", width));
  if (data.person) lines.push(fit(`Cliente: ${data.person}`, width));
  if (data.billId) lines.push(fit(`Conta: ${data.billId.slice(0, 8)}`, width));
  lines.push(rule);

  if (data.items.length) {
    lines.push(leftRight("QTD  ITEM", "VALOR", width));
    for (const item of data.items) {
      const total = item.unitPrice * item.quantity;
      const label = `${item.quantity}x ${item.name}`;
      lines.push(leftRight(fit(label, Math.max(0, width - 10)), money(total), width));
    }
    lines.push(rule);
  }

  lines.push(leftRight("Subtotal", money(data.subtotal), width));
  if (data.serviceFee > 0) lines.push(leftRight("Taxa de serviço", money(data.serviceFee), width));
  if (data.discount > 0) lines.push(leftRight("Desconto", `- ${money(data.discount)}`, width));
  if (data.tip > 0) lines.push(leftRight("Gorjeta", money(data.tip), width));
  lines.push(leftRight("TOTAL", money(data.total), width));

  if (data.payments.length) {
    lines.push(rule);
    lines.push(leftRight("PAGAMENTOS", "", width));
    for (const payment of data.payments) {
      lines.push(leftRight(methodLabel(payment.method), money(payment.amount), width));
    }
    if (data.paid > 0) lines.push(leftRight("Total pago", money(data.paid), width));
    if (data.change && data.change > 0) lines.push(leftRight("Troco", money(data.change), width));
  }

  // Parcela parcial: quanto ainda falta daquela conta após este recibo.
  if ((data.remaining ?? 0) > 0) {
    lines.push(leftRight("Saldo pendente", money(data.remaining ?? 0), width));
  }

  if (data.notes) {
    lines.push(rule);
    for (const chunk of data.notes.split(/\r?\n/)) lines.push(fit(chunk, width));
  }

  lines.push(rule);
  lines.push(center("Documento sem valor fiscal", width));
  lines.push(center("Obrigado! Volte sempre.", width));
  return lines;
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Abre uma janela só do recibo e chama o diálogo de impressão. Devolve a
// mensagem de erro (ou null) - mesma convenção do printTicket.
export function printReceipt(data: ReceiptData, options: { paperWidth: 58 | 80 }): string | null {
  const win = window.open("", "_blank", "width=420,height=680");
  if (!win) {
    return "O navegador bloqueou a janela do recibo. Libere pop-ups para imprimir.";
  }
  const lines = buildReceipt(data, receiptColumns(options.paperWidth));
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8" /><title>Recibo</title>
<style>
@page { size: ${options.paperWidth}mm auto; margin: 2mm; }
* { box-sizing: border-box; }
body { margin: 0; padding: 2mm; background: #fff; color: #000; }
pre { margin: 0; font-family: "Courier New", monospace; font-size: 11px; line-height: 1.35; white-space: pre-wrap; }
</style></head><body><pre>${escapeHtml(lines.join("\n"))}</pre></body></html>`;
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  const close = () => {
    try {
      win.close();
    } catch {
      // janela já fechada
    }
  };
  win.onafterprint = close;
  win.setTimeout(() => {
    win.print();
    win.setTimeout(close, 60_000);
  }, 60);
  return null;
}
