import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AccountSettings from "./Settings";

afterEach(() => {
  window.localStorage.clear();
});

const props = {
  email: "dono@restaurante.com",
  accountLabel: "Dono",
  userId: "u1",
  name: "Bruno",
  restaurant: null,
  canEditRestaurant: true,
  mfaEnabled: false,
  mfaFactorId: null,
  refreshMembership: vi.fn(),
  onCheckout: vi.fn(),
  onLogout: vi.fn(),
};

describe("Configurações - aba Som", () => {
  it("mostra os alertas de cozinha e chamadas e salva a preferência neste dispositivo", async () => {
    render(<AccountSettings {...props} />);
    await userEvent.click(screen.getByRole("button", { name: /^Som$/i }));

    const kitchen = screen.getByRole("group", { name: "Cozinha (KDS)" });
    expect(within(kitchen).getByRole("button", { name: /som ligado/i })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await userEvent.click(within(kitchen).getByRole("button", { name: "Baixo" }));
    expect(JSON.parse(window.localStorage.getItem("qrmesa:sound:kitchen") || "{}")).toEqual({
      on: true,
      volume: "baixo",
    });
    expect(within(kitchen).getByRole("button", { name: "Baixo" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await userEvent.click(within(kitchen).getByRole("button", { name: /som ligado/i }));
    expect(JSON.parse(window.localStorage.getItem("qrmesa:sound:kitchen") || "{}")).toEqual({
      on: false,
      volume: "baixo",
    });

    const waiter = screen.getByRole("group", { name: "Chamadas de garçom" });
    expect(within(waiter).getByRole("button", { name: /som ligado/i })).toBeInTheDocument();
  });
});
