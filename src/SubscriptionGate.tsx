import { useState } from "react";
import { Check, CirclePause, Lock, LogOut, QrCode, RefreshCw } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { PLAN_OPTIONS, planPriceLabel, type SubscriptionState } from "./lib/subscription";

type BlockedState = Extract<SubscriptionState, "vencido" | "suspenso">;

type Props = {
  state: BlockedState;
  go: (destination: string) => void;
  onLogout: () => void;
  // Reconciliação (spec 2026-10-17): o App passa um verifyThenRefresh que
  // CONSULTA o MP antes de reler a membership — o botão espera a promise,
  // não um timer. O desfecho chega depois via `note` (ou o gate abre sozinho).
  onRefresh: () => void | Promise<void>;
  note?: string | null; // abaixo do botão, quando presente (outcome ≠ ativo)
};

// Único canal de cobrança do produto (D10/D16 do spec S1): não existe um
// wa.me/mailto de suporte fixo no repo, então o "escape" de tudo é /planos,
// que já concentra o FAQ. Quando houver canal, vira uma constante aqui.
const PLANS_PATH = "/planos";

// O que a assinatura religa. Lista condizada com as features do plano Básico
// (PublicSite) — nada aqui é recurso exclusivo do Profissional, senão a tela
// prometia o que o plano do cliente talvez não tenha.
const UNLOCKED = [
  "Cardápio digital com QR Code",
  "Pedidos ilimitados",
  "Painel da cozinha em tempo real",
  "Gestão de mesas, comandas e caixa",
];

// Preço âncora vem da mesma fonte do front (lib/subscription) — o gate não
// digita valor na mão, igual PublicSite e Settings.
const STARTING_PLAN = PLAN_OPTIONS[0];

type StateContent = {
  eyebrow: string;
  title: string;
  text: string;
  impact: string;
  impactIcon: LucideIcon;
  primary: string;
  icon: LucideIcon;
  badge: string;
};

const CONTENT: Record<BlockedState, StateContent> = {
  vencido: {
    eyebrow: "Trial finalizado",
    title: "Seu período de teste terminou",
    text: "7 dias de acesso completo, sem cartão. Assine para religar seu cardápio.",
    impact:
      "Enquanto o acesso estiver desligado, quem escaneia o QR Code da mesa não encontra seu cardápio.",
    impactIcon: QrCode,
    primary: "Ver planos e religar meu cardápio",
    icon: RefreshCw,
    badge: "bg-[#fff1ed] text-[#d07c57]",
  },
  suspenso: {
    eyebrow: "Cobrança pendente",
    title: "Assinatura suspensa",
    text: "Regularize o pagamento para religar o acesso ao painel e ao cardápio.",
    impact:
      "Enquanto a assinatura não for regularizada, o cardápio continua fora do ar para quem escaneia o QR Code.",
    impactIcon: Lock,
    primary: "Ver planos e religar meu cardápio",
    icon: CirclePause,
    badge: "bg-[#fff7e6] text-[#b7842c]",
  },
};

export default function SubscriptionGate({ state, go, onLogout, onRefresh, note }: Props) {
  const [checking, setChecking] = useState(false);

  // Espera a PROMISE do verify (rede real do MP via plans-verify) e ainda
  // garante os 1500ms mínimos de spinner — sem timer fixo: clique rápido em
  // conexão lenta não "pisca" o botão. Falha não destrava sozinha: o gate
  // só abre quando a membership (re)lida pelo App diz que destravou.
  const handleVerify = async () => {
    setChecking(true);
    const started = Date.now();
    try {
      await onRefresh();
    } catch {
      // verifySubscription já devolve outcome "erro"; aqui é a rede caindo
      // fora do catch — o usuário vê o botão normal de novo e pode repetir.
    } finally {
      const remaining = Math.max(0, 1500 - (Date.now() - started));
      if (remaining > 0) await new Promise((resolve) => window.setTimeout(resolve, remaining));
      setChecking(false);
    }
  };

  // Tela cheia de assinatura: só existe para estados bloqueados. Fail-open
  // (desconhecido) e trial ativo nunca chegam aqui — quem decide é o App.
  if (state !== "vencido" && state !== "suspenso") return null;

  const content = CONTENT[state];
  const Icon = content.icon;
  const ImpactIcon = content.impactIcon;

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#f8f8f5] px-5 py-12">
      {/* Halo de fundo: dois blocos desfocados em vez de um gradiente linear —
          dá profundidade à tela de bloqueio sem competir com o cartão. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 h-[440px] w-[760px] -translate-x-1/2 rounded-full bg-[#e7f2e2] opacity-80 blur-3xl" />
        <div className="absolute -right-32 -bottom-48 h-[380px] w-[380px] rounded-full bg-[#fdeee6] opacity-70 blur-3xl" />
      </div>

      {/* 440px no celular; no desktop o cartão abre para dois lados. */}
      <div className="relative z-10 w-full max-w-[440px] md:max-w-[780px]">
        <div className="flex flex-col items-center gap-2.5 text-center">
          {/* Marca e selo de estado maiores que o resto do app: este é o
              primeiro texto que a pessoa lê ao saber que bloqueou. */}
          <span className="text-[19px] font-extrabold tracking-[-0.05em] text-[#204a34] sm:text-[23px]">
            QR Mesa <span className="text-[#8dbf4c]">Cardápio</span>
          </span>
          <span className="text-[11px] font-extrabold tracking-[0.16em] text-[#6b9764] uppercase sm:text-[12px]">
            {content.eyebrow}
          </span>
        </div>

        <div className="relative mt-10">
          {/* Badge do ícone: invade a borda superior do cartão (metade para fora).
              z-10 para ficar acima da faixa de cor do topo. */}
          <span
            aria-hidden
            className={`absolute -top-7 left-7 z-10 flex h-14 w-14 items-center justify-center rounded-2xl border border-white shadow-[0_12px_26px_-14px_rgba(32,74,52,0.55)] ${content.badge}`}
          >
            <Icon size={24} strokeWidth={2.2} />
          </span>

          <section className="gate-rise relative rounded-[22px] border border-[#eef1ec] bg-white px-7 pt-9 pb-7 shadow-[0_24px_60px_-32px_rgba(32,74,52,0.5)] sm:px-8 md:px-10 md:pt-10 md:pb-9">
            <div
              aria-hidden
              className="absolute inset-x-0 top-0 h-1 rounded-t-[21px] bg-gradient-to-r from-[#204a34] via-[#4e8f57] to-[#8dbf4c]"
            />

            {/* Lado esquerdo explica o bloqueio, lado direito converte.
                Uma coluna só no celular. */}
            <div className="md:grid md:grid-cols-2 md:gap-x-7">
              <div>
                <h1 className="font-['Manrope'] text-[25px] font-extrabold leading-[1.15] tracking-[-0.05em] text-[#1e3d2c] md:text-[29px]">
                  {content.title}
                </h1>
                <p className="mt-3.5 text-[14.5px] leading-7 text-[#617460]">{content.text}</p>

                {/* Consequência concreta do bloqueio (D11/D12: a assinatura vencida
                derruba a view pública restaurants_public, então o QR não abre). */}
                <div className="mt-4 flex items-start gap-3 rounded-xl border border-[#f2e3d0] bg-[#fffaf4] px-4 py-3.5">
                  <ImpactIcon size={19} className="mt-0.5 shrink-0 text-[#c0813f]" />
                  <p className="text-[13px] leading-[22px] text-[#8a6a44]">{content.impact}</p>
                </div>

                <p className="mt-6 text-[11px] font-extrabold tracking-[0.16em] text-[#6b9764] uppercase">
                  O que você religa
                </p>
                <ul className="mt-3.5 space-y-3">
                  {UNLOCKED.map((item) => (
                    <li
                      key={item}
                      className="flex items-center gap-3 text-[14px] leading-5 text-[#41544a]"
                    >
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#e9f4e3] text-[#4a8653]">
                        <Check size={12} strokeWidth={3} />
                      </span>
                      {item}
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-[12px] leading-5 text-[#8b988c]">
                  No Profissional: mesas e QR Codes ilimitados, comanda coletiva e acessos para
                  equipe.
                </p>
              </div>

              <div className="mt-6 md:mt-0 md:border-l md:border-[#eef1ec] md:pl-7">
                {/* Empilhado sempre: dentro da coluna da direita não há largura
                    para disputa horizontal com o preço. */}
                <div className="flex flex-col gap-2.5 rounded-xl border border-[#e3e9e0] bg-[#f7faf6] px-4 py-3">
                  <div>
                    <p className="text-[11px] font-extrabold tracking-[0.14em] text-[#8b988c] uppercase">
                      A partir de
                    </p>
                    <p className="mt-1.5 flex items-baseline gap-1.5 text-[#1e3d2c]">
                      <span className="text-[15px] font-bold">R$</span>
                      <span className="font-['Manrope'] text-[31px] leading-none font-extrabold tracking-[-0.06em]">
                        {planPriceLabel(STARTING_PLAN.id)}
                      </span>
                      <span className="text-[13px] text-[#8b988c]">/mês</span>
                    </p>
                  </div>
                  <ul className="space-y-1.5 text-left text-[12px] leading-[18px] text-[#617460]">
                    <li>Sem comissão sobre pedidos</li>
                    <li>Cancele quando quiser</li>
                  </ul>
                </div>

                <button
                  onClick={() => go(PLANS_PATH)}
                  className="btn-primary mt-4 w-full justify-center"
                >
                  {/* .btn-primary é CSS sem layer (12px): o tamanho maior vai
                      num filho, senão a utilidade perde para a regra global. */}
                  <span className="text-[13.5px]">{content.primary}</span>
                </button>

                <button
                  onClick={handleVerify}
                  disabled={checking}
                  className="btn-secondary mt-3 w-full justify-center disabled:opacity-60"
                >
                  <span className="text-[13.5px]">
                    {checking ? "Verificando..." : "Já fiz o pagamento"}
                  </span>
                </button>

                {/* Desfecho da verificação (pendente/rejeitado/erro): "ativo"
                    não para aqui — a membership relê e o gate abre sozinho. */}
                {note ? (
                  <p
                    role="status"
                    className="mt-3 text-center text-[12.5px] leading-5 text-[#617460]"
                  >
                    {note}
                  </p>
                ) : null}

                <p className="mt-4 text-center text-[12.5px] leading-5 text-[#8b988c]">
                  Pagamento via Mercado Pago · a plataforma não armazena dados de cartão
                </p>

                <div className="mt-5 flex justify-center border-t border-[#eef1ec] pt-4">
                  <button
                    onClick={onLogout}
                    className="flex items-center gap-2 text-[13px] font-semibold text-[#7f8f82] hover:text-[#ba604d]"
                  >
                    <LogOut size={16} /> Sair
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
