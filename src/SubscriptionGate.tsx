import { useEffect, useState } from "react";
import { LogOut, RefreshCw } from "lucide-react";
import type { SubscriptionState } from "./lib/subscription";

type BlockedState = Extract<SubscriptionState, "vencido" | "suspenso">;

type Props = {
  state: BlockedState;
  go: (destination: string) => void;
  onLogout: () => void;
  onRefresh: () => void;
};

// Único canal de cobrança do produto (D10/D16 do spec S1): não existe um
// wa.me/mailto de suporte fixo no repo, então o "escape" de tudo é /planos,
// que já concentra o FAQ. Quando houver canal, vira uma constante aqui.
const PLANS_PATH = "/planos";

const CONTENT: Record<BlockedState, { title: string; text: string; primary: string }> = {
  vencido: {
    title: "Seu período de teste terminou",
    text: "7 dias de acesso completo, sem cartão. Assine para religar seu cardápio.",
    primary: "Ver planos",
  },
  suspenso: {
    title: "Assinatura suspensa",
    text: "Regularize o pagamento para religar o acesso ao painel e ao cardápio.",
    primary: "Ver planos",
  },
};

export default function SubscriptionGate({ state, go, onLogout, onRefresh }: Props) {
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    if (!checking) return;
    const timer = window.setTimeout(() => setChecking(false), 1500);
    return () => window.clearTimeout(timer);
  }, [checking]);

  // Tela cheia de assinatura: só existe para estados bloqueados. Fail-open
  // (desconhecido) e trial ativo nunca chegam aqui — quem decide é o App.
  if (state !== "vencido" && state !== "suspenso") return null;

  const content = CONTENT[state];

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#f8f8f5] px-5 text-center">
      <span className="text-[13px] font-extrabold tracking-[-0.04em] text-[#204a34]">
        QR Mesa <span className="text-[#8dbf4c]">Cardápio</span>
      </span>

      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#fff1ed] text-[#d07c57]">
        <RefreshCw size={22} />
      </span>

      <h1 className="max-w-[430px] text-[22px] font-extrabold leading-tight text-[#1e3d2c]">
        {content.title}
      </h1>
      <p className="max-w-[430px] text-[13px] leading-6 text-[#7f8f82]">{content.text}</p>

      <button onClick={() => go(PLANS_PATH)} className="btn-primary mt-1">
        {content.primary}
      </button>

      <button
        onClick={() => {
          setChecking(true);
          onRefresh();
        }}
        disabled={checking}
        className="btn-secondary disabled:opacity-60"
      >
        {checking ? "Verificando..." : "Já fiz o pagamento"}
      </button>

      <button
        onClick={() => go(PLANS_PATH)}
        className="text-[12px] font-semibold text-[#7f8f82] underline decoration-[#c9d3ca] underline-offset-4 hover:text-[#204a34]"
      >
        Já pagou? Ver planos
      </button>

      <button
        onClick={onLogout}
        className="mt-2 flex items-center gap-2 text-[12px] font-semibold text-[#7f8f82] hover:text-[#ba604d]"
      >
        <LogOut size={15} /> Sair
      </button>
    </div>
  );
}
