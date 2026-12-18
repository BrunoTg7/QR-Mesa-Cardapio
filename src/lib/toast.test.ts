// Store de toasts (auditoria 2026-10-29, item 12): a store é pura (sem
// React), então os testes cobrem push/auto-dismiss/subscrição e a regra do
// friendlyError (mensagem técnica vira fallback amigável).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearToasts,
  dismissToast,
  friendlyError,
  getToasts,
  subscribeToasts,
  toast,
} from "./toast";

beforeEach(() => {
  clearToasts();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  clearToasts();
});

describe("toast", () => {
  it("adiciona item com tom info por padrão", () => {
    toast("Pedido enviado.");
    expect(getToasts()).toEqual([{ id: 1, message: "Pedido enviado.", tone: "info" }]);
  });

  it("empilha vários itens e cada um tem id próprio", () => {
    toast("um", "info");
    toast("dois", "error");
    const items = getToasts();
    expect(items).toHaveLength(2);
    expect(items[0]!.id).not.toBe(items[1]!.id);
    expect(items[1]!.tone).toBe("error");
  });

  it("notifica assinante no push e no dismiss", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToasts(listener);
    const id = toast("avisado");
    expect(listener).toHaveBeenCalledTimes(1);
    dismissToast(id);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(getToasts()).toHaveLength(0);
    unsubscribe();
    toast("depois do unsubscribe");
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("some sozinho após o tempo (auto-dismiss)", () => {
    toast("temporário", "info", 3000);
    expect(getToasts()).toHaveLength(1);
    vi.advanceTimersByTime(2999);
    expect(getToasts()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(getToasts()).toHaveLength(0);
  });

  it("durationMs = 0 mantém o toast fixo", () => {
    toast("fixo", "error", 0);
    vi.advanceTimersByTime(60_000);
    expect(getToasts()).toHaveLength(1);
  });

  it("dismiss de id inexistente não estoura nem limpa os demais", () => {
    toast("fica");
    dismissToast(999);
    expect(getToasts()).toHaveLength(1);
  });
});

describe("friendlyError", () => {
  it("devolve fallback para erro vazio", () => {
    expect(friendlyError(undefined)).toBe("Não foi possível concluir a operação. Tente de novo.");
    expect(friendlyError("", "fallback")).toBe("fallback");
  });

  it("substitui mensagem técnica do Postgres/PostgREST", () => {
    expect(friendlyError('duplicate key value violates unique constraint "uq_email"')).toBe(
      "Não foi possível concluir a operação. Tente de novo.",
    );
    expect(
      friendlyError('new row violates row-level security policy for table "orders"', "ops"),
    ).toBe("ops");
    expect(
      friendlyError("Could not find the function public.nope() in the schema cache", "sem rpc"),
    ).toBe("sem rpc");
  });

  it("mantém mensagem já em pt-BR (traduções do realdata)", () => {
    expect(friendlyError("Mesa bloqueada temporariamente por tentativas. Chame o garçom.")).toBe(
      "Mesa bloqueada temporariamente por tentativas. Chame o garçom.",
    );
  });
});
