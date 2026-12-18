// Estúdio de QR Code — catálogo de molduras/modelos, ajustes finos e pacote ZIP.
//
// Regressões cobertas aqui:
//  1. normalizeQrStyle precisa ACEITAR todas as molduras (20) e todos os
//     modelos de QR (12). Antes o filtro era uma lista inline antiga: a
//     moldura salva no banco voltava ao padrão ao recarregar a página.
//  2. Os ajustes finos (tamanho/posição do QR e fonte) precisam sobreviver
//     à normalização, com clamp nos limites.
//  3. Todo modelo/moldura novo precisa ter identidade visual própria
//     (getQrVisual / frameTextColors) — senão o cartão sai em branco.
//  4. O ZIP gerado precisa ser um PKZIP válido (assinaturas + CRC).
import { describe, expect, it } from "vitest";
import {
  defaultQrStyle,
  normalizeQrStyle,
  QR_DOTS_VALUES,
  QR_FRAME_VALUES,
  QR_FONT_OPTIONS,
  qrFontStack,
} from "../data";
import { getQrVisual } from "./qrTheme";
import { frameTextColors, frameTone, FRAME_META } from "./qrFrames";
import { createZip, crc32 } from "./zip";

describe("normalizeQrStyle — persistência do estilo salvo", () => {
  it("mantém as 20 molduras do catálogo", () => {
    expect(QR_FRAME_VALUES.length).toBe(20);
    for (const frame of QR_FRAME_VALUES) {
      const normalized = normalizeQrStyle({ frame });
      expect(normalized.frame).toBe(frame);
    }
  });

  it("mantém os 12 modelos de QR do catálogo", () => {
    expect(QR_DOTS_VALUES.length).toBe(12);
    for (const dots of QR_DOTS_VALUES) {
      const normalized = normalizeQrStyle({ dots });
      expect(normalized.dots).toBe(dots);
    }
  });

  it("descarta valor inválido sem quebrar o resto do estilo", () => {
    const normalized = normalizeQrStyle({ frame: "inexistente", dots: "nada", fg: "#123456" });
    expect(normalized.frame).toBe(defaultQrStyle.frame);
    expect(normalized.dots).toBe(defaultQrStyle.dots);
    expect(normalized.fg).toBe("#123456");
  });

  it("preserva os ajustes finos (tamanho, posição e fonte)", () => {
    const normalized = normalizeQrStyle({
      frame: "marble",
      dots: "pixel",
      qrScale: 120,
      qrOffsetY: -15,
      font: "serif",
    });
    expect(normalized.qrScale).toBe(120);
    expect(normalized.qrOffsetY).toBe(-15);
    expect(normalized.font).toBe("serif");
  });

  it("limita tamanho e posição em faixas seguras", () => {
    expect(normalizeQrStyle({ qrScale: 500 }).qrScale).toBe(130);
    expect(normalizeQrStyle({ qrScale: 1 }).qrScale).toBe(80);
    expect(normalizeQrStyle({ qrOffsetY: 900 }).qrOffsetY).toBe(25);
    expect(normalizeQrStyle({ qrOffsetY: -900 }).qrOffsetY).toBe(-25);
    expect(normalizeQrStyle({ qrScale: Number.NaN }).qrScale).toBe(defaultQrStyle.qrScale);
  });

  it("ignora fonte desconhecida e usa a padrão", () => {
    expect(normalizeQrStyle({ font: "comic" }).font).toBe(defaultQrStyle.font);
    expect(qrFontStack("comic")).toBe(qrFontStack(defaultQrStyle.font));
    expect(qrFontStack("serif")).not.toBe(qrFontStack(defaultQrStyle.font));
  });

  it("toda fonte do catálogo tem pilha CSS utilizável", () => {
    for (const font of QR_FONT_OPTIONS) {
      expect(font.stack.length).toBeGreaterThan(3);
      expect(qrFontStack(font.value)).toBe(font.stack);
    }
  });
});

describe("getQrVisual — identidade dos modelos de QR", () => {
  it("cada modelo novo tem visual próprio (não cai no padrão)", () => {
    const seen = new Set<string>();
    for (const dots of QR_DOTS_VALUES) {
      const visual = getQrVisual({ ...defaultQrStyle, dots });
      seen.add(JSON.stringify(visual));
    }
    // 12 modelos = 12 visuais distintos
    expect(seen.size).toBe(QR_DOTS_VALUES.length);
  });

  it("modelo transparente marca o fundo como transparente", () => {
    const visual = getQrVisual({ ...defaultQrStyle, dots: "transparent" });
    expect(visual.transparentBg).toBe(true);
  });

  it("modelo pixel é reto (sem raio) e sem borda", () => {
    const visual = getQrVisual({ ...defaultQrStyle, dots: "pixel" });
    expect(visual.panelRadius).toBe(0);
    expect(visual.panelBorder).toBe("none");
  });
});

describe("qrFrames — tom de texto e identidade das molduras", () => {
  it("toda moldura do catálogo tem metadados completos", () => {
    for (const frame of QR_FRAME_VALUES) {
      const meta = FRAME_META[frame];
      expect(meta).toBeTruthy();
      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.desc.length).toBeGreaterThan(0);
      expect(["default", "dark", "vintage", "neon"]).toContain(meta.tone);
    }
  });

  it("molduras escuras usam texto claro", () => {
    const colors = frameTextColors("minimalista-dark", "#1e4433");
    expect(colors.primary).toBe("#ffffff");
    expect(frameTone("minimalista-dark")).toBe("dark");
  });

  it("molduras claras usam a cor da casa", () => {
    const colors = frameTextColors("marble", "#1e4433");
    expect(colors.primary).toBe("#1e4433");
    expect(frameTone("marble")).toBe("default");
  });

  it("moldura vintage usa sépia", () => {
    expect(frameTone("vintage-paper")).toBe("vintage");
    expect(frameTextColors("vintage-paper", "#1e4433").primary).toBe("#5c3814");
  });
});

describe("zip — pacote completo do Estúdio", () => {
  it("CRC32Known é o valor oficial", () => {
    // "123456789" → 0xCBF43926
    const bytes = new TextEncoder().encode("123456789");
    expect(crc32(bytes)).toBe(0xcbf43926);
  });

  it("gera um ZIP com assinaturas PKZIP válidas", async () => {
    const zip = createZip([
      { name: "png/mesa-01.png", data: new Uint8Array([1, 2, 3]) },
      { name: "LEIA-ME.txt", data: new TextEncoder().encode("oi") },
    ]);
    const bytes = new Uint8Array(await zip.arrayBuffer());
    const view = new DataView(bytes.buffer);

    // Assinatura local no início
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    // Fim do diretório central nos últimos 22 bytes
    const endOffset = bytes.length - 22;
    expect(view.getUint32(endOffset, true)).toBe(0x06054b50);
    // 2 arquivos
    expect(view.getUint16(endOffset + 10, true)).toBe(2);
  });
});
