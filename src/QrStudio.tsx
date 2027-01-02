import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  FileImage,
  FileText,
  Globe,
  Info,
  Layers,
  Maximize2,
  Package,
  Palette,
  Printer,
  QrCode,
  Save,
  Sparkles,
  Utensils,
  X,
  Sliders,
  Loader2,
} from "lucide-react";
import { FrontCard, Placemat, PrintCard } from "./QrFrame";
import { FRAME_META } from "./lib/qrFrames";
import {
  exportCardPng,
  exportCardPdf,
  exportAllCardsPdf,
  exportQrSvg,
  exportQrPngTransparent,
  exportPackZip,
  DISPLAY_FORMAT_DIMENSIONS,
  computePrintLayout,
  waitForQrReady,
  PRINT_MARGIN_MM,
  PRINT_GAP_MM,
  setPrintPageRule,
} from "./lib/qrExport";
import type { QrStyle, QrDots, QrFrame, QrDisplayFormat, QrPrintSheet, Table } from "./data";
import { defaultQrStyle, normalizeQrStyle, DEFAULT_QR_FONT, QR_FONT_OPTIONS } from "./data";
import { DEMO_SLUG, menuUrl, tableQrSecretPath } from "./lib/routes";
import { getQrMm, QR_WIDTH_RATIO } from "./lib/qrTheme";

const DISPLAY_OPTIONS: {
  value: QrDisplayFormat;
  label: string;
  dim: string;
  desc: string;
  recommended?: boolean;
}[] = [
  {
    value: "tstand",
    label: "Display T-Stand / Acrílico",
    dim: "10 × 15 cm (A6)",
    desc: "O formato mais comum e equilibrado. Fica visível na mesa sem disputar espaço com os pratos.",
    recommended: true,
  },
  {
    value: "quadrado",
    label: "Adesivo / Mini Display",
    dim: "10 × 10 cm",
    desc: "Perfeito para bistrôs, mesas pequenas ou colado diretamente no canto da mesa ou jogo americano.",
  },
  {
    value: "compacto",
    label: "Mini Display L Compacto",
    dim: "8 × 12 cm",
    desc: "Ideal para balcões, praças de alimentação ou quiosques com espaço reduzido.",
  },
  {
    value: "a5",
    label: "Folha Completa / Cardápio",
    dim: "15 × 21 cm (A5)",
    desc: "Quando desejar incluir regras da casa, instruções completas, Wi-Fi e marcas parceiras.",
  },
];

// MODELOS EXPRESSIVOS DE QR CODE (Com forte diferenciação visual)
const DOTS_OPTIONS: { value: QrDots; label: string; desc: string; badge: string }[] = [
  {
    value: "square",
    label: "Quadrado Clássico",
    desc: "Módulos e cantos angulares tradicionais",
    badge: "Padrão",
  },
  {
    value: "dots",
    label: "Matrix de Pontos",
    desc: "Círculos perfeitos com cantos redondos",
    badge: "Moderno",
  },
  {
    value: "classy",
    label: "Fluido Orgânico",
    desc: "Curvas contínuas e cantos em gota",
    badge: "Artístico",
  },
  {
    value: "gradient",
    label: "Degradê Vibrante",
    desc: "Degradê luminoso tecnológico em 45º",
    badge: "Futurista",
  },
  {
    value: "minimal",
    label: "Clean Minimal",
    desc: "Módulos sutis com visual contemporâneo",
    badge: "Minimal",
  },
  {
    value: "dotted",
    label: "Dotted Minimal",
    desc: "Pontos pequenos e espaçados",
    badge: "Minimal",
  },
  {
    value: "rounded-blocks",
    label: "Rounded Blocks",
    desc: "Blocos arredondados grandes",
    badge: "Moderno",
  },
  {
    value: "pixel",
    label: "Pixel Art",
    desc: "Estilo pixelado retrô",
    badge: "Retrô",
  },
  {
    value: "fade",
    label: "Gradient Fade",
    desc: "Degradê do centro para as bordas",
    badge: "Futurista",
  },
  {
    value: "transparent",
    label: "Transparent Background",
    desc: "Fundo transparente (PNG)",
    badge: "Exportação",
  },
];

const FRAME_OPTIONS: { value: QrFrame; label: string; desc: string; sampleBg: string }[] = (
  Object.entries(FRAME_META) as [QrFrame, (typeof FRAME_META)[QrFrame]][]
).map(([value, meta]) => ({
  value,
  label: meta.label,
  desc: meta.desc,
  sampleBg: meta.sampleBg,
}));

type Props = {
  qrStyle?: QrStyle | null;
  onQrStyle?: (style: QrStyle) => void;
  qrPrefix?: string;
  logoUrl?: string;
  restaurantName?: string;
  tables?: Table[];
  activeTableId?: number;
  // Modo consulta (assinatura vencida/suspensa): visualiza, não exporta.
  planBlocked?: boolean;
};

export default function QrStudio({
  qrStyle,
  onQrStyle,
  qrPrefix = "/mesa/",
  logoUrl = "",
  restaurantName = "QR Mesa",
  tables = [],
  planBlocked = false,
}: Props) {
  const [style, setStyle] = useState<QrStyle>(normalizeQrStyle(qrStyle ?? defaultQrStyle));
  const [busy, setBusy] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [activeTab, setActiveTab] = useState<"mesas" | "generico">("mesas");
  const [showControls, setShowControls] = useState(true);
  const [calloutText, setCalloutText] = useState("Acesse nosso Cardápio Digital");
  const [wifiText, setWifiText] = useState("");
  const [cardFace, setCardFace] = useState<"back" | "front">("back");
  // Visualização ampliada (modal): o dono precisa conferir o cartão como ele
  // vai sair impresso - na tela pequena do grid dá para errar a leitura.
  const [zoom, setZoom] = useState<{ kind: "mesa"; table: Table } | { kind: "generico" } | null>(
    null,
  );

  useEffect(() => {
    if (!zoom) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setZoom(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoom]);

  const flash = (tone: "ok" | "error", text: string) => {
    setNotice({ tone, text });
    setTimeout(() => setNotice(null), 4000);
  };

  const handleChange = (patch: Partial<QrStyle>) => {
    const next = { ...style, ...patch };
    setStyle(next);
    onQrStyle?.(next);
  };

  const handleSave = async () => {
    setBusy(true);
    try {
      await onQrStyle?.(style);
      flash("ok", "Configurações visuais e formato do QR salvos com sucesso.");
    } catch {
      flash("error", "Não foi possível salvar as configurações.");
    } finally {
      setBusy(false);
    }
  };

  const handleReset = () => {
    const reset = defaultQrStyle;
    setStyle(reset);
    onQrStyle?.(reset);
    flash("ok", "Restaurado para o padrão recomendado de mercado (10 × 15 cm A6).");
  };

  const activeTables = tables.filter((t) => t.active);
  const currentFormat = style.displayFormat || "tstand";
  const formatInfo = DISPLAY_FORMAT_DIMENSIONS[currentFormat] || DISPLAY_FORMAT_DIMENSIONS.tstand;
  // Escala visual proporcional ao tamanho físico real (relativo ao A5 = 150 mm)
  // para que o usuário veja imediatamente a diferença entre 8×12, 10×10, A6 e A5.
  const previewMaxWidthPx = Math.round((formatInfo.widthMm / 150) * 290);
  // Tamanho do QR em mm (recomendado do suporte × ajuste do dono) - é o
  // número que o dono precisa ver para não criar um QR "gigante" que invade
  // o texto do cartão.
  const qrMmRecommended = getQrMm(currentFormat);
  const qrMmNow = Math.round(qrMmRecommended * ((style.qrScale ?? 100) / 100));

  const genericSlug = qrPrefix.match(/^\/([^/]+)\/mesa\//)?.[1] ?? "";
  const genericValue = genericSlug ? menuUrl(genericSlug) : menuUrl(DEMO_SLUG);

  // S11: URL do QR de cada mesa, com o segredo embutido (`?chave=`). É o que
  // impede um atacante remoto de abrir a mesa - só quem escaneou tem a chave.
  const qrSlug = qrPrefix.match(/^\/([^/]+)\/mesa\//)?.[1] ?? DEMO_SLUG;
  const tableValue = (table: Table) =>
    `${window.location.origin}${tableQrSecretPath(qrSlug, table.id, table.secret)}`;

  // Exportação individual da mesa com suporte a renderização nativa 300 DPI
  const handleExportTablePng = async (table: Table) => {
    if (planBlocked) {
      flash("error", "Assinatura bloqueada - assine para religar o cardápio e voltar a editar.");
      return;
    }
    const tableId = table.id;
    const containerId = `qr-card-table-${tableId}`;
    setExportingId(`${containerId}-png`);
    try {
      const container = document.getElementById(containerId);
      const cardEl = (container?.querySelector(".qr-placemat") as HTMLElement) || container;
      const exportData = {
        restaurantName,
        tableNumber: tableId,
        value: tableValue(table),
        style,
        logoSrc: logoUrl,
        titleCallout: calloutText,
        instruction: "Aponte a câmera do celular para pedir",
        wifiInfo: wifiText,
        url: tableValue(table),
        displayFormat: currentFormat,
      };
      await exportCardPng(cardEl, `qr-mesa-${String(tableId).padStart(2, "0")}.png`, exportData);
      flash(
        "ok",
        `PNG da Mesa ${String(tableId).padStart(2, "0")} baixado com sucesso em 300 DPI.`,
      );
    } catch (err) {
      console.error(err);
      flash("error", `Erro ao exportar PNG da Mesa ${tableId}.`);
    } finally {
      setExportingId(null);
    }
  };

  const handleExportTablePdf = async (table: Table) => {
    if (planBlocked) {
      flash("error", "Assinatura bloqueada - assine para religar o cardápio e voltar a editar.");
      return;
    }
    const tableId = table.id;
    const containerId = `qr-card-table-${tableId}`;
    setExportingId(`${containerId}-pdf`);
    try {
      const container = document.getElementById(containerId);
      const cardEl = (container?.querySelector(".qr-placemat") as HTMLElement) || container;
      const exportData = {
        restaurantName,
        tableNumber: tableId,
        value: tableValue(table),
        style,
        logoSrc: logoUrl,
        titleCallout: calloutText,
        instruction: "Aponte a câmera do celular para pedir",
        wifiInfo: wifiText,
        url: tableValue(table),
        displayFormat: currentFormat,
      };
      await exportCardPdf(
        cardEl,
        `qr-mesa-${String(tableId).padStart(2, "0")}.pdf`,
        currentFormat,
        exportData,
      );
      flash(
        "ok",
        `PDF da Mesa ${String(tableId).padStart(2, "0")} baixado nas dimensões (${formatInfo.widthMm} × ${formatInfo.heightMm} mm).`,
      );
    } catch (err) {
      console.error(err);
      flash("error", `Erro ao exportar PDF da Mesa ${tableId}.`);
    } finally {
      setExportingId(null);
    }
  };

  // Exportação individual do QR genérico com suporte a renderização nativa 300 DPI
  const handleExportGenericPng = async () => {
    if (planBlocked) {
      flash("error", "Assinatura bloqueada - assine para religar o cardápio e voltar a editar.");
      return;
    }
    setExportingId("qr-generic-png");
    try {
      const container = document.getElementById("qr-card-generic");
      const cardEl = (container?.querySelector(".qr-placemat") as HTMLElement) || container;
      const exportData = {
        restaurantName,
        value: genericValue,
        style,
        logoSrc: logoUrl,
        titleCallout: "Cardápio Digital Completo",
        instruction: "Aponte a câmera e veja nosso cardápio",
        wifiInfo: wifiText,
        url: genericValue,
        displayFormat: currentFormat,
      };
      await exportCardPng(cardEl, "qr-cardapio-entrada.png", exportData);
      flash("ok", "PNG do QR Genérico baixado com sucesso em 300 DPI.");
    } catch (err) {
      console.error(err);
      flash("error", "Erro ao exportar PNG do QR genérico.");
    } finally {
      setExportingId(null);
    }
  };

  const handleExportGenericPdf = async () => {
    if (planBlocked) {
      flash("error", "Assinatura bloqueada - assine para religar o cardápio e voltar a editar.");
      return;
    }
    setExportingId("qr-generic-pdf");
    try {
      const container = document.getElementById("qr-card-generic");
      const cardEl = (container?.querySelector(".qr-placemat") as HTMLElement) || container;
      const exportData = {
        restaurantName,
        value: genericValue,
        style,
        logoSrc: logoUrl,
        titleCallout: "Cardápio Digital Completo",
        instruction: "Aponte a câmera e veja nosso cardápio",
        wifiInfo: wifiText,
        url: genericValue,
        displayFormat: currentFormat,
      };
      await exportCardPdf(cardEl, "qr-cardapio-entrada.pdf", currentFormat, exportData);
      flash(
        "ok",
        `PDF do QR Genérico baixado nas dimensões (${formatInfo.widthMm} × ${formatInfo.heightMm} mm).`,
      );
    } catch (err) {
      console.error(err);
      flash("error", "Erro ao exportar PDF do QR genérico.");
    } finally {
      setExportingId(null);
    }
  };

  // EXPORTAÇÃO EM LOTE: todos os cards em UM PDF (múltiplos por página A4)
  const handleExportAllPdf = async () => {
    if (planBlocked) {
      flash("error", "Assinatura bloqueada - assine para religar o cardápio e voltar a editar.");
      return;
    }
    if (!activeTables.length) return;
    setExportingId("all-pdf");
    try {
      const cards = activeTables.map((table) => ({
        exportData: {
          restaurantName,
          tableNumber: table.id,
          value: tableValue(table),
          style,
          logoSrc: logoUrl,
          titleCallout: calloutText,
          instruction: "Aponte a câmera do celular para pedir",
          wifiInfo: wifiText,
          url: tableValue(table),
          displayFormat: currentFormat,
        },
        filename: `mesa-${String(table.id).padStart(2, "0")}`,
      }));
      await exportAllCardsPdf(cards, `qr-todas-mesas-${Date.now()}.pdf`, style.printSheet || "a4");
      flash(
        "ok",
        `PDF com ${cards.length} mesa(s) baixado (${printLayout.perSheet} por folha A4).`,
      );
    } catch (err) {
      console.error(err);
      flash("error", "Erro ao exportar PDF em lote.");
    } finally {
      setExportingId(null);
    }
  };

  // QR VETORIAL (SVG) de uma mesa - arquivo de vetor para a gráfica
  const handleExportTableSvg = async (table: Table) => {
    if (planBlocked) {
      flash("error", "Assinatura bloqueada - assine para religar o cardápio e voltar a editar.");
      return;
    }
    const tableId = table.id;
    setExportingId(`qr-card-table-${tableId}-svg`);
    try {
      await exportQrSvg(
        {
          restaurantName,
          tableNumber: tableId,
          value: tableValue(table),
          style,
          logoSrc: logoUrl,
          titleCallout: calloutText,
          instruction: "Aponte a câmera do celular para pedir",
          wifiInfo: wifiText,
          url: tableValue(table),
          displayFormat: currentFormat,
        },
        `qr-mesa-${String(tableId).padStart(2, "0")}.svg`,
      );
      flash("ok", `SVG vetorial da Mesa ${String(tableId).padStart(2, "0")} baixado.`);
    } catch (err) {
      console.error(err);
      flash("error", `Erro ao exportar SVG da Mesa ${tableId}.`);
    } finally {
      setExportingId(null);
    }
  };

  // PNG TRANSPARENTE do QR (sem cartão, sem fundo) - para montar no layout
  const handleExportTablePngTransparent = async (table: Table) => {
    if (planBlocked) {
      flash("error", "Assinatura bloqueada - assine para religar o cardápio e voltar a editar.");
      return;
    }
    const tableId = table.id;
    setExportingId(`qr-card-table-${tableId}-png-transp`);
    try {
      await exportQrPngTransparent(
        {
          restaurantName,
          tableNumber: tableId,
          value: tableValue(table),
          style,
          logoSrc: logoUrl,
          titleCallout: calloutText,
          instruction: "Aponte a câmera do celular para pedir",
          wifiInfo: wifiText,
          url: tableValue(table),
          displayFormat: currentFormat,
        },
        `qr-mesa-${String(tableId).padStart(2, "0")}-transparente.png`,
      );
      flash("ok", `PNG transparente da Mesa ${String(tableId).padStart(2, "0")} baixado.`);
    } catch (err) {
      console.error(err);
      flash("error", `Erro ao exportar PNG transparente da Mesa ${tableId}.`);
    } finally {
      setExportingId(null);
    }
  };

  // PACOTE COMPLETO (ZIP): PNG 300 DPI + SVG de todas as mesas
  const handleExportPackZip = async () => {
    if (planBlocked) {
      flash("error", "Assinatura bloqueada - assine para religar o cardápio e voltar a editar.");
      return;
    }
    if (!activeTables.length) return;
    setExportingId("all-zip");
    try {
      const cards = activeTables.map((table) => ({
        exportData: {
          restaurantName,
          tableNumber: table.id,
          value: tableValue(table),
          style,
          logoSrc: logoUrl,
          titleCallout: calloutText,
          instruction: "Aponte a câmera do celular para pedir",
          wifiInfo: wifiText,
          url: tableValue(table),
          displayFormat: currentFormat,
        },
        filename: `mesa-${String(table.id).padStart(2, "0")}`,
      }));
      await exportPackZip(cards, `qr-pack-mesas-${Date.now()}.zip`);
      flash("ok", `Pacote ZIP com ${cards.length} mesa(s) baixado (PNG 300 DPI + SVG).`);
    } catch (err) {
      console.error(err);
      flash("error", "Erro ao gerar o pacote ZIP.");
    } finally {
      setExportingId(null);
    }
  };

  // IMPRESSÃO NATIVA FIEL (Com Tema, Cores, Molduras, Espaçamento & Marcas de Corte)
  const handlePrint = () => {
    if (planBlocked) {
      flash("error", "Assinatura bloqueada - assine para religar o cardápio e voltar a editar.");
      return;
    }
    setPrintPageRule(style.printSheet || "a4");
    // Espera todos os QR da folha terminarem de desenhar (trocar de estilo
    // logo antes de imprimir recomeça o desenho do svg).
    void (async () => {
      await waitForQrReady(".qr-studio-print-sheet .qr-placemat-qr svg");
      document.body.classList.add("printing-qr-grid");
      window.addEventListener(
        "afterprint",
        () => {
          document.body.classList.remove("printing-qr-grid");
        },
        { once: true },
      );
      window.setTimeout(() => {
        window.print();
      }, 60);
    })();
  };

  // Encaixe real dos cartões na folha, calculado pelo tamanho físico do suporte
  const printSheetKey: QrPrintSheet = style.printSheet || "a4";
  const printLayout = computePrintLayout(currentFormat, printSheetKey);
  const printPages: Table[][] = [];
  for (let i = 0; i < activeTables.length; i += printLayout.perSheet) {
    printPages.push(activeTables.slice(i, i + printLayout.perSheet));
  }

  return (
    <div className="space-y-6 max-w-full overflow-x-hidden">
      {/* ================= HEADER PRINCIPAL ================= */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="eyebrow">CAIXA & MESAS / IDENTIDADE VISUAL</p>
          <h1 className="page-title mt-1.5">Estúdio de QR Code</h1>
          <p className="mt-1 text-[13px] text-[#8c968e]">
            Formatos padronizados de mesa, molduras temáticas e exportação individual em 300 DPI e
            PDF gráfico.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowControls(!showControls)}
            className="btn-secondary text-[12px] py-2 px-3"
            title="Alternar visibilidade do painel de personalização"
          >
            <Sliders size={14} />
            {showControls ? "Ocultar Ajustes" : "Personalizar Estilo"}
          </button>
          <button
            onClick={handlePrint}
            disabled={!activeTables.length || planBlocked}
            className="btn-primary text-[12px] py-2 px-3.5 disabled:opacity-50"
            title={activeTables.length ? undefined : "Nenhuma mesa ativa para imprimir."}
          >
            <Printer size={14} />
            Imprimir {printLayout.perSheet} {printLayout.perSheet === 1 ? "cartão" : "cartões"} /
            folha
          </button>
          <button
            onClick={handleExportAllPdf}
            disabled={!activeTables.length || !!exportingId || planBlocked}
            className="btn-secondary text-[12px] py-2 px-3.5 disabled:opacity-50"
            title={activeTables.length ? undefined : "Nenhuma mesa ativa para exportar."}
          >
            <FileText size={14} />
            {exportingId === "all-pdf" ? (
              <>
                <Loader2 size={12} className="animate-spin" /> Gerando...
              </>
            ) : (
              <>PDF Todas ({activeTables.length})</>
            )}
          </button>
          <button
            onClick={handleExportPackZip}
            disabled={!activeTables.length || !!exportingId || planBlocked}
            className="btn-secondary text-[12px] py-2 px-3.5 disabled:opacity-50"
            title={
              activeTables.length
                ? "Pacote completo: PNG 300 DPI + SVG vetorial de cada mesa"
                : "Nenhuma mesa ativa para exportar."
            }
          >
            <Package size={14} />
            {exportingId === "all-zip" ? (
              <>
                <Loader2 size={12} className="animate-spin" /> Gerando...
              </>
            ) : (
              <>Pacote ZIP ({activeTables.length})</>
            )}
          </button>
          <button
            onClick={handleSave}
            disabled={busy || planBlocked}
            className="btn-primary text-[12px] py-2 px-3.5"
          >
            {busy ? "Salvando..." : "Salvar"} <Save size={14} />
          </button>
          <button
            onClick={handleReset}
            className="btn-secondary text-[12px] py-2 px-3"
            title="Restaurar padrão"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className={`rounded-xl px-4 py-3 text-[13px] font-semibold flex items-center gap-2 ${
            notice.tone === "ok" ? "bg-[#edf7e9] text-[#3e774a]" : "bg-[#fff1ed] text-[#ba604d]"
          }`}
        >
          <Sparkles size={16} />
          {notice.text}
        </div>
      )}

      {planBlocked && (
        <div className="rounded-xl border border-[#f0d7ce] bg-[#fdf3ef] px-4 py-3 text-[12px] font-semibold text-[#a4513a] flex items-center gap-2">
          <Sparkles size={16} />
          Assinatura bloqueada - assine para religar o cardápio e voltar a editar. Você pode
          visualizar os modelos, mas não exportar ou salvar alterações.
        </div>
      )}

      {/* ================= PAINEL DE CONTROLES RESPONSIVO ================= */}
      {showControls && (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {/* BLOCO 1: FORMATOS DO SUPORTE DE MESA */}
          <div className="rounded-2xl border border-[#e8ece5] bg-white p-4 sm:p-5 flex flex-col justify-between shadow-xs">
            <div>
              <div className="flex items-center gap-2">
                <Layers size={16} className="text-[var(--accent)]" />
                <h2 className="text-[13.5px] font-bold text-[#1e4433]">1. Formato do Suporte</h2>
              </div>
              <p className="mt-1 text-[11px] text-[#8c968e]">
                Proporção física e corte ideal para o suporte da mesa:
              </p>

              <div className="mt-3 space-y-2">
                {DISPLAY_OPTIONS.map((opt) => {
                  const isSelected = currentFormat === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleChange({ displayFormat: opt.value })}
                      className={`w-full rounded-xl p-2.5 text-left border-2 transition-all flex flex-col gap-0.5 ${
                        isSelected
                          ? "border-[var(--accent)] bg-[#f4f7f2]"
                          : "border-[#e8ece5] hover:border-[#ccd4c8] bg-white"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 text-[12px] font-extrabold leading-tight text-[#1e4433]">
                          {opt.label}
                        </span>
                        <span
                          className={`shrink-0 whitespace-nowrap rounded-md px-2 py-0.5 text-[10.5px] font-bold ${
                            isSelected
                              ? "bg-[var(--accent)] text-white"
                              : "bg-[#eef2eb] text-[#4d5e4d]"
                          }`}
                        >
                          {opt.dim}
                        </span>
                      </div>
                      <p className="text-[10.5px] text-[#6b776a] leading-tight">{opt.desc}</p>
                      <span className="text-[9.5px] font-bold text-[#2d6a4f] mt-0.5">
                        QR Code: {QR_WIDTH_RATIO * 100}% do cartão
                        {opt.recommended ? " · ★ formato mais comum" : ""}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* BLOCO 2: MODELOS DE QR CODE E MOLDURAS TEMÁTICAS */}
          <div className="rounded-2xl border border-[#e8ece5] bg-white p-4 sm:p-5 flex flex-col justify-between shadow-xs">
            <div>
              <div className="flex items-center gap-2">
                <QrCode size={16} className="text-[var(--accent)]" />
                <h2 className="text-[13.5px] font-bold text-[#1e4433]">
                  2. Estilos do QR & Molduras
                </h2>
              </div>
              <p className="mt-1 text-[11px] text-[#8c968e]">
                Modelos de QR Code com fortes contrastes visuais e molduras temáticas:
              </p>

              <div className="mt-3 space-y-3.5">
                <div>
                  <label className="text-[10.5px] font-bold text-[#445544] uppercase tracking-wider block mb-1.5">
                    Modelo Visual do QR Code
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {DOTS_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => handleChange({ dots: opt.value })}
                        className={`rounded-lg border-2 p-2 text-left transition-all ${
                          style.dots === opt.value
                            ? "border-[var(--accent)] bg-[#f4f7f2]"
                            : "border-[#e8ece5] hover:border-[#ccd4c8] bg-white"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-[#1e4433]">{opt.label}</span>
                          <span className="text-[9px] font-extrabold uppercase px-1.5 py-0.5 bg-black/5 rounded text-[#556655]">
                            {opt.badge}
                          </span>
                        </div>
                        <p className="text-[9.5px] text-[#6b776a] mt-0.5 truncate">{opt.desc}</p>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-[10.5px] font-bold text-[#445544] uppercase tracking-wider block mb-1.5">
                    Moldura Temática ({FRAME_OPTIONS.length} estilos)
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 max-h-[145px] overflow-y-auto pr-1">
                    {FRAME_OPTIONS.map((opt) => {
                      const isSelected = style.frame === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => handleChange({ frame: opt.value })}
                          className={`rounded-lg border-2 p-1.5 text-left transition-all ${
                            isSelected
                              ? "border-[var(--accent)] bg-[#f4f7f2]"
                              : "border-[#e8ece5] hover:border-[#ccd4c8] bg-white"
                          }`}
                        >
                          <div
                            className="w-full h-2.5 rounded-xs mb-1 border border-black/10"
                            style={{ background: opt.sampleBg }}
                          />
                          <span className="block text-[10px] font-bold text-[#1e4433] truncate">
                            {opt.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* BLOCO 3: CORES (FG e BG), DADOS E GRADE DE IMPRESSÃO */}
          <div className="rounded-2xl border border-[#e8ece5] bg-white p-4 sm:p-5 flex flex-col justify-between shadow-xs md:col-span-2 xl:col-span-1">
            <div>
              <div className="flex items-center gap-2">
                <Palette size={16} className="text-[var(--accent)]" />
                <h2 className="text-[13.5px] font-bold text-[#1e4433]">3. Cores do QR & Textos</h2>
              </div>
              <p className="mt-1 text-[11px] text-[#8c968e]">
                Personalize a cor do código e a cor de fundo do QR Code:
              </p>

              <div className="mt-3 space-y-3">
                {/* SELETOR 1: COR DE FUNDO DO QR CODE (Com Presets Rápidos) */}
                <div className="bg-[#fbfdfa] p-3 rounded-xl border border-[#e5ece0]">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[10.5px] font-bold text-[#2a4030] uppercase tracking-wider">
                      Fundo do QR Code (bg)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        value={style.bg || "#ffffff"}
                        onChange={(e) => handleChange({ bg: e.target.value })}
                        className="h-6 w-7 cursor-pointer rounded border border-[#ccd4c8] disabled:opacity-50"
                        title="Escolha qualquer cor personalizada de fundo"
                      />
                      <span className="text-[10px] font-mono text-[#445544] font-semibold">
                        {style.bg || "#ffffff"}
                      </span>
                    </div>
                  </div>
                  {/* Presets rápidos de fundo */}
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {[
                      { name: "Branco", color: "#ffffff" },
                      { name: "Creme", color: "#fbf7f0" },
                      { name: "Gelo", color: "#f4f6f8" },
                      { name: "Escuro", color: "#121614" },
                    ].map((preset) => (
                      <button
                        key={preset.color}
                        type="button"
                        onClick={() => handleChange({ bg: preset.color })}
                        className={`text-[9.5px] font-semibold px-2 py-0.5 rounded-md border transition-all flex items-center gap-1 ${
                          (style.bg || "#ffffff").toLowerCase() === preset.color.toLowerCase()
                            ? "border-[var(--accent)] bg-[#edf4ea] text-[#1e4433] font-bold"
                            : "border-[#e0e6dc] bg-white text-[#556655] hover:bg-[#f8faf6]"
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-black/15 inline-block"
                          style={{ backgroundColor: preset.color }}
                        />
                        {preset.name}
                      </button>
                    ))}
                  </div>
                </div>

                {/* SELETOR 2: COR DO CÓDIGO DO QR (FG) */}
                <div className="bg-[#fbfdfa] p-3 rounded-xl border border-[#e5ece0]">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[10.5px] font-bold text-[#2a4030] uppercase tracking-wider">
                      Cor do QR (Código)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        value={style.fg}
                        onChange={(e) => handleChange({ fg: e.target.value })}
                        className="h-6 w-7 cursor-pointer rounded border border-[#ccd4c8] disabled:opacity-50"
                        title="Escolha qualquer cor para o código QR"
                      />
                      <span className="text-[10px] font-mono text-[#445544] font-semibold">
                        {style.fg}
                      </span>
                    </div>
                  </div>
                  {/* Presets rápidos de código */}
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {[
                      { name: "Verde", color: "#1e4433" },
                      { name: "Preto", color: "#0f172a" },
                      { name: "Azul", color: "#0f2942" },
                      { name: "Vinho", color: "#581825" },
                      { name: "Ouro", color: "#c8963e" },
                    ].map((preset) => (
                      <button
                        key={preset.color}
                        type="button"
                        onClick={() => handleChange({ fg: preset.color })}
                        className={`text-[9.5px] font-semibold px-2 py-0.5 rounded-md border transition-all flex items-center gap-1 ${
                          style.fg.toLowerCase() === preset.color.toLowerCase()
                            ? "border-[var(--accent)] bg-[#edf4ea] text-[#1e4433] font-bold"
                            : "border-[#e0e6dc] bg-white text-[#556655] hover:bg-[#f8faf6]"
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-black/15 inline-block"
                          style={{ backgroundColor: preset.color }}
                        />
                        {preset.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 pt-1">
                  <div>
                    <label className="text-[10.5px] font-semibold text-[#556655] block mb-1">
                      Folha de Impressão
                    </label>
                    <select
                      value={printSheetKey}
                      onChange={(e) => handleChange({ printSheet: e.target.value as QrPrintSheet })}
                      className="input-field text-[11px] py-1 w-full"
                    >
                      <option value="a4">A4 (210 × 297 mm)</option>
                      <option value="a5">A5 (148 × 210 mm)</option>
                    </select>
                  </div>
                  <div className="rounded-xl border border-[#e5ece0] bg-[#f8faf6] px-3 py-2">
                    <p className="text-[9.5px] font-extrabold uppercase tracking-wider text-[#445544]">
                      Encaixe automático
                    </p>
                    <p className="mt-0.5 text-[13px] font-extrabold text-[#1e4433]">
                      {printLayout.perSheet} {printLayout.perSheet === 1 ? "cartão" : "cartões"} por
                      folha
                    </p>
                    <p className="mt-0.5 text-[10px] leading-tight text-[#6b776a]">
                      {printLayout.cols} × {printLayout.rows} cartões de {printLayout.card.widthMm}{" "}
                      × {printLayout.card.heightMm} mm em {printLayout.sheet.label}. Calculado pelo
                      suporte para não desperdiçar papel.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="text-[10.5px] font-semibold text-[#556655] block">
                    Frase de Chamada
                  </label>
                  <input
                    type="text"
                    value={calloutText}
                    onChange={(e) => setCalloutText(e.target.value)}
                    placeholder="Ex: Acesse nosso Cardápio Digital"
                    className="input-field text-[11px] py-1 w-full mt-0.5"
                  />
                </div>

                <div>
                  <label className="text-[10.5px] font-semibold text-[#556655] block">
                    Wi-Fi da Casa (opcional no rodapé)
                  </label>
                  <input
                    type="text"
                    value={wifiText}
                    onChange={(e) => setWifiText(e.target.value)}
                    placeholder="Ex: Wi-Fi: Restaurante (senha: 1234)"
                    className="input-field text-[11px] py-1 w-full mt-0.5"
                  />
                  {wifiText.trim() !== "" && (
                    <p
                      role="note"
                      className="mt-1.5 rounded-lg border border-[#f2e0c4] bg-[#fff6e8] px-2.5 py-2 text-[10.5px] leading-4 text-[#7d531c]"
                    >
                      A senha sai impressa no QR Code, visível a qualquer pessoa que escaneie na
                      mesa. Use a rede de convidados (guest), sem acesso à rede da casa, e troque a
                      senha com frequência.
                    </p>
                  )}
                </div>

                <div className="pt-1 flex items-center justify-between border-t border-[#f0f3ed]">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={style.logo}
                      onChange={(e) => handleChange({ logo: e.target.checked })}
                      className="accent-[var(--accent)]"
                    />
                    <span className="text-[11px] font-medium text-[#334433]">
                      Exibir logo no centro do QR
                    </span>
                  </label>
                </div>

                <div className="pt-2.5 space-y-2 border-t border-[#f0f3ed]">
                  <label className="block text-[10.5px] font-bold text-[#334433]">
                    Foto de fundo da Moldura Temática (opcional)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      aria-label="Enviar foto para fundo da moldura"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        if (file.size > 2_500_000) {
                          flash("error", "Escolha uma imagem de até 2,5 MB.");
                          return;
                        }
                        const reader = new FileReader();
                        reader.onload = () => {
                          if (typeof reader.result === "string") {
                            handleChange({ customFrameImage: reader.result });
                          }
                        };
                        reader.readAsDataURL(file);
                      }}
                      className="block w-full text-[10.5px] text-[#5c6f60] file:mr-2 file:rounded-lg file:border-0 file:bg-[#eef4ec] file:px-2.5 file:py-1.5 file:text-[10.5px] file:font-bold file:text-[#1e4433]"
                    />
                    {style.customFrameImage && (
                      <button
                        type="button"
                        onClick={() => handleChange({ customFrameImage: "" })}
                        className="shrink-0 rounded-lg border border-[#f0d6c9] px-2 py-1 text-[10px] font-bold text-[#b0543c]"
                      >
                        Remover
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={style.frontPhrase ?? ""}
                    onChange={(e) => handleChange({ frontPhrase: e.target.value })}
                    placeholder="Frase da capa frontal (ex.: Sabores preparados na hora)"
                    aria-label="Frase da capa frontal"
                    className="input-field text-[11px] py-1.5"
                  />
                  <div className="flex gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setCardFace("back")}
                      className={`flex-1 rounded-lg px-2 py-1.5 text-[10.5px] font-bold transition ${
                        cardFace === "back"
                          ? "bg-[#1e4433] text-white"
                          : "bg-[#f1f4ef] text-[#55715a]"
                      }`}
                    >
                      Verso (QR Code)
                    </button>
                    <button
                      type="button"
                      onClick={() => setCardFace("front")}
                      className={`flex-1 rounded-lg px-2 py-1.5 text-[10.5px] font-bold transition ${
                        cardFace === "front"
                          ? "bg-[#1e4433] text-white"
                          : "bg-[#f1f4ef] text-[#55715a]"
                      }`}
                    >
                      Frente (Capa)
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* BLOCO 4: AJUSTES FINOS (compacto - QR, posição e fonte) */}
          <div className="rounded-2xl border border-[#e8ece5] bg-white p-4 shadow-xs">
            <div className="flex items-center gap-2">
              <Sliders size={15} className="text-[var(--accent)]" />
              <h2 className="text-[13px] font-bold text-[#1e4433]">Ajustes Finos</h2>
            </div>
            <p className="mt-0.5 text-[10.5px] leading-4 text-[#8c968e]">
              O QR ocupa sempre <strong className="text-[#445544]">{QR_WIDTH_RATIO * 100}%</strong>{" "}
              da largura do cartão ( <strong className="text-[#445544]">{qrMmNow} mm</strong> em{" "}
              {formatInfo.widthMm} × {formatInfo.heightMm} mm). Use os ajustes só se precisar.
            </p>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between gap-1">
                  <label htmlFor="qr-scale" className="text-[10px] font-semibold text-[#556655]">
                    Tamanho do QR
                  </label>
                  <span className="text-[10px] font-mono font-bold text-[#1e4433]">
                    {qrMmNow} mm
                  </span>
                </div>
                <input
                  id="qr-scale"
                  type="range"
                  min={85}
                  max={120}
                  step={5}
                  value={style.qrScale ?? 100}
                  onChange={(e) => handleChange({ qrScale: Number(e.target.value) })}
                  className="w-full accent-[var(--accent)]"
                  title="Recomendado: 100%"
                />
                <p className="text-[9px] text-[#8c968e] leading-tight">
                  Recomendado 100% ({qrMmRecommended} mm). Acima de 115% o QR invade o texto.
                </p>{" "}
              </div>

              <div>
                <div className="flex items-center justify-between gap-1">
                  <label htmlFor="qr-offset" className="text-[10px] font-semibold text-[#556655]">
                    Deslocar QR
                  </label>
                  <span className="text-[10px] font-mono font-bold text-[#1e4433]">
                    {(style.qrOffsetY ?? 0) > 0 ? "+" : ""}
                    {style.qrOffsetY ?? 0}%
                  </span>
                </div>
                <input
                  id="qr-offset"
                  type="range"
                  min={-20}
                  max={20}
                  step={5}
                  value={style.qrOffsetY ?? 0}
                  onChange={(e) => handleChange({ qrOffsetY: Number(e.target.value) })}
                  className="w-full accent-[var(--accent)]"
                  title="Recomendado: 0%"
                />
                <p className="text-[9px] text-[#8c968e] leading-tight">
                  Recomendado 0%. Só use se o nome da casa for muito longo.
                </p>
              </div>
            </div>

            <div className="mt-3">
              <label htmlFor="qr-font" className="text-[10px] font-semibold text-[#556655] block">
                Fonte do cartão
              </label>
              <select
                id="qr-font"
                value={style.font || DEFAULT_QR_FONT}
                onChange={(e) => handleChange({ font: e.target.value })}
                className="input-field text-[11px] py-1 w-full mt-0.5"
              >
                {QR_FONT_OPTIONS.map((font) => (
                  <option key={font.value} value={font.value}>
                    {font.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => handleChange({ qrScale: 100, qrOffsetY: 0 })}
              className="mt-2.5 w-full btn-secondary text-[10.5px] py-1.5"
            >
              Voltar ao recomendado
            </button>
          </div>
        </div>
      )}

      {/* ================= CARD FULL: PRÉVIA E EXPORTAÇÃO ================= */}
      <div className="rounded-2xl border border-[#e8ece5] bg-white p-4 sm:p-6 shadow-xs w-full overflow-hidden">
        {/* TOPO DO CARD FULL: Abas e Informações de Tamanho */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#edf1ea] pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[16px] font-extrabold text-[#1e4433]">
                Prévia e Exportação em Alta Resolução
              </h2>
              <span className="px-2.5 py-0.5 text-[10.5px] font-extrabold bg-[#eaf4e6] text-[#2d6a4f] rounded-full">
                {formatInfo.label}
              </span>
            </div>
            <p className="mt-0.5 text-[11.5px] text-[#8c968e]">
              Visualização fiel. O número da mesa aparece nítido e os botões exportam diretamente
              cada arquivo.
            </p>
          </div>

          {/* ABAS: MESAS DO SALÃO vs QR GENÉRICO */}
          <div className="flex items-center rounded-xl bg-[#f2f5ef] p-1 border border-[#e2e7dd] self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setActiveTab("mesas")}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[11.5px] font-bold transition-all ${
                activeTab === "mesas"
                  ? "bg-white text-[#1e4433] shadow-xs"
                  : "text-[#6b776a] hover:text-[#1e4433]"
              }`}
            >
              <Utensils size={13} />
              Mesas ({activeTables.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("generico")}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[11.5px] font-bold transition-all ${
                activeTab === "generico"
                  ? "bg-white text-[#1e4433] shadow-xs"
                  : "text-[#6b776a] hover:text-[#1e4433]"
              }`}
            >
              <Globe size={13} />
              QR de Entrada
            </button>
          </div>
        </div>

        {/* ALERTA DE REGRAS DE IMPRESSÃO */}
        <div className="mt-3.5 p-3 rounded-xl bg-[#f8faf6] border border-[#e5ece0] flex items-start gap-2.5 text-[11px] text-[#485949] leading-relaxed">
          <Info size={15} className="text-[#3a7d44] shrink-0 mt-0.5" />
          <div>
            <strong>Garantia de Leitura Óptica:</strong> O bloco do QR Code possui tamanho generoso
            e Quiet Zone limpa (≥ 0,5 cm). Recomendamos <strong>papel ou laminação fosca</strong>{" "}
            para eliminar reflexos de luz de spots do salão na câmera do cliente.
          </div>
        </div>

        {/* ================= ABA 1: MESAS DO SALÃO (RESPONSIVA E SEM SOBREPOSIÇÃO) ================= */}
        {activeTab === "mesas" && (
          <div className="mt-6 w-full">
            {activeTables.length === 0 ? (
              <div className="p-10 text-center text-[#8c968e]">
                Nenhuma mesa ativa cadastrada. Ative mesas no painel Caixa/Mesas para gerar os
                cartões.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-6 w-full justify-items-center">
                {activeTables.map((table) => {
                  const tableCardId = `qr-card-table-${table.id}`;
                  const isExportingPng = exportingId === `${tableCardId}-png`;
                  const isExportingPdf = exportingId === `${tableCardId}-pdf`;

                  return (
                    <div
                      key={table.id}
                      className="w-full max-w-[310px] flex flex-col items-center bg-[#fafbf9] p-3.5 rounded-2xl border border-[#e5eae1] shadow-xs hover:border-[#ccd4c8] transition-all min-w-0"
                    >
                      {cardFace === "front" ? (
                        <div className="mx-auto w-full" style={{ maxWidth: `${previewMaxWidthPx}px` }}>
                          <FrontCard
                            restaurantName={restaurantName}
                            style={style}
                            logoSrc={logoUrl}
                            tableNumber={table.id}
                          />
                        </div>
                      ) : (
                        <div className="mx-auto w-full" style={{ maxWidth: `${previewMaxWidthPx}px` }}>
                          <Placemat
                            cardId={tableCardId}
                            style={style}
                            value={tableValue(table)}
                            logoSrc={logoUrl}
                            restaurantName={restaurantName}
                            tableNumber={table.id}
                            titleCallout={calloutText}
                            wifiInfo={wifiText}
                            url={tableValue(table)}
                          >
                            {/* BARRA DE AÇÕES INTEGRADA AO CARD DA MESA */}
                            <div className="w-full mt-2.5 bg-white p-1.5 rounded-xl border border-[#e5e8e2] shadow-xs flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleExportTablePng(table)}
                            disabled={!!exportingId || planBlocked}
                            className="flex-1 btn-secondary text-[10.5px] py-1.5 px-2 justify-center gap-1 font-bold text-[#284331]"
                            title={
                              planBlocked
                                ? "Assinatura bloqueada - assine para religar o cardápio e voltar a editar."
                                : "Baixar imagem em 300 DPI"
                            }
                          >
                            {isExportingPng ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : (
                              <FileImage size={12} />
                            )}
                            PNG (300 DPI)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExportTablePdf(table)}
                            disabled={!!exportingId || planBlocked}
                            className="flex-1 btn-secondary text-[10.5px] py-1.5 px-2 justify-center gap-1 font-bold text-[#284331]"
                            title={
                              planBlocked
                                ? "Assinatura bloqueada - assine para religar o cardápio e voltar a editar."
                                : `Baixar PDF nas dimensões (${formatInfo.widthMm} × ${formatInfo.heightMm} mm)`
                            }
                          >
                            {isExportingPdf ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : (
                              <FileText size={12} />
                            )}
                            PDF Gráfica
                          </button>
                        </div>

                        {/* EXPORTAÇÕES VETORIAIS / TRANSPARENTES */}
                        <div className="w-full mt-1.5 bg-white p-1.5 rounded-xl border border-[#e5e8e2] shadow-xs flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleExportTableSvg(table)}
                            disabled={!!exportingId || planBlocked}
                            className="flex-1 btn-secondary text-[10.5px] py-1.5 px-2 justify-center gap-1 font-bold text-[#284331]"
                            title={
                              planBlocked
                                ? "Assinatura bloqueada - assine para religar o cardápio e voltar a editar."
                                : "QR Code em SVG vetorial (escala sem perda, ideal para gráfica)"
                            }
                          >
                            {exportingId === `${tableCardId}-svg` ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : (
                              <FileText size={12} />
                            )}
                            SVG vetorial
                          </button>
                          <button
                            type="button"
                            onClick={() => handleExportTablePngTransparent(table)}
                            disabled={!!exportingId || planBlocked}
                            className="flex-1 btn-secondary text-[10.5px] py-1.5 px-2 justify-center gap-1 font-bold text-[#284331]"
                            title={
                              planBlocked
                                ? "Assinatura bloqueada - assine para religar o cardápio e voltar a editar."
                                : "PNG do QR Code com fundo transparente"
                            }
                          >
                            {exportingId === `${tableCardId}-png-transp` ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : (
                              <Layers size={12} />
                            )}
                            PNG transparente
                          </button>
                          <button
                            type="button"
                            onClick={() => setZoom({ kind: "mesa", table })}
                            className="flex-1 btn-secondary text-[10.5px] py-1.5 px-2 justify-center gap-1 font-bold text-[#284331]"
                            title="Ver o cartão em tamanho grande"
                          >
                            <Maximize2 size={12} />
                            Ver grande
                          </button>
                        </div>
                          </Placemat>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ================= ABA 2: QR GENÉRICO ================= */}
        {activeTab === "generico" && (
          <div className="mt-6 flex flex-col items-center w-full">
            <div className="max-w-md w-full text-center mb-5">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--accent)] bg-[#edf4ea] px-3 py-1 rounded-full">
                Entrada · Vitrine · Totem · Balcão
              </span>
              <p className="mt-2 text-[12px] text-[#6b776a]">
                Abre o cardápio principal da casa. Ideal para adesivos na porta de entrada, totem de
                recepção ou balcão de retirada.
              </p>
            </div>

            <div className="bg-[#fafbf9] p-4 sm:p-5 rounded-2xl border border-[#e5eae1] flex flex-col items-center shadow-xs w-full max-w-[320px] min-w-0">
              <Placemat
                cardId="qr-card-generic"
                style={style}
                value={genericValue}
                logoSrc={logoUrl}
                restaurantName={restaurantName}
                titleCallout="Cardápio Digital Completo"
                instruction="Aponte a câmera e veja nosso cardápio"
                wifiInfo={wifiText}
                url={genericValue}
              >
                <div className="w-full mt-3 bg-white p-2 rounded-xl border border-[#e5e8e2] shadow-xs flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportGenericPng}
                    disabled={!!exportingId || planBlocked}
                    className="flex-1 btn-secondary text-[11px] py-2 justify-center gap-1.5 font-bold"
                  >
                    {exportingId === "qr-generic-png" ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <FileImage size={13} />
                    )}
                    Baixar PNG (300 DPI)
                  </button>
                  <button
                    type="button"
                    onClick={handleExportGenericPdf}
                    disabled={!!exportingId || planBlocked}
                    className="flex-1 btn-secondary text-[11px] py-2 justify-center gap-1.5 font-bold"
                  >
                    {exportingId === "qr-generic-pdf" ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <FileText size={13} />
                    )}
                    Baixar PDF ({formatInfo.widthMm} × ${formatInfo.heightMm} mm)
                  </button>
                </div>
              </Placemat>
              <button
                type="button"
                onClick={() => setZoom({ kind: "generico" })}
                className="btn-secondary text-[11px] py-2 px-3 mt-3 flex items-center gap-1.5"
                title="Ver o cartão em tamanho grande"
              >
                <Maximize2 size={13} />
                Ver em tamanho grande
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ================= MODAL DE VISUALIZAÇÃO AMPLIADA ================= */}
      {zoom &&
        createPortal(
          <div
            className="fixed inset-0 z-[120] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
            onClick={() => setZoom(null)}
            role="dialog"
            aria-modal="true"
            aria-label="Prévia ampliada do cartão"
          >
            <div
              className="relative max-h-[94vh] w-full max-w-[560px] overflow-auto rounded-2xl bg-white p-5 shadow-2xl"
              onClick={(event) => event.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setZoom(null)}
                aria-label="Fechar"
                className="absolute top-3 right-3 rounded-lg border border-[#e5eae1] bg-white p-1.5 text-[#556655] hover:bg-[#f4f7f2]"
              >
                <X size={16} />
              </button>

              <p className="mb-3 text-center text-[11px] font-bold uppercase tracking-wider text-[#8c968e]">
                {formatInfo.label} · {formatInfo.widthMm} × {formatInfo.heightMm} mm
              </p>

              <Placemat
                style={style}
                value={zoom.kind === "mesa" ? tableValue(zoom.table) : genericValue}
                logoSrc={logoUrl}
                restaurantName={restaurantName}
                tableNumber={zoom.kind === "mesa" ? zoom.table.id : undefined}
                titleCallout={zoom.kind === "mesa" ? calloutText : "Cardápio Digital Completo"}
                instruction={
                  zoom.kind === "mesa"
                    ? "Aponte a câmera do celular para pedir"
                    : "Aponte a câmera e veja nosso cardápio"
                }
                wifiInfo={wifiText}
                url={zoom.kind === "mesa" ? tableValue(zoom.table) : genericValue}
                width={460}
                maxWidth={460}
              />

              <p className="mt-3 text-center text-[10.5px] leading-4 text-[#8c968e]">
                O QR do link impresso vai sem a chave secreta ({`?chave=…`}) - o segredo fica apenas
                no QR codificado.
              </p>
            </div>
          </div>,
          document.body,
        )}

      {/* ================= FOLHA DE IMPRESSÃO NATIVA FIEL (tamanho físico real) ================= */}
      {createPortal(
        <div className="qr-studio-print-sheet hidden">
          {printPages.map((page, pageIndex) => (
            <div
              key={`qr-print-page-${pageIndex}`}
              className="qr-print-page"
              style={{
                display: "grid",
                gridTemplateColumns: `repeat(${printLayout.cols}, ${printLayout.card.widthMm}mm)`,
                gridTemplateRows: `repeat(${printLayout.rows}, ${printLayout.card.heightMm}mm)`,
                gap: `${PRINT_GAP_MM}mm`,
                padding: `${PRINT_MARGIN_MM}mm`,
                width: `${printLayout.sheet.widthMm}mm`,
                height: `${printLayout.sheet.heightMm}mm`,
                boxSizing: "border-box",
                justifyContent: "center",
                alignContent: "center",
                breakInside: "avoid",
                pageBreakInside: "avoid",
                pageBreakAfter: pageIndex === printPages.length - 1 ? "auto" : "always",
                breakAfter: pageIndex === printPages.length - 1 ? "auto" : "page",
              }}
            >
              {page.map((table) => (
                <div key={table.id} className="qr-print-cell">
                  <PrintCard
                    style={style}
                    value={tableValue(table)}
                    logoSrc={logoUrl}
                    restaurantName={restaurantName}
                    tableNumber={table.id}
                    titleCallout={calloutText}
                    wifiInfo={wifiText}
                    url={tableValue(table)}
                  />
                </div>
              ))}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
