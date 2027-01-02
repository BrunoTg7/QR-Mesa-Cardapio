// Fase 1 (item 3): banner de chamadas do painel - invisível sem chamadas,
// mostra mesa/tipo/idade, atende no clique e apita SÓ em chamada nova (o
// primeiro carregamento semeia o conjunto; um id que volta depois de um
// atendimento falho não re-apita). O beep é conferido pelas chamadas de
// createOscillator com o AudioContext stubado no window (mesmo desenho do
// teste da TV).
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import WaiterCallBanner from "./WaiterCallBanner";
import type { WaiterCall } from "./lib/realdata";

const call = (id: string, overrides: Partial<WaiterCall> = {}): WaiterCall => ({
  id,
  tableNumber: 4,
  type: "waiter",
  status: "open",
  createdAt: "2026-12-07T12:00:00Z",
  ...overrides,
});

const stubAudio = () => {
  const createOscillator = vi.fn(() => ({
    type: "",
    frequency: { value: 0 },
    connect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  }));
  class FakeAudioContext {
    currentTime = 0;
    destination = {};
    createOscillator = createOscillator;
    createGain = vi.fn(() => ({
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    }));
    resume = vi.fn(async () => {});
  }
  (window as unknown as { AudioContext: unknown }).AudioContext = FakeAudioContext;
  return { createOscillator };
};

afterEach(() => {
  delete (window as unknown as { AudioContext?: unknown }).AudioContext;
  vi.useRealTimers();
});

describe("WaiterCallBanner", () => {
  it("fica invisível sem chamadas abertas", () => {
    const { container } = render(<WaiterCallBanner calls={[]} onAttend={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it("mostra a mesa, o tipo e atende no clique", async () => {
    const onAttend = vi.fn();
    render(
      <WaiterCallBanner
        calls={[call("w1"), call("b1", { tableNumber: 7, type: "bill" })]}
        onAttend={onAttend}
      />,
    );
    expect(screen.getByText(/Mesa 04 - Garçom/)).toBeInTheDocument();
    expect(screen.getByText(/Mesa 07 - Conta/)).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: /Atendido/ })[0]);
    expect(onAttend).toHaveBeenCalledWith("w1");
  });

  it("apita em chamada nova - e não no primeiro carregamento", async () => {
    const { createOscillator } = stubAudio();
    const { rerender } = render(<WaiterCallBanner calls={[call("w1")]} onAttend={vi.fn()} />);
    await act(async () => {});
    expect(createOscillator).not.toHaveBeenCalled();

    rerender(
      <WaiterCallBanner
        calls={[call("w1"), call("w2", { tableNumber: 7, type: "bill" })]}
        onAttend={vi.fn()}
      />,
    );
    await act(async () => {});
    expect(createOscillator).toHaveBeenCalled();
  });

  it("não re-apita quando a chamada volta após um atendimento que falhou", async () => {
    const { createOscillator } = stubAudio();
    const { rerender } = render(<WaiterCallBanner calls={[call("w1")]} onAttend={vi.fn()} />);
    await act(async () => {});
    rerender(<WaiterCallBanner calls={[call("w1"), call("w2")]} onAttend={vi.fn()} />);
    await act(async () => {});
    // Um bipe = dois osciladores (Lá5 → Dó6).
    expect(createOscillator).toHaveBeenCalledTimes(2);

    // Some do banner (otimista) e volta na reconciliação: mesmo id, sem bipe.
    rerender(<WaiterCallBanner calls={[call("w1")]} onAttend={vi.fn()} />);
    await act(async () => {});
    rerender(<WaiterCallBanner calls={[call("w1"), call("w2")]} onAttend={vi.fn()} />);
    await act(async () => {});
    expect(createOscillator).toHaveBeenCalledTimes(2);
  });

  it("envelhece a chamada no tique de 1s", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-07T12:00:00Z"));
    render(
      <WaiterCallBanner
        calls={[call("w1", { createdAt: "2026-12-07T11:59:55Z" })]}
        onAttend={vi.fn()}
      />,
    );
    expect(screen.getByText(/há 5s/)).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.getByText(/há 9s/)).toBeInTheDocument();
  });
});
