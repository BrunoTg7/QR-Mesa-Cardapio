// Aplica o estado autoritativo de uma cobrança de maquininha ao banco.
//
// Compartilhado por `card-charge` (polling) e `card-webhook` (notificação):
// os dois chegam aqui com o MESMO caminho - o corpo do webhook nunca aprova
// nada sozinho, o estado vem de GET no provedor (parseado em cardProviders).
//
// Client tipado estruturalmente de propósito: este módulo NÃO importa o
// supabase-js (jsr:), assim fica testável com vitest por caminho relativo.

import { amountsMatch, isTerminalState, type ChargeState, type ProviderChargeState } from "./cardProviders.ts";

export type AdminClient = {
  from: (table: string) => any;
  rpc: (fn: string, args?: Record<string, unknown>) => Promise<{
    data: unknown;
    error: { message?: string } | null;
  }>;
};

export type ChargeRow = {
  id: string;
  restaurant_id: string;
  bill_id: string | null;
  provider: string;
  order_id: string;
  payment_id: string | null;
  mode: string;
  amount: number;
  method: string;
  status: string;
};

export type Outcome = { state: ChargeState; released: boolean };

/**
 * Processed → aprova a transação pendente + settle_bill (quita conta e marca
 * pedidos pagos). Falho terminal (failed/expired/canceled) → rejeita a
 * transação pendente e, na venda de balcão, libera a mesa técnica
 * (card_charge_release) para o próximo counter_sale não esbarrar em busy.
 * Idempotente: cobrança já terminal devolve o próprio estado sem tocar nada.
 */
export async function applyChargeOutcome(
  admin: AdminClient,
  charge: ChargeRow,
  parsed: ProviderChargeState,
): Promise<Outcome> {
  if (isTerminalState(charge.status as ChargeState)) {
    return { state: charge.status as ChargeState, released: false };
  }

  const state = parsed.state;

  if (state === "processed") {
    // Valor pago ≠ valor cobrado nunca aprova (mesma régua do webhook Pix).
    // Provedores que não informam valor (alguns fluxos do Pagar.me) confiam
    // no estado autoritativo `closed`/pagamento aprovado.
    if (parsed.paidAmount != null && !amountsMatch(Number(charge.amount), parsed.paidAmount)) {
      console.error(
        "card-outcome: amount_mismatch",
        JSON.stringify({ charge: charge.id, expected: charge.amount, paid: parsed.paidAmount }),
      );
      await rejectCharge(admin, charge);
      return { state: "failed", released: false };
    }

    if (charge.bill_id) {
      await admin
        .from("payment_transactions")
        .update({ status: "approved", paid_at: new Date().toISOString() })
        .eq("bill_id", charge.bill_id)
        .eq("status", "pending")
        .eq("method", charge.method);
      const { error } = await admin.rpc("settle_bill", { p_bill_id: charge.bill_id });
      if (error) console.error("card-outcome: settle_bill falhou", error.message);
    }

    await admin
      .from("card_charges")
      .update({
        status: "processed",
        payment_id: parsed.paymentId ?? charge.payment_id,
        updated_at: new Date().toISOString(),
      })
      .eq("id", charge.id);
    return { state: "processed", released: false };
  }

  if (state === "failed" || state === "expired" || state === "canceled") {
    await rejectCharge(admin, charge);
    await admin
      .from("card_charges")
      .update({ status: state, updated_at: new Date().toISOString() })
      .eq("id", charge.id);
    let released = false;
    if (charge.mode === "counter") {
      const { data } = await admin.rpc("card_charge_release", { p_charge_id: charge.id });
      released = (data as { released?: boolean } | null)?.released === true;
    }
    return { state, released };
  }

  // created | at_terminal: só espelha o estado para a UI.
  if (state !== charge.status) {
    await admin
      .from("card_charges")
      .update({ status: state, updated_at: new Date().toISOString() })
      .eq("id", charge.id);
  }
  return { state, released: false };
}

async function rejectCharge(admin: AdminClient, charge: ChargeRow): Promise<void> {
  if (!charge.bill_id) return;
  await admin
    .from("payment_transactions")
    .update({ status: "rejected" })
    .eq("bill_id", charge.bill_id)
    .eq("status", "pending")
    .eq("method", charge.method);
}
