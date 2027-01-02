// Prévia DOM das 20 molduras temáticas — usa o mesmo SVG de src/lib/qrThemedSvg.ts
// que o exportador PNG/PDF 300 DPI rasteriza no canvas (paridade 100%).
import { useMemo } from "react";
import type { QrFrame } from "./data";
import { buildThemedFrameSvg } from "./lib/qrThemedSvg";

export function ThemedFrameArtwork({ frame }: { frame: QrFrame }) {
  const dataUrl = useMemo(() => {
    const svg = buildThemedFrameSvg(frame);
    if (!svg) return null;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, [frame]);

  if (!dataUrl) return null;

  return (
    <img
      src={dataUrl}
      alt=""
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full rounded-2xl object-fill"
    />
  );
}
