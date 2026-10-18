// Banner de assinatura bloqueada (spec 2026-10-18-modo-consulta).
//
// Com o trial vencido ou a assinatura suspensa, o painel ABRIRA em modo
// consulta (as seções desabilitam as mutações) e este banner fica no topo
// de todas elas enquanto bloqueado — não dispensável, porque ele é o único
// caminho de reativação:
//   1. "Assinar" → startPlanCheckout (via App) → checkout hospedado do MP;
//   2. "Já fiz o pagamento" → verifySubscription (reconciliação sob demanda,
//      throttle de 60s) → religa sem reload quando o MP já viu o pagamento;
//   3. "Ver planos" → landing em nova aba (comparar/FAQ).
//
// Substitui o SubscriptionGate de tela cheia, que era um beco sem saída
// (não deixava ver dados nem chegar ao checkout — ver spec §1).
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
};

export default function PlanBlockedBanner({ state, plan, note, onSubscribe, onVerify }: Props) {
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
    <div className="mb-5 rounded-xl border border-[#f0d6c9] bg-[#fff1ed] px-4 py-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[12.5px] font-semibold leading-5 text-[#8a4a34]">
          {state === "vencido"
            ? "Seu período de teste terminou — assine para religar seu cardápio."
            : "Assinatura suspensa — regularize o pagamento para religar o acesso."}
        </p>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            onClick={() => handleSubscribe(current)}
            disabled={subscribing}
            className="rounded-lg bg-[#204a34] px-3.5 py-1.5 text-[12px] font-bold text-white hover:bg-[#183a29] disabled:opacity-60"
          >
            {subscribing ? "Abrindo checkout..." : `Assinar por R$ ${planPriceLabel(current)}/mês`}
          </button>
          <button
            onClick={() => handleSubscribe(other)}
            disabled={subscribing}
            className="rounded-lg border border-[#e3c5b6] bg-white px-3.5 py-1.5 text-[12px] font-bold text-[#8a4a34] hover:bg-[#fff8f4] disabled:opacity-60"
          >
            {otherName} por R$ {planPriceLabel(other)}/mês
          </button>
          <button
            onClick={handleVerify}
            disabled={verifying}
            className="rounded-lg border border-[#e3c5b6] bg-white px-3.5 py-1.5 text-[12px] font-bold text-[#8a4a34] hover:bg-[#fff8f4] disabled:opacity-60"
          >
            {verifying ? "Verificando..." : "Já fiz o pagamento"}
          </button>
          <button
            onClick={() => window.open("/planos", "_blank")}
            className="text-[12px] font-semibold text-[#8a4a34] underline"
          >
            Ver planos
          </button>
        </div>
      </div>
      {note ? (
        <p role="status" className="mt-2 text-[12px] leading-5 text-[#8a4a34]">
          {note}
        </p>
      ) : null}
    </div>
  );
}
