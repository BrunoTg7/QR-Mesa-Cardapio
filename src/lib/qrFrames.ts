import type { QrFrame } from "../data";

/**
 * Tema de texto de cada moldura — define a cor do nome, do subtítulo e do
 * rodapé do cartão (e a cor primária/secundária no canvas).
 *
 *  - default  → texto na cor da casa (fundo claro)
 *  - dark     → texto branco (fundo escuro)
 *  - vintage  → texto sépia (papel antigo)
 *  - neon     → ciano/magenta (cyber neon)
 */
export type FrameTone = "default" | "dark" | "vintage" | "neon";

export type FrameMeta = {
  label: string;
  desc: string;
  sampleBg: string;
  tone: FrameTone;
};

export const FRAME_META: Record<QrFrame, FrameMeta> = {
  nenhuma: {
    label: "Minimalista",
    desc: "Borda limpa e contemporânea",
    sampleBg: "#f8f8f5",
    tone: "default",
  },
  solido: {
    label: "Sólido",
    desc: "Cor da casa em destaque com relevo",
    sampleBg: "#1e4433",
    tone: "dark",
  },
  floral: {
    label: "Bistrô Floral",
    desc: "Arabescos botânicos ricos & linho francês",
    sampleBg: "#fbf7f0",
    tone: "default",
  },
  madeira: {
    label: "Rústico Madeira",
    desc: "Textura nobre de carvalho & steakhouse",
    sampleBg: "#422915",
    tone: "dark",
  },
  tropical: {
    label: "Tropical Sunset",
    desc: "Folhagens em tons esmeralda vivos",
    sampleBg: "#0e3722",
    tone: "dark",
  },
  neon: {
    label: "Cyber Neon",
    desc: "Glow ciano & magenta com HUD sci-fi",
    sampleBg: "#050711",
    tone: "neon",
  },
  dourado: {
    label: "Ouro Elegance",
    desc: "Filetes dourados para alta gastronomia",
    sampleBg: "#1a1b20",
    tone: "dark",
  },
  vintage: {
    label: "Vintage Retrô",
    desc: "Selo de cervejaria & cantoneiras clássicas",
    sampleBg: "#f4ece0",
    tone: "vintage",
  },
  "minimalista-dark": {
    label: "Minimalista Dark",
    desc: "Fundo escuro com QR branco",
    sampleBg: "#1a1a1a",
    tone: "dark",
  },
  "gradiente-suave": {
    label: "Gradiente Suave",
    desc: "Cores pastel com transição suave",
    sampleBg: "linear-gradient(135deg, #fbc2eb 0%, #a6c1ee 100%)",
    tone: "default",
  },
  geometrico: {
    label: "Geométrico Moderno",
    desc: "Formas geométricas abstratas",
    sampleBg: "#e0e0e0",
    tone: "default",
  },
  marble: {
    label: "Marble Elegante",
    desc: "Textura de mármore com detalhes dourados",
    sampleBg: "#f5f5f5",
    tone: "default",
  },
  "paper-craft": {
    label: "Paper Craft",
    desc: "Estilo papel reciclado com bordas irregulares",
    sampleBg: "#f4f1e8",
    tone: "default",
  },
  glassmorphism: {
    label: "Glassmorphism",
    desc: "Efeito vidro fosco com blur",
    sampleBg: "rgba(255,255,255,0.2)",
    tone: "default",
  },
  "neon-gradient": {
    label: "Neon Gradient",
    desc: "Cores neon com gradiente vibrante",
    sampleBg: "linear-gradient(135deg, #ff00cc 0%, #3333ff 100%)",
    tone: "dark",
  },
  watercolor: {
    label: "Watercolor",
    desc: "Aquarela suave com cores orgânicas",
    sampleBg: "#e8f4f8",
    tone: "default",
  },
  industrial: {
    label: "Industrial",
    desc: "Estilo industrial com metal e concreto",
    sampleBg: "#3a3a3a",
    tone: "dark",
  },
  "vintage-paper": {
    label: "Vintage Paper",
    desc: "Papel envelhecido com bordas queimadas",
    sampleBg: "#e8dcc4",
    tone: "vintage",
  },
  holografico: {
    label: "Holográfico",
    desc: "Efeito holográfico com mudança de cor",
    sampleBg: "linear-gradient(135deg, #ff6ec4 0%, #7873f5 100%)",
    tone: "dark",
  },
  "minimal-line": {
    label: "Minimal Line",
    desc: "Apenas linhas finas delimitando o QR",
    sampleBg: "#ffffff",
    tone: "default",
  },
};

export function frameTone(frame: QrFrame): FrameTone {
  return FRAME_META[frame]?.tone ?? "default";
}

export function isDarkFrame(frame: QrFrame): boolean {
  return frameTone(frame) === "dark";
}

export function isVintageFrame(frame: QrFrame): boolean {
  return frameTone(frame) === "vintage";
}

export function isNeonFrame(frame: QrFrame): boolean {
  return frameTone(frame) === "neon";
}

/** Cores de texto do cartão conforme a moldura (usado no DOM e no canvas). */
export function frameTextColors(
  frame: QrFrame,
  fg: string,
): { primary: string; secondary: string; badgeBg: string; badgeText: string } {
  const tone = frameTone(frame);
  if (tone === "neon") {
    return {
      primary: "#00f0ff",
      secondary: "#ff007f",
      badgeBg: "#00f0ff",
      badgeText: "#050711",
    };
  }
  if (tone === "dark") {
    return {
      primary: "#ffffff",
      secondary: "rgba(255,255,255,0.85)",
      badgeBg: "rgba(255,255,255,0.22)",
      badgeText: "#ffffff",
    };
  }
  if (tone === "vintage") {
    return {
      primary: "#5c3814",
      secondary: "#7a4e22",
      badgeBg: "#7a4e22",
      badgeText: "#ffffff",
    };
  }
  return {
    primary: fg,
    secondary: "#445544",
    badgeBg: fg,
    badgeText: "#ffffff",
  };
}

// ---------------------------------------------------------------------------
// PINTURA NO CANVAS (exportação 300 DPI)
// ---------------------------------------------------------------------------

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

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * Desenha o fundo da moldura no canvas de exportação.
 * É a MESMA linguagem visual da prévia (DOM) — o dono precisa ver no preview
 * exatamente o que sai impresso.
 */
export function paintFrameCanvas(
  ctx: CanvasRenderingContext2D,
  frame: QrFrame,
  fg: string,
  W: number,
  H: number,
): void {
  const radius = Math.round(Math.min(W, H) * 0.032);
  const inset = Math.round(Math.min(W, H) * 0.032);

  // Base branca (o cartão nunca fica sem cor de fundo).
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  if (frame === "solido") {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, fg);
    grad.addColorStop(1, "#0d1f16");
    ctx.fillStyle = grad;
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
    ctx.lineWidth = Math.max(2, Math.round(W * 0.0035));
    roundRectPath(ctx, inset, inset, W - inset * 2, H - inset * 2, radius * 0.7);
    ctx.stroke();
    return;
  }

  if (frame === "floral") {
    ctx.fillStyle = "#fbf7f0";
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    ctx.strokeStyle = fg;
    ctx.lineWidth = Math.max(2, Math.round(W * 0.0035));
    ctx.globalAlpha = 0.55;
    roundRectPath(ctx, inset, inset, W - inset * 2, H - inset * 2, radius * 0.7);
    ctx.stroke();

    ctx.lineWidth = Math.max(1, Math.round(W * 0.0018));
    ctx.globalAlpha = 0.35;
    const inner = inset * 1.7;
    roundRectPath(ctx, inner, inner, W - inner * 2, H - inner * 2, radius * 0.5);
    ctx.stroke();
    ctx.globalAlpha = 1;

    const drawFlowerCorner = (cx: number, cy: number, flipX: number, flipY: number) => {
      const s = Math.min(W, H) * 0.035;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(flipX, flipY);
      ctx.strokeStyle = fg;
      ctx.fillStyle = fg;
      ctx.lineWidth = Math.max(1, Math.round(W * 0.0026));
      ctx.beginPath();
      ctx.arc(s, s, s * 0.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(s, s, s * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(s * 0.2, s);
      ctx.lineTo(s * 1.8, s);
      ctx.moveTo(s, s * 0.2);
      ctx.lineTo(s, s * 1.8);
      ctx.stroke();
      ctx.restore();
    };
    const c = inset * 1.7;
    drawFlowerCorner(c, c, 1, 1);
    drawFlowerCorner(W - c, c, -1, 1);
    drawFlowerCorner(c, H - c, 1, -1);
    drawFlowerCorner(W - c, H - c, -1, -1);
    return;
  }

  if (frame === "neon") {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#050711");
    grad.addColorStop(1, "#020307");
    ctx.fillStyle = grad;
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    ctx.strokeStyle = "#00f0ff";
    ctx.lineWidth = Math.max(3, Math.round(W * 0.005));
    ctx.shadowColor = "#00f0ff";
    ctx.shadowBlur = W * 0.016;
    roundRectPath(ctx, inset, inset, W - inset * 2, H - inset * 2, radius * 0.7);
    ctx.stroke();

    ctx.strokeStyle = "#ff007f";
    ctx.lineWidth = Math.max(1, Math.round(W * 0.0026));
    ctx.shadowColor = "#ff007f";
    ctx.shadowBlur = W * 0.012;
    const inner = inset * 1.6;
    roundRectPath(ctx, inner, inner, W - inner * 2, H - inner * 2, radius * 0.5);
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.strokeStyle = "#00f0ff";
    ctx.lineWidth = Math.max(3, Math.round(W * 0.006));
    const hud = Math.min(W, H) * 0.045;
    const corners: [number, number, number, number][] = [
      [inset, inset + hud, inset, inset],
      [inset, inset, inset + hud, inset],
      [W - inset - hud, inset, W - inset, inset],
      [W - inset, inset, W - inset, inset + hud],
      [inset, H - inset - hud, inset, H - inset],
      [inset, H - inset, inset + hud, H - inset],
      [W - inset - hud, H - inset, W - inset, H - inset],
      [W - inset, H - inset - hud, W - inset, H - inset],
    ];
    ctx.beginPath();
    for (const [x1, y1, x2, y2] of corners) {
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();
    return;
  }

  if (frame === "vintage") {
    ctx.fillStyle = "#f4ece0";
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    ctx.strokeStyle = "#7a4e22";
    ctx.lineWidth = Math.max(3, Math.round(W * 0.005));
    roundRectPath(ctx, inset, inset, W - inset * 2, H - inset * 2, radius * 0.6);
    ctx.stroke();

    ctx.lineWidth = Math.max(1, Math.round(W * 0.0022));
    ctx.setLineDash([W * 0.012, W * 0.008]);
    const inner = inset * 1.5;
    roundRectPath(ctx, inner, inner, W - inner * 2, H - inner * 2, radius * 0.45);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = "#7a4e22";
    const t = Math.min(W, H) * 0.022;
    const drawCornerTriangle = (x: number, y: number, dx: number, dy: number) => {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + dx * t, y);
      ctx.lineTo(x, y + dy * t);
      ctx.closePath();
      ctx.fill();
    };
    const c = inset * 1.6;
    drawCornerTriangle(c, c, 1, 1);
    drawCornerTriangle(W - c, c, -1, 1);
    drawCornerTriangle(c, H - c, 1, -1);
    drawCornerTriangle(W - c, H - c, -1, -1);
    return;
  }

  if (frame === "madeira") {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#422915");
    grad.addColorStop(1, "#281708");
    ctx.fillStyle = grad;
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    ctx.strokeStyle = "#a27844";
    ctx.lineWidth = Math.max(2, Math.round(W * 0.0035));
    ctx.globalAlpha = 0.6;
    roundRectPath(ctx, inset, inset, W - inset * 2, H - inset * 2, radius * 0.7);
    ctx.stroke();
    ctx.globalAlpha = 1;
    return;
  }

  if (frame === "tropical") {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#0e3722");
    grad.addColorStop(1, "#061c11");
    ctx.fillStyle = grad;
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    ctx.strokeStyle = "#10b981";
    ctx.lineWidth = Math.max(2, Math.round(W * 0.0035));
    ctx.globalAlpha = 0.5;
    roundRectPath(ctx, inset, inset, W - inset * 2, H - inset * 2, radius * 0.7);
    ctx.stroke();
    ctx.globalAlpha = 1;
    return;
  }

  if (frame === "dourado") {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#1a1b20");
    grad.addColorStop(1, "#0d0e12");
    ctx.fillStyle = grad;
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    ctx.strokeStyle = "#d4af37";
    ctx.lineWidth = Math.max(2, Math.round(W * 0.0042));
    roundRectPath(ctx, inset, inset, W - inset * 2, H - inset * 2, radius * 0.7);
    ctx.stroke();

    ctx.strokeStyle = "#f3e5ab";
    ctx.lineWidth = Math.max(1, Math.round(W * 0.0018));
    ctx.globalAlpha = 0.6;
    const inner = inset * 1.7;
    roundRectPath(ctx, inner, inner, W - inner * 2, H - inner * 2, radius * 0.5);
    ctx.stroke();
    ctx.globalAlpha = 1;
    return;
  }

  // ---- NOVAS MOLDURAS (12) ----

  if (frame === "minimalista-dark") {
    ctx.fillStyle = "#141414";
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.lineWidth = Math.max(1, Math.round(W * 0.002));
    roundRectPath(ctx, inset, inset, W - inset * 2, H - inset * 2, radius * 0.6);
    ctx.stroke();

    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = Math.max(2, Math.round(W * 0.003));
    const m = inset * 2.4;
    ctx.beginPath();
    ctx.moveTo(m, m + W * 0.05);
    ctx.lineTo(m, m);
    ctx.lineTo(m + W * 0.05, m);
    ctx.stroke();
    return;
  }

  if (frame === "gradiente-suave") {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#fbc2eb");
    grad.addColorStop(1, "#a6c1ee");
    ctx.fillStyle = grad;
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    ctx.strokeStyle = "rgba(255,255,255,0.75)";
    ctx.lineWidth = Math.max(2, Math.round(W * 0.003));
    roundRectPath(ctx, inset, inset, W - inset * 2, H - inset * 2, radius * 0.7);
    ctx.stroke();
    return;
  }

  if (frame === "geometrico") {
    ctx.fillStyle = "#f4f4f2";
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.strokeStyle = fg;
    ctx.lineWidth = Math.max(2, Math.round(W * 0.004));
    const s = Math.min(W, H);
    ctx.beginPath();
    ctx.moveTo(0, H * 0.22);
    ctx.lineTo(W * 0.28, 0);
    ctx.lineTo(W * 0.55, H * 0.3);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(W * 0.82, H * 0.18, s * 0.11, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(W * 0.62, H);
    ctx.lineTo(W * 0.86, H * 0.62);
    ctx.lineTo(W, H * 0.88);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = "rgba(0,0,0,0.10)";
    ctx.lineWidth = Math.max(1, Math.round(W * 0.002));
    roundRectPath(ctx, inset, inset, W - inset * 2, H - inset * 2, radius * 0.7);
    ctx.stroke();
    return;
  }

  if (frame === "marble") {
    ctx.fillStyle = "#f7f7f5";
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = "#cfd2ce";
    ctx.lineWidth = Math.max(1, Math.round(W * 0.0022));
    for (let i = 0; i < 5; i++) {
      const y = H * (0.16 + i * 0.18);
      ctx.beginPath();
      ctx.moveTo(-W * 0.05, y);
      ctx.bezierCurveTo(W * 0.3, y - H * 0.09, W * 0.55, y + H * 0.08, W * 1.05, y - H * 0.03);
      ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = "#d4af37";
    ctx.lineWidth = Math.max(1, Math.round(W * 0.0018));
    ctx.globalAlpha = 0.75;
    roundRectPath(ctx, inset, inset, W - inset * 2, H - inset * 2, radius * 0.7);
    ctx.stroke();
    ctx.globalAlpha = 1;
    return;
  }

  if (frame === "paper-craft") {
    ctx.fillStyle = "#f4f1e8";
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    // Bordas irregulares (recorte de papel)
    ctx.save();
    ctx.fillStyle = "#e9e4d6";
    ctx.beginPath();
    const step = W / 14;
    ctx.moveTo(0, 0);
    for (let x = 0; x <= W; x += step) {
      ctx.lineTo(x, (Math.sin(x / step) * 0.5 + 0.5) * H * 0.012);
    }
    ctx.lineTo(W, 0);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += step) {
      ctx.lineTo(x, H - (Math.cos(x / step) * 0.5 + 0.5) * H * 0.012);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Fibras do papel
    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.strokeStyle = "#9c947e";
    ctx.lineWidth = 1;
    for (let i = 0; i < 40; i++) {
      const x = (i * 97) % W;
      const y = (i * 173) % H;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + W * 0.02, y + H * 0.006);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (frame === "glassmorphism") {
    ctx.fillStyle = "#eef1f6";
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    const blobs: [number, number, number, string][] = [
      [W * 0.24, H * 0.2, Math.min(W, H) * 0.42, "rgba(255,138,180,0.55)"],
      [W * 0.78, H * 0.26, Math.min(W, H) * 0.38, "rgba(120,180,255,0.5)"],
      [W * 0.5, H * 0.82, Math.min(W, H) * 0.44, "rgba(170,140,255,0.45)"],
    ];
    for (const [x, y, r, color] of blobs) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, color);
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    ctx.fillStyle = "rgba(255,255,255,0.42)";
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = Math.max(2, Math.round(W * 0.0026));
    roundRectPath(ctx, inset, inset, W - inset * 2, H - inset * 2, radius * 0.7);
    ctx.stroke();
    return;
  }

  if (frame === "neon-gradient") {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#ff00cc");
    grad.addColorStop(0.55, "#8a2be2");
    grad.addColorStop(1, "#3333ff");
    ctx.fillStyle = grad;
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    ctx.strokeStyle = "rgba(255,255,255,0.55)";
    ctx.lineWidth = Math.max(2, Math.round(W * 0.003));
    ctx.shadowColor = "rgba(255,0,204,0.8)";
    ctx.shadowBlur = W * 0.018;
    roundRectPath(ctx, inset, inset, W - inset * 2, H - inset * 2, radius * 0.7);
    ctx.stroke();
    ctx.shadowBlur = 0;
    return;
  }

  if (frame === "watercolor") {
    ctx.fillStyle = "#f2fafd";
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    const blobs: [number, number, number, string][] = [
      [W * 0.3, H * 0.28, Math.min(W, H) * 0.36, "rgba(120,200,235,0.42)"],
      [W * 0.72, H * 0.4, Math.min(W, H) * 0.3, "rgba(150,220,190,0.4)"],
      [W * 0.45, H * 0.76, Math.min(W, H) * 0.33, "rgba(245,220,140,0.35)"],
    ];
    for (const [x, y, r, color] of blobs) {
      const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r);
      g.addColorStop(0, color);
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    ctx.strokeStyle = "rgba(90,130,150,0.25)";
    ctx.lineWidth = Math.max(1, Math.round(W * 0.0016));
    roundRectPath(ctx, inset, inset, W - inset * 2, H - inset * 2, radius * 0.7);
    ctx.stroke();
    return;
  }

  if (frame === "industrial") {
    ctx.fillStyle = "#3a3a3a";
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    // Faixas de metal escovado
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = "#ffffff";
    for (let y = 0; y < H; y += H * 0.06) {
      ctx.fillRect(0, y, W, H * 0.012);
    }
    ctx.restore();

    // Parafusos
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    const rivet = Math.min(W, H) * 0.012;
    for (const [x, y] of [
      [inset * 2, inset * 2],
      [W - inset * 2, inset * 2],
      [inset * 2, H - inset * 2],
      [W - inset * 2, H - inset * 2],
    ]) {
      ctx.beginPath();
      ctx.arc(x, y, rivet, 0, Math.PI * 2);
      ctx.fill();
    }

    // Faixa de perigo no canto
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, H - H * 0.035, W, H * 0.035);
    ctx.clip();
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = "#e0b23c";
    for (let x = -H; x < W + H; x += H * 0.06) {
      ctx.beginPath();
      ctx.moveTo(x, H);
      ctx.lineTo(x + H * 0.03, H);
      ctx.lineTo(x + H * 0.06, H - H * 0.035);
      ctx.lineTo(x + H * 0.03, H - H * 0.035);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.lineWidth = Math.max(1, Math.round(W * 0.002));
    roundRectPath(ctx, inset, inset, W - inset * 2, H - inset * 2, radius * 0.7);
    ctx.stroke();
    return;
  }

  if (frame === "vintage-paper") {
    ctx.fillStyle = "#e8dcc4";
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    // Bordas queimadas (vinheta quente)
    const vignette = ctx.createRadialGradient(
      W / 2,
      H / 2,
      Math.min(W, H) * 0.25,
      W / 2,
      H / 2,
      Math.max(W, H) * 0.72,
    );
    vignette.addColorStop(0, "rgba(120,70,30,0)");
    vignette.addColorStop(1, "rgba(120,70,30,0.38)");
    ctx.fillStyle = vignette;
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    // Manchas de idade
    ctx.save();
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = "#8a5a2b";
    for (let i = 0; i < 12; i++) {
      const x = (i * 131) % W;
      const y = (i * 197) % H;
      const r = Math.min(W, H) * (0.01 + (i % 3) * 0.006);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    ctx.strokeStyle = "rgba(122,78,34,0.55)";
    ctx.lineWidth = Math.max(1, Math.round(W * 0.0018));
    roundRectPath(ctx, inset, inset, W - inset * 2, H - inset * 2, radius * 0.7);
    ctx.stroke();
    return;
  }

  if (frame === "holografico") {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, "#ff6ec4");
    grad.addColorStop(0.5, "#7873f5");
    grad.addColorStop(1, "#4fd8ff");
    ctx.fillStyle = grad;
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    // Brilho iridescente diagonal
    const sheen = ctx.createLinearGradient(0, H, W, 0);
    sheen.addColorStop(0, "rgba(255,255,255,0)");
    sheen.addColorStop(0.45, "rgba(255,255,255,0.28)");
    sheen.addColorStop(0.55, "rgba(255,255,255,0)");
    ctx.fillStyle = sheen;
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    ctx.strokeStyle = "rgba(255,255,255,0.65)";
    ctx.lineWidth = Math.max(2, Math.round(W * 0.0028));
    roundRectPath(ctx, inset, inset, W - inset * 2, H - inset * 2, radius * 0.7);
    ctx.stroke();
    return;
  }

  if (frame === "minimal-line") {
    ctx.fillStyle = "#ffffff";
    roundRectPath(ctx, 0, 0, W, H, radius);
    ctx.fill();

    ctx.strokeStyle = "rgba(0,0,0,0.16)";
    ctx.lineWidth = Math.max(1, Math.round(W * 0.0014));
    roundRectPath(ctx, inset, inset, W - inset * 2, H - inset * 2, radius * 0.7);
    ctx.stroke();

    const inner = inset * 1.6;
    ctx.strokeStyle = fg;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = Math.max(1, Math.round(W * 0.0012));
    roundRectPath(ctx, inner, inner, W - inner * 2, H - inner * 2, radius * 0.5);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Marca central fina
    ctx.strokeStyle = fg;
    ctx.globalAlpha = 0.25;
    ctx.lineWidth = Math.max(1, Math.round(W * 0.001));
    ctx.beginPath();
    ctx.moveTo(W * 0.2, H * 0.5);
    ctx.lineTo(W * 0.8, H * 0.5);
    ctx.stroke();
    ctx.globalAlpha = 1;
    return;
  }

  // Minimalista / nenhuma
  ctx.fillStyle = "#ffffff";
  roundRectPath(ctx, 0, 0, W, H, radius);
  ctx.fill();
  ctx.strokeStyle = "#e0e5dd";
  ctx.lineWidth = Math.max(2, Math.round(W * 0.0035));
  roundRectPath(ctx, inset * 0.85, inset * 0.85, W - inset * 1.7, H - inset * 1.7, radius * 0.7);
  ctx.stroke();
}

/** Escurece/clareia uma cor hex (usado nos detalhes das molduras). */
export function tint(hex: string, percent: number): string {
  return adjustBrightness(hex, percent);
}

/**
 * Cor-assinatura das molduras temáticas escuras (a mesma pintada em
 * paintFrameCanvas). Cada uma vira o acento das páginas internas do PDF do
 * cardápio via frameAccent.
 */
const FRAME_SIGNATURES: Partial<Record<QrFrame, string>> = {
  madeira: "#a27844",
  tropical: "#10b981",
  neon: "#00f0ff",
  dourado: "#d4af37",
  vintage: "#7a4e22",
  "vintage-paper": "#7a4e22",
  "neon-gradient": "#8a2be2",
  holografico: "#7873f5",
  marble: "#d4af37",
  watercolor: "#5a8296",
  "paper-craft": "#8a8069",
  industrial: "#e0b23c",
  "minimalista-dark": "#8a8a8a",
};

/**
 * Cor de acento legível em papel branco para as páginas internas do PDF do
 * cardápio (spec 2026-12-23): molduras com cor-assinatura escurecem a própria
 * cor (tint -30) para o texto/linha não sumir no branco; o tom "default"
 * (nenhuma, solido, floral…) usa a cor da casa verbatim.
 */
export function frameAccent(frame: QrFrame, fg: string): string {
  const signature = FRAME_SIGNATURES[frame];
  return signature ? tint(signature, -30) : fg;
}
