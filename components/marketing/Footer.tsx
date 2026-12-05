import { ArrowRight } from "lucide-react";

export default function Footer() {
  return (
    <footer className="bg-[#142f23] px-5 py-20 text-center text-white">
      <p className="text-[11px] font-bold tracking-[0.18em] text-[#c8f179]">
        PRONTO PARA COMEÇAR?
      </p>
      <h2 className="mx-auto mt-4 max-w-[650px] font-['Manrope'] text-[34px] font-extrabold leading-tight tracking-[-0.055em] md:text-[46px]">
        Mais tempo para cuidar do que realmente importa.
      </h2>
      <p className="mt-4 text-[13px] text-white/60">
        Comece a transformar a experiência do seu restaurante hoje.
      </p>
      <button
        onClick={() => window.location.href = "/cadastro"}
        className="mt-7 inline-flex items-center gap-2 rounded-xl bg-[#c8f179] px-6 py-4 text-[13px] font-bold text-[#1e4433] hover:bg-[#d8f8a0]"
      >
        Criar conta gratuita <ArrowRight size={16} />
      </button>
      <nav className="mt-16 flex flex-wrap items-center justify-center gap-6 text-[12px] font-semibold text-white/60">
        <button onClick={() => window.location.href = "/termos"} className="hover:text-white">
          Termos de uso
        </button>
        <button onClick={() => window.location.href = "/privacidade"} className="hover:text-white">
          Política de privacidade
        </button>
      </nav>
      <div className="mx-auto flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-5 py-6 text-[11px] text-white/60 md:px-8">
        <span>© {new Date().getFullYear()} QR Mesa Cardápio · Cardápio digital por QR Code</span>
        <span>Feito para bons encontros.</span>
      </div>
    </footer>
  );
}