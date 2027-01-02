import { describe, expect, it } from "vitest";
import {
  MAX_VIDEO_BYTES,
  analyzeLumaSample,
  chooseWebpQuality,
  detectMediaType,
  isSafeStorageFolder,
  prepareImageFile,
  prepareProductMediaFile,
  prepareVideoFile,
  sharpenRgba,
  validateMediaFile,
  validateMediaHeader,
} from "./media";

const text = (value: string) => new TextEncoder().encode(value);
const pad = (bytes: Uint8Array, length = 32) => {
  const out = new Uint8Array(Math.max(length, bytes.length));
  out.set(bytes);
  return out;
};
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

const PNG = pad(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
const JPEG = pad(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]));
const GIF = pad(text("GIF89a"));
const WEBP = pad(concat(text("RIFF"), new Uint8Array(4), text("WEBP")));
const AVIF = pad(concat(new Uint8Array(4), text("ftypavif")));
const MP4 = pad(concat(new Uint8Array(4), text("ftypisom")));
const MOV = pad(concat(new Uint8Array(4), text("ftypqt  ")));
const WEBM = pad(
  concat(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]), text("webm"), new Uint8Array(12)),
);

describe("detectMediaType / validateMediaHeader", () => {
  it("detecta as assinaturas reais de imagem e vídeo", () => {
    expect(detectMediaType(PNG)).toEqual({ kind: "image", mime: "image/png" });
    expect(detectMediaType(JPEG)).toEqual({ kind: "image", mime: "image/jpeg" });
    expect(detectMediaType(GIF)).toEqual({ kind: "image", mime: "image/gif" });
    expect(detectMediaType(WEBP)).toEqual({ kind: "image", mime: "image/webp" });
    expect(detectMediaType(AVIF)).toEqual({ kind: "image", mime: "image/avif" });
    expect(detectMediaType(MP4)).toEqual({ kind: "video", mime: "video/mp4" });
    expect(detectMediaType(MOV)).toEqual({ kind: "video", mime: "video/quicktime" });
    expect(detectMediaType(WEBM)).toEqual({ kind: "video", mime: "video/webm" });
  });

  it("rejeita SVG, HTML, scripts e arquivos disfarçados", () => {
    const svg = text('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const html = text("<html><body><script>alert(1)</script></body></html>");
    const binary = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(detectMediaType(svg)).toBeNull();
    expect(detectMediaType(html)).toBeNull();
    expect(detectMediaType(binary)).toBeNull();
    expect(
      "error" in validateMediaHeader({ declaredType: "image/png", bytes: svg }),
    ).toBe(true);
    expect(
      "error" in validateMediaHeader({ declaredType: "image/jpeg", bytes: html }),
    ).toBe(true);
    expect(
      "error" in validateMediaHeader({ declaredType: "image/svg+xml", bytes: svg }),
    ).toBe(true);
  });

  it("confere o MIME declarado contra o conteúdo real", () => {
    expect(validateMediaHeader({ declaredType: "image/png", bytes: PNG })).toMatchObject({
      kind: "image",
      mime: "image/png",
    });
    // Alias image/jpg do SO para JPEG.
    expect(validateMediaHeader({ declaredType: "image/jpg", bytes: JPEG })).toMatchObject({
      kind: "image",
      mime: "image/jpeg",
    });
    // PNG com MIME declarado de JPEG: recusa.
    const mismatch = validateMediaHeader({ declaredType: "image/jpeg", bytes: PNG });
    expect("error" in mismatch && mismatch.error).toMatch(/não corresponde/);
    // Vídeo declarado como imagem: recusa.
    const wrongKind = validateMediaHeader({
      declaredType: "video/mp4",
      bytes: MP4,
      allowedKinds: ["image"],
    });
    expect("error" in wrongKind && wrongKind.error).toMatch(/só de imagem/);
  });

  it("valida File real e rejeita vazio", async () => {
    const file = new File([PNG], "foto.png", { type: "image/png" });
    await expect(validateMediaFile(file)).resolves.toMatchObject({ kind: "image", mime: "image/png" });
    const empty = new File([], "vazio.png", { type: "image/png" });
    await expect(validateMediaFile(empty)).resolves.toEqual({ error: "Arquivo vazio." });
  });
});

describe("análise de qualidade / WebP", () => {
  const makeLuma = (width: number, height: number, fn: (x: number, y: number) => number) => {
    const luma = new Uint8ClampedArray(width * height);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        luma[y * width + x] = fn(x, y);
      }
    }
    return luma;
  };

  it("mede contraste e nitidez (borda nítida vs gradiente suave)", () => {
    const width = 32;
    const height = 32;
    const checker = makeLuma(width, height, (x, y) => ((x + y) % 2 === 0 ? 255 : 0));
    const sharp = analyzeLumaSample(checker, width, height, 1200, 1200);
    expect(sharp.contrast).toBeGreaterThan(10);
    expect(sharp.lowSharpness).toBe(false);
    expect(sharp.lowQuality).toBe(false);

    const gradient = makeLuma(width, height, (x) => Math.round(40 + (x / (width - 1)) * 120));
    const soft = analyzeLumaSample(gradient, width, height, 1200, 1200);
    expect(soft.contrast).toBeGreaterThan(10);
    expect(soft.lowSharpness).toBe(true);
    expect(soft.lowResolution).toBe(false);
    expect(soft.lowQuality).toBe(true);
  });

  it("não marca imagem chapada (logo) como borrada", () => {
    const flat = makeLuma(24, 24, () => 128);
    const stats = analyzeLumaSample(flat, 24, 24, 1200, 1200);
    expect(stats.contrast).toBe(0);
    expect(stats.lowSharpness).toBe(false);
    expect(stats.lowQuality).toBe(false);
  });

  it("marca baixa resolução pelo menor lado/lado longo", () => {
    const checker = makeLuma(16, 16, (x, y) => ((x + y) % 2 === 0 ? 255 : 0));
    const stats = analyzeLumaSample(checker, 16, 16, 600, 300);
    expect(stats.lowResolution).toBe(true);
    expect(stats.lowQuality).toBe(true);
  });

  it("amostra vazia/inválida devolve defaults seguros", () => {
    expect(analyzeLumaSample([], 0, 0, 1000, 1000)).toMatchObject({
      lowQuality: false,
      lowSharpness: false,
    });
  });

  it("escolhe qualidade WebP adaptativa por tipo e sinais de qualidade", () => {
    expect(chooseWebpQuality({ kind: "logo", lowQuality: false, width: 400, height: 400 })).toBe(0.9);
    expect(
      chooseWebpQuality({ kind: "product", lowQuality: true, width: 800, height: 800 }),
    ).toBe(0.92);
    expect(
      chooseWebpQuality({ kind: "product", lowQuality: false, width: 2000, height: 2000 }),
    ).toBe(0.8);
    expect(
      chooseWebpQuality({ kind: "product", lowQuality: false, width: 200, height: 200 }),
    ).toBe(0.88);
    expect(
      chooseWebpQuality({
        kind: "banner",
        lowQuality: false,
        width: 1920,
        height: 1080,
        sourceBytes: 6 * 1024 * 1024,
      }),
    ).toBeLessThan(0.84);
    for (const quality of [
      chooseWebpQuality({ kind: "logo", lowQuality: true, width: 10, height: 10, sourceBytes: 9e9 }),
      chooseWebpQuality({ kind: "media", lowQuality: true, width: 1600, height: 1600 }),
    ]) {
      expect(quality).toBeGreaterThanOrEqual(0.65);
      expect(quality).toBeLessThanOrEqual(0.94);
    }
  });

  it("sharpenRgba realça o centro sem mexer no alpha nem nos cantos", () => {
    const width = 3;
    const height = 3;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < 9; i += 1) {
      data[i * 4] = 60;
      data[i * 4 + 1] = 60;
      data[i * 4 + 2] = 60;
      data[i * 4 + 3] = 255;
    }
    const center = (1 * width + 1) * 4;
    data[center] = 180;
    data[center + 1] = 180;
    data[center + 2] = 180;
    data[center + 3] = 123;

    sharpenRgba(data, width, height, 0.5);
    expect(data[center]).toBe(240);
    expect(data[center + 1]).toBe(240);
    expect(data[center + 2]).toBe(240);
    expect(data[center + 3]).toBe(123);
    expect(data[0]).toBe(60);
    expect(data[(2 * width + 2) * 4]).toBe(60);
  });
});

describe("pipeline de arquivo e caminhos seguros", () => {
  it("rejeita SVG/HTML disfarçado antes de decodificar", async () => {
    const svg = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
      "logo.png",
      { type: "image/png" },
    );
    const result = await prepareImageFile(svg, { kind: "logo" });
    expect("error" in result && result.error).toMatch(/inválido|não suportado/i);
    const html = new File(["<html><script>alert(1)</script></html>"], "video.mp4", {
      type: "video/mp4",
    });
    const media = await prepareProductMediaFile(html);
    expect("error" in media).toBe(true);
  });

  it("rejeita imagem vazia e vídeo acima de 25 MB", async () => {
    const empty = new File([], "vazio.png", { type: "image/png" });
    expect(await prepareImageFile(empty)).toEqual({ error: "Arquivo vazio." });

    const big = new File([new Uint8Array(MAX_VIDEO_BYTES + 1)], "grande.mp4", {
      type: "video/mp4",
    });
    expect(await prepareVideoFile(big)).toEqual({ error: "O vídeo pode ter no máximo 25 MB." });
  });

  it("isSafeStorageFolder aceita UUID e rejeita traversal/barras", () => {
    expect(isSafeStorageFolder("11111111-1111-4111-8111-111111111111")).toBe(true);
    expect(isSafeStorageFolder("loja_01-abc")).toBe(true);
    expect(isSafeStorageFolder("")).toBe(false);
    expect(isSafeStorageFolder("../loja")).toBe(false);
    expect(isSafeStorageFolder("loja/sub")).toBe(false);
    expect(isSafeStorageFolder("loja\\sub")).toBe(false);
    expect(isSafeStorageFolder("loja com espaco")).toBe(false);
    expect(isSafeStorageFolder("a".repeat(81))).toBe(false);
  });
});
