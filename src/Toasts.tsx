// Viewport dos toasts globais (auditoria 2026-10-29, item 12). Montado em
// main.tsx (fora dos ramos do App) para valer em qualquer rota: painel,
// menu do cliente e caixa. Erros usam role="alert" (anúncio imediato);
// avisos/INFO usam role="status" (aria-live polite).
import { useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { dismissToast, getToasts, subscribeToasts, type ToastItem } from "./lib/toast";

const TONE_STYLES: Record<ToastItem["tone"], string> = {
  // Fundos sólidos escuros: texto branco com folga de contraste (>7:1).
  info: "bg-[#244a35] text-white",
  success: "bg-[#2b5f37] text-white",
  error: "bg-[#8a2f1f] text-white",
};

export default function Toasts() {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, getToasts);
  if (toasts.length === 0) return null;
  return (
    <div
      aria-label="Avisos"
      className="pointer-events-none fixed bottom-6 left-1/2 z-[90] flex w-[calc(100%-40px)] max-w-[430px] -translate-x-1/2 flex-col items-center gap-2"
    >
      {toasts.map((item) => (
        <div
          key={item.id}
          role={item.tone === "error" ? "alert" : "status"}
          className={`pointer-events-auto flex w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-[13px] font-semibold shadow-[0_10px_30px_rgba(20,50,35,0.25)] ${TONE_STYLES[item.tone]}`}
        >
          <span className="leading-5">{item.message}</span>
          <button
            type="button"
            aria-label="Fechar aviso"
            onClick={() => dismissToast(item.id)}
            className="shrink-0 rounded-md p-1 opacity-80 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <X size={15} />
          </button>
        </div>
      ))}
    </div>
  );
}
