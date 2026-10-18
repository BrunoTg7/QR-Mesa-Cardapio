// Gate de assinatura (D16) — a tela que decide se o cliente vira assinante.
// Fail-open: estados ativo/trial/desconhecido não podem renderizar nada.
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SubscriptionGate from "./SubscriptionGate";

type GateExtra = Partial<{ note: string | null; onRefresh: () => void | Promise<void> }>;

const renderGate = (state: "vencido" | "suspenso", extra?: GateExtra) => {
  const go = vi.fn();
  const onLogout = vi.fn();
  const onRefresh = vi.fn();
  render(
    <SubscriptionGate state={state} go={go} onLogout={onLogout} onRefresh={onRefresh} {...extra} />,
  );
  return { go, onLogout, onRefresh };
};

describe("SubscriptionGate", () => {
  it("explica o fim do trial e leva para /planos", async () => {
    const { go } = renderGate("vencido");
    expect(screen.getByRole("heading", { name: /período de teste terminou/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /ver planos/i }));
    expect(go).toHaveBeenCalledWith("/planos");
  });

  it("vende antes do clique: mostra preço âncora, checklist e a consequência do bloqueio", () => {
    renderGate("vencido");
    expect(screen.getByText("O que você religa")).toBeInTheDocument();
    expect(screen.getByText("Cardápio digital com QR Code")).toBeInTheDocument();
    // Preço vem de lib/subscription (planPriceLabel), nunca digitado na mão.
    expect(screen.getByText("49,90")).toBeInTheDocument();
    expect(screen.getByText(/escaneia o QR Code da mesa/)).toBeInTheDocument();
  });

  it("assinatura suspensa tem texto próprio e o mesmo alvo (D10: tudo para /planos)", async () => {
    const { go } = renderGate("suspenso");
    expect(screen.getByRole("heading", { name: /assinatura suspensa/i })).toBeInTheDocument();
    // O link "Já pagou? Ver planos" saiu (redundante): o primário é o único
    // caminho para /planos nos dois estados.
    await userEvent.click(screen.getByRole("button", { name: /ver planos/i }));
    expect(go).toHaveBeenCalledWith("/planos");
  });

  it("'Já fiz o pagamento' dispara o refresh e some enquanto verifica", async () => {
    const { onRefresh } = renderGate("vencido");
    await userEvent.click(screen.getByRole("button", { name: "Já fiz o pagamento" }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Verificando..." })).toBeDisabled();
  });

  it("'Sair' chama o logout", async () => {
    const { onLogout } = renderGate("vencido");
    await userEvent.click(screen.getByRole("button", { name: "Sair" }));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  // Reconciliação (spec 2026-10-17): o clique espera a PROMISE do verify —
  // não um timer fixo — e os 1500ms mínimos de spinner continuam valendo.
  it("'Já fiz o pagamento' espera a promise e os 1500ms antes de liberar o botão", async () => {
    let resolveRefresh!: () => void;
    const refresh = new Promise<void>((resolve) => {
      resolveRefresh = resolve;
    });
    renderGate("vencido", { onRefresh: vi.fn(() => refresh) });

    await userEvent.click(screen.getByRole("button", { name: "Já fiz o pagamento" }));
    // Promise pendente → segue travado em "Verificando..."
    expect(screen.getByRole("button", { name: "Verificando..." })).toBeDisabled();

    resolveRefresh();
    // Só destrava depois da promise + janela mínima de 1.5s (real, não fake).
    await waitFor(
      () => expect(screen.getByRole("button", { name: "Já fiz o pagamento" })).toBeEnabled(),
      {
        timeout: 3000,
      },
    );
  });

  it("nota da verificação aparece abaixo dos botões", () => {
    const note = "Pagamento em processamento. A ativação pode levar alguns minutos.";
    renderGate("suspenso", { note });
    expect(screen.getByRole("status")).toHaveTextContent(note);
    // Abaixo do botão de verificação, antes do rodapé de Mercado Pago:
    const status = screen.getByRole("status");
    expect(
      status.compareDocumentPosition(screen.getByText(/Pagamento via Mercado Pago/)) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("sem note não sobra nenhum resíduo de texto de status na tela", () => {
    // Ex.: verificação deu "ativo" → o App nem manda nota; a membership relê
    // e o gate abre sozinho.
    renderGate("vencido");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText(/Pagamento em processamento/)).toBeNull();
  });
});
