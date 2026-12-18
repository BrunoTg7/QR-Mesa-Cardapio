// Banner de assinatura bloqueada (spec 2026-10-18-modo-consulta; visual e
// dispensa revisados 2026-10-28 a pedido do dono).
//
// Com o trial vencido ou a assinatura suspensa, o painel ABRIRA em modo
// consulta (as seções desabilitam as mutações) e este banner fica no topo
// de todas elas enquanto bloqueado:
//   1. "Assinar" → startPlanCheckout (via App) → checkout hospedado do MP;
//   2. "Já fiz o pagamento" → verifySubscription (reconciliação sob demanda,
//      throttle de 60s) → religa sem reload quando o MP já viu o pagamento;
//   3. "Ver planos" → landing em nova aba (comparar/FAQ);
//   4. X → dispensa o banner até o próximo F5: o estado mora no App (em
//      memória, nada persistido), então a página limpa ao recarregar. As
//      mutações bloqueadas continuam avisando mesmo com o banner fechado.
//
// Substitui o SubscriptionGate de tela cheia, que era um beco sem saída
// (não deixava ver dados nem chegar ao checkout — ver spec §1).
import { TriangleAlert, X } from "lucide-react";
import { useState } from "react";
import { planPriceLabel } from "./lib/subscription";

type Props = {
  state: "vencido" | "suspenso";
  // Plano atual da loja: ele vira o botão principal; o outro plano aparece
  // como upgrade/downgrade ao lado (o preço dos dois vem do servidor).
  plan: string;
  note: string | null;
  onSubscribe: (plan: "basico" | "profissional") => void | Promise<void>;
  onVerify: () => void | Promise<void>;
  onDismiss: () => void;
};

export default function PlanBlockedBanner({
  state,
  plan,
  note,
  onSubscribe,
  onVerify,
  onDismiss,
}: Props) {
  const [subscribing, setSubscribing] = useState(false);
  const [verifying, setVerifying] = useState(false);

  const current = plan === "profissional" ? "profissional" : "basico";
  const other = current === "profissional" ? "basico" : "profissional";
  const otherName = other === "profissional" ? "Profissional" : "Básico";

  const handleSubscribe = async (chosen: "basico" | "profissional") => {
    setSubscribing(true);
    try {
      await onSubscribe(chosen); // erro de checkout chega como `note` (o App decide)
    } finally {
      setSubscribing(false);
    }
  };

  const handleVerify = async () => {
    setVerifying(true);
    try {
      await onVerify();
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="relative mb-5 overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-[#7c2d12] via-[#9a3412] to-[#c2571f] shadow-[0_14px_34px_-16px_rgba(124,45,18,0.8)]">
      {/* brilho sutil no topo-esquerdo — só visual */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_90%_at_0%_0%,rgba(255,255,255,0.18),transparent_55%)]"
      />
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Fechar aviso"
        title="Fechar aviso (ele volta ao recarregar a página)"
        className="absolute right-2.5 top-2.5 z-10 rounded-lg p-1.5 text-white/70 transition hover:bg-white/15 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
      >
        <X size={16} aria-hidden />
      </button>

      <div className="relative px-4 py-4 pr-10 sm:px-5 sm:pr-12">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 animate-pulse items-center justify-center rounded-full bg-white/15">
              <TriangleAlert size={17} className="text-white" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-[14px] font-bold leading-5 text-white">
                {state === "vencido"
                  ? "Seu período de teste terminou — assine para religar seu cardápio."
                  : "Assinatura suspensa — regularize o pagamento para religar o acesso."}
              </p>
              <p className="mt-0.5 text-[12px] leading-4 text-white/80">
                Enquanto isso, o painel está em modo consulta — só leitura.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              onClick={() => handleSubscribe(current)}
              disabled={subscribing}
              className="rounded-lg bg-[#c8f179] px-3.5 py-2 text-[12px] font-bold text-[#1e3d2c] shadow-sm transition hover:bg-[#bde96b] disabled:opacity-60"
            >
              {subscribing
                ? "Abrindo checkout..."
                : `Assinar por R$ ${planPriceLabel(current)}/mês`}
            </button>
            <button
              onClick={() => handleSubscribe(other)}
              disabled={subscribing}
              className="rounded-lg border border-white/30 bg-white/10 px-3.5 py-2 text-[12px] font-bold text-white transition hover:bg-white/20 disabled:opacity-60"
            >
              {otherName} por R$ {planPriceLabel(other)}/mês
            </button>
            <button
              onClick={handleVerify}
              disabled={verifying}
              className="rounded-lg border border-white/30 bg-white/10 px-3.5 py-2 text-[12px] font-bold text-white transition hover:bg-white/20 disabled:opacity-60"
            >
              {verifying ? "Verificando..." : "Já fiz o pagamento"}
            </button>
            <button
              onClick={() => window.open("/planos", "_blank")}
              className="text-[12px] font-semibold text-white/80 underline underline-offset-2 transition hover:text-white"
            >
              Ver planos
            </button>
          </div>
        </div>
        {note ? (
          <p
            role="status"
            className="mt-3 border-t border-white/15 pt-2.5 text-[12px] leading-5 text-white/85"
          >
            {note}
          </p>
        ) : null}
      </div>
    </div>
  );
}
