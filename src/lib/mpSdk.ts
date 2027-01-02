// Camada fina sobre o SDK oficial MercadoPago.js v2 (checkout transparente,
// spec 2026-10-23): o <script> entra UMA vez na página e o carregamento é
// compartilhado por todos os chamadores (memo de Promise). Falha/timeout
// liberam o memo e removem o <script> para que uma nova tentativa injete
// outro elemento (o navegador não re-tenta scripts que já falharam).
//
// Auditoria 2026-10-29, item 15 - versão FIXADA: o MP só publica
// `https://sdk.mercadopago.com/js/v2` (sempre a última; URLs versionadas dão
// 404) e o bundle é idêntico entre navegadores modernos (SHA-256 Chrome ==
// Safari conferido em 2026-10-30). Hospedamos então o snapshot oficial em
// /mp-sdk/ (Apache-2.0) e carregamos DELE primeiro; se o arquivo local
// falhar, caímos para a URL oficial (fail-open) - o checkout nunca fica sem
// SDK. Atualização do snapshot: baixar a URL oficial, salvar com a data de
// hoje em public/mp-sdk/ e trocar PINNED_SRC abaixo.
//
// O modal só enxerga o subconjunto que usa (MpCardForm/MpCardFormConfig), o
// que torna a camada testável sem rede: os testes injetam um
// window.MercadoPago falso; o modal é coberto com vi.mock deste módulo.

const PINNED_SRC = "/mp-sdk/v2-2026-10-30.js";
const OFFICIAL_SRC = "https://sdk.mercadopago.com/js/v2";
const LOAD_TIMEOUT_MS = 15_000;

export type MpCardFormData = {
  token?: string;
  paymentMethodId?: string;
  issuerId?: string;
  amount?: string;
  installments?: string;
  cardholderEmail?: string;
  identificationNumber?: string;
  identificationType?: string;
};

export type MpCardForm = {
  getCardFormData: () => MpCardFormData;
  destroy?: () => void;
};

export type MpCardFormConfig = {
  amount: string;
  form: Record<string, { id: string; placeholder?: string }>;
  callbacks: {
    onFormMounted?: (error?: unknown) => void;
    onSubmit?: (event?: { preventDefault?: () => void }) => void | Promise<void>;
  };
};

type MpInstance = {
  cardForm: (config: MpCardFormConfig & { iframe?: boolean }) => MpCardForm;
};

type MercadoPagoCtor = new (publicKey: string, options?: { locale?: string }) => MpInstance;

type WindowWithMp = Window & { MercadoPago?: MercadoPagoCtor };

let loadPromise: Promise<void> | null = null;
let scriptEl: HTMLScriptElement | null = null;

// Injeta UM <script> e resolve/rejeita no par load/error dele.
function tryLoad(src: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const el = document.createElement("script");
    el.src = src;
    el.async = true;
    el.addEventListener("load", () => {
      if (scriptEl === el) scriptEl = null;
      resolve();
    });
    el.addEventListener("error", () => {
      el.remove();
      if (scriptEl === el) scriptEl = null;
      reject(new Error("mp_sdk_load_failed"));
    });
    scriptEl = el;
    document.head.appendChild(el);
  });
}

export function loadMpSdk(): Promise<void> {
  // Página (ou HMR) que já tem o SDK global: nada a carregar.
  if (typeof (window as WindowWithMp).MercadoPago !== "undefined") return Promise.resolve();
  if (loadPromise) return loadPromise;

  loadPromise = new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      scriptEl?.remove();
      scriptEl = null;
      loadPromise = null;
      reject(new Error("mp_sdk_timeout"));
    }, LOAD_TIMEOUT_MS);

    // Versão fixada primeiro; se o arquivo local falhar, o oficial assume.
    tryLoad(PINNED_SRC)
      .catch(() => tryLoad(OFFICIAL_SRC))
      .then(() => {
        clearTimeout(timeout);
        resolve();
      })
      .catch((error: unknown) => {
        clearTimeout(timeout);
        loadPromise = null;
        reject(error instanceof Error ? error : new Error("mp_sdk_load_failed"));
      });
  });
  return loadPromise;
}

export function createCardForm(publicKey: string, config: MpCardFormConfig): MpCardForm {
  const Ctor = (window as WindowWithMp).MercadoPago;
  if (typeof Ctor === "undefined") throw new Error("mp_sdk_not_loaded");
  const mp = new Ctor(publicKey, { locale: "pt-BR" });
  return mp.cardForm({ iframe: true, ...config });
}
