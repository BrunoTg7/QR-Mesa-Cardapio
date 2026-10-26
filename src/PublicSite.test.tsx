// Cards de preço da landing (2026-10-18; checkout transparente 2026-10-23):
// quem está logado compra pela página de planos ABRINDO o modal de checkout
// (PlanCheckoutModal, renderizado pelo App); o visitante anônimo segue no
// "Começar teste gratuito" de sempre. O papel/estado da assinatura vêm do
// App (purchase) — o contrato é inalterado, só ganhou restaurantId/onVerified.
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Plans, type LandingPurchase } from "./PublicSite";

const go = vi.fn();

const renderPlans = (purchase?: LandingPurchase | null) =>
  render(<Plans go={go} purchase={purchase} />);

const basePurchase = (
  over: Pick<LandingPurchase, "canAssinar" | "onSubscribe"> & Partial<LandingPurchase>,
): LandingPurchase => ({
  restaurantId: "uuid-loja",
  onVerified: vi.fn(),
  ...over,
});

describe("Plans (landing /planos)", () => {
  it("visitante sem purchase mantém 'Começar teste gratuito' indo para o cadastro", async () => {
    renderPlans();
    const buttons = screen.getAllByRole("button", { name: /começar teste gratuito/i });
    expect(buttons).toHaveLength(2);
    await userEvent.click(buttons[0]);
    expect(go).toHaveBeenCalledWith("/cadastro?plano=basico");
  });

  it("dono assina pelos dois cards com o preço da landing", async () => {
    const onSubscribe = vi.fn(async () => null);
    renderPlans(basePurchase({ canAssinar: true, onSubscribe }));
    await userEvent.click(screen.getByRole("button", { name: "Assinar por R$ 49,90/mês" }));
    expect(onSubscribe).toHaveBeenCalledWith("basico");
    await userEvent.click(screen.getByRole("button", { name: "Assinar por R$ 89,90/mês" }));
    expect(onSubscribe).toHaveBeenCalledWith("profissional");
  });

  it("erro do checkout aparece como alerta sob o card e o botão volta", async () => {
    const onSubscribe = vi.fn(
      async () => "O gateway de pagamento recusou a solicitação. Tente novamente em instantes.",
    );
    renderPlans(basePurchase({ canAssinar: true, onSubscribe }));
    await userEvent.click(screen.getByRole("button", { name: "Assinar por R$ 49,90/mês" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/gateway de pagamento recusou/i);
    expect(screen.getByRole("button", { name: "Assinar por R$ 49,90/mês" })).toBeEnabled();
  });

  it("durante o checkout o card clicado fica 'Abrindo checkout...' e travado", async () => {
    let resolveSubscribe!: (value: string | null) => void;
    const pending = new Promise<string | null>((resolve) => {
      resolveSubscribe = resolve;
    });
    const onSubscribe = vi.fn(() => pending);
    renderPlans(basePurchase({ canAssinar: true, onSubscribe }));
    await userEvent.click(screen.getByRole("button", { name: "Assinar por R$ 49,90/mês" }));
    const busy = screen.getByRole("button", { name: "Abrindo checkout..." });
    expect(busy).toBeDisabled();
    resolveSubscribe(null);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Assinar por R$ 49,90/mês" })).toBeEnabled(),
    );
  });

  it("sem permissão de compra (membro ou plano ativo) os cards levam ao painel", async () => {
    const onSubscribe = vi.fn(async () => null);
    renderPlans(basePurchase({ canAssinar: false, onSubscribe }));
    const buttons = screen.getAllByRole("button", { name: /ir para o painel/i });
    expect(buttons).toHaveLength(2);
    await userEvent.click(buttons[0]);
    expect(go).toHaveBeenCalledWith("/app/cardapio");
    expect(onSubscribe).not.toHaveBeenCalled();
  });
});
