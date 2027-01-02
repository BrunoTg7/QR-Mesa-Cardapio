import { Utensils, Wifi } from "lucide-react";
import React, { useLayoutEffect, useRef, useState } from "react";
import { QrStyled } from "./QrStyled";
import type { QrDisplayFormat, QrStyle } from "./data";
import { qrFontStack } from "./data";
import { DISPLAY_FORMAT_DIMENSIONS } from "./lib/qrExport";
import { getQrMm } from "./lib/qrTheme";
import {
  frameTextColors,
  isDarkFrame,
  isNeonFrame,
  isVintageFrame,
  THEMED_FRAME_PALETTES,
} from "./lib/qrFrames";
import { ThemedFrameArtwork } from "./QrThemedArtwork";

type FrameBackgroundProps = {
  frame: QrStyle["frame"];
  fg: string;
  customFrameImage?: string;
};

export function FrameBackground({ frame, fg, customFrameImage }: FrameBackgroundProps) {
  if (customFrameImage) {
    return (
      <div className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden">
        <img
          src={customFrameImage}
          alt=""
          className="h-full w-full object-cover"
          crossOrigin="anonymous"
        />
        <div
          className="absolute inset-0"
          style={{
            background: isDarkFrame(frame)
              ? "linear-gradient(180deg, rgba(10,16,12,0.48), rgba(10,16,12,0.58))"
              : "linear-gradient(180deg, rgba(255,255,255,0.42), rgba(255,255,255,0.52))",
          }}
        />
      </div>
    );
  }

  if (THEMED_FRAME_PALETTES[frame]) {
    return <ThemedFrameArtwork frame={frame} />;
  }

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

    // 9. MINIMALISTA DARK
    case "minimalista-dark": {
      return (
        <div
          className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden"
          style={{ background: "#141414" }}
        >
          <div
            className="absolute inset-2.5 rounded-xl pointer-events-none"
            style={{ border: "1px solid rgba(255,255,255,0.14)" }}
          />
          <div
            className="absolute top-3 left-3 w-5 h-5 pointer-events-none"
            style={{
              borderLeft: "2px solid rgba(255,255,255,0.45)",
              borderTop: "2px solid rgba(255,255,255,0.45)",
              borderTopLeftRadius: "6px",
            }}
          />
        </div>
      );
    }

    // 10. GRADIENTE SUAVE
    case "gradiente-suave": {
      return (
        <div
          className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden"
          style={{ background: "linear-gradient(135deg, #fbc2eb 0%, #a6c1ee 100%)" }}
        >
          <div
            className="absolute inset-2.5 rounded-xl pointer-events-none"
            style={{ border: "1px solid rgba(255,255,255,0.75)" }}
          />
        </div>
      );
    }

    // 11. GEOMÉTRICO MODERNO
    case "geometrico": {
      return (
        <div
          className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden"
          style={{ background: "#f4f4f2" }}
        >
          <svg
            viewBox="0 0 200 280"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full"
            style={{ color: fg || "#2d5a3f" }}
          >
            <g
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeOpacity="0.22"
              strokeLinejoin="round"
            >
              <path d="M 0 62 L 56 0 L 110 84 Z" />
              <circle cx="164" cy="50" r="22" />
              <path d="M 124 280 L 172 174 L 200 246 Z" />
            </g>
          </svg>
          <div
            className="absolute inset-2.5 rounded-xl pointer-events-none"
            style={{ border: "1px solid rgba(0,0,0,0.10)" }}
          />
        </div>
      );
    }

    // 12. MARBLE ELEGANTE
    case "marble": {
      return (
        <div
          className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden"
          style={{ background: "#f7f7f5" }}
        >
          <svg
            viewBox="0 0 200 280"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full"
          >
            <g fill="none" stroke="#cfd2ce" strokeWidth="0.9" strokeOpacity="0.55">
              <path d="M -10 48 C 40 26, 74 70, 130 44 S 190 26, 210 40" />
              <path d="M -10 98 C 46 78, 82 116, 140 92 S 196 76, 210 88" />
              <path d="M -10 150 C 42 132, 80 166, 138 144 S 194 128, 210 142" />
              <path d="M -10 204 C 48 186, 86 218, 142 198 S 196 182, 210 196" />
              <path d="M -10 252 C 44 236, 88 266, 146 248 S 198 232, 210 244" />
            </g>
          </svg>
          <div
            className="absolute inset-2.5 rounded-xl pointer-events-none"
            style={{ border: "1px solid rgba(212,175,55,0.75)" }}
          />
        </div>
      );
    }

    // 13. PAPER CRAFT
    case "paper-craft": {
      return (
        <div
          className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden"
          style={{ background: "#f4f1e8" }}
        >
          <svg
            viewBox="0 0 200 280"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full"
          >
            <path
              d="M 0 0 L 200 0 L 200 5 C 160 9, 120 2, 80 7 C 40 11, 20 4, 0 8 Z"
              fill="#e9e4d6"
            />
            <path
              d="M 0 280 L 200 280 L 200 272 C 150 276, 110 268, 70 274 C 34 279, 14 271, 0 275 Z"
              fill="#e9e4d6"
            />
            <g stroke="#9c947e" strokeWidth="0.5" strokeOpacity="0.25">
              {Array.from({ length: 26 }, (_, i) => (
                <line
                  key={i}
                  x1={(i * 37) % 200}
                  y1={(i * 53) % 280}
                  x2={((i * 37) % 200) + 6}
                  y2={((i * 53) % 280) + 2}
                />
              ))}
            </g>
          </svg>
        </div>
      );
    }

    // 14. GLASSMORPHISM
    case "glassmorphism": {
      return (
        <div
          className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden"
          style={{ background: "#eef1f6" }}
        >
          <div
            className="absolute rounded-full blur-2xl"
            style={{
              width: "52%",
              height: "42%",
              left: "-6%",
              top: "4%",
              background: "rgba(255,138,180,0.55)",
            }}
          />
          <div
            className="absolute rounded-full blur-2xl"
            style={{
              width: "48%",
              height: "38%",
              right: "-8%",
              top: "12%",
              background: "rgba(120,180,255,0.5)",
            }}
          />
          <div
            className="absolute rounded-full blur-2xl"
            style={{
              width: "56%",
              height: "44%",
              left: "24%",
              bottom: "-10%",
              background: "rgba(170,140,255,0.45)",
            }}
          />
          <div className="absolute inset-0" style={{ background: "rgba(255,255,255,0.42)" }} />
          <div
            className="absolute inset-2.5 rounded-xl pointer-events-none"
            style={{ border: "1px solid rgba(255,255,255,0.85)" }}
          />
        </div>
      );
    }

    // 15. NEON GRADIENT
    case "neon-gradient": {
      return (
        <div
          className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden"
          style={{
            background: "linear-gradient(135deg, #ff00cc 0%, #8a2be2 55%, #3333ff 100%)",
          }}
        >
          <div
            className="absolute inset-2.5 rounded-xl pointer-events-none"
            style={{
              border: "1px solid rgba(255,255,255,0.55)",
              boxShadow: "0 0 18px rgba(255,0,204,0.55)",
            }}
          />
        </div>
      );
    }

    // 16. WATERCOLOR
    case "watercolor": {
      return (
        <div
          className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden"
          style={{ background: "#f2fafd" }}
        >
          <div
            className="absolute rounded-full blur-3xl"
            style={{
              width: "55%",
              height: "38%",
              left: "6%",
              top: "10%",
              background: "rgba(120,200,235,0.42)",
            }}
          />
          <div
            className="absolute rounded-full blur-3xl"
            style={{
              width: "46%",
              height: "34%",
              right: "2%",
              top: "28%",
              background: "rgba(150,220,190,0.4)",
            }}
          />
          <div
            className="absolute rounded-full blur-3xl"
            style={{
              width: "52%",
              height: "36%",
              left: "22%",
              bottom: "4%",
              background: "rgba(245,220,140,0.35)",
            }}
          />
          <div
            className="absolute inset-2.5 rounded-xl pointer-events-none"
            style={{ border: "1px solid rgba(90,130,150,0.25)" }}
          />
        </div>
      );
    }

    // 17. INDUSTRIAL
    case "industrial": {
      return (
        <div
          className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden"
          style={{ background: "#3a3a3a" }}
        >
          <svg
            viewBox="0 0 200 280"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full"
          >
            <g fill="#ffffff" opacity="0.07">
              {Array.from({ length: 18 }, (_, i) => (
                <rect key={i} x="0" y={i * 16} width="200" height="2" />
              ))}
            </g>
          </svg>
          <div className="absolute top-3 left-3 w-2 h-2 rounded-full bg-black/50" />
          <div className="absolute top-3 right-3 w-2 h-2 rounded-full bg-black/50" />
          <div className="absolute bottom-3 left-3 w-2 h-2 rounded-full bg-black/50" />
          <div className="absolute bottom-3 right-3 w-2 h-2 rounded-full bg-black/50" />
          <div
            className="absolute bottom-0 left-0 right-0 h-2.5"
            style={{
              background: "repeating-linear-gradient(115deg, #e0b23c 0 8px, #3a3a3a 8px 16px)",
              opacity: 0.8,
            }}
          />
          <div
            className="absolute inset-2.5 rounded-xl pointer-events-none"
            style={{ border: "1px solid rgba(255,255,255,0.14)" }}
          />
        </div>
      );
    }

    // 18. VINTAGE PAPER
    case "vintage-paper": {
      return (
        <div
          className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden"
          style={{ background: "#e8dcc4" }}
        >
          <div
            className="absolute inset-0"
            style={{
              background:
                "radial-gradient(ellipse at center, rgba(120,70,30,0) 45%, rgba(120,70,30,0.38) 100%)",
            }}
          />
          <svg
            viewBox="0 0 200 280"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full"
          >
            <g fill="#8a5a2b" opacity="0.18">
              {Array.from({ length: 14 }, (_, i) => (
                <circle key={i} cx={(i * 37) % 200} cy={(i * 61) % 280} r={1 + (i % 3) * 0.7} />
              ))}
            </g>
          </svg>
          <div
            className="absolute inset-2.5 rounded-xl pointer-events-none"
            style={{ border: "1px solid rgba(122,78,34,0.55)" }}
          />
        </div>
      );
    }

    // 19. HOLOGRÁFICO
    case "holografico": {
      return (
        <div
          className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden"
          style={{
            background: "linear-gradient(135deg, #ff6ec4 0%, #7873f5 50%, #4fd8ff 100%)",
          }}
        >
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(135deg, rgba(255,255,255,0) 35%, rgba(255,255,255,0.32) 50%, rgba(255,255,255,0) 65%)",
            }}
          />
          <div
            className="absolute inset-2.5 rounded-xl pointer-events-none"
            style={{ border: "1px solid rgba(255,255,255,0.65)" }}
          />
        </div>
      );
    }

    // 20. MINIMAL LINE
    case "minimal-line": {
      return (
        <div
          className="absolute inset-0 pointer-events-none rounded-2xl overflow-hidden"
          style={{ background: "#ffffff" }}
        >
          <div
            className="absolute inset-2.5 rounded-xl pointer-events-none"
            style={{ border: "1px solid rgba(0,0,0,0.16)" }}
          />
          <div
            className="absolute inset-4 rounded-lg pointer-events-none"
            style={{
              border: "1px solid rgba(0,0,0,0.10)",
              color: fg,
              borderColor: `${fg}33`,
            }}
          />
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
  /** Largura MÁXIMA do cartão na tela (px). O modal usa 460 para ampliar. */
  maxWidth?: number;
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
  maxWidth,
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

  // Usa a largura do container (pai flex com items-center) ou fallback.
  // O pai deve ter largura definida (ex: max-w-[310px] no grid).
  // Se não houver width/size, usa 280 como base de referência.
  const baseWidth = width || size || 280;
  const cardWidth = Math.max(220, Math.min(520, baseWidth));
  // Teto de largura do CARTÃO (não do QR): o modal amplia além dos 310px.
  const cardMaxWidth = Math.max(220, Math.min(640, maxWidth ?? 310));
  const isSquare = displayFormat === "quadrado";
  const isCompact = displayFormat === "compacto";
  const isA5 = displayFormat === "a5";
  // Densidade por suporte: o 8×12 é pequeno - não cabe a frase de chamada
  // ("sem precisar daquilo tudo"). O A5 é a folha completa: mostra tudo.
  const showCallout = !isSquare && !isCompact;
  const maxTextLines = isA5 ? 3 : 2;

  // Fator de escala: 1.0 em 280px (base de design). Tudo escala linearmente.
  const k = cardWidth / 280;

  const isDark = isDarkFrame(style.frame);
  const isVintage = isVintageFrame(style.frame);
  const isNeon = isNeonFrame(style.frame);
  const tone = frameTextColors(style.frame, style.fg);
  const fontStack = qrFontStack(style.font);

  const headerTextColor = tone.primary;
  const subTextColor = tone.secondary;

  // Respiro interno: nas molduras decorativas o conteúdo recua para não
  // ficar por cima dos filetes, arabescos e cantoneiras do design.
  const hasDecor = style.frame !== "nenhuma";
  const isOrnate = style.frame === "floral" || style.frame === "vintage";
  const extraX = !hasDecor ? 0 : isOrnate ? 12 : 6;
  // Escala paddings com k para caber em qualquer largura
  const padX = Math.round((16 + extraX) * k);
  const padTop = Math.round((16 + (hasDecor ? (isOrnate ? 12 : 6) : 0)) * k);
  const padBottom = Math.round((16 + (hasDecor ? (isOrnate ? 12 : 8) : 0)) * k);
  const headerPadTop = Math.round((hasDecor ? 14 : 24) * k);
  const hairline = isNeon
    ? "rgba(0, 240, 255, 0.35)"
    : isDark
      ? "rgba(255, 255, 255, 0.22)"
      : "rgba(0, 0, 0, 0.12)";

  // Ajustes finos do dono: tamanho do QR (85%–120%) e deslocamento vertical
  // (em % da faixa central entre cabeçalho e rodapé).
  const qrScaleFactor = (style.qrScale ?? 100) / 100;
  const qrOffsetPct = style.qrOffsetY ?? 0;

  // O QR fica SOZINHO na faixa central: sem "área" branca/redonda ao redor.
  // O próprio QR Code já tem o quiet zone (4 módulos) que garante a leitura
  // e o fundo do código (style.bg) - nada de moldura/pending sobrando.

  // Espaço REALMENTE disponível para o QR na faixa central (medido no DOM).
  // Sem isso, nome de casa longo ou Wi-Fioccupied empurravam o rodapé para
  // fora do cartão (texto cortado / badge sumindo).
  const [avail, setAvail] = useState<{ w: number; h: number } | null>(null);
  const midRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const el = midRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      // jsdom (testes) devolve 0 - nesse caso ignoramos a medição.
      if (rect.width <= 20 || rect.height <= 20) return;
      setAvail((prev) =>
        prev && Math.abs(prev.w - rect.width) < 0.5 && Math.abs(prev.h - rect.height) < 0.5
          ? prev
          : { w: rect.width, h: rect.height },
      );
    };
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Dimensão do QR Code: medida FÍSICA (mm) do suporte - a mesma da
  // exportação (lib/qrExport.ts). Assim o QR ocupa a faixa central do
  // cartão sem sobra enorme e nunca invade o texto.
  const cardHeight = cardWidth / (dims.widthMm / dims.heightMm);
  const bandHeight =
    cardHeight -
    (dims.headerMm / dims.widthMm) * cardWidth -
    (dims.footerMm / dims.widthMm) * cardWidth;
  const plannedQr = (getQrMm(displayFormat) / dims.widthMm) * cardWidth * qrScaleFactor;
  // Limite REAL: o que sobra entre cabeçalho e rodapé (faixa central) e o
  // deslocamento vertical escolhido pelo dono.
  const offsetPx = avail ? (Math.abs(qrOffsetPct) / 100) * avail.h : 0;
  const limitH = avail ? avail.h - offsetPx : Infinity;
  const limitW = avail ? avail.w : Infinity;
  const qrDisplaySize = Math.max(
    56,
    Math.round(Math.min(plannedQr, bandHeight * 0.92, limitH, limitW)),
  );

  // O QR fica SOZINHO na faixa central: sem "área" branca/redonda ao redor.
  // O próprio QR Code já tem o quiet zone (4 módulos) que garante a leitura
  // e o fundo do código (style.bg) - nada de moldura/pending sobrando.
  const qrBlock = (
    <QrStyled
      value={value}
      size={qrDisplaySize}
      style={style}
      logoSrc={style.logo ? logoSrc : undefined}
      className="qr-placemat-qr block"
    />
  );

  // Escalas tipográficas e de espaçamento proporcionais a k
  const headerFontSize = Math.max(10, Math.round(12 * k));
  const tableBadgeFontSize = Math.max(9, Math.round(10.5 * k));
  const cardapioBadgeFontSize = Math.max(8, Math.round(9.5 * k));
  const footerFontSize = Math.max(8, Math.round(10 * k));
  const wifiFontSize = Math.max(7, Math.round(8.5 * k));
  const linkFontSize = Math.max(7, Math.round(8 * k));
  const gap = Math.round(2 * k);
  const badgePadX = Math.round(2.5 * k);
  const badgePadY = Math.round(0.5 * k);
  const cardapioPadX = Math.round(2 * k);
  const cardapioPadY = Math.round(0.5 * k);

  const headerFontSizeV = Math.max(11, Math.round(13.5 * k));
  const titleFontSizeV = Math.max(9, Math.round(10 * k));
  const tableBadgeFontSizeV = Math.max(10, Math.round(11.5 * k));
  const footerFontSizeV = Math.max(9, Math.round(10 * k));
  const wifiFontSizeV = Math.max(7, Math.round(8.5 * k));
  const linkFontSizeV = Math.max(7, Math.round(8.5 * k));
  const footerPadBottomV = Math.round(8 * k);

  // Formatação amigável e bonita do link (sem protocolo feio e sem porta).
  // IMPORTANTE: a query string é removida (o segredo `?chave=...` NUNCA é
  // impresso no cartão - quem quer montar o QR por fora usa o link limpo).
  const cleanLink = url
    ? url
        .replace(/^https?:\/\//i, "")
        .replace(/^localhost:\d+/i, "qrmesacardapio.com.br")
        .replace(/^\d+\.\d+\.\d+\.\d+(:\d+)?/i, "qrmesacardapio.com.br")
        .replace(/\?.*$/, "")
        .replace(/#.*$/, "")
        .replace(/\/$/, "")
    : null;

  // Quebra em no máximo 2 linhas para links longos (em vez de cortar no meio)
  const clamp2: React.CSSProperties = {
    display: "-webkit-box",
    WebkitBoxOrient: "vertical",
    WebkitLineClamp: 2,
    overflow: "hidden",
    wordBreak: "break-word",
  };
  const twoLineClamp: React.CSSProperties = { ...clamp2, textAlign: "center" };
  // A folha A5 tem espaço para a frase completa (3 linhas); os demais, 2.
  const textClamp: React.CSSProperties = {
    ...clamp2,
    WebkitLineClamp: maxTextLines,
    textAlign: "center",
  };

  return (
    <figure
      className={`qr-placemat-wrapper flex flex-col items-center w-full mx-auto min-w-0 overflow-hidden ${className || ""}`}
      style={{ maxWidth: `${cardMaxWidth}px` }}
      data-qr-card
      id={cardId}
    >
      {/* O CARD DE MESA (Placemat que vira PNG e PDF) */}
      <div
        className="qr-placemat relative overflow-hidden rounded-2xl flex flex-col justify-between select-none shadow-md transition-shadow hover:shadow-lg w-full min-w-0"
        style={{
          // O <figure> é flex column com items-center: sem width explícito o
          // cartão encolhia para o max-content (~210px) e o conteúdo (que foi
          // desenhado para 280) estourava - corte visual do fundo/rodapé.
          width: "100%",
          maxWidth: `${cardWidth}px`,
          // Proporção física exata. O minHeight antigo (290px no 10x10) forçava
          // 280×290 e cortava 3,6mm do fundo do cartão na impressão/exportação.
          aspectRatio: dims.ratio,
          // minHeight:0 - como o cartão é item flex, o padrão `min-height:auto`
          // deixava ele CRESCER além da proporção física quando o conteúdo
          // era grande. Com 0 a altura é sempre a do suporte (10×15, A5...) e
          // o QR se ajusta à faixa central (nada é cortado).
          minHeight: 0,
          boxSizing: "border-box",
          backgroundColor: style.frame === "nenhuma" ? "#ffffff" : undefined,
          border: style.frame === "nenhuma" ? "1px solid #dfe5dc" : undefined,
        }}
      >
        <FrameBackground
          frame={style.frame}
          fg={style.fg}
          customFrameImage={style.customFrameImage}
        />

        {/* ================= LAYOUT 1: FORMATO QUADRADO (10 x 10 cm) ================= */}
        {isSquare ? (
          <div
            className="relative z-10 w-full h-full flex flex-col justify-between"
            style={{
              boxSizing: "border-box",
              padding: `${padTop}px ${padX}px ${padBottom}px`,
              fontFamily: fontStack,
            }}
          >
            {/* Topo Compacto: Nome e Badge da Mesa lado a lado */}
            <header
              className="flex items-center justify-between shrink-0"
              style={{
                borderBottom: `1px solid ${hairline}`,
                paddingBottom: `${Math.round(1.5 * k)}px`,
                gap: `${gap}px`,
              }}
            >
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <Utensils
                  size={Math.round(13 * k)}
                  style={{ color: headerTextColor }}
                  className="shrink-0"
                />
                <span
                  className="font-black tracking-tight leading-tight"
                  style={{ color: headerTextColor, fontSize: `${headerFontSize}px`, ...clamp2 }}
                >
                  {restaurantName || "QR Mesa"}
                </span>
              </div>

              {/* NÚMERO DA MESA EM EVIDÊNCIA NO TOPO */}
              {tableNumber !== undefined ? (
                <div
                  className="rounded-full font-black shrink-0 shadow-xs"
                  style={{
                    backgroundColor: isNeon
                      ? "#00f0ff"
                      : isDark
                        ? "rgba(255,255,255,0.25)"
                        : isVintage
                          ? "#7a4e22"
                          : style.fg,
                    color: isNeon ? "#050711" : "#ffffff",
                    padding: `${badgePadY}px ${badgePadX}px`,
                    fontSize: `${tableBadgeFontSize}px`,
                  }}
                >
                  MESA {String(tableNumber).padStart(2, "0")}
                </div>
              ) : (
                <span
                  className="font-bold uppercase tracking-wider shrink-0"
                  style={{
                    backgroundColor: isNeon
                      ? "#ff007f"
                      : isDark
                        ? "rgba(255,255,255,0.2)"
                        : "#eef4ec",
                    color: isNeon ? "#ffffff" : isDark ? "#ffffff" : style.fg,
                    padding: `${cardapioPadY}px ${cardapioPadX}px`,
                    fontSize: `${cardapioBadgeFontSize}px`,
                    borderRadius: "9999px",
                  }}
                >
                  Cardápio
                </span>
              )}
            </header>

            {/* Centro: QR Code com cor de fundo personalizada (style.bg) e respiro anti-colisão */}
            <div
              ref={midRef}
              className="flex-1 min-h-0 flex flex-col items-center justify-center my-1.5"
              style={{ position: "relative", top: `${qrOffsetPct}%` }}
            >
              {qrBlock}
            </div>

            {/* Rodapé Compacto sem encavalar com visual limpo */}
            <footer
              className="text-center pt-1.5 shrink-0 flex flex-col items-center gap-1"
              style={{ borderTop: `1px solid ${hairline}`, gap: `${gap}px` }}
            >
              <p
                className="font-bold tracking-tight max-w-[95%] leading-tight"
                style={{
                  color: subTextColor,
                  fontSize: `${footerFontSize}px`,
                  lineHeight: 1.2,
                  ...textClamp,
                }}
              >
                {instruction}
              </p>

              {wifiInfo && (
                <span
                  className="rounded-lg font-medium max-w-[95%] leading-tight"
                  style={{
                    backgroundColor: isDark ? "rgba(255,255,255,0.14)" : "rgba(0,0,0,0.05)",
                    color: subTextColor,
                    fontSize: `${wifiFontSize}px`,
                    padding: `${badgePadY}px ${badgePadX}px`,
                    ...twoLineClamp,
                  }}
                >
                  {wifiInfo}
                </span>
              )}

              {!wifiInfo && cleanLink && (
                <span
                  className="rounded-lg font-medium tracking-tight max-w-[95%] opacity-85 leading-tight"
                  style={{
                    backgroundColor: isDark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.04)",
                    color: subTextColor,
                    fontSize: `${linkFontSize}px`,
                    padding: `${badgePadY}px ${badgePadX}px`,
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
            style={{
              boxSizing: "border-box",
              padding: `${padTop}px ${padX}px ${padBottom}px`,
              fontFamily: fontStack,
            }}
          >
            {/* Topo (Cabeçalho limpo sem logo — a logo fica no QR e na capa frontal) */}
            <header
              className="flex flex-col items-center text-center shrink-0"
              style={{ paddingTop: headerPadTop }}
            >
              <div
                className="mb-1 rounded-full flex items-center justify-center shadow-xs"
                style={{
                  width: `${Math.round(7 * k)}px`,
                  height: `${Math.round(7 * k)}px`,
                  backgroundColor: isNeon
                    ? "rgba(0,240,255,0.15)"
                    : isDark
                      ? "rgba(255,255,255,0.18)"
                      : isVintage
                        ? "rgba(122,78,34,0.12)"
                        : "#eef4ec",
                  color: isNeon
                    ? "#00f0ff"
                    : isDark
                      ? "#ffffff"
                      : isVintage
                        ? "#7a4e22"
                        : style.fg,
                }}
                >
                  <Utensils size={Math.round(12 * k)} />
                </div>

              <h3
                className="font-extrabold tracking-tight max-w-[92%] leading-tight"
                style={{
                  color: headerTextColor,
                  fontSize: `${headerFontSizeV}px`,
                  ...twoLineClamp,
                }}
              >
                {restaurantName || "QR Mesa"}
              </h3>

              {showCallout && (
                <p
                  className="font-medium mt-0.5 opacity-90 max-w-[92%] leading-tight"
                  style={{ color: subTextColor, fontSize: `${titleFontSizeV}px`, ...twoLineClamp }}
                >
                  {titleCallout}
                </p>
              )}
            </header>
            {/* Centro: QR Code com cor de fundo personalizada (style.bg) e Quiet Zone */}
            <div
              ref={midRef}
              className="flex-1 min-h-0 flex flex-col items-center justify-center my-1"
              style={{ position: "relative", top: `${qrOffsetPct}%` }}
            >
              {qrBlock}
            </div>

            {/* Rodapé: NÚMERO DA MESA EM DESTAQUE E TEXTOS BEM ESPAÇADOS */}
            <footer
              className="flex flex-col items-center text-center shrink-0 gap-1"
              style={{ paddingBottom: `${footerPadBottomV}px`, gap: `${gap}px` }}
            >
              {tableNumber !== undefined ? (
                <div
                  className="inline-flex items-center gap-1.5 rounded-full font-black shadow-xs uppercase tracking-wide"
                  style={{
                    backgroundColor: isNeon
                      ? "#00f0ff"
                      : isDark
                        ? "rgba(255,255,255,0.22)"
                        : isVintage
                          ? "#7a4e22"
                          : style.fg,
                    color: isNeon ? "#050711" : "#ffffff",
                    padding: `${badgePadY}px ${badgePadX}px`,
                    fontSize: `${tableBadgeFontSizeV}px`,
                  }}
                >
                  <span>MESA {String(tableNumber).padStart(2, "0")}</span>
                </div>
              ) : (
                <div
                  className="inline-flex items-center gap-1.5 rounded-full font-bold shadow-xs uppercase tracking-wider"
                  style={{
                    backgroundColor: isNeon
                      ? "#ff007f"
                      : isDark
                        ? "rgba(255,255,255,0.2)"
                        : style.fg,
                    color: "#ffffff",
                    padding: `${badgePadY}px ${badgePadX}px`,
                    fontSize: `${cardapioBadgeFontSize}px`,
                  }}
                >
                  <span>Cardápio Oficial</span>
                </div>
              )}

              <p
                className="font-semibold tracking-tight max-w-[90%] leading-tight"
                style={{ color: subTextColor, fontSize: `${footerFontSizeV}px`, ...textClamp }}
              >
                {instruction}
              </p>

              {wifiInfo && (
                <span
                  className="inline-flex items-center gap-1 rounded-lg font-medium max-w-[92%] leading-tight"
                  style={{
                    backgroundColor: isDark ? "rgba(255,255,255,0.15)" : "rgba(0,0,0,0.06)",
                    color: subTextColor,
                    fontSize: `${wifiFontSizeV}px`,
                    padding: `${badgePadY}px ${badgePadX}px`,
                  }}
                >
                  <Wifi size={Math.round(8.5 * k)} className="shrink-0" />
                  <span style={{ ...twoLineClamp, minWidth: 0 }}>{wifiInfo}</span>
                </span>
              )}

              {!wifiInfo && cleanLink && (
                <span
                  className="rounded-lg font-medium opacity-85 max-w-[92%] leading-tight"
                  style={{
                    backgroundColor: isDark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.05)",
                    color: subTextColor,
                    fontSize: `${linkFontSizeV}px`,
                    padding: `${badgePadY}px ${badgePadX}px`,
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

/** Largura de referência (px) do cartão na tela - usada para o print em tamanho físico. */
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

// Tela frontal do display de mesa: logo grande, nome e frase bonita combinando
// com o mesmo fundo/moldura temática do verso (onde fica o QR Code).
export function FrontCard({
  restaurantName,
  style,
  logoSrc,
  tableNumber,
  className = "",
}: {
  restaurantName: string;
  style: QrStyle;
  logoSrc?: string | null;
  tableNumber?: number;
  className?: string;
}) {
  const displayFormat: QrDisplayFormat = style.displayFormat || "tstand";
  const dims = DISPLAY_FORMAT_DIMENSIONS[displayFormat] || DISPLAY_FORMAT_DIMENSIONS.tstand;
  const isSquare = displayFormat === "quadrado";
  const isCompact = displayFormat === "compacto";
  const isA5 = displayFormat === "a5";
  const colors = frameTextColors(style.frame, style.fg);
  const phrase = style.frontPhrase?.trim() || "Sabores preparados na hora para você";

  const padClass = isSquare ? "p-3.5" : isCompact ? "p-3.5" : isA5 ? "p-8" : "p-5";
  const gapClass = isSquare ? "gap-1.5" : isCompact ? "gap-2" : isA5 ? "gap-4" : "gap-2.5";
  const logoClass = isSquare
    ? "h-11 w-11 p-1"
    : isCompact
      ? "h-12 w-12 p-1"
      : isA5
        ? "h-24 w-24 p-2"
        : "h-16 w-16 p-1.5";
  const iconFallbackClass = isSquare
    ? "h-11 w-11"
    : isCompact
      ? "h-12 w-12"
      : isA5
        ? "h-20 w-20"
        : "h-14 w-14";
  const iconSize = isSquare ? 20 : isCompact ? 22 : isA5 ? 34 : 26;
  const titleClass = isSquare
    ? "text-[13px] leading-tight"
    : isCompact
      ? "text-[14px] leading-tight"
      : isA5
        ? "text-[24px] leading-tight"
        : "text-[17px] leading-tight";
  const phraseClass = isSquare
    ? "max-w-[145px] text-[9.5px] leading-3.5 line-clamp-2"
    : isCompact
      ? "max-w-[125px] text-[9.5px] leading-3.5 line-clamp-2"
      : isA5
        ? "max-w-[210px] text-[13px] leading-5 line-clamp-3"
        : "max-w-[165px] text-[11px] leading-4 line-clamp-3";
  const badgeClass = isSquare
    ? "mt-0.5 px-2.5 py-0.5 text-[9px]"
    : isCompact
      ? "mt-0.5 px-2.5 py-0.5 text-[9px]"
      : isA5
        ? "mt-2 px-4 py-1 text-[11px]"
        : "mt-1 px-3 py-0.5 text-[10px]";

  return (
    <div
      className={`relative flex w-full flex-col items-center justify-center overflow-hidden rounded-2xl border border-[#e3e8e0] bg-white text-center shadow-lg ${padClass} ${className}`}
      style={{
        fontFamily: qrFontStack(style.font),
        aspectRatio: `${dims.widthMm} / ${dims.heightMm}`,
      }}
    >
      <FrameBackground
        frame={style.frame}
        fg={style.fg}
        customFrameImage={style.customFrameImage}
      />
      <div className={`relative z-10 flex max-w-full flex-col items-center ${gapClass}`}>
        {logoSrc ? (
          <div
            className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-white/70 bg-white shadow-md ${logoClass}`}
          >
            <img
              src={logoSrc}
              alt={restaurantName}
              className="h-full w-full rounded-full object-contain"
              crossOrigin="anonymous"
            />
          </div>
        ) : (
          <div
            className={`flex shrink-0 items-center justify-center rounded-full shadow-md ${iconFallbackClass}`}
            style={{ backgroundColor: colors.badgeBg, color: colors.badgeText }}
          >
            <Utensils size={iconSize} />
          </div>
        )}
        <h3
          className={`max-w-full px-1 font-black tracking-[-0.02em] line-clamp-2 ${titleClass}`}
          style={{ color: colors.primary }}
        >
          {restaurantName || "Seu Restaurante"}
        </h3>
        <div
          className={`h-0.5 rounded-full opacity-60 ${isSquare || isCompact ? "w-8" : "w-12"}`}
          style={{ backgroundColor: colors.secondary }}
        />
        <p className={`font-medium ${phraseClass}`} style={{ color: colors.secondary }}>
          {phrase}
        </p>
        {tableNumber !== undefined && (
          <span
            className={`inline-flex rounded-full font-black uppercase tracking-[0.08em] ${badgeClass}`}
            style={{ backgroundColor: colors.badgeBg, color: colors.badgeText }}
          >
            Mesa {String(tableNumber).padStart(2, "0")}
          </span>
        )}
      </div>
    </div>
  );
}
