// ReceiptActions (spec 2026-12-24) — os 3 formatos de saída do recibo num só
// lugar: impressão térmica, download do PDF A4 e Web Share. Consumido pela
// tela pós-pagamento do Fechamento, pela aba "Recibos" e pelo Financeiro
// (2ª via). O modal mostra a prévia térmica (<pre>) + os botões.
//
// A largura do papel (58/80) vem de quem chama (preference persistida via
// fetchPrintSettings) — o componente não busca nada, só renderiza e emite.
import { FileDown, Printer, Share2, X } from "lucide-react";
import { buildReceipt, printReceipt, receiptColumns, type ReceiptData } from "./lib/receipt";
import { buildReceiptA4, downloadReceiptPdf, shareReceiptPdf } from "./lib/receiptA4";
import { toast } from "./lib/toast";

const filenameFor = (receipt: ReceiptData): string =>
  `recibo-${String(receipt.number ?? 0).padStart(6, "0")}.pdf`;

/** Os 3 botões de saída (térmico · PDF · compartilhar). */
export function ReceiptButtons({
  receipt,
  paperWidth = 80,
}: {
  receipt: ReceiptData;
  paperWidth?: 58 | 80;
}) {
  const handlePrint = () => {
    const error = printReceipt(receipt, { paperWidth });
    if (error) toast(error, "error");
  };
  const handlePdf = () => {
    downloadReceiptPdf(buildReceiptA4(receipt), filenameFor(receipt));
  };
  const handleShare = () => {
    // Sem Web Share (desktop) o próprio shareReceiptPdf baixa o PDF — o
    // download já é o feedback, então não há toast aqui.
    void shareReceiptPdf(buildReceiptA4(receipt), filenameFor(receipt));
  };
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <button
        type="button"
        onClick={handlePrint}
        className="btn-secondary h-10 gap-2 px-4 text-[12px]"
      >
        <Printer size={15} /> Imprimir
      </button>
      <button
        type="button"
        onClick={handlePdf}
        className="btn-secondary h-10 gap-2 px-4 text-[12px]"
      >
        <FileDown size={15} /> PDF
      </button>
      <button
        type="button"
        onClick={handleShare}
        className="btn-secondary h-10 gap-2 px-4 text-[12px]"
      >
        <Share2 size={15} /> Compartilhar
      </button>
    </div>
  );
}

/** Modal com a prévia térmica do recibo + os 3 botões de saída. */
export function ReceiptModal({
  receipt,
  paperWidth = 80,
  onClose,
}: {
  receipt: ReceiptData;
  paperWidth?: 58 | 80;
  onClose: () => void;
}) {
  const lines = buildReceipt(receipt, receiptColumns(paperWidth));
  return (
    <div
      className="fixed inset-0 z-[60] flex justify-end bg-[#14251a]/45 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Recibo"
        className="flex h-full w-full max-w-[440px] flex-col overflow-hidden rounded-none bg-[#fbfcf9] shadow-2xl sm:rounded-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-center justify-between border-b border-[#e8ece5] px-5 py-4">
          <h2 className="text-[18px] font-extrabold tracking-[-0.04em] text-[#26382d]">
            Recibo{receipt.number ? ` nº ${String(receipt.number).padStart(6, "0")}` : ""}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-lg p-2 text-[#7b887e] hover:bg-[#f2f5ef]"
          >
            <X size={18} />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-5">
          <pre className="whitespace-pre-wrap rounded-xl border border-[#e8ece5] bg-white p-4 font-mono text-[11px] leading-[1.35] text-[#26382d]">
            {lines.join("\n")}
          </pre>
        </div>
        <footer className="border-t border-[#e8ece5] px-5 py-4">
          <ReceiptButtons receipt={receipt} paperWidth={paperWidth} />
        </footer>
      </div>
    </div>
  );
}
