// frameAccent: cor de acento legível em papel branco para as páginas internas
// do PDF do cardápio. Molduras com cor-assinatura escurecem a própria cor
// (tint -30); o tom "default" usa a cor da casa verbatim.
import { describe, expect, it } from "vitest";
import { QR_FRAME_VALUES } from "../data";
import { frameAccent } from "./qrFrames";

const FG = "#1e4433";

describe("frameAccent", () => {
  it("devolve hex válido para todas as molduras", () => {
    for (const frame of QR_FRAME_VALUES) {
      expect(frameAccent(frame, FG)).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it("tom default usa a cor da casa verbatim", () => {
    for (const frame of [
      "nenhuma",
      "solido",
      "floral",
      "gradiente-suave",
      "geometrico",
      "glassmorphism",
      "minimal-line",
    ] as const) {
      expect(frameAccent(frame, FG)).toBe(FG);
    }
  });

  it("molduras com assinatura escurecem a cor própria (tint -30)", () => {
    expect(frameAccent("madeira", FG)).toBe("#562c00"); // #a27844
    expect(frameAccent("dourado", FG)).toBe("#886300"); // #d4af37
    expect(frameAccent("neon", FG)).toBe("#00a4b3"); // #00f0ff
  });
});
