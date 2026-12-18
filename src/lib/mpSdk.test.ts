// SDK do Mercado Pago (checkout transparente, spec 2026-10-23): o <script>
// entra UMA vez na página e o carregamento é compartilhado por todos os
// chamadores (memo de Promise). jsdom não executa scripts externos — os
// eventos load/error são disparados manualmente, o que torna cada caminho
// determinístico (sucesso, falha com fallback, retry e timeout de 15s).
//
// Auditoria 2026-10-29, item 15: a versão do SDK fica FIXADA em
// /mp-sdk/v2-2026-10-30.js (snapshot oficial hospedado por nós — o MP não
// publica URL versionada). Se o arquivo local falhar, cai para a URL
// oficial (fail-open), para o checkout nunca ficar sem SDK.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PINNED_SRC = "/mp-sdk/v2-2026-10-30.js";
const OFFICIAL_SRC = "https://sdk.mercadopago.com/js/v2";
const scriptBy = (src: string) =>
  Array.from(document.querySelectorAll<HTMLScriptElement>(`script[src="${src}"]`));
const pinnedScripts = () => scriptBy(PINNED_SRC);
const officialScripts = () => scriptBy(OFFICIAL_SRC);

const loadModule = async () => {
  vi.resetModules();
  return import("./mpSdk");
};

// Dois microturnos: rejeição → catch → injeção do próximo src.
const settle = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

beforeEach(() => {
  for (const el of [...pinnedScripts(), ...officialScripts()]) el.remove();
  delete (window as { MercadoPago?: unknown }).MercadoPago;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("loadMpSdk", () => {
  it("injeta primeiro o SDK versão-fixada local, com src e async", async () => {
    const { loadMpSdk } = await loadModule();
    const pending = loadMpSdk();
    pending.catch(() => {});
    expect(pinnedScripts()).toHaveLength(1);
    expect(pinnedScripts()[0].getAttribute("src")).toBe(PINNED_SRC);
    expect(pinnedScripts()[0].async).toBe(true);
    expect(officialScripts()).toHaveLength(0);
  });

  it("reusa a promessa na segunda chamada e não duplica o script", async () => {
    const { loadMpSdk } = await loadModule();
    const first = loadMpSdk();
    const second = loadMpSdk();
    expect(second).toBe(first);
    expect(pinnedScripts()).toHaveLength(1);
    first.catch(() => {});
  });

  it("resolve quando o script carrega", async () => {
    const { loadMpSdk } = await loadModule();
    const pending = loadMpSdk();
    pinnedScripts()[0].dispatchEvent(new Event("load"));
    await expect(pending).resolves.toBeUndefined();
  });

  it("falha do arquivo local injeta o SDK oficial (fail-open)", async () => {
    const { loadMpSdk } = await loadModule();
    const pending = loadMpSdk();
    pending.catch(() => {});
    const pinned = pinnedScripts()[0];
    pinned.dispatchEvent(new Event("error"));
    await settle();
    // O script que falhou sai do DOM; o oficial assume.
    expect(pinnedScripts()).toHaveLength(0);
    expect(officialScripts()).toHaveLength(1);
    expect(officialScripts()[0].getAttribute("src")).toBe(OFFICIAL_SRC);
  });

  it("falha nos DOIS src rejeita e a nova tentativa recomeça pelo local", async () => {
    const { loadMpSdk } = await loadModule();
    const pending = loadMpSdk();
    pending.catch(() => {});
    pinnedScripts()[0].dispatchEvent(new Event("error"));
    await settle();
    officialScripts()[0].dispatchEvent(new Event("error"));
    await expect(pending).rejects.toThrow("mp_sdk_load_failed");

    const retry = loadMpSdk();
    retry.catch(() => {});
    // A tentativa nova injeta de novo o arquivo versionado.
    expect(pinnedScripts()).toHaveLength(1);
    expect(pinnedScripts()[0]).not.toBeUndefined();
  });

  it("resolve sem injetar script quando o SDK já está global na página", async () => {
    (window as { MercadoPago?: unknown }).MercadoPago = class {};
    const { loadMpSdk } = await loadModule();
    await expect(loadMpSdk()).resolves.toBeUndefined();
    expect(pinnedScripts()).toHaveLength(0);
    expect(officialScripts()).toHaveLength(0);
  });

  it("rejeita após 15s sem carregar e libera nova tentativa", async () => {
    const { loadMpSdk } = await loadModule();
    vi.useFakeTimers();
    const pending = loadMpSdk();
    const expectation = expect(pending).rejects.toThrow("mp_sdk_timeout");
    await vi.advanceTimersByTimeAsync(15_000);
    await expectation;
    const retry = loadMpSdk();
    retry.catch(() => {});
    expect(pinnedScripts()).toHaveLength(1);
  });
});

describe("createCardForm", () => {
  it("instancia o SDK com locale pt-BR e repassa o config com iframe", async () => {
    const seen: { pk: string; locale?: string } = { pk: "", locale: undefined };
    const cardFormCalls: unknown[] = [];
    class FakeMercadoPago {
      constructor(pk: string, options?: { locale?: string }) {
        seen.pk = pk;
        seen.locale = options?.locale;
      }
      cardForm(config: unknown) {
        cardFormCalls.push(config);
        return { getCardFormData: () => ({ token: "tok" }) };
      }
    }
    (window as { MercadoPago?: unknown }).MercadoPago = FakeMercadoPago;

    const { createCardForm } = await loadModule();
    const form = createCardForm("TEST-chave", {
      amount: "49.9",
      form: { cardNumber: { id: "form-checkout__cardNumber" } },
      callbacks: {},
    });

    expect(seen).toEqual({ pk: "TEST-chave", locale: "pt-BR" });
    expect(cardFormCalls).toHaveLength(1);
    const config = cardFormCalls[0] as { iframe?: boolean; amount?: string };
    expect(config.iframe).toBe(true);
    expect(config.amount).toBe("49.9");
    expect(form.getCardFormData()).toEqual({ token: "tok" });
  });
});
