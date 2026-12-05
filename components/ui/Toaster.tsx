"use client";

import { useToast } from "@/lib/toast/react-toast";
import { X } from "lucide-react";

export function Toaster() {
  const { toasts, dismiss } = useToast();

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-[13px] font-medium shadow-lg animate-in slide-in-from-right ${
            toast.tone === "error"
              ? "border-[#f0d6c9] bg-[#fff1ed] text-[#ba604d]"
              : toast.tone === "success"
                ? "border-[#c8f179] bg-[#f0fff4] text-[#2c6c42]"
                : "border-[#e3e6df] bg-white text-[#334b39]"
          }`}
        >
          <span className="flex-1">{toast.message}</span>
          <button
            onClick={() => dismiss(toast.id)}
            className="shrink-0 text-current/50 hover:text-current"
            aria-label="Fechar"
          >
            <X size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}
