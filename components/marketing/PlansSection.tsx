"use client";

import { useState } from "react";
import { Check, ArrowRight } from "lucide-react";
import { PLANS } from "@/lib/constants/plans";

interface PlansSectionProps {
  onSubscribe: (plan: "basico" | "profissional") => void;
}

export default function PlansSection({ onSubscribe }: PlansSectionProps) {
  const [busyPlan, setBusyPlan] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<{ plan: string; message: string } | null>(null);

  const subscribe = async (plan: typeof PLANS[0]) => {
    if (busyPlan) return;
    setBusyPlan(plan.name);
    setCheckoutError(null);
    try {
      onSubscribe(plan.id);
    } finally {
      setBusyPlan(null);
    }
  };

  return (
    <section className="pb-24 pt-10 bg-[#f8f8f5]">
      <div className="mx-auto px-5 md:px-8">
        <div className="mb-10 text-center">
          <span className="eyebrow">SIMPLES E TRANSPARENTE</span>
          <h2 className="mt-3 font-['Manrope'] text-[32px] font-extrabold tracking-[-0.06em] text-[#1d3829] md:text-[43px]">
            Um plano para cada momento.
          </h2>
          <p className="mx-auto mt-3 max-w-[520px] text-[14px] leading-6 text-[#617460]">
            Sem comissão sobre seus pedidos. Você cresce, a gente cresce junto.
          </p>
        </div>
        <div className="mx-auto grid max-w-[860px] gap-5 md:grid-cols-2">
          {PLANS.map((plan) => (
            <div
              key={plan.name}
              className={`relative flex flex-col rounded-[22px] border p-7 sm:p-9 ${
                plan.id === "profissional"
                  ? "border-[#244b36] bg-[#1e4433] text-white shadow-[0_18px_50px_rgba(24,52,45,0.16)]"
                  : "border-[#e3e9df] bg-white text-[#253b2d]"
              }`}
            >
              {plan.id === "profissional" && (
                <span className="absolute -top-3 right-7 rounded-full bg-[#c8f179] px-4 py-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[#23422e]">
                  Mais escolhido
                </span>
              )}
              <p className="text-[15px] font-bold">{plan.name}</p>
              <p
                className={`mt-2 text-[12px] ${plan.id === "profissional" ? "text-white/60" : "text-[#8d9a8e]"}`}
              >
                {plan.description}
              </p>
              <div className="mt-7 flex items-end gap-1">
                <span className="mb-2 text-[16px] font-bold">R$</span>
                <span className="font-['Manrope'] text-[48px] font-extrabold leading-none tracking-[-0.07em]">
                  {plan.price.toFixed(2).replace(".", ",")}
                </span>
                <span
                  className={`mb-1.5 text-[13px] ${
                    plan.id === "profissional" ? "text-white/55" : "text-[#8d9a8e]"
                  }`}
                >
                  /mês
                </span>
              </div>
              <p
                className={`mt-2 text-[11px] ${
                  plan.id === "profissional" ? "text-[#d7eca7]" : "text-[#718c66]"
                }`}
              >
                Teste grátis por 7 dias
              </p>
              <div className={`my-7 h-px ${plan.id === "profissional" ? "bg-white/15" : "bg-[#ebefe8]"}`} />
              <div className="flex-1 space-y-4">
                {plan.features.map((feature) => (
                  <div key={feature} className="flex items-start gap-3 text-[12px]">
                    <span
                      className={`mt-0.5 flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded-full ${
                        plan.id === "profissional"
                          ? "bg-[#c8f179] text-[#1e4433]"
                          : "bg-[#e9f4e3] text-[#4a8653]"
                      }`}
                    >
                      <Check size={11} strokeWidth={3} />
                    </span>
                    <span className={plan.id === "profissional" ? "text-white/85" : "text-[#647469]"}>
                      {feature}
                    </span>
                  </div>
                ))}
              </div>
              <button
                onClick={() => subscribe(plan)}
                disabled={busyPlan !== null}
                className={`mt-9 flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-[12px] font-bold transition-colors disabled:opacity-70 ${
                  plan.id === "profissional"
                    ? "bg-[#c8f179] text-[#1e4433] hover:bg-[#d9f89f]"
                    : "bg-[#eaf3e4] text-[#245037] hover:bg-[#dbeed2]"
                }`}
              >
                {busyPlan === plan.name ? (
                  "Abrindo checkout..."
                ) : (
                  `Assinar por R$ ${plan.price.toFixed(2).replace(".", ",")}/mês`
                )}
              </button>
              {checkoutError?.plan === plan.name && (
                <p
                  role="alert"
                  className="mt-3 rounded-xl border border-[#f0d6c9] bg-[#fff1ed] px-3 py-2 text-center text-[12px] font-semibold text-[#ba604d]"
                >
                  {checkoutError.message}
                </p>
              )}
            </div>
          ))}
        </div>
        <p className="mx-auto mt-7 max-w-[660px] text-center text-[11px] leading-5 text-[#617460]">
          * Ilimitado = sem cobrança por pedido e sem limite de mesas na sua operação normal. Para
          proteger a plataforma, envios automatizados ou em rajada podem ser recusados
          temporariamente (máximo de 8 pedidos por mesa por minuto).
        </p>
        <p className="mt-3 text-center text-[11px] text-[#617460]">
          Sem cartão de crédito para começar. Cancele quando quiser.
        </p>
      </div>
    </section>
  );
}