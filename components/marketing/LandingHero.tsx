"use client";

import { ArrowRight, ArrowUpRight, Check } from "lucide-react";

interface LandingHeroProps {
  onCtaClick: () => void;
}

export default function LandingHero({ onCtaClick }: LandingHeroProps) {
  return (
    <section className="relative overflow-hidden bg-[#17382a] text-white">
      <div className="pointer-events-none absolute -left-32 bottom-0 h-96 w-96 rounded-full border-[75px] border-white/[0.025]" />
      <div className="mx-auto grid min-h-[610px] items-center gap-12 px-5 pb-16 pt-16 md:px-8 lg:grid-cols-[0.92fr_1.08fr] lg:pb-24 lg:pt-20">
        <div className="relative z-10 max-w-[590px]">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#c8f179]/25 bg-[#c8f179]/10 px-3.5 py-2 text-[11px] font-bold text-[#d5f1ac]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#c8f179]" /> O futuro do atendimento já
            chegou
          </span>
          <h1 className="mt-7 font-['Manrope'] text-[43px] font-extrabold leading-[1.12] tracking-[-0.065em] sm:text-[58px] lg:text-[64px]">
            Seu restaurante mais ágil. Seus clientes mais{" "}
            <span className="text-[#c8f179]">felizes.</span>
          </h1>
          <p className="mt-6 max-w-[480px] text-[15px] leading-[1.8] text-white/65">
            Cardápio por QR Code, pedidos direto para a cozinha e uma comanda compartilhada que
            todo mundo entende. Simples assim.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <button
              onClick={onCtaClick}
              className="flex items-center gap-2 rounded-xl bg-[#c8f179] px-6 py-4 text-[13px] font-extrabold text-[#1e4433] transition-transform hover:-translate-y-0.5 hover:bg-[#dbf8ad]"
            >
              Testar grátis por 7 dias <ArrowRight size={17} />
            </button>
            <button
              onClick={() => window.location.href = "/casa-do-patio"}
              className="flex items-center gap-2 rounded-xl border border-white/25 px-6 py-4 text-[13px] font-bold text-white hover:bg-white/10"
            >
              Ver cardápio público <ArrowUpRight size={16} />
            </button>
          </div>
          <p className="mt-5 flex items-center gap-2 text-[11px] text-white/60">
            <Check size={14} className="text-[#c8f179]" /> Sem cartão de crédito{" "}
            <span className="mx-1">·</span> Sem taxa por pedido
          </p>
        </div>
        <div className="relative mx-auto w-full max-w-[610px]">
          <div className="relative h-[390px] overflow-hidden rounded-[28px] border border-white/10 bg-[#29543b] shadow-[0_35px_90px_rgba(0,0,0,0.25)] sm:h-[490px]">
            <img
              src="/images/restaurant.jpg"
              alt="Ambiente acolhedor de restaurante"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#122e21]/55 via-transparent to-transparent" />
            <div className="absolute bottom-6 left-6 rounded-xl border border-white/25 bg-white/15 px-4 py-3 text-white backdrop-blur-lg">
              <p className="text-[10px] uppercase tracking-widest text-white/70">Casa do Pátio</p>
              <p className="mt-1 text-[15px] font-bold">Bons momentos começam aqui.</p>
            </div>
          </div>
          <div className="absolute -bottom-7 -right-2 flex items-center gap-3 rounded-2xl bg-white p-4 text-[#253a2d] shadow-[0_18px_40px_rgba(0,0,0,0.2)] sm:-right-6">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#eaf5e5] text-[#447c4a]">
              <Check size={19} />
            </span>
            <div>
              <p className="text-[12px] font-bold">Pedido recebido!</p>
              <p className="mt-0.5 text-[10px] text-[#94a094]">Mesa 04 · enviado à cozinha</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}