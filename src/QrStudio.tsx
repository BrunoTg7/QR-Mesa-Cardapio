import { useState } from "react";
import { createPortal } from "react-dom";
import {
  FileImage,
  FileText,
  Globe,
  Info,
  Layers,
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
import { Placemat, PrintCard } from "./QrFrame";
import {
  exportCardPng,
  exportCardPdf,
  DISPLAY_FORMAT_DIMENSIONS,
  computePrintLayout,
  waitForQrReady,
  PRINT_MARGIN_MM,
  PRINT_GAP_MM,
  setPrintPageRule,
} from "./lib/qrExport";
import type { QrStyle, QrDots, QrFrame, QrDisplayFormat, QrPrintSheet, Table } from "./data";
import { defaultQrStyle, normalizeQrStyle } from "./data";
import { DEMO_SLUG, menuUrl, tableQrSecretPath } from "./lib/routes";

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
];

const FRAME_OPTIONS: { value: QrFrame; label: string; desc: string; sampleBg: string }[] = [
  {
    value: "nenhuma",
    label: "Minimalista",
    desc: "Borda limpa e contemporânea",
    sampleBg: "#f8f8f5",
  },
  {
    value: "solido",
    label: "Sólido",
    desc: "Cor da casa em destaque com relevo",
    sampleBg: "#1e4433",
  },
  {
    value: "floral",
    label: "Bistrô Floral",
    desc: "Arabescos botânicos ricos & linho francês",
    sampleBg: "#fbf7f0",
  },
  {
    value: "madeira",
    label: "Rústico Madeira",
    desc: "Textura nobre de carvalho & steakhouse",
    sampleBg: "#422915",
  },
  {
    value: "tropical",
    label: "Tropical Sunset",
    desc: "Folhagens em tons esmeralda vivos",
    sampleBg: "#0e3722",
  },
  {
    value: "neon",
    label: "Cyber Neon",
    desc: "Glow ciano & magenta com HUD sci-fi",
    sampleBg: "#050711",
  },
  {
    value: "dourado",
    label: "Ouro Elegance",
    desc: "Filetes dourados para alta gastronomia",
    sampleBg: "#1a1b20",
  },
  {
    value: "vintage",
    label: "Vintage Retrô",
    desc: "Selo de cervejaria & cantoneiras clássicas",
    sampleBg: "#f4ece0",
  },
];

type Props = {
  qrStyle?: QrStyle | null;
  onQrStyle?: (style: QrStyle) => void;
  qrPrefix?: string;
  logoUrl?: string;
  restaurantName?: string;
  tables?: Table[];
  activeTableId?: number;
};

export default function QrStudio({
  qrStyle,
  onQrStyle,
  qrPrefix = "/mesa/",
  logoUrl = "",
  restaurantName = "QR Mesa",
  tables = [],
}: Props) {
  const [style, setStyle] = useState<QrStyle>(normalizeQrStyle(qrStyle ?? defaultQrStyle));
  const [busy, setBusy] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [activeTab, setActiveTab] = useState<"mesas" | "generico">("mesas");
  const [showControls, setShowControls] = useState(true);
  const [calloutText, setCalloutText] = useState("Acesse nosso Cardápio Digital");
  const [wifiText, setWifiText] = useState("");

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

  const genericSlug = qrPrefix.match(/^\/([^/]+)\/mesa\//)?.[1] ?? "";
  const genericValue = genericSlug ? menuUrl(genericSlug) : menuUrl(DEMO_SLUG);

  // S11: URL do QR de cada mesa, com o segredo embutido (`?chave=`). É o que
  // impede um atacante remoto de abrir a mesa — só quem escaneou tem a chave.
  const qrSlug = qrPrefix.match(/^\/([^/]+)\/mesa\//)?.[1] ?? DEMO_SLUG;
  const tableValue = (table: Table) =>
    `${window.location.origin}${tableQrSecretPath(qrSlug, table.id, table.secret)}`;

  // Exportação individual da mesa com suporte a renderização nativa 300 DPI
  const handleExportTablePng = async (table: Table) => {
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

  // IMPRESSÃO NATIVA FIEL (Com Tema, Cores, Molduras, Espaçamento & Marcas de Corte)
  const handlePrint = () => {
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
            disabled={!activeTables.length}
            className="btn-primary text-[12px] py-2 px-3.5 disabled:opacity-50"
            title={activeTables.length ? undefined : "Nenhuma mesa ativa para imprimir."}
          >
            <Printer size={14} />
            Imprimir {printLayout.perSheet} {printLayout.perSheet === 1 ? "cartão" : "cartões"} /
            folha
          </button>
          <button
            onClick={handleSave}
            disabled={busy}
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
                      {opt.recommended && (
                        <span className="text-[9.5px] font-bold text-[#2d6a4f] mt-0.5">
                          ★ Formato mais comum e equilibrado
                        </span>
                      )}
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
                            style={{ backgroundColor: opt.sampleBg }}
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
                        className="h-6 w-7 cursor-pointer rounded border border-[#ccd4c8]"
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
                        className="h-6 w-7 cursor-pointer rounded border border-[#ccd4c8]"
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
              </div>
            </div>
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
                      className="w-full max-w-[310px] flex flex-col items-center bg-[#fafbf9] p-3.5 rounded-2xl border border-[#e5eae1] shadow-xs hover:border-[#ccd4c8] transition-all"
                    >
                      {/* O CARD DO PLACEMAT */}
                      <Placemat
                        cardId={tableCardId}
                        style={style}
                        value={tableValue(table)}
                        width={280}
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
                            disabled={!!exportingId}
                            className="flex-1 btn-secondary text-[10.5px] py-1.5 px-2 justify-center gap-1 font-bold text-[#284331]"
                            title="Baixar imagem em 300 DPI"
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
                            disabled={!!exportingId}
                            className="flex-1 btn-secondary text-[10.5px] py-1.5 px-2 justify-center gap-1 font-bold text-[#284331]"
                            title={`Baixar PDF nas dimensões (${formatInfo.widthMm} × ${formatInfo.heightMm} mm)`}
                          >
                            {isExportingPdf ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : (
                              <FileText size={12} />
                            )}
                            PDF Gráfica
                          </button>
                        </div>
                      </Placemat>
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

            <div className="bg-[#fafbf9] p-4 sm:p-5 rounded-2xl border border-[#e5eae1] flex flex-col items-center shadow-xs w-full max-w-[320px]">
              <Placemat
                cardId="qr-card-generic"
                style={style}
                value={genericValue}
                width={280}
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
                    disabled={!!exportingId}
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
                    disabled={!!exportingId}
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
            </div>
          </div>
        )}
      </div>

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
