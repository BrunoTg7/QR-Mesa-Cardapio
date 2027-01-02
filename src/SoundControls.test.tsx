import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SoundControls from "./SoundControls";

describe("SoundControls (modal de alerta sonoro)", () => {
  it("abre pelo ícone compacto e expõe liga/desliga, volume e teste", async () => {
    const onToggle = vi.fn();
    const onVolume = vi.fn();
    const onTest = vi.fn();
    render(
      <SoundControls
        on
        volume="alto"
        onToggle={onToggle}
        onVolume={onVolume}
        onTest={onTest}
        title="Alerta sonoro da cozinha"
      />,
    );

    // No cabeçalho fica só o ícone (sem os botões Baixo/Médio/Alto inline).
    expect(screen.queryByRole("button", { name: "Baixo" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /som ligado/i }));

    const dialog = screen.getByRole("dialog", { name: "Alerta sonoro da cozinha" });
    expect(within(dialog).getByRole("button", { name: "Alto" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Baixo" }));
    expect(onVolume).toHaveBeenCalledWith("baixo");

    await userEvent.click(within(dialog).getByRole("button", { name: /testar som/i }));
    expect(onTest).toHaveBeenCalledTimes(1);

    await userEvent.click(within(dialog).getByRole("button", { name: /som ligado/i }));
    expect(onToggle).toHaveBeenCalledTimes(1);

    await userEvent.click(within(dialog).getByRole("button", { name: "Fechar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("fecha com Esc e com clique fora", async () => {
    render(
      <SoundControls on={false} volume="medio" onToggle={vi.fn()} onVolume={vi.fn()} />,
    );
    await userEvent.click(screen.getByRole("button", { name: /ativar som/i }));
    expect(screen.getByRole("dialog", { name: "Alerta sonoro" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: /ativar som/i }));
    const dialog = screen.getByRole("dialog", { name: "Alerta sonoro" });
    // "Testar som" fica desabilitado com o som desligado.
    expect(within(dialog).getByRole("button", { name: /testar som/i })).toBeDisabled();
    await userEvent.click(dialog.parentElement as HTMLElement);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
