// Fase 1 (item 2): TV de pedidos - rota pública /tv/:token, sem login e
// somente leitura. Consulta a RPC `tv_orders` (migração 28) a cada 4s: o
// anon não tem select de orders, então o que aparece aqui é exatamente o
// recorte que a RPC devolve (número, primeiro nome ou mesa, status) - sem
// telefone, itens ou valores por construção.
//
// Comportamento combinado com o dono (§3.2 do plano):
//   - Preparando = received + preparing; Pronto = ready;
//   - beep (Web Audio) quando um pedido ENTRA em Pronto - só com o som
//     armado pelo botão "Ativar som", porque navegador bloqueia áudio sem
//     gesto do usuário;
//   - "Pronto" sai da tela após `hold` segundos (configurável na gestão,
//     10..600, default 60) medido pelo status_changed_at da migração 28;
//   - atualização a cada 4s com backoff 4 → 8 → 15s em falha, banner de
//     "Sem conexão" e retorno imediato no evento `online`;
//   - token inválido/revogado = tela fixa, sem retry automático - o link
//     só volta a funcionar quando alguém gerar um novo na gestão.
import { useEffect, useRef, useState } from "react";
import { Check, Maximize2, Minimize2, RefreshCw, Truck, WifiOff } from "lucide-react";
import {
  fetchTvDeliveryOrders,
  fetchTvOrders,
  type TvBrand,
  type TvDeliveryOrder,
  type TvOrder,
} from "./lib/realdata";
import { useAreaSound } from "./lib/useAreaSound";
import SoundControls from "./SoundControls";
import {
  contrastInk,
  DEFAULT_THEME,
  fontLinkHref,
  luminance,
  mix,
  themeVars,
  type ThemeSettings,
} from "./lib/theme";

const POLL_MS = 4000;
const BACKOFF_MS = [4000, 8000, 15000] as const;

// Fallback para banco sem a migração 37 (RPC sem `brand`): mantém o visual
// escuro atual da TV até o dono aplicar a migração.
const TV_FALLBACK_THEME: ThemeSettings = {
  ...DEFAULT_THEME,
  bg: { color: "#0d1512", pattern: null },
  card: "borderless",
  text: { auto: true, color: "#ffffff" },
};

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
  // Migração 38: mesa e primeiro nome separados (salão). Delivery não tem
  // mesa - fica null e o card mostra o `label` de sempre.
  table: number | null;
  name: string | null;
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
  const [brand, setBrand] = useState<TvBrand | null>(null);
  const [hold, setHold] = useState(60);
  const [orders, setOrders] = useState<TvOrder[]>([]);
  const [deliveryOrders, setDeliveryOrders] = useState<TvDeliveryOrder[]>([]);
  const [showDelivery, setShowDelivery] = useState(() => readDeliveryToggle(token));
  const [offline, setOffline] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  // Alerta sonoro (P4): a tela é dona do hook da área "tv" - som LIGADO por
  // padrão, preferência/volume persistidos por aparelho e o áudio destrava no
  // primeiro toque na tela. Os SoundControls no header são só a UI dele.
  const sound = useAreaSound("tv");

  // Refs para o loop de polling não reiniciar a cada render nem capturar
  // estado desatualizado (conjunto de pedidos já vistos, toggle de delivery).
  const seenReadyRef = useRef<Set<string> | null>(null);
  const showDeliveryRef = useRef(showDelivery);

  // Tique de 1s: relógio do cabeçalho + reavaliação do hold do "Pronto"
  // (um pedido pode vencer o tempo sem chegar poll novo).
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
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
      // O canal de delivery só é consultado quando o toggle está ligado -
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
      setBrand(salao.snapshot.brand ?? null);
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
          if (!seen.has(key)) {
            sound.beep(); // no-op quando o som está desligado ou travado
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
  }, [token, nonce, sound.beep]);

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

  // Telas de espera usam o tema fallback (escuro) com as mesmas variáveis do
  // tema - a TV já nasce com a cara dela antes do primeiro poll responder.
  const fallbackVars = themeVars(TV_FALLBACK_THEME, "#7ee787");

  if (phase === "loading") {
    return (
      <div
        className="menu flex min-h-screen flex-col items-center justify-center gap-5 text-[14px] font-semibold text-white/60"
        style={fallbackVars}
      >
        <span className="flex items-center gap-3">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#7ee787]" />
          Carregando TV...
        </span>
        {/* Rede caindo na primeira consulta: o aviso tem que aparecer aqui
            também, senão a tela fica "Carregando" sem explicação. */}
        {offline && <TvOfflineBanner />}
      </div>
    );
  }

  if (phase === "invalid") {
    return (
      <div
        className="menu flex min-h-screen flex-col items-center justify-center gap-5 px-6 text-center text-white"
        style={fallbackVars}
      >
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
      table: order.table ?? null,
      name: order.name ?? null,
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
          table: null,
          name: null,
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

  const brandTheme = brand?.theme ?? TV_FALLBACK_THEME;
  const brandAccent = brand?.themeColor || "#7ee787";
  const vars = themeVars(brandTheme, brandAccent);
  const fontHref = fontLinkHref(brandTheme);
  const readyInk = contrastInk(brandAccent);
  const accentInk = luminance(brandAccent) > 0.55 ? mix(brandAccent, 0.55, "#000000") : brandAccent;
  const headerControlsActive = {
    borderColor: brandAccent,
    background: "rgba(255,255,255,0.16)",
    color: "#ffffff",
  };

  return (
    <div className="menu flex h-screen flex-col overflow-hidden" style={vars}>
      {fontHref && <link rel="stylesheet" href={fontHref} />}
      {/* Pop de entrada: anima só quando o card monta (chegou pedido novo). */}
      <style>{`@keyframes tv-pop { from { opacity: 0; transform: scale(0.92); } to { opacity: 1; transform: scale(1); } } .tv-pop { animation: tv-pop 0.4s ease-out; }`}</style>
      {/* Header com a MESMA cara do hero da página pública do restaurante:
          banner + overlay do tema + logo + nome na fonte do cardápio. */}
      <header className="relative shrink-0 overflow-hidden">
        {brand?.bannerUrl ? (
          <img
            src={brand.bannerUrl}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <div
            className="absolute inset-0"
            style={{
              background: `linear-gradient(135deg, ${brandAccent}, ${mix(brandAccent, 0.55, "#000000")})`,
            }}
          />
        )}
        {/* Overlay: com tema salvo, desligado = banner sem tinta (mesma regra
            da página do restaurante); sem tema, mantém o degradê de leitura. */}
        {brand?.theme ? (
          brand.theme.bannerOverlay.enabled ? (
            <div
              className="absolute inset-0"
              style={{
                background: brand.theme.bannerOverlay.color,
                opacity: brand.theme.bannerOverlay.opacity / 100,
              }}
            />
          ) : null
        ) : (
          <div
            className="absolute inset-0"
            style={{
              background: brand?.bannerUrl
                ? "linear-gradient(90deg, rgba(13,21,18,0.86) 0%, rgba(13,21,18,0.45) 58%, rgba(13,21,18,0.28) 100%)"
                : "linear-gradient(180deg, rgba(0,0,0,0.18), rgba(0,0,0,0.34))",
            }}
          />
        )}
        <div className="absolute inset-x-0 bottom-0 h-1" style={{ background: brandAccent }} />
        <div className="relative flex items-center justify-between gap-3 px-4 py-4 sm:px-8 sm:py-6 lg:px-12">
          <div className="flex min-w-0 items-center gap-3 sm:gap-5">
            {brand?.logoUrl ? (
              <img
                src={brand.logoUrl}
                alt=""
                aria-hidden="true"
                className="h-14 w-14 shrink-0 rounded-2xl bg-white object-contain p-1.5 shadow-[0_10px_30px_rgba(0,0,0,0.35)] ring-1 ring-white/25 sm:h-20 sm:w-20"
              />
            ) : (
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-2xl font-extrabold text-white ring-1 ring-white/25 sm:h-20 sm:w-20 sm:text-3xl">
                {restaurant.trim().charAt(0).toUpperCase() || "R"}
              </span>
            )}
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-white/75 sm:text-[12px]">
                <span
                  className="inline-block h-2 w-2 animate-pulse rounded-full"
                  style={{ background: brandAccent }}
                />
                TV de pedidos
              </p>
              <h1
                className="truncate text-xl font-extrabold leading-tight tracking-[-0.03em] text-white sm:text-4xl"
                style={{ fontFamily: "var(--font-heading)" }}
              >
                {restaurant}
              </h1>
              {brand?.city && (
                <p className="mt-1 truncate text-[11px] font-semibold text-white/75 sm:text-[14px]">
                  {brand.city}
                </p>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3 lg:gap-4">
            <span className="hidden text-2xl font-extrabold tabular-nums text-white/90 md:block lg:text-3xl">
              {clock}
            </span>
            <button
              type="button"
              onClick={toggleDelivery}
              aria-pressed={showDelivery}
              className="flex items-center gap-2 rounded-xl border px-3 py-2 text-[12px] font-bold text-white transition-colors hover:bg-white/15 sm:px-4"
              style={
                showDelivery
                  ? headerControlsActive
                  : {
                      borderColor: "rgba(255,255,255,0.2)",
                      background: "rgba(255,255,255,0.08)",
                    }
              }
            >
              <Truck size={16} />
              <span className="hidden sm:inline">
                {showDelivery ? "Delivery ligado" : "Delivery desligado"}
              </span>
            </button>
            <SoundControls
              on={sound.prefs.on}
              volume={sound.prefs.volume}
              onToggle={() => void sound.toggle()}
              onVolume={sound.setVolume}
              onTest={() => void sound.test()}
              variant="dark"
              title="Alerta sonoro da TV"
              description="Apita quando um pedido fica pronto."
            />
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label="Tela cheia"
              className="rounded-xl border border-white/20 bg-white/10 p-2 text-white/85 hover:bg-white/15"
            >
              {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
          </div>
        </div>
      </header>

      <main className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 sm:grid-cols-2 sm:gap-8 sm:p-8">
        <TvColumn
          title="Preparando"
          orders={preparing}
          empty="Nenhum pedido agora"
          accentInk={accentInk}
          readyInk={readyInk}
        />
        <TvColumn
          title="Pronto"
          orders={ready}
          empty="Nenhum pedido pronto"
          ready
          accent={brandAccent}
          accentInk={accentInk}
          readyInk={readyInk}
        />
      </main>

      {offline && <TvOfflineBanner />}
    </div>
  );
}

function TvOfflineBanner() {
  return (
    <div
      role="status"
      className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-full bg-[#b4552f] px-5 py-2.5 text-[13px] font-bold text-white shadow-xl"
    >
      <WifiOff size={16} /> Sem conexão - reconectando...
    </div>
  );
}

function TvColumn({
  title,
  orders,
  empty,
  ready = false,
  accent = "#7ee787",
  accentInk = "#7ee787",
  readyInk = "#16211c",
}: {
  title: string;
  orders: TvCard[];
  empty: string;
  ready?: boolean;
  accent?: string;
  accentInk?: string;
  readyInk?: string;
}) {
  return (
    <section className="flex min-h-0 flex-col">
      <div className="mb-3 flex items-center gap-3 sm:mb-4">
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full"
          style={
            ready
              ? { background: accent, boxShadow: `0 0 0 4px ${accent}33` }
              : { background: "var(--accent)", opacity: 0.65 }
          }
        />
        <h2
          className="text-[13px] font-extrabold uppercase tracking-[0.15em] sm:text-base"
          style={{ color: ready ? accentInk : "var(--muted)" }}
        >
          {title}
        </h2>
        <span
          className="rounded-full px-2.5 py-0.5 text-[12px] font-bold tabular-nums"
          style={
            ready
              ? { background: accent, color: readyInk }
              : { background: "var(--soft-bg)", color: "var(--soft-fg)" }
          }
        >
          {orders.length}
        </span>
      </div>
      <div
        className="grid content-start gap-3 sm:gap-4"
        style={{ gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))" }}
      >
        {orders.length === 0 ? (
          <div
            className="rounded-2xl border border-dashed p-6 text-center text-[13px] font-medium"
            style={{ borderColor: "var(--card-border)", color: "var(--muted)", opacity: 0.75 }}
          >
            {empty}
          </div>
        ) : (
          orders.map((order) => {
            // Segunda linha do card: no salão com a migração 38 é o NOME (a
            // mesa já está no badge - evita "Mesa 07" + "Mesa 7" repetidos);
            // sem a migração (ou no delivery) é o `label` de sempre.
            const secondLine =
              order.channel === "salao"
                ? order.table != null
                  ? (order.name ?? "")
                  : order.label
                : order.label;
            return (
              <article
                key={order.key}
                className="tv-pop relative overflow-hidden rounded-2xl border p-4 sm:p-6"
                style={
                  ready
                    ? {
                        background: accent,
                        borderColor: accent,
                        color: readyInk,
                        boxShadow: "var(--card-shadow)",
                      }
                    : {
                        background: "var(--card-bg)",
                        borderColor: "var(--card-border)",
                        color: "var(--text)",
                        boxShadow: "var(--card-shadow)",
                      }
                }
              >
                {/* Faixa de destaque: acento do restaurante nos "Preparando",
                  tinta de contraste nos "Pronto". */}
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 top-0 h-1"
                  style={{
                    background: ready ? readyInk : "var(--accent)",
                    opacity: ready ? 0.5 : 0.9,
                  }}
                />
                {ready && (
                  <span
                    aria-hidden="true"
                    className="absolute right-4 top-4 flex h-7 w-7 items-center justify-center rounded-full sm:right-5 sm:top-5"
                    style={{ background: `${readyInk}22` }}
                  >
                    <Check size={16} strokeWidth={3} />
                  </span>
                )}
                {order.channel === "salao" ? (
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pr-8">
                    <p
                      className="text-3xl font-extrabold tabular-nums tracking-tight sm:text-5xl"
                      style={{ color: ready ? readyInk : "var(--text)" }}
                    >
                      #{order.number}
                    </p>
                    {/* Migração 38: a mesa sai no badge - quem assiste à TV
                      sabe onde entregar o pedido mesmo com nome no card. */}
                    {order.table != null && (
                      <span
                        className="rounded-full px-2.5 py-1 text-[12px] font-extrabold tabular-nums sm:text-[13px]"
                        style={
                          ready
                            ? { background: `${readyInk}22`, color: readyInk }
                            : { background: "var(--soft-bg)", color: "var(--soft-fg)" }
                        }
                      >
                        {order.table === 0
                          ? "Balcão"
                          : `Mesa ${String(order.table).padStart(2, "0")}`}
                      </span>
                    )}
                  </div>
                ) : (
                  <p className="flex items-center gap-2 text-2xl sm:text-4xl">
                    <span aria-hidden="true">{order.channel === "takeout" ? "🏠" : "🚚"}</span>
                    <span
                      className="text-[13px] font-extrabold uppercase tracking-[0.12em] sm:text-base"
                      style={{ color: ready ? readyInk : "var(--accent)" }}
                    >
                      {order.channel === "takeout" ? "Retirada" : "Delivery"}
                    </span>
                  </p>
                )}
                {secondLine !== "" && (
                  <p
                    className="mt-1.5 truncate text-base font-semibold sm:text-xl"
                    style={{
                      color: ready ? readyInk : "var(--text)",
                      opacity: ready ? 0.88 : 0.78,
                    }}
                  >
                    {secondLine}
                  </p>
                )}
                {order.zone && (
                  <p
                    className="mt-1 truncate text-[12px] font-semibold"
                    style={{
                      color: ready ? readyInk : "var(--muted)",
                      opacity: 0.78,
                    }}
                  >
                    {order.zone}
                  </p>
                )}
              </article>
            );
          })
        )}
      </div>
    </section>
  );
}
