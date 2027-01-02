import { useEffect, useRef, useMemo } from "react";
import QRCodeStyling from "qr-code-styling";
import type { QrStyle } from "./data";
import { getQrVisual } from "./lib/qrTheme";

const DEFAULT_QR_STYLE: QrStyle = {
  fg: "#1e4433",
  bg: "#ffffff",
  logo: true,
  printSheet: "a4",
  dots: "square",
  frame: "nenhuma",
  displayFormat: "tstand",
};

type Props = {
  value: string;
  size: number;
  style?: QrStyle;
  logoSrc?: string | null;
  className?: string;
};

export function QrStyled({ value, size, style, logoSrc, className }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const qrRef = useRef<QRCodeStyling | null>(null);

  const mergedStyle = useMemo(() => ({ ...DEFAULT_QR_STYLE, ...style }), [style]);
  const visual = useMemo(() => getQrVisual(mergedStyle), [mergedStyle]);

  // Garante tamanho válido positivo (mínimo 64px) para evitar NaN em cálculos de SVG
  const safeSize = Math.max(64, Math.round(Number(size) || 160));
  const safeMargin = safeSize < 110 ? 3 : 4;

  useEffect(() => {
    if (!containerRef.current) return;

    const qr = new QRCodeStyling({
      width: safeSize,
      height: safeSize,
      type: "svg",
      data: value || "https://qr.mesa.cardapio",
      margin: safeMargin,
      qrOptions: {
        errorCorrectionLevel: "H",
      },
      imageOptions: {
        hideBackgroundDots: true,
        imageSize: 0.26,
        margin: 4,
        crossOrigin: "anonymous",
      },
      dotsOptions: {
        type: visual.dotsType,
        color: mergedStyle.fg || "#1e4433",
        gradient: visual.gradient,
      },
      cornersSquareOptions: {
        type: visual.cornerSquare,
        color: mergedStyle.fg || "#1e4433",
        gradient: visual.gradient,
      },
      cornersDotOptions: {
        type: visual.cornerDot,
        color: mergedStyle.fg || "#1e4433",
        gradient: visual.gradient,
      },
      backgroundOptions: {
        color: visual.transparentBg ? "transparent" : mergedStyle.bg || "#ffffff",
      },
      image: mergedStyle.logo && logoSrc ? logoSrc : undefined,
    });

    qrRef.current = qr;
    containerRef.current.innerHTML = "";
    qr.append(containerRef.current);

    return () => {
      qrRef.current = null;
    };
  }, [value, safeSize, safeMargin, mergedStyle, visual, logoSrc]);

  return <div ref={containerRef} className={className} />;
}

export default QrStyled;
