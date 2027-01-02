// Cliente da maquininha (src/lib/cardMachine.ts) - invoke mockado.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock("./backend", () => ({ supabase: { functions: { invoke } } }));

import {
  cancelMachineCharge,
  chargeCounterOnMachine,
  chargeTableOnMachine,
  fetchMachineConfig,
  isCardMachineMethod,
  machineIsReady,
  pollMachineCharge,
  saveMachineSecret,
} from "./cardMachine";

beforeEach(() => {
  invoke.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const okCharge = {
  ok: true,
  chargeId: "charge-1",
  billId: "bill-1",
  orderId: "ORD1",
  total: 24.9,
  expiresAt: "2026-12-28T12:05:00.000Z",
};

describe("gates da maquininha", () => {
  it("só cartão de crédito/débito/vale vai para o terminal", () => {
    expect(isCardMachineMethod("credit_card")).toBe(true);
    expect(isCardMachineMethod("debit_card")).toBe(true);
    expect(isCardMachineMethod("meal_voucher")).toBe(true);
    expect(isCardMachineMethod("pix")).toBe(false);
    expect(isCardMachineMethod("cash")).toBe(false);
  });

  it("machineIsReady exige provedor + credencial + terminal", () => {
    expect(machineIsReady(null)).toBe(false);
    expect(machineIsReady({ ok: true, provider: null, terminalId: null, serials: [], hasMpToken: true, hasPagarmeKey: true, pagarmeRefererConfigured: true })).toBe(false);
    expect(machineIsReady({ ok: true, provider: "mercadopago_point", terminalId: null, serials: [], hasMpToken: true, hasPagarmeKey: false, pagarmeRefererConfigured: false })).toBe(false);
    expect(machineIsReady({ ok: true, provider: "mercadopago_point", terminalId: "T", serials: [], hasMpToken: true, hasPagarmeKey: false, pagarmeRefererConfigured: false })).toBe(true);
    expect(machineIsReady({ ok: true, provider: "pagarme_connect", terminalId: null, serials: ["S"], hasMpToken: false, hasPagarmeKey: true, pagarmeRefererConfigured: true })).toBe(true);
    expect(machineIsReady({ ok: true, provider: "pagarme_connect", terminalId: null, serials: [], hasMpToken: false, hasPagarmeKey: true, pagarmeRefererConfigured: true })).toBe(false);
  });
});

describe("cobrança na maquininha", () => {
  it("envia a cobrança de mesa com o método e lê o resultado", async () => {
    invoke.mockResolvedValue({ data: okCharge, error: null });
    const result = await chargeTableOnMachine({
      restaurantId: "r1",
      tableUid: "t1",
      method: "credit_card",
      serviceFeeEnabled: true,
    });
    expect(result).toEqual({ ok: true, ...okCharge });
    expect(invoke).toHaveBeenCalledWith("card-charge", {
      body: {
        action: "charge",
        restaurantId: "r1",
        mode: "table",
        tableUid: "t1",
        method: "credit_card",
        scope: "mesa",
        person: null,
        serviceFeeEnabled: true,
        discount: 0,
        tip: 0,
        couponCode: null,
        amount: null,
      },
    });
  });

  it("recusa método que não é cartão sem invoking", async () => {
    const result = await chargeCounterOnMachine({
      restaurantId: "r1",
      items: [{ product_id: "p1", quantity: 1 }],
      method: "cash",
    });
    expect(result.ok).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("traduz recusa de negócio vinda no corpo do erro HTTP", async () => {
    invoke.mockResolvedValue({
      data: null,
      error: {
        message: "non-2xx",
        context: { json: async () => ({ ok: false, error: "integration_not_configured" }) },
      },
    });
    const result = await chargeTableOnMachine({
      restaurantId: "r1",
      tableUid: "t1",
      method: "debit_card",
    });
    expect(result).toEqual({ ok: false, error: "Maquininha não configurada. Conecte o provedor na aba Pagamentos." });
  });

  it("traduz counter_busy do balcão", async () => {
    invoke.mockResolvedValue({
      data: { ok: false, error: "counter_busy" },
      error: null,
    });
    const result = await chargeCounterOnMachine({
      restaurantId: "r1",
      items: [{ product_id: "p1", quantity: 1 }],
      method: "credit_card",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/venda em aberto no balcão/i);
  });
});

describe("status, cancelamento e polling", () => {
  it("lê o estado da cobrança", async () => {
    invoke.mockResolvedValue({
      data: { ok: true, state: "at_terminal", released: false, billStatus: "aberta" },
      error: null,
    });
    const result = await pollMachineCharge(
      { restaurantId: "r1", chargeId: "charge-1" },
      { intervalMs: 1, timeoutMs: 50 },
    );
    expect(result.state).toBe("at_terminal");
    expect(result.timedOut).toBe(true);
  });

  it("para no estado terminal e reporta onState", async () => {
    const states = ["created", "processed"];
    invoke.mockImplementation(async () => {
      const state = states.length > 1 ? states.shift() : "processed";
      return { data: { ok: true, state, released: false, billStatus: state === "processed" ? "quitada" : "aberta" }, error: null };
    });
    const seen: string[] = [];
    const result = await pollMachineCharge(
      { restaurantId: "r1", chargeId: "charge-1" },
      { intervalMs: 1, timeoutMs: 2000, onState: (state) => seen.push(state) },
    );
    expect(result.state).toBe("processed");
    expect(result.timedOut).toBe(false);
    expect(result.billStatus).toBe("quitada");
    expect(seen).toEqual(["created", "processed"]);
  });

  it("cancela a cobrança", async () => {
    invoke.mockResolvedValue({ data: { ok: true, state: "canceled", released: true }, error: null });
    const result = await cancelMachineCharge({ restaurantId: "r1", chargeId: "charge-1" });
    expect(result).toEqual({ ok: true, state: "canceled", released: true });
  });
});

describe("configuração", () => {
  it("lê o status da configuração sem vazar segredo", async () => {
    invoke.mockResolvedValue({
      data: {
        ok: true,
        provider: "mercadopago_point",
        terminalId: "T",
        serials: [],
        hasMpToken: true,
        hasPagarmeKey: false,
        pagarmeRefererConfigured: false,
      },
      error: null,
    });
    const status = await fetchMachineConfig("r1");
    expect(status).toMatchObject({ provider: "mercadopago_point", terminalId: "T", hasMpToken: true });
    expect(status).not.toHaveProperty("mpAccessToken");
  });

  it("salva a SK do Pagar.me e traduz recusa", async () => {
    invoke.mockResolvedValue({ data: { ok: true }, error: null });
    await expect(saveMachineSecret({ restaurantId: "r1", pagarmeSecretKey: "sk_live_1" })).resolves.toBeNull();

    invoke.mockResolvedValue({ data: { ok: false, error: "forbidden" }, error: null });
    await expect(saveMachineSecret({ restaurantId: "r1", pagarmeSecretKey: null })).resolves.toMatch(/permissão/i);
  });
});
