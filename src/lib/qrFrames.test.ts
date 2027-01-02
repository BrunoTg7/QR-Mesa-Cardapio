// frameAccent: cor de acento legível em papel branco para as páginas internas
// do PDF do cardápio. Molduras com cor-assinatura escurecem a própria cor
// (tint -30); o tom "default" usa a cor da casa - e o readableOnLight
// escurece qualquer valor CLARO (o seletor do QR aceita qualquer hex) até o
// acento sobreviver ao papel branco (limiar 0,30 = piso do neon #00a4b3).
import { describe, expect, it } from "vitest";
import { QR_FRAME_VALUES } from "../data";
import { frameAccent, readableOnLight } from "./qrFrames";
import { luminance } from "./theme";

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

  it("cor da casa CLARA é escurecida para o papel sobreviver", () => {
    const gold = frameAccent("nenhuma", "#ffd700");
    expect(gold).not.toBe("#ffd700");
    expect(luminance(gold)).toBeLessThanOrEqual(0.3);
    // O neon (#00a4b3, luminância 0,298) segue verbatim - é o piso fixado.
    expect(frameAccent("neon", FG)).toBe("#00a4b3");
  });
});

describe("readableOnLight", () => {
  it("escurece cores claras até luminância ≤ 0,3 (hex válido)", () => {
    for (const hex of ["#ffffff", "#ffe9a8", "#c8963e", "#ffd700"]) {
      const out = readableOnLight(hex);
      expect(out).toMatch(/^#[0-9a-f]{6}$/i);
      expect(luminance(out)).toBeLessThanOrEqual(0.3);
      expect(out).not.toBe(hex);
    }
  });

  it("mantém escuras intactas e não entra em loop com lixo", () => {
    expect(readableOnLight("#1e4433")).toBe("#1e4433");
    expect(readableOnLight("#886300")).toBe("#886300");
    expect(readableOnLight("lixo")).toBe("lixo"); // luminance NaN → sem volta
  });
});
