// Cartão de QR (Placemat) - layout por suporte e link limpo.
//
// Regressões cobertas:
//  1. O link IMPRESSO nunca leva o segredo `?chave=…` (quem monta o QR por
//     fora usa o link limpo; o segredo fica só dentro do QR codificado).
//  2. O QR ocupa a medida física recomendada do suporte (em mm) - não uma
//     fração da tela - e cabe na faixa central sem estourar o cartão.
//  3. Nenhuma frase é cortada com "...": o texto quebra em até 2/3 linhas.
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Placemat } from "./QrFrame";
import { defaultQrStyle, type QrDisplayFormat } from "./data";
import { DISPLAY_FORMAT_DIMENSIONS } from "./lib/qrExport";
import { getQrMm } from "./lib/qrTheme";

vi.mock("./QrStyled", () => ({
  QrStyled: ({ size, className }: { size: number; className?: string }) => (
    <div className={className} data-testid="qr" data-size={String(size)} />
  ),
  default: ({ size, className }: { size: number; className?: string }) => (
    <div className={className} data-testid="qr" data-size={String(size)} />
  ),
}));

const SECRETO = "https://qrmesacardapio.com.br/restaurante/mesa/12?chave=abc123def";

const renderCard = (displayFormat: QrDisplayFormat, extra: Record<string, unknown> = {}) =>
  render(
    <Placemat
      style={{ ...defaultQrStyle, displayFormat }}
      value={SECRETO}
      url={SECRETO}
      restaurantName="Casa do Sabor"
      tableNumber={12}
      width={280}
      {...extra}
    />,
  );

describe("Placemat - nada some do cartão", () => {
  it("mantém a proporção física do suporte e deixa o miolo encolher", () => {
    const { container } = renderCard("tstand");
    const card = container.querySelector(".qr-placemat") as HTMLElement;
    const dims = DISPLAY_FORMAT_DIMENSIONS.tstand;
    // Altura = proporção física exata (não cresce com o conteúdo).
    expect(card.style.aspectRatio).toBe(String(dims.ratio));
    expect(card.style.minHeight).toBe("0px");
    // O miolo do QR pode encolher (min-h-0) para não empurrar o rodapé.
    const middle = card.querySelector(".min-h-0");
    expect(middle).not.toBeNull();
    // O QR fica SOZINHO na faixa central (sem painel/moldura redonda).
    const qr = card.querySelector(".qr-placemat-qr") as HTMLElement;
    expect(qr.parentElement).toBe(middle);
  });

  it("mostra badge, instrução e Wi-Fi juntos no cartão", () => {
    renderCard("tstand", { wifiInfo: "Wi-Fi: Casa (senha: 1234)" });
    expect(screen.getByText("MESA 12")).toBeInTheDocument();
    expect(screen.getByText("Aponte a câmera do celular para pedir")).toBeInTheDocument();
    expect(screen.getByText(/Wi-Fi: Casa/)).toBeInTheDocument();
  });

  it("o link limpo aparece quando não há Wi-Fi", () => {
    renderCard("tstand");
    expect(screen.getByText(/qrmesacardapio\.com\.br\/restaurante\/mesa\/12/)).toBeInTheDocument();
  });
});

describe("Placemat - link impresso", () => {
  it("não mostra o segredo ?chave no rodapé", () => {
    renderCard("tstand");
    expect(screen.queryByText(/chave/i)).not.toBeInTheDocument();
    expect(screen.getByText(/qrmesacardapio\.com\.br\/restaurante\/mesa\/12/)).toBeInTheDocument();
  });

  it("no formato de entrada também limpa a query", () => {
    renderCard("a5");
    expect(screen.queryByText(/chave/i)).not.toBeInTheDocument();
  });
});

describe("Placemat - tamanho do QR por suporte", () => {
  it("o QR usa a medida física recomendada (mm) do suporte", () => {
    for (const format of ["tstand", "quadrado", "compacto", "a5"] as QrDisplayFormat[]) {
      const { unmount } = renderCard(format);
      const size = Number(screen.getByTestId("qr").dataset.size);
      const dims = DISPLAY_FORMAT_DIMENSIONS[format];
      const esperadoPx = (getQrMm(format) / dims.widthMm) * 280;
      // O QR é o valor recomendado em mm, convertido para px da prévia.
      expect(Math.abs(size - esperadoPx)).toBeLessThanOrEqual(2);
      unmount();
    }
  });

  it("o QR nunca invade o texto (cabe na faixa central)", () => {
    for (const format of ["tstand", "quadrado", "compacto", "a5"] as QrDisplayFormat[]) {
      const { unmount } = renderCard(format);
      const size = Number(screen.getByTestId("qr").dataset.size);
      const dims = DISPLAY_FORMAT_DIMENSIONS[format];
      const cardHeight = 280 / (dims.widthMm / dims.heightMm);
      const band =
        cardHeight - (dims.headerMm / dims.widthMm) * 280 - (dims.footerMm / dims.widthMm) * 280;
      expect(size).toBeLessThanOrEqual(band);
      unmount();
    }
  });

  it("o QR fica entre 45% e 50% da largura do cartão (nem pequeno, nem gigante)", () => {
    for (const format of ["tstand", "quadrado", "compacto", "a5"] as QrDisplayFormat[]) {
      const { unmount } = renderCard(format);
      const size = Number(screen.getByTestId("qr").dataset.size);
      expect(size / 280).toBeGreaterThanOrEqual(0.45);
      expect(size / 280).toBeLessThanOrEqual(0.5);
      unmount();
    }
  });

  it("o 8×12 esconde a frase de chamada (não cabe tudo)", () => {
    renderCard("compacto", { titleCallout: "Acesse nosso Cardápio Digital" });
    expect(screen.queryByText("Acesse nosso Cardápio Digital")).not.toBeInTheDocument();
  });

  it("o A5 mostra a frase de chamada (folha completa)", () => {
    renderCard("a5", { titleCallout: "Acesse nosso Cardápio Digital" });
    expect(screen.getByText("Acesse nosso Cardápio Digital")).toBeInTheDocument();
  });
});
