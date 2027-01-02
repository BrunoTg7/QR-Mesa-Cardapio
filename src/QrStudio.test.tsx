// Estúdio de QR Code - UI das novas exportações e dos ajustes finos.
//
// Regressões cobertas:
//  1. O pacote ZIP (PNG 300 DPI + SVG de todas as mesas) aparece no topo.
//  2. Cada card de mesa oferece SVG vetorial e PNG transparente.
//  3. Os ajustes finos (tamanho, posição, fonte) existem e salvam no estilo.
//  4. Com assinatura bloqueada o dono VÊ os modelos, mas não exporta.
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import QrStudio from "./QrStudio";
import type { QrStyle } from "./data";

// O QrStyled desenha via canvas/SVG - no jsdom não há canvas real, então
// mockamos só a pintura do QR (o resto do cartão continua real).
vi.mock("./QrStyled", () => ({
  QrStyled: ({ value }: { value: string }) => (
    <div data-testid="qr-styled" data-value={value}>
      QR
    </div>
  ),
  default: ({ value }: { value: string }) => <div data-testid="qr-styled">{value}</div>,
}));

const tables = [
  { id: 1, seats: 4, location: "Salão", active: true },
  { id: 2, seats: 2, location: "Salão", active: true },
];

const renderStudio = (props: Partial<React.ComponentProps<typeof QrStudio>> = {}) => {
  const onQrStyle = vi.fn();
  render(
    <QrStudio
      qrStyle={undefined}
      onQrStyle={onQrStyle}
      qrPrefix="/demo/mesa/"
      restaurantName="Casa Teste"
      tables={tables as never}
      {...props}
    />,
  );
  return { onQrStyle };
};

describe("QrStudio - exportações novas", () => {
  it("oferece o pacote ZIP com todas as mesas", () => {
    renderStudio();
    expect(screen.getByRole("button", { name: /Pacote ZIP \(2\)/ })).toBeInTheDocument();
  });

  it("oferece SVG vetorial e PNG transparente em cada mesa", () => {
    renderStudio();
    expect(screen.getAllByRole("button", { name: /SVG vetorial/i })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: /PNG transparente/i })).toHaveLength(2);
  });

  it("abre a prévia ampliada em modal (ver em tamanho grande)", async () => {
    renderStudio();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    screen.getAllByRole("button", { name: /Ver grande/i })[0].click();
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText(/Fechar/i)).toBeInTheDocument();
  });

  it("mantém as exportações já existentes (PNG 300 DPI e PDF Gráfica)", () => {
    renderStudio();
    expect(screen.getAllByRole("button", { name: /PNG \(300 DPI\)/i })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: /PDF Gráfica/i })).toHaveLength(2);
  });
});

describe("QrStudio - ajustes finos", () => {
  it("exibe os controles de tamanho, posição e fonte", () => {
    renderStudio();
    expect(screen.getByLabelText(/Tamanho do QR/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Deslocar QR/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Fonte do cartão/i)).toBeInTheDocument();
  });

  it("muda o tamanho do QR e devolve o novo valor no salvamento", () => {
    const { onQrStyle } = renderStudio();
    fireEvent.change(screen.getByLabelText(/Tamanho do QR/i), {
      target: { value: "120" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Salvar/i }));
    expect(onQrStyle).toHaveBeenCalled();
    const saved = onQrStyle.mock.calls[0][0] as QrStyle;
    expect(saved.qrScale).toBe(120);
  });

  it("muda a fonte do cartão", () => {
    const { onQrStyle } = renderStudio();
    fireEvent.change(screen.getByLabelText(/Fonte do cartão/i), { target: { value: "serif" } });
    fireEvent.click(screen.getByRole("button", { name: /Salvar/i }));
    const saved = onQrStyle.mock.calls[0][0] as QrStyle;
    expect(saved.font).toBe("serif");
  });
});

describe("QrStudio - assinatura bloqueada", () => {
  it("permite visualizar, mas trava as exportações", () => {
    renderStudio({ planBlocked: true });
    expect(screen.getByText(/Assinatura bloqueada/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Pacote ZIP/ })).toBeDisabled();
    expect(screen.getAllByRole("button", { name: /SVG vetorial/i })[0]).toBeDisabled();
    expect(screen.getAllByRole("button", { name: /PNG transparente/i })[0]).toBeDisabled();
    // ...mas a prévia continua renderizando
    expect(screen.getAllByTestId("qr-styled").length).toBeGreaterThan(0);
  });
});
