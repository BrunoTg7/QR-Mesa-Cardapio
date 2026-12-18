// Fase 1 (item 2): TV de pedidos — rota pública /tv/:token, sem login e
// somente leitura. Consulta a RPC `tv_orders` (migração 28) a cada 4s: o
// anon não tem select de orders, então o que aparece aqui é exatamente o
// recorte que a RPC devolve (número, primeiro nome ou mesa, status) — sem
// telefone, itens ou valores por construção.
//
// Comportamento combinado com o dono (§3.2 do plano):
//   - Preparando = received + preparing; Pronto = ready;
//   - beep (Web Audio) quando um pedido ENTRA em Pronto — só com o som
//     armado pelo botão "Ativar som", porque navegador bloqueia áudio sem
//     gesto do usuário;
//   - "Pronto" sai da tela após `hold` segundos (configurável na gestão,
//     10..600, default 60) medido pelo status_changed_at da migração 28;
//   - atualização a cada 4s com backoff 4 → 8 → 15s em falha, banner de
//     "Sem conexão" e retorno imediato no evento `online`;
//   - token inválido/revogado = tela fixa, sem retry automático — o link
//     só volta a funcionar quando alguém gerar um novo na gestão.
import { useCallback, useEffect, useRef, useState } from "react";
import { Maximize2, Minimize2, RefreshCw, Truck, Volume2, VolumeX, WifiOff } from "lucide-react";
import {
  fetchTvDeliveryOrders,
  fetchTvOrders,
  type TvDeliveryOrder,
  type TvOrder,
} from "./lib/realdata";
import { armAlert, beepTwoTone, createAlertContext } from "./lib/sound";

const POLL_MS = 4000;
const BACKOFF_MS = [4000, 8000, 15000] as const;

type Phase = "loading" | "live" | "invalid";

// Card unificado da TV: mesa (salão) OU delivery/retirada. O `key` é
// composto porque o número da mesa e o id do pedido podem se repetir.
type TvCard = {
  key: string;
  number: number;
  label: string;
  status: "received" | "preparing" | "ready";
  statusChangedAt: number;
  channel: "salao" | "delivery" | "takeout";
  zone: string | null;
};

// Fase 3 (item 5): o botão "Delivery" liga/desliga o canal de delivery na
// TV. A escolha fica salva por token (localStorage) para a tela do salão
// não ficar mudando sozinha.
const deliveryToggleKey = (token: string) => `qrmesa:tv-delivery:${token}`;

function readDeliveryToggle(token: string): boolean {
  try {
    const raw = window.localStorage.getItem(deliveryToggleKey(token));
    if (raw === "0") return false;
    if (raw === "1") return true;
  } catch {
    /* sem storage: segue o padrão */
  }
  return true;
}

function writeDeliveryToggle(token: string, value: boolean): void {
  try {
    window.localStorage.setItem(deliveryToggleKey(token), value ? "1" : "0");
  } catch {
    /* sem storage: a escolha vale só nesta sessão */
  }
}

export default function TvOrders({ token }: { token: string }) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [restaurant, setRestaurant] = useState("");
  const [hold, setHold] = useState(60);
  const [orders, setOrders] = useState<TvOrder[]>([]);
  const [deliveryOrders, setDeliveryOrders] = useState<TvDeliveryOrder[]>([]);
  const [showDelivery, setShowDelivery] = useState(() => readDeliveryToggle(token));
  const [offline, setOffline] = useState(false);
  const [soundArmed, setSoundArmed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  // Refs para o loop de polling não reiniciar a cada render nem capturar
  // estado desatualizado (som armado, conjunto de pedidos já vistos,
  // toggle de delivery).
  const soundArmedRef = useRef(false);
  const seenReadyRef = useRef<Set<string> | null>(null);
  const showDeliveryRef = useRef(showDelivery);
  const audioRef = useRef<AudioContext | null>(null);

  // Tique de 1s: relógio do cabeçalho + reavaliação do hold do "Pronto"
  // (um pedido pode vencer o tempo sem chegar poll novo).
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const beep = useCallback(() => {
    const ctx = audioRef.current;
    if (ctx) beepTwoTone(ctx);
  }, []);

  // Polling: 4s em sucesso; backoff 4 → 8 → 15s em falha; o evento
  // `online` (volta da rede) força imediato e zera o backoff.
  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    let attempt = 0;

    const schedule = (delayMs: number) => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void run(), delayMs);
    };

    const run = async () => {
      if (cancelled) return;
      // O canal de delivery só é consultado quando o toggle está ligado —
      // quem não quer delivery não gasta chamada nem recebe beep dele.
      const [salao, delivery] = await Promise.all([
        fetchTvOrders(token),
        showDeliveryRef.current ? fetchTvDeliveryOrders(token) : Promise.resolve<null>(null),
      ]);
      if (cancelled) return;
      if (salao.kind === "invalid") {
        setPhase("invalid");
        setOffline(false);
        return; // sem retry automático: o link morreu, não é rede caindo
      }
      if (salao.kind === "offline") {
        setOffline(true);
        // Primeira falha re-tenta em 4s; depois 8s; depois 15s.
        schedule(BACKOFF_MS[attempt]);
        attempt = Math.min(attempt + 1, BACKOFF_MS.length - 1);
        return;
      }
      attempt = 0;
      setOffline(false);
      setPhase("live");
      setRestaurant(salao.snapshot.restaurant);
      setHold(salao.snapshot.hold);
      setOrders(salao.snapshot.orders);
      // Delivery indisponível não derruba a TV: a coluna do salão continua.
      setDeliveryOrders(delivery?.kind === "ok" ? delivery.orders : []);
      // Beep só em pedido que ACABOU de entrar em Pronto: no primeiro
      // carregamento o conjunto é só semeado (TV ligada com pedido pronto
      // antigo não deve apitar).
      const readyNow = new Set(
        [...salao.snapshot.orders, ...(delivery?.kind === "ok" ? delivery.orders : [])]
          .filter((order) => order.status === "ready")
          .map((order) =>
            "orderId" in order ? `delivery:${order.orderId}` : `salao:${order.number}`,
          ),
      );
      const seen = seenReadyRef.current;
      if (seen === null) {
        seenReadyRef.current = readyNow;
      } else {
        for (const key of readyNow) {
          if (!seen.has(key) && soundArmedRef.current) {
            beep();
            break;
          }
        }
        seenReadyRef.current = readyNow;
      }
      schedule(POLL_MS);
    };

    const onOnline = () => {
      window.clearTimeout(timer);
      attempt = 0;
      void run();
    };

    void run();
    window.addEventListener("online", onOnline);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener("online", onOnline);
    };
  }, [token, nonce, beep]);

  const armSound = async () => {
    if (soundArmed) {
      soundArmedRef.current = false;
      setSoundArmed(false);
      return;
    }
    if (!audioRef.current) audioRef.current = createAlertContext();
    // Sem contexto de áudio ou destravado não há beep — deixa desarmado.
    if (!(await armAlert(audioRef.current))) return;
    soundArmedRef.current = true;
    setSoundArmed(true);
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => undefined);
    }
  };

  // Liga/desliga o canal de delivery na TV. A escolha fica salva por token
  // (localStorage) e o poll recomeça na hora.
  const toggleDelivery = () => {
    const next = !showDeliveryRef.current;
    showDeliveryRef.current = next;
    setShowDelivery(next);
    writeDeliveryToggle(token, next);
    setNonce((value) => value + 1);
  };

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    if (restaurant) document.title = `TV · ${restaurant}`;
  }, [restaurant]);

  if (phase === "loading") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-5 bg-[#0d1512] text-[14px] font-semibold text-white/60">
        <span>Carregando TV...</span>
        {/* Rede caindo na primeira consulta: o aviso tem que aparecer aqui
            também, senão a tela fica "Carregando" sem explicação. */}
        {offline && <TvOfflineBanner />}
      </div>
    );
  }

  if (phase === "invalid") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-5 bg-[#0d1512] px-6 text-center text-white">
        <p className="text-xl font-extrabold sm:text-2xl">Link da TV inválido ou desativado.</p>
        <p className="max-w-sm text-[13px] leading-5 text-white/55">
          Peça um novo link na gestão do restaurante, na aba "TV de pedidos".
        </p>
        <button
          type="button"
          onClick={() => {
            setPhase("loading");
            seenReadyRef.current = null;
            setNonce((value) => value + 1);
          }}
          className="flex items-center gap-2 rounded-xl bg-white/10 px-5 py-3 text-[13px] font-bold hover:bg-white/20"
        >
          <RefreshCw size={16} /> Tentar de novo
        </button>
      </div>
    );
  }

  // Cards unificados: mesa (salão) + delivery/retirada (quando ligado).
  const cards: TvCard[] = [
    ...orders.map((order) => ({
      key: `salao:${order.number}`,
      number: order.number,
      label: order.label,
      status: order.status,
      statusChangedAt: order.statusChangedAt,
      channel: "salao" as const,
      zone: null,
    })),
    ...(showDelivery
      ? deliveryOrders.map((order) => ({
          key: `delivery:${order.orderId}`,
          number: 0,
          label: order.label,
          status: order.status,
          statusChangedAt: order.statusChangedAt,
          channel: order.channel,
          zone: order.zone,
        }))
      : []),
  ];

  const preparing = cards.filter((order) => order.status !== "ready");
  const ready = cards.filter(
    (order) => order.status === "ready" && now - order.statusChangedAt < hold * 1000,
  );
  const clock = new Date(now).toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#0d1512] text-white">
      {/* Pop de entrada: anima só quando o card monta (chegou pedido novo). */}
      <style>{`@keyframes tv-pop { from { opacity: 0; transform: scale(0.92); } to { opacity: 1; transform: scale(1); } } .tv-pop { animation: tv-pop 0.4s ease-out; }`}</style>
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-8 sm:py-5">
        <h1 className="truncate text-lg font-extrabold tracking-tight sm:text-3xl">{restaurant}</h1>
        <div className="flex shrink-0 items-center gap-2 sm:gap-4">
          <span className="text-base font-bold tabular-nums text-white/80 sm:text-2xl">
            {clock}
          </span>
          <button
            type="button"
            onClick={toggleDelivery}
            aria-pressed={showDelivery}
            className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-[12px] font-bold transition-colors sm:px-4 ${
              showDelivery
                ? "border-[#7eb7ff]/60 bg-[#7eb7ff]/15 text-[#a9d0ff]"
                : "border-white/15 bg-white/5 text-white/60 hover:bg-white/10"
            }`}
          >
            <Truck size={16} />
            <span className="hidden sm:inline">
              {showDelivery ? "Delivery ligado" : "Delivery desligado"}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void armSound()}
            aria-pressed={soundArmed}
            className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-[12px] font-bold transition-colors sm:px-4 ${
              soundArmed
                ? "border-[#7ee787]/60 bg-[#7ee787]/15 text-[#9bffab]"
                : "border-white/15 bg-white/5 text-white/75 hover:bg-white/10"
            }`}
          >
            {soundArmed ? <Volume2 size={16} /> : <VolumeX size={16} />}
            <span className="hidden sm:inline">{soundArmed ? "Som ligado" : "Ativar som"}</span>
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Tela cheia"
            className="rounded-xl border border-white/15 bg-white/5 p-2 text-white/75 hover:bg-white/10"
          >
            {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
      </header>

      <main className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 sm:grid-cols-2 sm:gap-8 sm:p-8">
        <TvColumn title="Preparando" orders={preparing} empty="Nenhum pedido agora" />
        <TvColumn title="Pronto" orders={ready} empty="Nenhum pedido pronto" ready />
      </main>

      {offline && <TvOfflineBanner />}
    </div>
  );
}

function TvOfflineBanner() {
  return (
    <div
      role="status"
      className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-[#b4552f] px-5 py-2.5 text-[13px] font-bold shadow-xl"
    >
      <WifiOff size={16} /> Sem conexão — reconectando...
    </div>
  );
}

function TvColumn({
  title,
  orders,
  empty,
  ready = false,
}: {
  title: string;
  orders: TvCard[];
  empty: string;
  ready?: boolean;
}) {
  return (
    <section className="flex min-h-0 flex-col">
      <div className="mb-3 flex items-center gap-3 sm:mb-4">
        <h2
          className={`text-[13px] font-extrabold uppercase tracking-[0.15em] sm:text-base ${
            ready ? "text-[#9bffab]" : "text-white/55"
          }`}
        >
          {title}
        </h2>
        <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[12px] font-bold tabular-nums text-white/70">
          {orders.length}
        </span>
      </div>
      <div
        className="grid content-start gap-3 sm:gap-4"
        style={{ gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))" }}
      >
        {orders.length === 0 ? (
          <p className="text-[13px] font-medium text-white/35">{empty}</p>
        ) : (
          orders.map((order) => (
            <article
              key={order.key}
              className={`tv-pop rounded-2xl border p-4 sm:p-6 ${
                ready ? "border-[#7ee787]/50 bg-[#7ee787]/10" : "border-white/10 bg-white/5"
              }`}
            >
              {order.channel === "salao" ? (
                <p
                  className={`text-3xl font-extrabold tabular-nums sm:text-5xl ${
                    ready ? "text-[#9bffab]" : "text-white"
                  }`}
                >
                  #{order.number}
                </p>
              ) : (
                <p className="flex items-center gap-2 text-2xl sm:text-4xl">
                  <span aria-hidden="true">{order.channel === "takeout" ? "🏠" : "🚚"}</span>
                  <span
                    className={`text-[13px] font-extrabold uppercase tracking-[0.12em] sm:text-base ${
                      ready ? "text-[#9bffab]" : "text-white/80"
                    }`}
                  >
                    {order.channel === "takeout" ? "Retirada" : "Delivery"}
                  </span>
                </p>
              )}
              <p className="mt-1.5 truncate text-base font-semibold text-white/75 sm:text-xl">
                {order.label}
              </p>
              {order.zone && (
                <p className="mt-1 truncate text-[12px] font-semibold text-white/45">
                  {order.zone}
                </p>
              )}
            </article>
          ))
        )}
      </div>
    </section>
  );
}
