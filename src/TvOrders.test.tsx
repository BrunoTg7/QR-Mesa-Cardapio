// Fase 1 (item 2): TV de pedidos (/tv/:token). A tela só consulta a RPC
// `tv_orders` (anon não tem select de orders) e trata três desfechos: dado
// ok nas duas colunas, token inválido (tela fixa, retry manual) e falha de
// rede (banner + reconexão). O beep exige o som armado por gesto do usuário
// (regra de autoplay dos navegadores) e o "Pronto" some passado o hold.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  fetchTvDeliveryOrders,
  fetchTvOrders,
  type TvDeliveryOrder,
  type TvFetchResult,
  type TvOrder,
} from "./lib/realdata";
import TvOrders from "./TvOrders";

vi.mock("./lib/realdata", () => ({
  fetchTvOrders: vi.fn(),
  fetchTvDeliveryOrders: vi.fn(),
}));

const ok = (orders: TvOrder[], hold = 60): TvFetchResult => ({
  kind: "ok",
  snapshot: { restaurant: "Bistrô da Praça", hold, orders },
});

const deliveryOk = (orders: TvDeliveryOrder[]) => ({ kind: "ok" as const, orders });

const deliveryOrder = (
  orderId: string,
  label: string,
  status: TvDeliveryOrder["status"],
  channel: TvDeliveryOrder["channel"] = "delivery",
  zone: string | null = null,
): TvDeliveryOrder => ({
  orderId,
  label,
  status,
  statusChangedAt: Date.now(),
  channel,
  zone,
});

beforeEach(() => {
  // Por padrão a TV não tem pedido de delivery — cada teste que precisa
  // sobrescreve o mock.
  vi.mocked(fetchTvDeliveryOrders).mockResolvedValue(deliveryOk([]));
});

const order = (
  number: number,
  label: string,
  status: TvOrder["status"],
  ageSeconds = 0,
): TvOrder => ({
  number,
  label,
  status,
  statusChangedAt: Date.now() - ageSeconds * 1000,
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  // O toggle de delivery fica salvo por token (localStorage) — limpa entre
  // os testes para um não herdar a escolha do anterior.
  window.localStorage.clear();
  delete (window as unknown as { AudioContext?: unknown }).AudioContext;
});

describe("TvOrders", () => {
  it("renderiza as duas colunas com número, primeiro nome e mesa", async () => {
    vi.mocked(fetchTvOrders).mockResolvedValue(
      ok([
        order(123, "Maria", "preparing"),
        order(7, "Mesa 4", "ready"),
        order(9, "João", "received"),
      ]),
    );

    render(<TvOrders token="tok" />);

    expect(await screen.findByText("Bistrô da Praça")).toBeTruthy();
    expect(screen.getByText("Preparando")).toBeTruthy();
    expect(screen.getByText("Pronto")).toBeTruthy();
    expect(screen.getByText("#123")).toBeTruthy();
    expect(screen.getByText("Maria")).toBeTruthy();
    expect(screen.getByText("#9")).toBeTruthy();
    expect(screen.getByText("#7")).toBeTruthy();
    expect(screen.getByText("Mesa 4")).toBeTruthy();
    // Recorte mínimo: a tela nunca recebe telefone, itens ou valores.
    expect(screen.queryByText(/telefone|itens|R\$/i)).toBeNull();
  });

  it("consulta a cada 4s", async () => {
    vi.useFakeTimers();
    vi.mocked(fetchTvOrders).mockResolvedValue(ok([]));

    render(<TvOrders token="tok" />);
    await act(async () => {});
    expect(fetchTvOrders).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3999);
    });
    expect(fetchTvOrders).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(fetchTvOrders).toHaveBeenCalledTimes(2);
  });

  it("beepa quando um pedido entra em Pronto — só com o som armado", async () => {
    const createOscillator = vi.fn(() => ({
      type: "",
      frequency: { value: 0 },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    }));
    const createGain = vi.fn(() => ({
      gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
    }));
    class FakeAudioContext {
      currentTime = 0;
      destination = {};
      createOscillator = createOscillator;
      createGain = createGain;
      resume = vi.fn(async () => {});
    }
    (window as unknown as { AudioContext: unknown }).AudioContext = FakeAudioContext;

    vi.useFakeTimers();
    vi.mocked(fetchTvOrders)
      .mockResolvedValueOnce(ok([order(10, "Ana", "preparing")]))
      .mockResolvedValue(ok([order(10, "Ana", "ready")]));

    render(<TvOrders token="tok" />);
    await act(async () => {});

    // Primeiro carregamento semeia o conjunto: nada de apitar ao ligar.
    expect(createOscillator).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /ativar som/i }));
    await act(async () => {});

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(createOscillator).toHaveBeenCalled();
  });

  it("esconde o Pronto depois do hold configurado", async () => {
    vi.mocked(fetchTvOrders).mockResolvedValue(
      ok(
        [
          order(10, "Ana", "ready", 5), // 5s: dentro do hold de 60s
          order(11, "Beto", "ready", 61), // 61s: já venceu
        ],
        60,
      ),
    );

    render(<TvOrders token="tok" />);

    expect(await screen.findByText("#10")).toBeTruthy();
    expect(screen.queryByText("#11")).toBeNull();
  });

  it("mostra o banner de sem conexão e some quando a rede volta", async () => {
    vi.useFakeTimers();
    vi.mocked(fetchTvOrders)
      .mockResolvedValueOnce({ kind: "offline" })
      .mockResolvedValue(ok([order(3, "Cleo", "received")]));

    render(<TvOrders token="tok" />);
    await act(async () => {});
    expect(screen.getByText(/Sem conexão/)).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000);
    });
    expect(screen.queryByText(/Sem conexão/)).toBeNull();
    expect(screen.getByText("#3")).toBeTruthy();
  });

  it("token inválido mostra a tela fixa e o botão tenta de novo", async () => {
    vi.mocked(fetchTvOrders).mockResolvedValueOnce({ kind: "invalid" }).mockResolvedValue(ok([]));

    render(<TvOrders token="morto" />);

    expect(await screen.findByText("Link da TV inválido ou desativado.")).toBeTruthy();
    expect(fetchTvOrders).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /tentar de novo/i }));
    expect(await screen.findByText("Bistrô da Praça")).toBeTruthy();
    expect(fetchTvOrders).toHaveBeenCalledTimes(2);
  });

  // Fase 3 (item 5): canal de delivery na TV.
  it("mostra o pedido de delivery na coluna e o toggle esconde", async () => {
    vi.mocked(fetchTvOrders).mockResolvedValue(ok([order(7, "Mesa 4", "ready")]));
    vi.mocked(fetchTvDeliveryOrders).mockResolvedValue(
      deliveryOk([deliveryOrder("pedido-1", "Dona Marta", "received", "delivery", "Centro")]),
    );

    render(<TvOrders token="tok" />);

    expect(await screen.findByText("Dona Marta")).toBeTruthy();
    expect(screen.getByText("Centro")).toBeTruthy();
    expect(screen.getByText("Delivery")).toBeTruthy();

    // Desligando o canal, o pedido de delivery sai da tela.
    fireEvent.click(screen.getByRole("button", { name: /delivery ligado/i }));
    await act(async () => {});
    expect(screen.queryByText("Dona Marta")).toBeNull();
    // O salão continua na tela.
    expect(screen.getByText("#7")).toBeTruthy();
  });

  it("a retirada aparece com o badge próprio", async () => {
    vi.mocked(fetchTvOrders).mockResolvedValue(ok([]));
    vi.mocked(fetchTvDeliveryOrders).mockResolvedValue(
      deliveryOk([deliveryOrder("pedido-2", "Seu João", "preparing", "takeout")]),
    );

    render(<TvOrders token="tok" />);

    expect(await screen.findByText("Seu João")).toBeTruthy();
    expect(screen.getByText("Retirada")).toBeTruthy();
  });
});
