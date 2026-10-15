import { Utensils, Wifi } from "lucide-react";
import React from "react";
import { QrStyled } from "./QrStyled";
import type { QrDisplayFormat, QrStyle } from "./data";
import { DISPLAY_FORMAT_DIMENSIONS } from "./lib/qrExport";
import { getQrRatio, getQrVisual } from "./lib/qrTheme";

type FrameBackgroundProps = {
  frame: QrStyle["frame"];
  fg: string;
};

export function FrameBackground({ frame, fg }: FrameBackgroundProps) {
  if (frame === "nenhuma") return null;

  switch (frame) {
    case "solido": {
      return (
        <div
          className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden"
          style={{
            background: `linear-gradient(150deg, ${fg}, ${adjustBrightness(fg, -30)})`,
          }}
        >
          <div
            className="absolute inset-2.5 rounded-xl border border-white/20 pointer-events-none"
            style={{ boxSizing: "border-box" }}
          />
        </div>
      );
    }

    // 1. BISTRÔ FLORAL
    case "floral": {
      return (
        <div
          className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden"
          style={{ background: "#fbf7f0" }}
        >
          <svg
            viewBox="0 0 200 280"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full"
            style={{ color: fg || "#2d5a3f" }}
          >
            <rect
              x="6"
              y="6"
              width="188"
              height="268"
              rx="12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeOpacity="0.45"
            />
            <rect
              x="11"
              y="11"
              width="178"
              height="258"
              rx="8"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.75"
              strokeOpacity="0.25"
            />
            <g
              fill="none"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {/* TL */}
              <g transform="translate(14, 14)">
                <path d="M 0 32 C 0 14, 14 0, 32 0" />
                <path d="M 4 25 C 6 16, 16 6, 25 4" strokeWidth="0.8" />
                <path
                  d="M 10 10 Q 20 4, 28 12 Q 22 20, 10 10 Z"
                  fill="currentColor"
                  fillOpacity="0.25"
                />
                <circle cx="26" cy="7" r="2" fill="currentColor" />
                <circle cx="7" cy="26" r="2" fill="currentColor" />
              </g>
              {/* TR */}
              <g transform="translate(186, 14) scale(-1, 1)">
                <path d="M 0 32 C 0 14, 14 0, 32 0" />
                <path d="M 4 25 C 6 16, 16 6, 25 4" strokeWidth="0.8" />
                <path
                  d="M 10 10 Q 20 4, 28 12 Q 22 20, 10 10 Z"
                  fill="currentColor"
                  fillOpacity="0.25"
                />
                <circle cx="26" cy="7" r="2" fill="currentColor" />
                <circle cx="7" cy="26" r="2" fill="currentColor" />
              </g>
              {/* BL */}
              <g transform="translate(14, 266) scale(1, -1)">
                <path d="M 0 32 C 0 14, 14 0, 32 0" />
                <path d="M 4 25 C 6 16, 16 6, 25 4" strokeWidth="0.8" />
                <path
                  d="M 10 10 Q 20 4, 28 12 Q 22 20, 10 10 Z"
                  fill="currentColor"
                  fillOpacity="0.25"
                />
                <circle cx="26" cy="7" r="2" fill="currentColor" />
                <circle cx="7" cy="26" r="2" fill="currentColor" />
              </g>
              {/* BR */}
              <g transform="translate(186, 266) scale(-1, -1)">
                <path d="M 0 32 C 0 14, 14 0, 32 0" />
                <path d="M 4 25 C 6 16, 16 6, 25 4" strokeWidth="0.8" />
                <path
                  d="M 10 10 Q 20 4, 28 12 Q 22 20, 10 10 Z"
                  fill="currentColor"
                  fillOpacity="0.25"
                />
                <circle cx="26" cy="7" r="2" fill="currentColor" />
                <circle cx="7" cy="26" r="2" fill="currentColor" />
              </g>
            </g>
          </svg>
        </div>
      );
    }

    // 2. CYBER NEON
    case "neon": {
      return (
        <div
          className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden"
          style={{
            background: "linear-gradient(160deg, #050711 0%, #03040a 100%)",
          }}
        >
          <svg
            viewBox="0 0 200 280"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full"
          >
            <defs>
              <filter id="neon-cyan-glow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="3.5" result="coloredBlur" />
                <feMerge>
                  <feMergeNode in="coloredBlur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
              <filter id="neon-magenta-glow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="3" result="coloredBlur" />
                <feMerge>
                  <feMergeNode in="coloredBlur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            <rect
              x="6"
              y="6"
              width="188"
              height="268"
              rx="12"
              fill="none"
              stroke="#00f0ff"
              strokeWidth="2"
              filter="url(#neon-cyan-glow)"
            />
            <rect
              x="11"
              y="11"
              width="178"
              height="258"
              rx="9"
              fill="none"
              stroke="#ff007f"
              strokeWidth="1.2"
              filter="url(#neon-magenta-glow)"
              opacity="0.85"
            />
            <g stroke="#00f0ff" strokeWidth="2.5" strokeLinecap="round" fill="none">
              <path d="M 6 22 L 6 6 L 22 6" />
              <path d="M 194 22 L 194 6 L 178 6" />
              <path d="M 6 258 L 6 274 L 22 274" />
              <path d="M 194 258 L 194 274 L 178 274" />
            </g>
          </svg>
        </div>
      );
    }

    // 3. VINTAGE RETRÔ
    case "vintage": {
      return (
        <div
          className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden"
          style={{
            background: "#f4ece0",
            boxShadow: "inset 0 0 35px rgba(120, 80, 40, 0.12)",
          }}
        >
          <svg
            viewBox="0 0 200 280"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full"
            style={{ color: "#7a4e22" }}
          >
            <rect
              x="6"
              y="6"
              width="188"
              height="268"
              rx="10"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeOpacity="0.75"
            />
            <rect
              x="10"
              y="10"
              width="180"
              height="260"
              rx="8"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.8"
              strokeDasharray="4 2.5"
              strokeOpacity="0.85"
            />
            <rect
              x="14"
              y="14"
              width="172"
              height="252"
              rx="6"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeOpacity="0.6"
            />
            <g fill="currentColor" opacity="0.85">
              <g transform="translate(18, 18)">
                <polygon points="0,0 8,0 0,8" />
              </g>
              <g transform="translate(182, 18) scale(-1, 1)">
                <polygon points="0,0 8,0 0,8" />
              </g>
              <g transform="translate(18, 262) scale(1, -1)">
                <polygon points="0,0 8,0 0,8" />
              </g>
              <g transform="translate(182, 262) scale(-1, -1)">
                <polygon points="0,0 8,0 0,8" />
              </g>
            </g>
          </svg>
        </div>
      );
    }

    case "madeira": {
      return (
        <div
          className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden"
          style={{
            background: "linear-gradient(160deg, #422915 0%, #281708 100%)",
            boxShadow: "inset 0 0 30px rgba(0,0,0,0.6)",
          }}
        >
          <svg
            viewBox="0 0 200 280"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full opacity-18"
          >
            {Array.from({ length: 14 }, (_, i) => {
              const y = i * 20 + 8;
              return (
                <path
                  key={i}
                  d={`M 0 ${y} Q 50 ${y + (i % 2 === 0 ? 5 : -4)} 100 ${y + 2} T 200 ${y}`}
                  fill="none"
                  stroke="#deb887"
                  strokeWidth="1.2"
                />
              );
            })}
          </svg>
          <div
            className="absolute inset-2.5 rounded-xl border-2 pointer-events-none"
            style={{ borderColor: "#a27844", opacity: 0.5 }}
          />
        </div>
      );
    }

    case "tropical": {
      return (
        <div
          className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden"
          style={{
            background: "linear-gradient(155deg, #0e3722 0%, #061c11 100%)",
          }}
        >
          <svg
            viewBox="0 0 200 280"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full"
            style={{ color: "#34d399" }}
          >
            <g fill="currentColor" fillOpacity="0.16">
              <path d="M 200 0 C 170 10, 150 40, 160 80 C 180 60, 195 40, 200 0 Z" />
              <path d="M 180 0 C 150 25, 140 60, 155 90 C 170 70, 178 35, 180 0 Z" />
              <path d="M 0 280 C 30 270, 50 240, 40 200 C 20 220, 5 240, 0 280 Z" />
              <path d="M 20 280 C 50 255, 60 220, 45 190 C 30 210, 22 245, 20 280 Z" />
            </g>
            <rect
              x="6"
              y="6"
              width="188"
              height="268"
              rx="12"
              fill="none"
              stroke="#10b981"
              strokeWidth="1"
              strokeOpacity="0.4"
            />
          </svg>
        </div>
      );
    }

    case "dourado": {
      return (
        <div
          className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden"
          style={{
            background: "linear-gradient(150deg, #1a1b20 0%, #0d0e12 100%)",
          }}
        >
          <div
            className="absolute inset-2.5 rounded-xl pointer-events-none"
            style={{
              border: "1.5px solid #d4af37",
              boxShadow: "0 0 12px rgba(212, 175, 55, 0.25)",
            }}
          />
          <div
            className="absolute inset-3.5 rounded-lg pointer-events-none"
            style={{
              border: "0.8px solid #f3e5ab",
              opacity: 0.6,
            }}
          />
          <div className="absolute top-3 left-3 w-1.5 h-1.5 rotate-45 bg-[#d4af37]" />
          <div className="absolute top-3 right-3 w-1.5 h-1.5 rotate-45 bg-[#d4af37]" />
          <div className="absolute bottom-3 left-3 w-1.5 h-1.5 rotate-45 bg-[#d4af37]" />
          <div className="absolute bottom-3 right-3 w-1.5 h-1.5 rotate-45 bg-[#d4af37]" />
        </div>
      );
    }

    default:
      return null;
  }
}

function adjustBrightness(hex: string, percent: number): string {
  if (!hex || hex[0] !== "#" || (hex.length !== 7 && hex.length !== 4)) {
    return hex || "#1e4433";
  }
  const clean = hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex;
  const num = parseInt(clean.slice(1), 16);
  const amt = Math.round(2.55 * percent);
  const R = Math.min(255, Math.max(0, (num >> 16) + amt));
  const G = Math.min(255, Math.max(0, ((num >> 8) & 0x00ff) + amt));
  const B = Math.min(255, Math.max(0, (num & 0x0000ff) + amt));
  return `#${((1 << 24) + (R << 16) + (G << 8) + B).toString(16).slice(1)}`;
}

export type PlacematProps = {
  style: QrStyle;
  value: string;
  width?: number;
  size?: number;
  logoSrc?: string | null;
  restaurantName?: string;
  tableNumber?: number;
  titleCallout?: string;
  instruction?: string;
  wifiInfo?: string;
  url?: string;
  cardId?: string;
  children?: React.ReactNode;
  className?: string;
};

export function Placemat({
  style,
  value,
  width,
  size,
  logoSrc,
  restaurantName = "QR Mesa",
  tableNumber,
  titleCallout = "Acesse nosso Cardápio Digital",
  instruction = "Aponte a câmera do celular para pedir",
  wifiInfo,
  url,
  cardId,
  children,
  className,
}: PlacematProps) {
  const displayFormat: QrDisplayFormat = style.displayFormat || "tstand";
  const dims = DISPLAY_FORMAT_DIMENSIONS[displayFormat] || DISPLAY_FORMAT_DIMENSIONS.tstand;

  const cardWidth = Math.max(220, Math.min(300, width || size || 265));
  const isSquare = displayFormat === "quadrado";
  const isCompact = displayFormat === "compacto";

  const isDarkFrame =
    style.frame === "neon" ||
    style.frame === "solido" ||
    style.frame === "madeira" ||
    style.frame === "tropical" ||
    style.frame === "dourado";
  const isVintage = style.frame === "vintage";
  const isNeon = style.frame === "neon";

  const headerTextColor = isNeon
    ? "#00f0ff"
    : isDarkFrame
      ? "#ffffff"
      : isVintage
        ? "#5c3814"
        : style.fg;

  const subTextColor = isNeon
    ? "#ff007f"
    : isDarkFrame
      ? "rgba(255, 255, 255, 0.90)"
      : isVintage
        ? "#734e29"
        : "#415143";

  // Respiro interno: nas molduras decorativas o conteúdo recua para não
  // ficar por cima dos filetes, arabescos e cantoneiras do design.
  const hasDecor = style.frame !== "nenhuma";
  const isOrnate = style.frame === "floral" || style.frame === "vintage";
  const extraX = !hasDecor ? 0 : isOrnate ? 12 : 6;
  const padX = 16 + extraX;
  const padTop = 16 + (hasDecor ? (isOrnate ? 12 : 6) : 0);
  const padBottom = 16 + (hasDecor ? (isOrnate ? 12 : 8) : 0);
  const headerPadTop = hasDecor ? 14 : 24;
  const hairline = isNeon
    ? "rgba(0, 240, 255, 0.35)"
    : isDarkFrame
      ? "rgba(255, 255, 255, 0.22)"
      : "rgba(0, 0, 0, 0.12)";

  // Dimensão equilibrada do QR Code (proporcional ao cartão e ao suporte físico)
  const k = cardWidth / 300;
  const qrDisplaySize = Math.max(72, Math.round(cardWidth * getQrRatio(displayFormat)));

  const visual = getQrVisual(style);
  const panelRadius = Math.round(visual.panelRadius * k);
  const panelPad = (visual.panelPadding + visual.quietBoost) * k;
  const ringWidth = visual.panelRing ? 3 * k : 0;

  // Painel do QR: aplica o tema visual completo (aro, borda, brilho e respiro)
  const qrPanelInner = (
    <div
      style={{
        boxSizing: "border-box",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: style.bg || "#ffffff",
        borderRadius: panelRadius,
        border: visual.panelBorder,
        padding: panelPad,
        boxShadow: isNeon
          ? "0 0 18px rgba(0, 240, 255, 0.45)"
          : visual.panelGlow || "0 4px 14px rgba(0,0,0,0.07)",
      }}
    >
      <QrStyled
        value={value}
        size={qrDisplaySize}
        style={style}
        logoSrc={style.logo ? logoSrc : undefined}
        className="qr-placemat-qr block"
      />
    </div>
  );

  const qrPanel = visual.panelRing ? (
    <div
      style={{
        boxSizing: "border-box",
        display: "flex",
        background: visual.panelRing,
        borderRadius: panelRadius + ringWidth,
        padding: ringWidth,
        boxShadow: isNeon ? "0 0 18px rgba(0, 240, 255, 0.45)" : visual.panelGlow || undefined,
      }}
    >
      {qrPanelInner}
    </div>
  ) : (
    qrPanelInner
  );

  // Formatação amigável e bonita do link (sem protocolo feio e sem porta)
  const cleanLink = url
    ? url
        .replace(/^https?:\/\//i, "")
        .replace(/^localhost:\d+/i, "qrmesacardapio.com.br")
        .replace(/^\d+\.\d+\.\d+\.\d+(:\d+)?/i, "qrmesacardapio.com.br")
        .replace(/\/$/, "")
    : null;

  // Quebra em no máximo 2 linhas para links longos (em vez de cortar no meio)
  const twoLineClamp: React.CSSProperties = {
    display: "-webkit-box",
    WebkitBoxOrient: "vertical",
    WebkitLineClamp: 2,
    overflow: "hidden",
    wordBreak: "break-word",
    textAlign: "center",
  };

  return (
    <figure
      className={`qr-placemat-wrapper flex flex-col items-center w-full max-w-[310px] mx-auto ${className || ""}`}
      data-qr-card
      id={cardId}
    >
      {/* O CARD DE MESA (Placemat que vira PNG e PDF) */}
      <div
        className="qr-placemat relative overflow-hidden rounded-2xl flex flex-col justify-between select-none shadow-md transition-shadow hover:shadow-lg w-full"
        style={{
          // O <figure> é flex column com items-center: sem width explícito o
          // cartão encolhia para o max-content (~210px) e o conteúdo (que foi
          // desenhado para 280) estourava — corte visual do fundo/rodapé.
          width: "100%",
          maxWidth: `${cardWidth}px`,
          // Proporção física exata. O minHeight antigo (290px no 10x10) forçava
          // 280×290 e cortava 3,6mm do fundo do cartão na impressão/exportação.
          aspectRatio: dims.ratio,
          boxSizing: "border-box",
          backgroundColor: style.frame === "nenhuma" ? "#ffffff" : undefined,
          border: style.frame === "nenhuma" ? "1px solid #dfe5dc" : undefined,
        }}
      >
        <FrameBackground frame={style.frame} fg={style.fg} />

        {/* ================= LAYOUT 1: FORMATO QUADRADO (10 x 10 cm) ================= */}
        {isSquare ? (
          <div
            className="relative z-10 w-full h-full flex flex-col justify-between"
            style={{ boxSizing: "border-box", padding: `${padTop}px ${padX}px ${padBottom}px` }}
          >
            {/* Topo Compacto: Nome e Badge da Mesa lado a lado */}
            <header
              className="flex items-center justify-between gap-2 pb-1.5 shrink-0"
              style={{ borderBottom: `1px solid ${hairline}` }}
            >
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                {style.logo && logoSrc ? (
                  <div
                    className="w-5.5 h-5.5 rounded-full overflow-hidden bg-white shadow-xs shrink-0 border border-black/10"
                    data-qr-logo
                  >
                    <img src={logoSrc} alt="" className="w-full h-full object-contain" />
                  </div>
                ) : (
                  <Utensils size={13} style={{ color: headerTextColor }} className="shrink-0" />
                )}
                <span
                  className="text-[12px] font-black truncate tracking-tight"
                  style={{ color: headerTextColor }}
                >
                  {restaurantName || "QR Mesa"}
                </span>
              </div>

              {/* NÚMERO DA MESA EM EVIDÊNCIA NO TOPO */}
              {tableNumber !== undefined ? (
                <div
                  className="px-2.5 py-0.5 rounded-full text-[10.5px] font-black shrink-0 shadow-xs"
                  style={{
                    backgroundColor: isNeon
                      ? "#00f0ff"
                      : isDarkFrame
                        ? "rgba(255,255,255,0.25)"
                        : isVintage
                          ? "#7a4e22"
                          : style.fg,
                    color: isNeon ? "#050711" : "#ffffff",
                  }}
                >
                  MESA {String(tableNumber).padStart(2, "0")}
                </div>
              ) : (
                <span
                  className="text-[9.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full shrink-0"
                  style={{
                    backgroundColor: isNeon
                      ? "#ff007f"
                      : isDarkFrame
                        ? "rgba(255,255,255,0.2)"
                        : "#eef4ec",
                    color: isNeon ? "#ffffff" : isDarkFrame ? "#ffffff" : style.fg,
                  }}
                >
                  Cardápio
                </span>
              )}
            </header>

            {/* Centro: QR Code com cor de fundo personalizada (style.bg) e respiro anti-colisão */}
            <div className="flex-1 flex flex-col items-center justify-center my-1.5 shrink-0">
              {qrPanel}
            </div>

            {/* Rodapé Compacto sem encavalar com visual limpo */}
            <footer
              className="text-center pt-1.5 shrink-0 flex flex-col items-center gap-1"
              style={{ borderTop: `1px solid ${hairline}` }}
            >
              <p
                className="text-[10px] font-bold tracking-tight leading-tight truncate max-w-[95%]"
                style={{ color: subTextColor }}
              >
                {instruction}
              </p>

              {wifiInfo && (
                <span
                  className="px-2 py-0.5 rounded-lg text-[8.5px] font-medium max-w-[95%] leading-tight"
                  style={{
                    backgroundColor: isDarkFrame ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.05)",
                    color: subTextColor,
                    ...twoLineClamp,
                  }}
                >
                  {wifiInfo}
                </span>
              )}

              {!wifiInfo && cleanLink && (
                <span
                  className="px-2 py-0.5 rounded-lg text-[8px] font-medium tracking-tight max-w-[95%] opacity-85 leading-tight"
                  style={{
                    backgroundColor: isDarkFrame ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.04)",
                    color: subTextColor,
                    ...twoLineClamp,
                  }}
                >
                  {cleanLink}
                </span>
              )}
            </footer>
          </div>
        ) : (
          /* ================= LAYOUT 2: FORMATO VERTICAL (10x15 A6, 8x12 L, 15x21 A5) ================= */
          <div
            className="relative z-10 w-full h-full flex flex-col justify-between"
            style={{ boxSizing: "border-box", padding: `${padTop}px ${padX}px ${padBottom}px` }}
          >
            {/* Topo (Cabeçalho com logo/ícone e nome) */}
            <header
              className="flex flex-col items-center text-center shrink-0"
              style={{ paddingTop: headerPadTop }}
            >
              {style.logo && logoSrc ? (
                <div
                  className="w-8.5 h-8.5 mb-1 rounded-full overflow-hidden bg-white shadow-xs flex items-center justify-center p-0.5 border border-black/5"
                  data-qr-logo
                >
                  <img
                    src={logoSrc}
                    alt={restaurantName}
                    className="w-full h-full object-contain rounded-full"
                  />
                </div>
              ) : (
                <div
                  className="w-7 h-7 mb-1 rounded-full flex items-center justify-center shadow-xs"
                  style={{
                    backgroundColor: isNeon
                      ? "rgba(0,240,255,0.15)"
                      : isDarkFrame
                        ? "rgba(255,255,255,0.18)"
                        : isVintage
                          ? "rgba(122,78,34,0.12)"
                          : "#eef4ec",
                    color: isNeon
                      ? "#00f0ff"
                      : isDarkFrame
                        ? "#ffffff"
                        : isVintage
                          ? "#7a4e22"
                          : style.fg,
                  }}
                >
                  <Utensils size={12} />
                </div>
              )}

              <h3
                className="text-[13.5px] font-extrabold tracking-tight truncate max-w-[92%] leading-tight"
                style={{ color: headerTextColor }}
              >
                {restaurantName || "QR Mesa"}
              </h3>

              <p
                className="text-[10px] font-medium mt-0.5 opacity-90 truncate max-w-[92%]"
                style={{ color: subTextColor }}
              >
                {titleCallout}
              </p>
            </header>

            {/* Centro: QR Code com cor de fundo personalizada (style.bg) e Quiet Zone */}
            <div className="flex-1 flex flex-col items-center justify-center my-1 shrink-0">
              {qrPanel}
            </div>

            {/* Rodapé: NÚMERO DA MESA EM DESTAQUE E TEXTOS BEM ESPAÇADOS */}
            <footer className="flex flex-col items-center text-center pb-8 shrink-0 gap-1">
              {tableNumber !== undefined ? (
                <div
                  className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[11.5px] font-black shadow-xs uppercase tracking-wide"
                  style={{
                    backgroundColor: isNeon
                      ? "#00f0ff"
                      : isDarkFrame
                        ? "rgba(255,255,255,0.22)"
                        : isVintage
                          ? "#7a4e22"
                          : style.fg,
                    color: isNeon ? "#050711" : "#ffffff",
                  }}
                >
                  <span>MESA {String(tableNumber).padStart(2, "0")}</span>
                </div>
              ) : (
                <div
                  className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[10px] font-bold shadow-xs uppercase tracking-wider"
                  style={{
                    backgroundColor: isNeon
                      ? "#ff007f"
                      : isDarkFrame
                        ? "rgba(255,255,255,0.2)"
                        : style.fg,
                    color: "#ffffff",
                  }}
                >
                  <span>Cardápio Oficial</span>
                </div>
              )}

              <p
                className="text-[10px] font-semibold tracking-tight truncate max-w-[90%] leading-tight"
                style={{ color: subTextColor }}
              >
                {instruction}
              </p>

              {wifiInfo && (
                <span
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[8.5px] font-medium max-w-[92%] leading-tight mt-0.5"
                  style={{
                    backgroundColor: isDarkFrame ? "rgba(255,255,255,0.15)" : "rgba(0,0,0,0.06)",
                    color: subTextColor,
                  }}
                >
                  <Wifi size={8.5} className="shrink-0" />
                  <span style={{ ...twoLineClamp, minWidth: 0 }}>{wifiInfo}</span>
                </span>
              )}

              {!wifiInfo && cleanLink && (
                <span
                  className="px-2.5 py-0.5 rounded-lg text-[8.5px] font-medium opacity-85 max-w-[92%] leading-tight"
                  style={{
                    backgroundColor: isDarkFrame ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.05)",
                    color: subTextColor,
                    ...twoLineClamp,
                  }}
                >
                  {cleanLink}
                </span>
              )}
            </footer>
          </div>
        )}
      </div>

      {/* AÇÕES DE EXPORTAÇÃO */}
      {children && (
        <figcaption className="qr-placemat-caption w-full max-w-[280px] mt-2.5 print-hidden">
          {children}
        </figcaption>
      )}
    </figure>
  );
}
export default Placemat;

/** Largura de referência (px) do cartão na tela — usada para o print em tamanho físico. */
export const PRINT_CARD_PX = 280;

type PrintCardProps = Omit<PlacematProps, "width" | "size" | "cardId" | "children" | "className">;

/**
 * Renderiza o cartão exatamente no tamanho físico do suporte (mm),
 * escalando o mesmo DOM da prévia. Assim a impressão é idêntica ao cartão.
 */
export function PrintCard({ style, ...rest }: PrintCardProps) {
  const displayFormat: QrDisplayFormat = style.displayFormat || "tstand";
  const dims = DISPLAY_FORMAT_DIMENSIONS[displayFormat] || DISPLAY_FORMAT_DIMENSIONS.tstand;
  const scale = (dims.widthMm * 96) / 25.4 / PRINT_CARD_PX;

  return (
    <div
      className="qr-print-card"
      style={{
        width: `${dims.widthMm}mm`,
        height: `${dims.heightMm}mm`,
        position: "relative",
        overflow: "hidden",
        boxSizing: "border-box",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: PRINT_CARD_PX,
          transform: `scale(${scale})`,
          transformOrigin: "top left",
        }}
      >
        <Placemat style={style} width={PRINT_CARD_PX} {...rest} />
      </div>
    </div>
  );
}
