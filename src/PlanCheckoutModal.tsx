// Modal de checkout transparente da assinatura (spec 2026-10-23): cartão
// 100% dentro do site (SDK oficial do Mercado Pago em iframe) + Pix/boleto
// caindo no checkout hospedado (a API de assinaturas do MP não financia
// recorrência via Pix hoje). Landing, banner do painel e Settings abrem
// ESTE modal (2026-10-28, pedido do dono - nada de redirect no cartão).
// O App renderiza e recarrega a membership via onVerified → religação sem
// reload.
//
// Ativação:
//   subscribe activated=true        → sucesso na hora (RPC da 15 já ligou);
//   activated=false (RPC falhou ou  → plans-verify: busca por
//   status pendente no MP)             external_reference + RPC idempotente
//                                     → autocura (sucesso/processando);
//   recusa do cartão (MP 402)       → alerta + retry liberado (nenhuma
//                                     assinatura foi criada);
//   verify não resolve              → fase "falha": alerta + fallback
//                                     hospedado, SEM retry do cartão (um
//                                     novo submit criaria a 2ª assinatura
//                                     com um cartão-token novo).

import { useEffect, useRef, useState } from "react";
import { createCardForm, loadMpSdk, type MpCardForm } from "./lib/mpSdk";
import { fetchPlanPublicKey, subscribeWithCard, verifySubscription } from "./lib/realdata";
import { planLabel, planPrice, planPriceLabel } from "./lib/subscription";

type Plan = "basico" | "profissional";

export type PlanCheckoutModalProps = {
  plan: Plan;
  restaurantId: string;
  /** Redirect ao checkout hospedado (aba Pix/boleto + fallback). null = redirecionando. */
  onHosted: (plan: Plan) => Promise<string | null>;
  /** Recarrega a membership da landing (religação sem reload). */
  onVerified: () => void;
  onClose: () => void;
};

type Fase = "carregando" | "pronto" | "falha" | "enviando" | "sucesso" | "processando";

const MOUNT_ERROR = "Não foi possível carregar o formulário seguro de pagamento.";
const TOKEN_ERROR = "Não foi possível ler os dados do cartão. Confira os campos e tente de novo.";

export default function PlanCheckoutModal({
  plan,
  restaurantId,
  onHosted,
  onVerified,
  onClose,
}: PlanCheckoutModalProps) {
  const [aba, setAba] = useState<"cartao" | "pix">("cartao");
  const [fase, setFase] = useState<Fase>("carregando");
  const [erro, setErro] = useState<string | null>(null);
  const [processandoMsg, setProcessandoMsg] = useState<string | null>(null);
  const [pixEnviando, setPixEnviando] = useState(false);
  const formRef = useRef<MpCardForm | null>(null);
  const enviandoRef = useRef(false);
  const onVerifiedRef = useRef(onVerified);
  onVerifiedRef.current = onVerified;

  const price = planPriceLabel(plan);
  const travado = fase === "enviando" || pixEnviando;

  const submitCard = async () => {
    if (enviandoRef.current) return;
    const data = formRef.current?.getCardFormData();
    if (!data?.token) {
      setErro(TOKEN_ERROR);
      return;
    }
    enviandoRef.current = true;
    setErro(null);
    setFase("enviando");
    try {
      const result = await subscribeWithCard({
        restaurantId,
        plan,
        cardTokenId: data.token,
        holderEmail: data.cardholderEmail || undefined,
      });
      if (result.error) {
        // Recusa na criação: nenhuma assinatura existe - retry é seguro.
        setErro(result.error);
        setFase("pronto");
        return;
      }
      if (result.activated) {
        onVerifiedRef.current();
        setFase("sucesso");
        return;
      }
      // Assinatura existe no MP mas a ativação não completou: reconcilia
      // pelo verify (busca por external_reference + RPC idempotente da 15).
      const verify = await verifySubscription(restaurantId);
      if (verify.outcome === "ativo") {
        onVerifiedRef.current();
        setFase("sucesso");
        return;
      }
      if (verify.outcome === "pendente") {
        setProcessandoMsg(verify.message);
        setFase("processando");
        return;
      }
      // Não resolveu: trava o cartão (retry = 2ª assinatura) e oferece o
      // checkout hospedado como saída.
      setErro(verify.message);
      setFase("falha");
    } finally {
      enviandoRef.current = false;
    }
  };

  const handlePix = async () => {
    if (pixEnviando) return;
    setErro(null);
    setPixEnviando(true);
    const erroHosted = await onHosted(plan);
    if (erroHosted) {
      setErro(erroHosted);
      setPixEnviando(false);
    }
    // null = redirecionamento em curso (a página vai trocar).
  };

  // Monta/desmonta o form do SDK conforme a aba (só no cartão). O SDK é
  // carregado uma única vez por página (mpSdk memoiza o <script>).
  useEffect(() => {
    if (aba !== "cartao") return;
    let cancelled = false;
    setFase("carregando");
    setErro(null);
    void (async () => {
      const key = await fetchPlanPublicKey();
      if (cancelled) return;
      if (key.error || !key.publicKey) {
        setErro(key.error ?? MOUNT_ERROR);
        setFase("falha");
        return;
      }
      try {
        await loadMpSdk();
        if (cancelled) return;
        formRef.current = createCardForm(key.publicKey, {
          amount: String(planPrice(plan)),
          form: {
            cardNumber: { id: "form-checkout__cardNumber", placeholder: "Número do cartão" },
            expirationDate: { id: "form-checkout__expirationDate", placeholder: "MM/AA" },
            securityCode: { id: "form-checkout__securityCode", placeholder: "CVV" },
            cardholderName: {
              id: "form-checkout__cardholderName",
              placeholder: "Como está no cartão",
            },
            email: { id: "form-checkout__email", placeholder: "voce@email.com" },
            identificationType: { id: "form-checkout__identificationType" },
            identificationNumber: {
              id: "form-checkout__identificationNumber",
              placeholder: "000.000.000-00",
            },
            installments: { id: "form-checkout__installments" },
            issuer: { id: "form-checkout__issuer" },
          },
          callbacks: {
            onFormMounted: (error) => {
              if (cancelled) return;
              if (error) {
                setErro(MOUNT_ERROR);
                setFase("falha");
              } else {
                setFase("pronto");
              }
            },
            onSubmit: (event) => {
              event?.preventDefault?.();
              if (cancelled) return;
              void submitCard();
            },
          },
        });
      } catch {
        if (cancelled) return;
        setErro(MOUNT_ERROR);
        setFase("falha");
      }
    })();
    return () => {
      cancelled = true;
      formRef.current?.destroy?.();
      formRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recria só ao trocar de aba
  }, [aba]);

  // Esc fecha (nunca durante um envio em curso).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !travado) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [travado, onClose]);

  const inputClass =
    "h-11 w-full rounded-xl border border-stone-300 px-3 text-sm text-stone-800 outline-none focus:border-amber-500";
  const labelClass = "block text-sm font-medium text-stone-700";
  const tabClass = (ativo: boolean) =>
    `flex-1 rounded-xl px-3 py-2 text-sm font-semibold transition ${
      ativo ? "bg-stone-900 text-white" : "bg-stone-100 text-stone-600 hover:bg-stone-200"
    }`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={() => {
        if (!travado) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Assinar ${planLabel(plan)}`}
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-stone-800">{planLabel(plan)}</h2>
            <p className="text-sm text-stone-500">R$ {price}/mês - cancele quando quiser</p>
          </div>
          <button
            type="button"
            aria-label="Fechar modal"
            onClick={onClose}
            disabled={travado}
            className="rounded-lg p-1 text-2xl leading-none text-stone-400 hover:text-stone-700 disabled:opacity-50"
          >
            ×
          </button>
        </header>

        {fase === "sucesso" ? (
          <div className="space-y-4 text-center">
            <h3 className="text-xl font-semibold text-stone-800">Assinatura ativa!</h3>
            <p className="text-sm text-stone-600">
              Plano {planLabel(plan)} liberado - seu painel já foi religado.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="h-11 w-full rounded-xl bg-amber-500 font-semibold text-white hover:bg-amber-600"
            >
              Fechar
            </button>
          </div>
        ) : fase === "processando" ? (
          <div className="space-y-4 text-center">
            <h3 className="text-xl font-semibold text-stone-800">Aguardando confirmação</h3>
            <p role="status" className="text-sm text-stone-600">
              {processandoMsg}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="h-11 w-full rounded-xl bg-amber-500 font-semibold text-white hover:bg-amber-600"
            >
              Fechar
            </button>
          </div>
        ) : (
          <>
            <div className="mb-4 flex gap-2">
              <button
                type="button"
                aria-pressed={aba === "cartao"}
                onClick={() => setAba("cartao")}
                disabled={travado}
                className={tabClass(aba === "cartao")}
              >
                Cartão
              </button>
              <button
                type="button"
                aria-pressed={aba === "pix"}
                onClick={() => setAba("pix")}
                disabled={travado}
                className={tabClass(aba === "pix")}
              >
                Pix ou boleto
              </button>
            </div>

            {erro && (
              <div
                role="alert"
                className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700"
              >
                {erro}
              </div>
            )}

            {/* LGPD (auditoria 2026-10-29, item D-10): aviso de finalidade no
                ponto de coleta de CPF e dados de cartão, com acesso rápido
                aos documentos legais em abas separadas (target _blank não
                derruba o estado do modal). */}
            <p className="mb-3 rounded-xl bg-stone-100 px-3 py-2 text-xs leading-5 text-stone-600">
              Seus dados de pagamento são processados pelo Mercado Pago - nós não armazenamos o
              número do cartão. E-mail e documento são usados apenas para emitir e gerenciar sua
              assinatura. Ao assinar, você concorda com os{" "}
              <a
                href="/termos"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold underline"
              >
                Termos de Uso
              </a>{" "}
              e a{" "}
              <a
                href="/privacidade"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold underline"
              >
                Política de Privacidade
              </a>
              .
            </p>

            {aba === "cartao" ? (
              <>
                <form
                  id="form-checkout"
                  className="space-y-3"
                  onSubmit={(event) => event.preventDefault()}
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className={labelClass}>
                      Número do cartão
                      <input
                        id="form-checkout__cardNumber"
                        autoComplete="cc-number"
                        placeholder="Número do cartão"
                        className={inputClass}
                      />
                    </label>
                    <label className={labelClass}>
                      Validade
                      <input
                        id="form-checkout__expirationDate"
                        autoComplete="cc-exp"
                        placeholder="MM/AA"
                        className={inputClass}
                      />
                    </label>
                    <label className={labelClass}>
                      CVV
                      <input
                        id="form-checkout__securityCode"
                        autoComplete="cc-csc"
                        placeholder="CVV"
                        className={inputClass}
                      />
                    </label>
                    <label className={labelClass}>
                      Nome impresso no cartão
                      <input
                        id="form-checkout__cardholderName"
                        autoComplete="cc-name"
                        placeholder="Como está no cartão"
                        className={inputClass}
                      />
                    </label>
                    <label className={`${labelClass} sm:col-span-2`}>
                      E-mail
                      <input
                        id="form-checkout__email"
                        type="email"
                        autoComplete="email"
                        placeholder="voce@email.com"
                        className={inputClass}
                      />
                    </label>
                    <label className={labelClass}>
                      CPF/CNPJ
                      <span className="mt-1 flex gap-2">
                        <select
                          id="form-checkout__identificationType"
                          aria-label="Tipo de documento"
                          className={`${inputClass} w-32 shrink-0`}
                        />
                        <input
                          id="form-checkout__identificationNumber"
                          placeholder="000.000.000-00"
                          className={`${inputClass} min-w-0 flex-1`}
                        />
                      </span>
                    </label>
                    {/* O SDK exige os campos no config, mas mensalidade não
                        parcela e o emissor é preenchido sozinho: escondidos
                        (um select de parcelas mostraria opções que a
                        assinatura ignora). */}
                    <div hidden>
                      <select id="form-checkout__installments" />
                      <select id="form-checkout__issuer" />
                    </div>
                  </div>
                  {fase === "carregando" && (
                    <p role="status" className="text-xs text-stone-500">
                      Carregando formulário seguro...
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={fase !== "pronto"}
                    className="h-11 w-full rounded-xl bg-amber-500 font-semibold text-white hover:bg-amber-600 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {fase === "enviando" ? "Enviando..." : `Assinar por R$ ${price}/mês`}
                  </button>
                </form>

                {erro && (
                  <button
                    type="button"
                    onClick={() => void handlePix()}
                    disabled={pixEnviando}
                    className="mt-3 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-60"
                  >
                    Pagar no Mercado Pago
                  </button>
                )}
              </>
            ) : (
              <div className="space-y-4">
                <p className="text-sm text-stone-600">
                  Pix, boleto e outros cartões são concluídos no ambiente seguro do Mercado Pago.
                  Depois de pagar, você volta para cá e a assinatura é confirmada sozinha.
                </p>
                <button
                  type="button"
                  onClick={() => void handlePix()}
                  disabled={pixEnviando}
                  className="h-11 w-full rounded-xl bg-amber-500 font-semibold text-white hover:bg-amber-600 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {pixEnviando ? "Redirecionando..." : "Continuar para o Mercado Pago"}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
