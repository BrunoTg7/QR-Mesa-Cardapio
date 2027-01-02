// Adaptadores de maquininha (supabase/functions/_shared/cardProviders.ts).
// Lógica pura → testada aqui por caminho relativo (mesma fonte que as edge
// functions deployam).
import { describe, expect, it } from "vitest";
import {
  AMOUNT_TOLERANCE,
  amountsMatch,
  buildMpPointOrder,
  buildPagarmeOrder,
  centsToMoney,
  isTerminalState,
  moneyToCents,
  moneyToString,
  mpMethodFor,
  parseIsoDurationMs,
  parseMpPointOrder,
  parsePagarmeOrder,
} from "../../supabase/functions/_shared/cardProviders";

describe("conversão de valores", () => {
  it("decimal com 2 casas para o MP e centavos inteiros para o Pagar.me", () => {
    expect(moneyToString(24)).toBe("24.00");
    expect(moneyToString(24.5)).toBe("24.50");
    expect(moneyToString(0.1 + 0.2)).toBe("0.30");
    expect(moneyToCents(24.9)).toBe(2490);
    expect(centsToMoney(2490)).toBe(24.9);
  });

  it("match de valor tolera só arredondamento de centavo", () => {
    expect(amountsMatch(10, 10)).toBe(true);
    expect(amountsMatch(10, 10.004)).toBe(true);
    expect(amountsMatch(10, 10.01)).toBe(false);
    expect(amountsMatch(10, null)).toBe(false);
    expect(AMOUNT_TOLERANCE).toBe(0.005);
  });
});

describe("adaptador Mercado Pago Point", () => {
  it("monta a order point com valor decimal e terminal", () => {
    const body = buildMpPointOrder({
      amount: 24.5,
      externalReference: "rest:bill",
      terminalId: "NEWLAND_N950__SBX0000001",
      method: "credit_card",
    });
    expect(body.type).toBe("point");
    expect(body.external_reference).toBe("rest:bill");
    expect(body.expiration_time).toBe("PT5M");
    expect((body.transactions as any).payments[0].amount).toBe("24.50");
    expect((body.config as any).point.terminal_id).toBe("NEWLAND_N950__SBX0000001");
    expect((body.config as any).payment_method.default_type).toBe("credit_card");
  });

  it("mapeia o método do sistema para o tipo aceito no terminal", () => {
    expect(mpMethodFor("credit_card")).toBe("credit_card");
    expect(mpMethodFor("debit_card")).toBe("debit_card");
    expect(mpMethodFor("meal_voucher")).toBe("voucher_card");
    // Sem método: o terminal deixa o cliente escolher.
    const body = buildMpPointOrder({ amount: 10, externalReference: "r:b", terminalId: "T" });
    expect((body.config as any).payment_method).toBeUndefined();
  });

  it("interpreta o estado autoritativo da order", () => {
    expect(
      parseMpPointOrder({
        status: "processed",
        transactions: { payments: [{ id: "PAY1", amount: "24.00", status: "approved" }] },
      }),
    ).toEqual({ state: "processed", paymentId: "PAY1", paidAmount: 24 });

    expect(
      parseMpPointOrder({
        status: "payment_finished",
        transactions: { payments: [{ id: "PAY2", amount: 5, status: "rejected" }] },
      }).state,
    ).toBe("failed");

    expect(parseMpPointOrder({ status: "canceled" }).state).toBe("canceled");
    expect(parseMpPointOrder({ status: "expired" }).state).toBe("expired");
    expect(parseMpPointOrder({ status: "at_terminal" }).state).toBe("at_terminal");
    expect(parseMpPointOrder({ status: "created" }).state).toBe("created");
    expect(parseMpPointOrder(null).state).toBe("created");
  });

  it("estados terminais são os únicos que encerram a cobrança", () => {
    expect(isTerminalState("processed")).toBe(true);
    expect(isTerminalState("failed")).toBe(true);
    expect(isTerminalState("canceled")).toBe(true);
    expect(isTerminalState("expired")).toBe(true);
    expect(isTerminalState("created")).toBe(false);
    expect(isTerminalState("at_terminal")).toBe(false);
  });

  it("lê durações ISO do MP", () => {
    expect(parseIsoDurationMs("PT30S")).toBe(30_000);
    expect(parseIsoDurationMs("PT5M")).toBe(300_000);
    expect(parseIsoDurationMs("PT1H30M")).toBe(5_400_000);
    expect(parseIsoDurationMs("banana")).toBeNull();
  });
});

describe("adaptador Pagar.me Connect (Stone/Ton)", () => {
  it("monta pedido aberto em centavos com serial do device", () => {
    const body = buildPagarmeOrder({
      amount: 24.9,
      serials: ["PB0921C470442"],
      displayName: "Mesa 12",
      method: "debit_card",
    });
    expect(body.closed).toBe(false);
    expect((body.items as any)[0].amount).toBe(2490);
    expect((body.poi_payment_settings as any).devices_serial_number).toEqual(["PB0921C470442"]);
    expect((body.poi_payment_settings as any).payment_setup.type).toBe("debit");
    expect((body.customer as any).name).toBe("Cliente");
  });

  it("vale-refeição deixa o operador escolher no POS", () => {
    const body = buildPagarmeOrder({ amount: 10, serials: ["S"], displayName: "Balcão", method: "meal_voucher" });
    expect((body.poi_payment_settings as any).payment_setup).toBeUndefined();
  });

  it("interpreta o estado do pedido Connect", () => {
    expect(parsePagarmeOrder({ closed: true, paid_amount: 2490 }).paidAmount).toBe(24.9);
    expect(parsePagarmeOrder({ closed: false, status: "pending" }).state).toBe("created");
    expect(parsePagarmeOrder({ closed: false, canceled_at: "2026-01-01" }).state).toBe("canceled");
    expect(parsePagarmeOrder({ closed: false, status: "canceled" }).state).toBe("canceled");
    expect(
      parsePagarmeOrder({ closed: false, payments: [{ id: "ch_1", status: "paid", amount: 1000 }] })
        .state,
    ).toBe("processed");
    expect(
      parsePagarmeOrder({ closed: false, payments: [{ status: "refused" }] }).state,
    ).toBe("failed");
    expect(parsePagarmeOrder(null).state).toBe("created");
  });
});
