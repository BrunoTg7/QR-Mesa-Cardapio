// Fase 1 (item 3): banner de chamadas do painel - montado no shell, fixo
// sob o cabeçalho, presente em TODAS as seções. Mostra as chamadas abertas
// de garçom/conta da loja, apita em chamada NOVA (o primeiro carregamento
// só semeia o conjunto, painel aberto com chamada antiga não apita) e o
// "Atendido" some a linha na hora (atualização otimista do App; se o
// update falhar, a releitura devolve a chamada).
import { useEffect, useRef, useState } from "react";
import { BellRing, Check, Receipt } from "lucide-react";
import type { WaiterCall } from "./lib/realdata";
import { useAreaSound } from "./lib/useAreaSound";
import SoundControls from "./SoundControls";

const TICK_MS = 1000;

const typeLabel: Record<WaiterCall["type"], string> = {
  waiter: "Garçom",
  bill: "Conta",
};

function ageLabel(createdAt: string, now: number): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(createdAt)) / 1000));
  if (seconds < 60) return `há ${seconds}s`;
  return `há ${Math.round(seconds / 60)} min`;
}

export default function WaiterCallBanner({
  calls,
  onAttend,
}: {
  calls: WaiterCall[];
  onAttend: (id: string) => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  // Conjunto de ids já vistos: null = ainda não semeou (primeiro render).
  const seenRef = useRef<Set<string> | null>(null);
  // Som da área "waiter" (P4): ligado por padrão, volume persistido e áudio
  // destravado no primeiro toque - o hook é o dono do áudio do banner.
  const sound = useAreaSound("waiter");

  // Tique de 1 s: a idade da chamada envelhece sem depender de novo fetch.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(id);
  }, []);

  // Beep em id novo. O primeiro render semeia o conjunto (nada de apitar ao
  // abrir o painel) e ids só ENTRAM no conjunto: um atendimento que falha e
  // volta na releitura não re-apita.
  useEffect(() => {
    const seen = seenRef.current;
    if (seen === null) {
      seenRef.current = new Set(calls.map((call) => call.id));
      return;
    }
    let hasNew = false;
    for (const call of calls) {
      if (!seen.has(call.id)) {
        seen.add(call.id);
        hasNew = true;
      }
    }
    if (!hasNew) return;
    sound.beep(); // no-op com som desligado ou áudio ainda travado pelo navegador
  }, [calls, sound.beep]);

  if (calls.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="sticky top-[72px] z-20 mb-5 rounded-xl border border-[#f0d9a8] bg-[#fff8e8] px-4 py-3 shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ul className="flex flex-1 flex-col gap-2.5">
          {calls.map((call) => (
            <li key={call.id} className="flex flex-wrap items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-[13px] font-bold text-[#7a5c1e]">
                {call.type === "waiter" ? <BellRing size={16} /> : <Receipt size={16} />}
                Mesa {String(call.tableNumber).padStart(2, "0")} - {typeLabel[call.type]}
                <span className="font-semibold text-[#a08b52]">
                  · {ageLabel(call.createdAt, now)}
                </span>
              </span>
              <button
                type="button"
                onClick={() => onAttend(call.id)}
                className="flex items-center gap-1.5 rounded-lg bg-[#7a5c1e] px-3.5 py-1.5 text-[12px] font-bold text-white transition-colors hover:bg-[#5f4717]"
              >
                <Check size={14} /> Atendido
              </button>
            </li>
          ))}
        </ul>
        <SoundControls
          on={sound.prefs.on}
          volume={sound.prefs.volume}
          onToggle={() => void sound.toggle()}
          onVolume={sound.setVolume}
          onTest={() => void sound.test()}
          title="Alerta de chamadas"
          description="Apita quando um cliente chamar o garçom ou pedir a conta."
        />
      </div>
    </div>
  );
}
