// Fonte única de arte vetorial (SVG) das 20 molduras temáticas de QR Code.
// Usada tanto na prévia (DOM) quanto na exportação PNG/PDF 300 DPI (Canvas) —
// garantindo 100% de fidelidade entre o que aparece na tela e o arquivo baixado.
import type { QrFrame } from "../data";
import { THEMED_FRAME_PALETTES } from "./qrFrames";

function innerArtwork(frame: QrFrame): string {
  switch (frame) {
    case "sakura-floral": {
      const flowers = [
        [28, 24, 1],
        [58, 30, 0.85],
        [92, 49, 0.9],
        [166, 232, 1.15],
        [34, 258, 0.95],
        [158, 66, 0.65],
      ]
        .map(([cx, cy, s]) => {
          const petals = [0, 72, 144, 216, 288]
            .map(
              (a) =>
                `<ellipse cx="0" cy="-8" rx="4.8" ry="8" fill="#f9a8c9" stroke="#be3e6c" stroke-width="0.6" opacity="0.82" transform="rotate(${a})"/>`,
            )
            .join("");
          return `<g transform="translate(${cx} ${cy}) scale(${s})">${petals}<circle r="3" fill="#ffe1ed" stroke="#be3e6c" stroke-width="0.7"/></g>`;
        })
        .join("");
      const floating = [
        [142, 128, 22],
        [18, 152, -30],
        [176, 174, 48],
        [78, 272, 18],
      ]
        .map(
          ([x, y, r]) =>
            `<ellipse cx="${x}" cy="${y}" rx="6" ry="3" fill="#f472b6" opacity="0.35" transform="rotate(${r} ${x} ${y})"/>`,
        )
        .join("");
      return `<path d="M -10 26 Q 48 16 95 52 Q 112 64 134 58" fill="none" stroke="#7c4a58" stroke-width="2.4" stroke-linecap="round" opacity="0.55"/>${flowers}${floating}`;
    }

    case "jardim-rosas":
      return [
        [26, 28, 1.1],
        [176, 26, 0.95],
        [28, 274, 1],
        [174, 272, 1.15],
      ]
        .map(
          ([cx, cy, s]) =>
            `<g transform="translate(${cx} ${cy}) scale(${s})">
              <ellipse cx="-14" cy="6" rx="10" ry="5" fill="#4d7c5c" opacity="0.45" transform="rotate(-25 -14 6)"/>
              <ellipse cx="14" cy="-6" rx="10" ry="5" fill="#4d7c5c" opacity="0.45" transform="rotate(20 14 -6)"/>
              <circle r="15" fill="#e87998" opacity="0.55"/>
              <circle r="10.5" fill="#c84b6e" opacity="0.65"/>
              <circle r="6" fill="#9f2a4c" opacity="0.78"/>
              <path d="M -3 0 A 3 3 0 1 1 3 0" fill="none" stroke="#ffdce6" stroke-width="1.2"/>
            </g>`,
        )
        .join("");

    case "girassol-verao":
      return [
        [24, 30, 1.1],
        [178, 266, 1.2],
        [180, 38, 0.72],
      ]
        .map(([cx, cy, s]) => {
          const petals = Array.from({ length: 12 }, (_, k) => k * 30)
            .map(
              (a) =>
                `<ellipse cx="0" cy="-14" rx="4" ry="9.5" fill="#f59e0b" stroke="#b45309" stroke-width="0.6" opacity="0.82" transform="rotate(${a})"/>`,
            )
            .join("");
          return `<g transform="translate(${cx} ${cy}) scale(${s})">${petals}<circle r="8.5" fill="#5c3415"/><circle r="5" fill="#3f220d" opacity="0.75"/></g>`;
        })
        .join("");

    case "botanica-lavanda": {
      const sprigs = [
        [20, 290, -10],
        [182, 290, 12],
      ]
        .map(([x, y, rot]) => {
          const buds = [-35, -50, -65, -80, -95, -110]
            .map(
              (dy) =>
                `<ellipse cx="-5" cy="${dy}" rx="4.2" ry="6.5" fill="#8b5cf6" opacity="0.62"/><ellipse cx="5" cy="${dy - 4}" rx="4.2" ry="6.5" fill="#a78bfa" opacity="0.68"/>`,
            )
            .join("");
          return `<g transform="translate(${x} ${y}) rotate(${rot})"><line x1="0" y1="0" x2="0" y2="-115" stroke="#5c7d5f" stroke-width="2.2" opacity="0.6"/>${buds}</g>`;
        })
        .join("");
      return `${sprigs}<circle cx="176" cy="34" r="32" fill="#c4b5fd" opacity="0.22"/><circle cx="24" cy="40" r="26" fill="#a78bfa" opacity="0.18"/>`;
    }

    case "gamer-rgb": {
      const vLines = [25, 50, 75, 100, 125, 150, 175]
        .map((x) => `<line x1="${x}" y1="0" x2="${x}" y2="300"/>`)
        .join("");
      const hLines = [30, 60, 90, 120, 150, 180, 210, 240, 270]
        .map((y) => `<line x1="0" y1="${y}" x2="200" y2="${y}"/>`)
        .join("");
      return `<g stroke="#22d3ee" stroke-width="0.45" opacity="0.18">${vLines}${hLines}</g>
        <polygon points="-20,250 130,0 165,0 -20,290" fill="#a855f7" opacity="0.16"/>
        <polygon points="40,300 220,40 220,90 85,300" fill="#22d3ee" opacity="0.14"/>
        <g transform="translate(100 254)" opacity="0.24" fill="none" stroke="#22d3ee" stroke-width="2">
          <rect x="-24" y="-11" width="48" height="22" rx="11"/>
          <path d="M -14 0 h 8 M -10 -4 v 8"/>
          <circle cx="11" cy="-3" r="1.8" fill="#a855f7"/>
          <circle cx="15" cy="2" r="1.8" fill="#22d3ee"/>
        </g>`;
    }

    case "arcade-retro": {
      const bars = [170, 182, 194, 206, 218, 230]
        .map((y) => `<rect x="40" y="${y}" width="120" height="3" fill="#1b0b2e" opacity="0.55"/>`)
        .join("");
      return `<circle cx="100" cy="210" r="56" fill="#ff007f" opacity="0.24"/>${bars}
        <g stroke="#00f0ff" stroke-width="0.9" opacity="0.32">
          <line x1="0" y1="220" x2="200" y2="220"/><line x1="0" y1="242" x2="200" y2="242"/><line x1="0" y1="268" x2="200" y2="268"/>
          <line x1="100" y1="215" x2="0" y2="300"/><line x1="100" y1="215" x2="55" y2="300"/><line x1="100" y1="215" x2="100" y2="300"/>
          <line x1="100" y1="215" x2="145" y2="300"/><line x1="100" y1="215" x2="200" y2="300"/>
        </g>`;
    }

    case "pixel-quest":
      return `<g fill="#34d399" opacity="0.3">${[
        [8, 8],
        [18, 8],
        [8, 18],
        [182, 8],
        [172, 8],
        [182, 18],
        [8, 282],
        [18, 282],
        [8, 272],
        [182, 282],
        [172, 282],
        [182, 272],
      ]
        .map(([x, y]) => `<rect x="${x}" y="${y}" width="10" height="10"/>`)
        .join("")}${[
        [34, 48],
        [162, 56],
        [42, 240],
        [154, 228],
      ]
        .map(([x, y]) => `<rect x="${x}" y="${y}" width="8" height="8" fill="#10b981" opacity="0.55"/>`)
        .join("")}</g>`;

    case "cyber-esports":
      return `<g fill="none" stroke="#38bdf8" stroke-width="1.4" opacity="0.34">
        <polyline points="-10,90 22,120 -10,150"/><polyline points="210,90 178,120 210,150"/>
        <polygon points="100,14 114,22 114,38 100,46 86,38 86,22" opacity="0.6"/>
        <polygon points="100,254 114,262 114,278 100,286 86,278 86,262" opacity="0.6"/>
        <line x1="18" y1="60" x2="182" y2="20" stroke-opacity="0.16"/><line x1="18" y1="280" x2="182" y2="240" stroke-opacity="0.16"/>
      </g>`;

    case "burger-grill":
      return `<path d="M 0 300 Q 32 238 66 266 Q 100 218 134 264 Q 168 232 200 278 L 200 300 Z" fill="#f59e0b" opacity="0.28"/>
        <path d="M 0 300 Q 42 254 88 278 Q 132 246 168 272 Q 186 260 200 282 L 200 300 Z" fill="#ea580c" opacity="0.34"/>
        <circle cx="38" cy="240" r="2.2" fill="#fde047" opacity="0.6"/><circle cx="164" cy="224" r="2.6" fill="#fb923c" opacity="0.65"/><circle cx="112" cy="208" r="1.8" fill="#fde047" opacity="0.55"/>`;

    case "pizza-italiana":
      return `<rect x="0" y="0" width="12" height="300" fill="#15803d" opacity="0.82"/>
        <rect x="12" y="0" width="10" height="300" fill="#ffffff" opacity="0.9"/>
        <rect x="22" y="0" width="10" height="300" fill="#b91c1c" opacity="0.82"/>
        <rect x="188" y="0" width="12" height="300" fill="#b91c1c" opacity="0.82"/>
        <rect x="178" y="0" width="10" height="300" fill="#ffffff" opacity="0.9"/>
        <rect x="168" y="0" width="10" height="300" fill="#15803d" opacity="0.82"/>
        <circle cx="100" cy="40" r="28" fill="#b91c1c" opacity="0.08"/>`;

    case "sushi-zen": {
      const waves = [0, 1, 2, 3, 4]
        .flatMap((row) =>
          [0, 1, 2, 3, 4].map(
            (col) =>
              `<circle cx="${col * 46 + (row % 2 ? 23 : 0)}" cy="${246 + row * 14}" r="18" fill="none" stroke="#fca5a5" stroke-width="1" opacity="0.2"/>`,
          ),
        )
        .join("");
      return `<circle cx="100" cy="148" r="68" fill="#dc2626" opacity="0.22"/>${waves}`;
    }

    case "cafe-artesanal":
      return `<g fill="none" stroke="#6f4e37" stroke-linecap="round">
        <path d="M 38 66 Q 28 48 42 34 Q 54 20 44 8" stroke-width="2.2" opacity="0.24"/>
        <path d="M 56 68 Q 48 52 58 38" stroke-width="1.8" opacity="0.2"/>
        <path d="M 156 276 Q 146 258 160 244 Q 172 230 162 216" stroke-width="2.2" opacity="0.24"/>
        ${[
          [166, 44, -28],
          [30, 260, 32],
          [172, 168, 15],
        ]
          .map(
            ([x, y, r]) =>
              `<g transform="translate(${x} ${y}) rotate(${r})" opacity="0.28"><ellipse rx="10" ry="14" fill="#6f4e37"/><path d="M 0 -13 Q 4 0 0 13" stroke="#f7efe6" stroke-width="1.8"/></g>`,
          )
          .join("")}
      </g>`;

    case "churrasco-brasa":
      return `<path d="M 0 300 Q 25 220 58 258 Q 92 204 128 254 Q 162 216 200 264 L 200 300 Z" fill="#ea580c" opacity="0.34"/>
        ${[
          [26, 232, 3],
          [62, 206, 2.2],
          [104, 190, 2.8],
          [148, 212, 2.4],
          [178, 236, 3],
        ]
          .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fdba74" opacity="0.65"/>`)
          .join("")}`;

    case "acai-tropical":
      return `<path d="M 0 244 Q 50 220 100 244 T 200 244 L 200 300 L 0 300 Z" fill="#a21caf" opacity="0.36"/>
        ${[
          [28, 36, 16],
          [172, 54, 12],
          [42, 266, 18],
          [158, 258, 14],
        ]
          .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#f0abfc" opacity="0.24"/>`)
          .join("")}`;

    case "padaria-francesa":
      return `<g stroke="#b45309" fill="none" opacity="0.3">${[
        [22, 286, -12],
        [178, 286, 12],
      ]
        .map(([x, y, r]) => {
          const grains = [-26, -42, -58, -74]
            .map(
              (dy) =>
                `<ellipse cx="-6" cy="${dy}" rx="4" ry="8" fill="#d97706" transform="rotate(-25 -6 ${dy})"/><ellipse cx="6" cy="${dy - 4}" rx="4" ry="8" fill="#f59e0b" transform="rotate(25 6 ${dy - 4})"/>`,
            )
            .join("");
          return `<g transform="translate(${x} ${y}) rotate(${r})"><line x1="0" y1="0" x2="0" y2="-92" stroke-width="2"/>${grains}</g>`;
        })
        .join("")}</g>`;

    case "pub-cerveja":
      return `<path d="M 0 248 Q 50 232 100 248 T 200 248 L 200 300 L 0 300 Z" fill="#eab308" opacity="0.24"/>
        ${[
          [34, 226, 4.5],
          [68, 200, 3],
          [122, 214, 5],
          [156, 186, 3.2],
          [176, 232, 4],
          [48, 260, 6],
        ]
          .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fef08a" opacity="0.45"/>`)
          .join("")}`;

    case "mexicana-fiesta":
      return `<polyline points="0,24 14,10 28,24 42,10 56,24 70,10 84,24 98,10 112,24 126,10 140,24 154,10 168,24 182,10 200,24" fill="none" stroke="#fde047" stroke-width="4" opacity="0.55"/>
        <polyline points="0,276 14,290 28,276 42,290 56,276 70,290 84,276 98,290 112,276 126,290 140,276 154,290 168,276 182,290 200,276" fill="none" stroke="#fde047" stroke-width="4" opacity="0.55"/>
        <rect x="0" y="34" width="200" height="5" fill="#10b981" opacity="0.55"/>
        <rect x="0" y="261" width="200" height="5" fill="#10b981" opacity="0.55"/>`;

    case "sorveteria-pastel":
      return [
        [22, 34, 25, "#ec4899"],
        [172, 42, -32, "#14b8a6"],
        [34, 260, 48, "#f59e0b"],
        [164, 254, -18, "#8b5cf6"],
        [100, 18, 12, "#14b8a6"],
        [96, 282, -24, "#ec4899"],
        [18, 146, 62, "#f59e0b"],
        [184, 152, -45, "#ec4899"],
      ]
        .map(
          ([x, y, r, color]) =>
            `<rect x="${x}" y="${y}" width="14" height="4.8" rx="2.4" fill="${color}" opacity="0.52" transform="rotate(${r} ${x} ${y})"/>`,
        )
        .join("");

    case "wine-bar":
      return `<g fill="none" stroke="#d4af37">
        <ellipse cx="100" cy="150" rx="84" ry="126" stroke-width="1.2" opacity="0.48"/>
        <circle cx="176" cy="248" r="34" stroke-width="2.4" opacity="0.22"/>
        <circle cx="24" cy="48" r="24" stroke-width="2" opacity="0.18"/>
      </g>`;

    case "bistro-azul":
      return `<g fill="none" stroke="#bae6fd" stroke-width="1.1" opacity="0.3">
        ${[0, 1, 2, 3]
          .map(
            (i) =>
              `<polygon points="${25 + i * 50},10 ${37 + i * 50},22 ${25 + i * 50},34 ${13 + i * 50},22"/><polygon points="${25 + i * 50},266 ${37 + i * 50},278 ${25 + i * 50},290 ${13 + i * 50},278"/>`,
          )
          .join("")}
        <circle cx="100" cy="150" r="88" stroke-dasharray="4 6" opacity="0.26"/>
      </g>`;

    default:
      return "";
  }
}

/** Gera o SVG completo da moldura temática (idêntico na prévia e no PNG/PDF). */
export function buildThemedFrameSvg(frame: QrFrame, width = 200, height = 300): string | null {
  const palette = THEMED_FRAME_PALETTES[frame];
  if (!palette) return null;
  const rx = 10;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 200 300" preserveAspectRatio="none">
    <defs>
      <linearGradient id="bg-${frame}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${palette.from}"/>
        <stop offset="100%" stop-color="${palette.to}"/>
      </linearGradient>
      <radialGradient id="glow-${frame}" cx="50%" cy="45%" r="65%">
        <stop offset="0%" stop-color="${palette.accent}" stop-opacity="0.24"/>
        <stop offset="100%" stop-color="${palette.to}" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="200" height="300" rx="${rx}" fill="url(#bg-${frame})"/>
    <rect width="200" height="300" rx="${rx}" fill="url(#glow-${frame})"/>
    ${innerArtwork(frame)}
    <rect x="6" y="6" width="188" height="288" rx="9" fill="none" stroke="${palette.border}" stroke-width="2"/>
    <rect x="11" y="11" width="178" height="278" rx="7" fill="none" stroke="${palette.accent}" stroke-width="1" stroke-opacity="0.42"/>
  </svg>`;
}
