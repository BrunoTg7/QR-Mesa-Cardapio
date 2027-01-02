// Controles de som das telas com alerta (P4, 2026-12-24): liga/desliga +
// volume (Baixo/Médio/Alto). COMPONENTE APRESENTACIONAL DE PROP: quem manda
// é a tela, que é dona do useAreaSound da área (duas instâncias do hook na
// mesma tela divergiriam - o toggle mutava uma e o beep vinha da outra).
// Variante "light": KDS e banner de chamada de garçom (paleta clara do
// painel); "dark": TV de pedidos (header escuro - o acento ativo vem de
// var(--accent), a mesma cor do tema do restaurante).
//
// No cabeçalho fica só um ícone compacto que abre o modal "Alerta sonoro";
// a mesma seção de controles (SoundSettingsFields) é reaproveitada na aba
// "Som" de Configurações.
import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { Volume2, VolumeX, X } from "lucide-react";
import type { SoundVolume } from "./lib/sound";

const VOLUME_OPTIONS = [
  { value: "baixo", label: "Baixo" },
  { value: "medio", label: "Médio" },
  { value: "alto", label: "Alto" },
] as const;

type FieldsProps = {
  on: boolean;
  volume: SoundVolume;
  onToggle: () => void;
  onVolume: (volume: SoundVolume) => void;
  onTest?: () => void;
};

/** Liga/desliga + volume + teste - usado no modal e na aba Som das Configurações. */
export function SoundSettingsFields({ on, volume, onToggle, onVolume, onTest }: FieldsProps) {
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={on}
        title={
          on
            ? "Silenciar o alerta sonoro desta tela"
            : "Ligar o alerta sonoro desta tela (o navegador libera o áudio no primeiro toque)"
        }
        className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#e3e9e0] bg-[#fafbf8] px-3.5 py-3 text-left transition-colors hover:bg-[#f1f6ef]"
      >
        <span className="flex items-center gap-2 text-[12px] font-bold text-[#294032]">
          {on ? <Volume2 size={16} className="text-[#39885a]" /> : <VolumeX size={16} className="text-[#97a398]" />}
          {on ? "Som ligado" : "Ativar som"}
        </span>
        <span
          aria-hidden="true"
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
            on ? "bg-[#2d6040]" : "bg-[#d7dfd4]"
          }`}
        >
          <span
            className={`absolute h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
              on ? "translate-x-[18px]" : "translate-x-[2px]"
            }`}
          />
        </span>
      </button>

      <p className="mt-4 text-[11px] font-bold text-[#354e3b]">Volume do alerta</p>
      <div
        className="mt-2 grid grid-cols-3 gap-2"
        role="group"
        aria-label="Volume do alerta"
      >
        {VOLUME_OPTIONS.map((opt) => {
          const selected = volume === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={selected}
              onClick={() => onVolume(opt.value)}
              title={`Alerta no volume ${opt.label.toLowerCase()}`}
              className={`rounded-lg border px-2 py-2 text-[11px] font-bold transition-colors ${
                selected
                  ? "border-[#86ad82] bg-[#eef6ea] text-[#315e40]"
                  : "border-[#e2e7df] bg-white text-[#7d8a7f] hover:border-[#86ad82] hover:text-[#315e40]"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        disabled={!on}
        onClick={() => (onTest ? onTest() : onVolume(volume))}
        className="btn-secondary mt-3 w-full justify-center disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Volume2 size={14} /> Testar som
      </button>
      <p className="mt-3 text-[10px] leading-4 text-[#8c968e]">
        O navegador só libera o áudio depois do primeiro toque nesta tela. A escolha fica salva
        neste dispositivo.
      </p>
    </div>
  );
}

type Props = {
  on: boolean;
  volume: SoundVolume;
  onToggle: () => void;
  onVolume: (volume: SoundVolume) => void;
  onTest?: () => void;
  variant?: "light" | "dark";
  title?: string;
  description?: string;
};

export default function SoundControls({
  on,
  volume,
  onToggle,
  onVolume,
  onTest,
  variant = "light",
  title = "Alerta sonoro",
  description = "Escolha se esta tela apita quando houver novidade e qual o volume do aviso.",
}: Props) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const dark = variant === "dark";
  const activeStyle = {
    borderColor: "var(--accent)",
    background: "rgba(255,255,255,0.16)",
    color: "#ffffff",
  };
  const idleStyle = {
    borderColor: "rgba(255,255,255,0.2)",
    background: "rgba(255,255,255,0.08)",
    color: "#ffffff",
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={on ? "Som ligado - abrir controle de som" : "Ativar som - abrir controle de som"}
        title={on ? "Som ligado - configurar alerta" : "Som desligado - configurar alerta"}
        className={
          dark
            ? "flex items-center justify-center rounded-xl border p-2 transition-colors hover:bg-white/15"
            : "flex h-9 w-9 items-center justify-center rounded-xl border border-[#e3e9e0] bg-white text-[#4d6353] transition-colors hover:bg-[#f1f6ef]"
        }
        style={dark ? (on ? activeStyle : idleStyle) : undefined}
      >
        {on ? <Volume2 size={16} /> : <VolumeX size={16} />}
      </button>

      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-[#10251b]/55 p-4"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setOpen(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              tabIndex={-1}
              autoFocus
              className="max-h-[90vh] w-full max-w-[380px] overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl focus:outline-none"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id={titleId} className="text-[15px] font-extrabold tracking-[-0.02em] text-[#1e3d2c]">
                    {title}
                  </h2>
                  <p className="mt-1 text-[11px] leading-5 text-[#6c7b70]">{description}</p>
                </div>
                <button
                  type="button"
                  aria-label="Fechar"
                  onClick={() => setOpen(false)}
                  className="rounded-lg p-1.5 text-[#6c7b70] hover:bg-gray-100"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="mt-4">
                <SoundSettingsFields
                  on={on}
                  volume={volume}
                  onToggle={onToggle}
                  onVolume={onVolume}
                  onTest={onTest}
                />
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
