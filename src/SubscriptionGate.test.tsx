// Gate de assinatura (D16) — a tela que decide se o cliente vira assinante.
// Fail-open: estados ativo/trial/desconhecido não podem renderizar nada.
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SubscriptionGate from "./SubscriptionGate";

const renderGate = (state: "vencido" | "suspenso") => {
  const go = vi.fn();
  const onLogout = vi.fn();
  const onRefresh = vi.fn();
  render(<SubscriptionGate state={state} go={go} onLogout={onLogout} onRefresh={onRefresh} />);
  return { go, onLogout, onRefresh };
};

describe("SubscriptionGate", () => {
  it("explica o fim do trial e leva para /planos", async () => {
    const { go } = renderGate("vencido");
    expect(screen.getByRole("heading", { name: /período de teste terminou/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Ver planos" }));
    expect(go).toHaveBeenCalledWith("/planos");
  });

  it("assinatura suspensa tem texto próprio e o mesmo alvo (D10: tudo para /planos)", async () => {
    const { go } = renderGate("suspenso");
    expect(screen.getByRole("heading", { name: /assinatura suspensa/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /já pagou\? ver planos/i }));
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
});
