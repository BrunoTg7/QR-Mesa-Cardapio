// Banner de assinatura bloqueada (spec 2026-10-18): o painel abre em modo
// consulta e este banner é a saída - vende, cobra (checkout MP) e religa
// (verify) sem exigir reload. Substitui o gate de tela cheia.
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import PlanBlockedBanner from "./PlanBlockedBanner";

const renderBanner = (extra?: { state?: "vencido" | "suspenso"; note?: string | null }) => {
  const onSubscribe = vi.fn();
  const onVerify = vi.fn();
  const onDismiss = vi.fn();
  render(
    <PlanBlockedBanner
      state={extra?.state ?? "vencido"}
      plan="basico"
      note={extra?.note ?? null}
      onSubscribe={onSubscribe}
      onVerify={onVerify}
      onDismiss={onDismiss}
    />,
  );
  return { onSubscribe, onVerify, onDismiss };
};
describe("PlanBlockedBanner", () => {
  it("no estado vencido fala do fim do teste", () => {
    renderBanner({ state: "vencido" });
    expect(screen.getByText(/período de teste terminou/i)).toBeInTheDocument();
  });

  it("no estado suspenso fala da cobrança pendente", () => {
    renderBanner({ state: "suspenso" });
    expect(screen.getByText(/assinatura suspensa/i)).toBeInTheDocument();
  });

  it("o Assinar mostra o preço do plano atual e abre o checkout", async () => {
    const { onSubscribe } = renderBanner();
    // Preço vem de lib/subscription (planPriceLabel), nunca digitado na mão.
    const button = screen.getByRole("button", { name: "Assinar por R$ 49,90/mês" });
    await userEvent.click(button);
    expect(onSubscribe).toHaveBeenCalledWith("basico");
  });

  it("o segundo botão assina o outro plano (upgrade sem sair do painel)", async () => {
    const { onSubscribe } = renderBanner();
    const upgrade = screen.getByRole("button", { name: "Profissional por R$ 89,90/mês" });
    await userEvent.click(upgrade);
    expect(onSubscribe).toHaveBeenCalledWith("profissional");
  });

  it("durante o checkout o Assinar fica 'Abrindo checkout...' e travado", async () => {
    let resolveSubscribe!: () => void;
    const pending = new Promise<void>((resolve) => {
      resolveSubscribe = resolve;
    });
    render(
      <PlanBlockedBanner
        state="vencido"
        plan="basico"
        note={null}
        onSubscribe={vi.fn(() => pending)}
        onVerify={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: /assinar por/i }));
    const busy = screen.getByRole("button", { name: "Abrindo checkout..." });
    expect(busy).toBeDisabled();
    resolveSubscribe();
    await waitFor(() => expect(screen.getByRole("button", { name: /assinar por/i })).toBeEnabled());
  });

  it("'Já fiz o pagamento' dispara a verificação", async () => {
    const { onVerify } = renderBanner();
    await userEvent.click(screen.getByRole("button", { name: "Já fiz o pagamento" }));
    expect(onVerify).toHaveBeenCalledTimes(1);
  });

  it("nota da verificação aparece no banner (e não há resíduo sem ela)", () => {
    const note = "Pagamento em processamento. A ativação pode levar alguns minutos.";
    renderBanner({ note });
    expect(screen.getByRole("status")).toHaveTextContent(note);
  });

  it("sem nota não sobra role=status no banner", () => {
    renderBanner();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("o X dispensa o banner (volta só no próximo F5)", async () => {
    const { onDismiss } = renderBanner();
    await userEvent.click(screen.getByRole("button", { name: "Fechar aviso" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
