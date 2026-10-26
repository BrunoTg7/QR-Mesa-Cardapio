// Camada fina sobre o SDK oficial MercadoPago.js v2 (checkout transparente,
// spec 2026-10-23): o <script> entra UMA vez na página e o carregamento é
// compartilhado por todos os chamadores (memo de Promise). Falha/timeout
// liberam o memo e removem o <script> para que uma nova tentativa injete
// outro elemento (o navegador não re-tenta scripts que já falharam).
//
// O modal só enxerga o subconjunto que usa (MpCardForm/MpCardFormConfig), o
// que torna a camada testável sem rede: os testes injetam um
// window.MercadoPago falso; o modal é coberto com vi.mock deste módulo.

const SDK_SRC = "https://sdk.mercadopago.com/js/v2";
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

export function loadMpSdk(): Promise<void> {
  // Página (ou HMR) que já tem o SDK global: nada a carregar.
  if (typeof (window as WindowWithMp).MercadoPago !== "undefined") return Promise.resolve();
  if (loadPromise) return loadPromise;

  loadPromise = new Promise<void>((resolve, reject) => {
    const fail = (error: Error) => {
      clearTimeout(timeout);
      scriptEl?.remove();
      scriptEl = null;
      loadPromise = null;
      reject(error);
    };
    const timeout = setTimeout(() => fail(new Error("mp_sdk_timeout")), LOAD_TIMEOUT_MS);

    const el = document.createElement("script");
    el.src = SDK_SRC;
    el.async = true;
    el.addEventListener("load", () => {
      clearTimeout(timeout);
      resolve();
    });
    el.addEventListener("error", () => fail(new Error("mp_sdk_load_failed")));
    scriptEl = el;
    document.head.appendChild(el);
  });
  return loadPromise;
}

export function createCardForm(publicKey: string, config: MpCardFormConfig): MpCardForm {
  const Ctor = (window as WindowWithMp).MercadoPago;
  if (typeof Ctor === "undefined") throw new Error("mp_sdk_not_loaded");
  const mp = new Ctor(publicKey, { locale: "pt-BR" });
  return mp.cardForm({ iframe: true, ...config });
}
