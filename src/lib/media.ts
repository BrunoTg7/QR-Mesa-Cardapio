// Pipeline seguro de mídia do painel:
// 1) valida o CONTEÚDO real do arquivo (assinatura/binário), não só o MIME
//    declarado pelo navegador - bloqueia SVG/HTML/executáveis disfarçados;
// 2) imagens são decodificadas, reencodadas em WebP e têm resolução/nitidez
//    ajustadas quando a origem é fraca (reencode também elimina metadados);
// 3) vídeos são validados e normalizados para o melhor formato web disponível
//    (MP4/WebM; MOV é convertido no navegador quando suportado).
//
// O nome original nunca vai para o Storage: o upload usa UUID + extensão
// canônica derivada do conteúdo validado.

export type MediaKind = "image" | "video";

export type MediaValidation =
  | { kind: MediaKind; mime: string; detectedMime: string }
  | { error: string };

export type PreparedImage = {
  kind: "image";
  file: File;
  mime: "image/webp";
  width: number;
  height: number;
  quality: number;
  adjusted: boolean;
  notice: string;
};

export type PreparedVideo = {
  kind: "video";
  file: File;
  mime: "video/mp4" | "video/webm";
  width: number;
  height: number;
  duration: number;
  converted: boolean;
  notice: string;
};

export type PreparedMedia = PreparedImage | PreparedVideo;
export type PrepareResult<T extends PreparedMedia = PreparedMedia> = T | { error: string };

export const MAX_IMAGE_INPUT_BYTES = 20 * 1024 * 1024;
export const MAX_IMAGE_OUTPUT_BYTES = 5 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 25 * 1024 * 1024;
export const MAX_VIDEO_DURATION_SECONDS = 60;
export const MAX_IMAGE_PIXELS = 50_000_000;
export const MAX_IMAGE_SIDE = 12_000;

const ALLOWED_INPUT_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
  "video/mp4",
  "video/webm",
  "video/quicktime",
]);

// Aliases que navegadores/SO usam para o mesmo conteúdo.
const MIME_ALIASES: Record<string, string> = {
  "image/jpg": "image/jpeg",
  "image/pjpeg": "image/jpeg",
  "video/mov": "video/quicktime",
};

export function normalizeMime(value: string | null | undefined): string {
  const mime = String(value ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  return MIME_ALIASES[mime] ?? mime;
}

const ascii = (bytes: Uint8Array, start: number, length: number): string => {
  let out = "";
  for (let index = 0; index < length; index += 1) {
    out += String.fromCharCode(bytes[start + index] ?? 0);
  }
  return out;
};

const startsWith = (bytes: Uint8Array, signature: number[]): boolean =>
  signature.every((value, index) => bytes[index] === value);

/**
 * Detecta o tipo REAL pelo cabeçalho binário. Retorna `null` quando não é uma
 * imagem/vídeo permitido (inclusive SVG/HTML/scripts).
 */
export function detectMediaType(bytes: Uint8Array): { kind: MediaKind; mime: string } | null {
  if (!bytes || bytes.length < 12) return null;

  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { kind: "image", mime: "image/png" };
  }
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return { kind: "image", mime: "image/jpeg" };
  }
  const head6 = ascii(bytes, 0, 6);
  if (head6 === "GIF87a" || head6 === "GIF89a") {
    return { kind: "image", mime: "image/gif" };
  }
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    return { kind: "image", mime: "image/webp" };
  }
  if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) {
    // EBML: só aceitamos WebM (MKV fica de fora).
    const probe = ascii(bytes, 0, Math.min(bytes.length, 64));
    if (probe.includes("webm")) return { kind: "video", mime: "video/webm" };
    return null;
  }
  if (ascii(bytes, 4, 4) === "ftyp") {
    const brand = ascii(bytes, 8, 4).trim().toLowerCase();
    if (brand === "avif" || brand === "avis") return { kind: "image", mime: "image/avif" };
    if (["heic", "heix", "hevc", "hevx", "mif1", "msf1"].includes(brand)) {
      return { kind: "image", mime: "image/heic" };
    }
    if (brand === "qt") return { kind: "video", mime: "video/quicktime" };
    if (
      [
        "isom",
        "iso2",
        "iso3",
        "iso4",
        "iso5",
        "iso6",
        "mp41",
        "mp42",
        "avc1",
        "m4v",
        "dash",
        "msdh",
        "msix",
      ].includes(brand)
    ) {
      return { kind: "video", mime: "video/mp4" };
    }
    // Outros containers ISO-BMFF (ex.: áudio M4A/3GP) não passam.
    return null;
  }
  return null;
}

/** Valida cabeçalho + MIME declarado. Função pura para testes. */
export function validateMediaHeader(input: {
  declaredType: string;
  bytes: Uint8Array;
  allowedKinds?: MediaKind[];
}): MediaValidation {
  const detected = detectMediaType(input.bytes);
  if (!detected) {
    return {
      error:
        "Arquivo inválido ou não suportado. Envie uma imagem (PNG, JPG, WebP, AVIF, GIF) ou vídeo (MP4, WebM, MOV).",
    };
  }
  if (input.allowedKinds && !input.allowedKinds.includes(detected.kind)) {
    return {
      error:
        detected.kind === "video"
          ? "Aqui o envio é só de imagem. Use a galeria do produto para vídeos."
          : "Aqui o envio é só de vídeo.",
    };
  }
  const declared = normalizeMime(input.declaredType);
  if (declared && declared !== detected.mime) {
    return { error: "O conteúdo do arquivo não corresponde ao tipo informado." };
  }
  if (!ALLOWED_INPUT_MIMES.has(detected.mime)) {
    if (detected.mime === "image/heic") {
      return {
        error:
          "Fotos HEIC/HEIF do iPhone não são suportadas pelo navegador. Exporte como JPG ou PNG e envie de novo.",
      };
    }
    return { error: "Tipo de arquivo não permitido. Use PNG, JPG, WebP, AVIF, GIF, MP4, WebM ou MOV." };
  }
  return { kind: detected.kind, mime: detected.mime, detectedMime: detected.mime };
}

async function readHeaderBytes(file: Blob): Promise<Uint8Array> {
  const slice = file.slice(0, 64);
  if (typeof slice.arrayBuffer === "function") {
    return new Uint8Array(await slice.arrayBuffer());
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error ?? new Error("read_error"));
    reader.readAsArrayBuffer(slice);
  });
}

export async function validateMediaFile(
  file: File,
  allowedKinds?: MediaKind[],
): Promise<MediaValidation> {
  if (!file || file.size <= 0) return { error: "Arquivo vazio." };
  try {
    const bytes = await readHeaderBytes(file);
    return validateMediaHeader({
      declaredType: file.type,
      bytes,
      allowedKinds,
    });
  } catch {
    return { error: "Não foi possível ler o arquivo. Tente novamente." };
  }
}

// ------------------------------------------------------------------ Imagens

export type ImageAssetKind = "logo" | "banner" | "product" | "avatar" | "media";

const IMAGE_TARGET_LONG_SIDE: Record<ImageAssetKind, number> = {
  logo: 720,
  avatar: 720,
  banner: 1920,
  product: 1400,
  media: 1600,
};

const IMAGE_MIN_LONG_SIDE: Record<ImageAssetKind, number> = {
  logo: 480,
  avatar: 360,
  banner: 1200,
  product: 1000,
  media: 1000,
};

export type ImageQualityStats = {
  meanLuma: number;
  contrast: number;
  sharpness: number;
  lowResolution: boolean;
  lowSharpness: boolean;
  lowQuality: boolean;
};

/** Analisa um sample em tons de cinza (função pura, usada nos testes). */
export function analyzeLumaSample(
  luma: Uint8ClampedArray | number[],
  width: number,
  height: number,
  sourceWidth: number,
  sourceHeight: number,
): ImageQualityStats {
  const count = Math.max(0, Math.min(luma.length, width * height));
  if (count <= 0 || width < 3 || height < 3) {
    return {
      meanLuma: 128,
      contrast: 0,
      sharpness: 0,
      lowResolution: false,
      lowSharpness: false,
      lowQuality: false,
    };
  }
  let sum = 0;
  for (let i = 0; i < count; i += 1) sum += luma[i];
  const mean = sum / count;
  let variance = 0;
  for (let i = 0; i < count; i += 1) {
    const diff = luma[i] - mean;
    variance += diff * diff;
  }
  const contrast = Math.sqrt(variance / count);

  // Variância do Laplaciano em pixels internos: mede energia de bordas/nitidez.
  let lapSum = 0;
  let lapSamples = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const idx = y * width + x;
      const lap =
        4 * luma[idx] - luma[idx - 1] - luma[idx + 1] - luma[idx - width] - luma[idx + width];
      lapSum += lap * lap;
      lapSamples += 1;
    }
  }
  const sharpness = lapSamples > 0 ? lapSum / lapSamples : 0;
  const longSide = Math.max(sourceWidth, sourceHeight);
  const shortSide = Math.min(sourceWidth, sourceHeight);
  const lowResolution = longSide < 800 || shortSide < 300;
  // Imagens lisas (logos chapados) têm contraste baixo e não devem ser
  // tratadas como "borradas" só pela variância baixa.
  const lowSharpness = contrast >= 10 && sharpness < 80;
  return {
    meanLuma: mean,
    contrast,
    sharpness,
    lowResolution,
    lowSharpness,
    lowQuality: lowResolution || lowSharpness,
  };
}

/** Qualidade WebP adaptativa: origem fraca recebe mais qualidade, imagem
 * grande e boa é comprimida com equilíbrio para carregar rápido. */
export function chooseWebpQuality(input: {
  kind: ImageAssetKind;
  lowQuality: boolean;
  width: number;
  height: number;
  sourceBytes?: number;
}): number {
  const pixels = Math.max(1, input.width * input.height);
  let quality: number;
  if (input.kind === "logo" || input.kind === "avatar") quality = 0.9;
  else if (input.lowQuality) quality = 0.92;
  else if (pixels > 2_500_000) quality = 0.8;
  else if (pixels < 250_000) quality = 0.88;
  else quality = 0.84;
  if ((input.sourceBytes ?? 0) > 4 * 1024 * 1024) quality = Math.max(0.74, quality - 0.05);
  return Math.round(Math.max(0.65, Math.min(0.94, quality)) * 100) / 100;
}

/** Unsharp mask suave (3x3) para recuperar um pouco de definição em imagens
 * pequenas/borradas; aplicado só quando a análise aponta baixa qualidade. */
export function sharpenRgba(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  amount = 0.35,
): void {
  if (width < 3 || height < 3 || amount <= 0) return;
  const source = new Uint8ClampedArray(data);
  const strength = Math.max(0, Math.min(1, amount));
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const center = (y * width + x) * 4;
      const row = width * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        const idx = center + channel;
        const blur =
          (source[idx - 4] +
            source[idx + 4] +
            source[idx - row] +
            source[idx + row] +
            source[idx - row - 4] +
            source[idx - row + 4] +
            source[idx + row - 4] +
            source[idx + row + 4]) /
          8;
        const sharpened = source[idx] + (source[idx] - blur) * strength;
        data[idx] = Math.max(0, Math.min(255, Math.round(sharpened)));
      }
    }
  }
}

type DecodedImage = {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
};

async function decodeImageFile(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    } catch {
      try {
        const bitmap = await createImageBitmap(file);
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          close: () => bitmap.close(),
        };
      } catch {
        // cai no elemento <img> abaixo
      }
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("decode_failed"));
      img.decoding = "async";
      img.src = url;
    });
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (!width || !height) throw new Error("decode_failed");
    return {
      source: image,
      width,
      height,
      close: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

function imageQualityFromCanvas(canvas: HTMLCanvasElement, sourceWidth: number, sourceHeight: number) {
  const sampleWidth = Math.max(1, Math.min(96, canvas.width));
  const sampleHeight = Math.max(1, Math.min(96, canvas.height));
  const sample = document.createElement("canvas");
  sample.width = sampleWidth;
  sample.height = sampleHeight;
  const ctx = sample.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    return analyzeLumaSample([], 0, 0, sourceWidth, sourceHeight);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(canvas, 0, 0, sampleWidth, sampleHeight);
  const pixels = ctx.getImageData(0, 0, sampleWidth, sampleHeight).data;
  const luma = new Uint8ClampedArray(sampleWidth * sampleHeight);
  for (let i = 0; i < luma.length; i += 1) {
    const p = i * 4;
    luma[i] = Math.round(0.299 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2]);
  }
  return analyzeLumaSample(luma, sampleWidth, sampleHeight, sourceWidth, sourceHeight);
}

function canvasToWebp(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), "image/webp", quality);
    } catch {
      resolve(null);
    }
  });
}

export async function prepareImageFile(
  file: File,
  options?: { kind?: ImageAssetKind; maxOutputBytes?: number },
): Promise<PrepareResult<PreparedImage>> {
  const kind = options?.kind ?? "media";
  const maxOutputBytes = options?.maxOutputBytes ?? MAX_IMAGE_OUTPUT_BYTES;
  if (file.size > MAX_IMAGE_INPUT_BYTES) {
    return { error: "A imagem pode ter no máximo 20 MB." };
  }
  const validation = await validateMediaFile(file, ["image"]);
  if ("error" in validation) return { error: validation.error };

  let decoded: DecodedImage;
  try {
    decoded = await decodeImageFile(file);
  } catch {
    return { error: "Não foi possível abrir esta imagem. Ela pode estar corrompida." };
  }

  try {
    const { source, width: sourceWidth, height: sourceHeight } = decoded;
    if (
      sourceWidth < 1 ||
      sourceHeight < 1 ||
      sourceWidth > MAX_IMAGE_SIDE ||
      sourceHeight > MAX_IMAGE_SIDE ||
      sourceWidth * sourceHeight > MAX_IMAGE_PIXELS
    ) {
      return { error: "A imagem tem dimensões grandes demais. Use uma versão menor." };
    }

    const targetLong = IMAGE_TARGET_LONG_SIDE[kind];
    const minLong = IMAGE_MIN_LONG_SIDE[kind];
    const sourceLong = Math.max(sourceWidth, sourceHeight);
    let scale = Math.min(1, targetLong / sourceLong);
    // Origem pequena: amplia até um tamanho decente de exibição (com limite de
    // 3x para não transformar um thumbnail em borrão gigante).
    let upscaled = false;
    if (sourceLong < minLong) {
      const desiredScale = minLong / sourceLong;
      scale = Math.min(3, Math.min(desiredScale, targetLong / sourceLong));
      if (scale > 1) upscaled = true;
    }
    const targetWidth = Math.max(1, Math.round(sourceWidth * scale));
    const targetHeight = Math.max(1, Math.round(sourceHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { error: "Não foi possível processar a imagem neste navegador." };
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

    const stats = imageQualityFromCanvas(canvas, sourceWidth, sourceHeight);
    const needsSharpen = stats.lowQuality && sourceLong >= 120;
    if (needsSharpen) {
      try {
        const imageData = ctx.getImageData(0, 0, targetWidth, targetHeight);
        sharpenRgba(imageData.data, targetWidth, targetHeight, stats.lowSharpness ? 0.4 : 0.25);
        ctx.putImageData(imageData, 0, 0);
      } catch {
        // sem permissão de pixel (raro) segue sem sharpen
      }
    }

    const adjusted = stats.lowQuality || upscaled;
    let quality = chooseWebpQuality({
      kind,
      lowQuality: stats.lowQuality,
      width: targetWidth,
      height: targetHeight,
      sourceBytes: file.size,
    });
    let blob = await canvasToWebp(canvas, quality);
    if (!blob || blob.type !== "image/webp") {
      return { error: "Seu navegador não conseguiu converter a imagem para WebP." };
    }
    while (blob.size > maxOutputBytes && quality > 0.45) {
      quality = Math.max(0.45, Math.round((quality - 0.08) * 100) / 100);
      const next = await canvasToWebp(canvas, quality);
      if (!next || next.type !== "image/webp") break;
      blob = next;
    }
    if (blob.size > maxOutputBytes) {
      return { error: "A imagem ficou grande demais mesmo depois da otimização (máx. 5 MB)." };
    }

    const outFile = new File([blob], `imagem-${kind}.webp`, {
      type: "image/webp",
      lastModified: Date.now(),
    });
    const notice = adjusted
      ? "Imagem convertida para WebP com ajuste automático de qualidade."
      : "Imagem convertida para WebP.";
    return {
      kind: "image",
      file: outFile,
      mime: "image/webp",
      width: targetWidth,
      height: targetHeight,
      quality,
      adjusted,
      notice,
    };
  } finally {
    decoded.close();
  }
}

// ------------------------------------------------------------------- Vídeos

type VideoMeta = {
  url: string;
  video: HTMLVideoElement;
  duration: number;
  width: number;
  height: number;
  cleanup: () => void;
};

function loadVideoMetadata(file: File): Promise<VideoMeta> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.preload = "metadata";
  video.muted = true;
  video.playsInline = true;
  video.src = url;
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      window.clearTimeout(timer);
      video.onloadedmetadata = null;
      video.onerror = null;
      if (video.src) {
        video.removeAttribute("src");
        video.load();
      }
    };
    const fail = () => {
      if (settled) return;
      settled = true;
      cleanup();
      URL.revokeObjectURL(url);
      reject(new Error("video_metadata_failed"));
    };
    const timer = window.setTimeout(fail, 12_000);
    video.onloadedmetadata = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      resolve({
        url,
        video,
        duration,
        width: video.videoWidth,
        height: video.videoHeight,
        cleanup: () => {
          cleanup();
          URL.revokeObjectURL(url);
        },
      });
    };
    video.onerror = fail;
  });
}

type VideoRecorderTarget = {
  recorderMime: string;
  mime: "video/mp4" | "video/webm";
  ext: "mp4" | "webm";
};

const VIDEO_RECORDER_CANDIDATES: VideoRecorderTarget[] = [
  {
    recorderMime: "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    mime: "video/mp4",
    ext: "mp4",
  },
  { recorderMime: "video/mp4", mime: "video/mp4", ext: "mp4" },
  {
    recorderMime: "video/webm;codecs=vp9,opus",
    mime: "video/webm",
    ext: "webm",
  },
  {
    recorderMime: "video/webm;codecs=vp8,opus",
    mime: "video/webm",
    ext: "webm",
  },
  { recorderMime: "video/webm", mime: "video/webm", ext: "webm" },
];

function pickRecorderTarget(): VideoRecorderTarget | null {
  if (typeof MediaRecorder === "undefined") return null;
  for (const candidate of VIDEO_RECORDER_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(candidate.recorderMime)) return candidate;
    } catch {
      // continua tentando
    }
  }
  return null;
}

async function convertVideoInBrowser(
  meta: VideoMeta,
  target: VideoRecorderTarget,
): Promise<File> {
  const video = meta.video;
  video.muted = false;
  video.volume = 0;
  video.currentTime = 0;

  const capture = video as HTMLVideoElement & {
    captureStream?: () => MediaStream;
    mozCaptureStream?: () => MediaStream;
  };
  const stream = capture.captureStream?.() ?? capture.mozCaptureStream?.();
  if (!stream) throw new Error("capture_stream_unavailable");

  const recorder = new MediaRecorder(stream, {
    mimeType: target.recorderMime,
    videoBitsPerSecond: 2_500_000,
  });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) chunks.push(event.data);
  };
  const recorded = new Promise<Blob>((resolve, reject) => {
    recorder.onerror = () => reject(new Error("recorder_error"));
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: target.mime });
      if (!blob.size) reject(new Error("empty_recording"));
      else resolve(blob);
    };
  });

  const stopOnEnded = () => {
    if (recorder.state !== "inactive") recorder.stop();
    stream.getTracks().forEach((track) => track.stop());
  };
  video.onended = stopOnEnded;
  const safety = window.setTimeout(
    stopOnEnded,
    Math.max(5_000, Math.ceil(meta.duration * 1000) + 5_000),
  );
  try {
    recorder.start(1000);
    try {
      await video.play();
    } catch (error) {
      // Autoplay bloqueado: tenta sem áudio como fallback.
      video.muted = true;
      await video.play().catch(() => {
        throw error;
      });
    }
    const blob = await recorded;
    return new File([blob], `video-${crypto.randomUUID()}.${target.ext}`, {
      type: target.mime,
      lastModified: Date.now(),
    });
  } finally {
    window.clearTimeout(safety);
    video.onended = null;
    if (recorder.state !== "inactive") {
      try {
        recorder.onstop = null;
        recorder.stop();
      } catch {
        // ignore
      }
    }
    stream.getTracks().forEach((track) => track.stop());
  }
}

export async function prepareVideoFile(file: File): Promise<PrepareResult<PreparedVideo>> {
  if (file.size > MAX_VIDEO_BYTES) {
    return { error: "O vídeo pode ter no máximo 25 MB." };
  }
  const validation = await validateMediaFile(file, ["video"]);
  if ("error" in validation) return { error: validation.error };
  if (validation.mime === "video/quicktime" && typeof MediaRecorder === "undefined") {
    return { error: "Seu navegador não consegue converter MOV para MP4/WebM." };
  }

  let meta: VideoMeta;
  try {
    meta = await loadVideoMetadata(file);
  } catch {
    return { error: "Não foi possível ler este vídeo. Verifique se o arquivo está íntegro." };
  }
  try {
    if (!meta.width || !meta.height) {
      return { error: "Não foi possível identificar as dimensões do vídeo." };
    }
    if (meta.width > 4096 || meta.height > 4096 || meta.width * meta.height > 16_000_000) {
      return { error: "O vídeo tem resolução grande demais (máx. 4K)." };
    }
    if (meta.duration > MAX_VIDEO_DURATION_SECONDS + 0.5) {
      return { error: `O vídeo pode ter no máximo ${MAX_VIDEO_DURATION_SECONDS} segundos.` };
    }

    if (validation.mime === "video/mp4" || validation.mime === "video/webm") {
      const ext = validation.mime === "video/mp4" ? "mp4" : "webm";
      const canonical = new File([file], `video-${crypto.randomUUID()}.${ext}`, {
        type: validation.mime,
        lastModified: Date.now(),
      });
      return {
        kind: "video",
        file: canonical,
        mime: validation.mime,
        width: meta.width,
        height: meta.height,
        duration: meta.duration,
        converted: false,
        notice: "",
      };
    }

    // MOV/QuickTime: converte para MP4 (preferido, compatibilidade máxima) ou
    // WebM (quando o navegador não grava MP4).
    const target = pickRecorderTarget();
    if (!target) {
      return { error: "Seu navegador não suporta conversão de vídeo. Envie MP4 ou WebM." };
    }
    try {
      const converted = await convertVideoInBrowser(meta, target);
      if (converted.size > MAX_VIDEO_BYTES) {
        return { error: "O vídeo convertido ficou maior que 25 MB. Envie um trecho menor." };
      }
      return {
        kind: "video",
        file: converted,
        mime: target.mime,
        width: meta.width,
        height: meta.height,
        duration: meta.duration,
        converted: true,
        notice: `Vídeo convertido para ${target.mime === "video/mp4" ? "MP4" : "WebM"}.`,
      };
    } catch {
      return {
        error:
          "Não foi possível converter o vídeo MOV. Exporte como MP4 (H.264) e envie novamente.",
      };
    }
  } finally {
    meta.cleanup();
  }
}

/** Ponto único usado pela galeria de produtos: imagem → WebP; vídeo → MP4/WebM. */
export async function prepareProductMediaFile(file: File): Promise<PrepareResult> {
  if (!file || file.size <= 0) return { error: "Arquivo vazio." };
  const validation = await validateMediaFile(file);
  if ("error" in validation) return { error: validation.error };
  if (validation.kind === "image") {
    return prepareImageFile(file, { kind: "media" });
  }
  return prepareVideoFile(file);
}

/** Pasta segura do Storage: apenas o id do restaurante, sem barras/traversal. */
export function isSafeStorageFolder(value: string): boolean {
  return /^[A-Za-z0-9_-]{1,80}$/.test(value);
}
