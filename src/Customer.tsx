import {
  ArrowLeft,
  ArrowRight,
  BellRing,
  Check,
  ChevronRight,
  Clock3,
  Copy,
  ExternalLink,
  Lock,
  MapPin,
  Minus,
  Plus,
  QrCode,
  Receipt,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_PAYMENT_CONFIG,
  money,
  orderTotal,
  type CatalogExtra,
  type GpsState,
  type Order,
  type OrderItem,
  type PaymentConfig,
  type Product,
  type Status,
} from "./data";
import { copyText } from "./lib/clipboard";
import { useTablePayments, useTableWaiterCalls } from "./lib/hooks";
import { buildPixPayload, isValidPixKey } from "./lib/pix";
import {
  closeBill,
  fetchOpenBill,
  fetchPaymentConfig,
  fetchTableOrders,
  pixCharge,
  type WaiterCallCreateResult,
  type WaiterCallType,
} from "./lib/realdata";
import { isOpenNow } from "./lib/schedule";
import {
  contrastInk,
  DEFAULT_THEME,
  fontLinkHref,
  themeVars,
  type ThemeSettings,
} from "./lib/theme";
import Price from "./Price";
import { QrStyled } from "./QrStyled";
import {
  ReelsFeedModal,
  SocialProductCard,
  useSocialMenuData,
} from "./SocialProductCard";

type Props = {
  table: number;
  startAtIdentification?: boolean;
  products: Product[];
  orders: Order[];
  name: string;
  setName: (name: string) => void;
  onOrder: (order: Order) => void;
  // Modo consulta (spec 2026-10-18): preview do painel com assinatura
  // bloqueada - montar o carrinho pode, o envio trava (cozinha viva é o KDS).
  planBlocked?: boolean;
  extras?: CatalogExtra[];
  restaurantName?: string;
  accent?: string;
  style?: ThemeSettings;
  // Link público da página do restaurante. Só o painel envia, então os botões
  // de copiar/abrir nunca aparecem para o cliente que escaneou o QR da mesa.
  publicUrl?: string;
  // S5: pares de venda cruzada (origem → ids em ordem). Vem do QR demo
  // (`data.ts`), do cardápio real (banco) ou do preview do painel. Sem prop o
  // pop-up nunca abre - só o toast de sempre.
  suggestions?: Record<string, string[]>;
  // S6: gatilho da tela de obrigado + NPS (D7). Prioridade sobre as outras
  // views. Vem de `guest.billClosed` no `QrCustomer`.
  billClosed?: boolean;
  // S6: callback fire-and-forget ao concluir a avaliação (enviar ou pular).
  onNpsDone?: () => void;
  // S6: grava a avaliação (best-effort, D8). Só o QR real passa; demo omite.
  onRate?: (rating: { score: number; comment: string; guestName: string }) => void;
  // S6: botão "Fechar conta (demo)" na comanda - só o QR demo passa (D6).
  onCloseBill?: () => void;
  // Preview dentro do painel (/app/customer): a casca da página já pinta o
  // fundo do tema (cor + estampa) de ponta a ponta; aqui o root não repinta
  // para não criar uma emenda entre os dois fundos.
  embedded?: boolean;
  // S8: gate da comanda (PIN da mesa, D1–D4). Sem prop não há gate - banco
  // antigo e preview do painel seguem o caminho de sempre.
  gate?: {
    enabled: boolean;
    // "open" = ninguém abriu ainda (botão abrir); "pin" = mesa já está em uso
    // (digitar o PIN de quem abriu).
    view: "open" | "pin";
    busy: boolean;
    error: string;
    pin?: string;
  };
  comandaPin?: string;
  onOpenTable?: () => void;
  onVerifyPin?: (pin: string) => void;
  // S8: localização obrigatória (D8). `state` vem do QrCustomer - geolocation
  // real ou simulação do sandbox demo.
  gps?: { required: boolean; state: GpsState };
  // S9: texto da faixa de aviso do kick ("A mesa foi liberada pelo caixa."
  // etc). Some sozinha em 6 s ou no clique; sem prop não há faixa.
  sessionNotice?: string;
  // S9: modal de ociosidade (D28). Só chega quando o QrCustomer valida as
  // condições (sessão ativa, PIN no aparelho, sem pedido, sem bypass) - aqui
  // só falta a view, que é estado deste componente. O Customer continua sem
  // saber de Supabase: ele só chama `keep`/`end`.
  idle?: {
    expiresAt: string;
    keep: () => Promise<{ ok: boolean; error?: string }>;
    end: (beforeExpiry: boolean) => Promise<{ ok: boolean; error?: string }>;
  };
  // Fase 4 (S10): uid da mesa + id do restaurante para o fluxo de pagamento
  // Pix do PWA (bill aberta, pix-charge, canal table-payments). Sem prop -
  // demo e preview - o botão "Pagar com Pix" não aparece.
  tableUid?: string | null;
  restaurantId?: string | null;
  // D-6 (migração 20): segredo do QR da mesa - as leituras de pedidos e conta
  // do PWA mandam junto para a RPC table_orders/table_bill validar. Sem prop
  // (demo/preview) não há chamada de rede nesses caminhos.
  qrKey?: string | null;
  // Fase 1 (item 3): chamar garçom / pedir a conta pelo cardápio. Só o
  // QrCustomer passa (demo e preview omitem); sem prop não há botão, e
  // mesmo com prop o `available` do hook esconde tudo enquanto o banco não
  // responder a RPC da migração 29.
  onWaiterCall?: (type: WaiterCallType) => Promise<WaiterCallCreateResult>;
  // P1 (migração 39): o cliente cancela o PRÓPRIO pedido na comanda -
  // Aguardando/Preparando e dentro dos 60s (a janela é revalidada no
  // servidor). Só o QR real passa; sem prop não há botão de cancelar.
  onCancelOrder?: (orderId: string) => Promise<{ ok: boolean; error?: string }>;
};
const statusText: Record<Status, string> = {
  received: "Aguardando",
  preparing: "Em preparo",
  ready: "Pronto / Entregue",
  paid: "Pago",
  cancelled: "Cancelado",
  confirmed: "Confirmado",
  dispatched: "Saiu para entrega",
  delivered: "Entregue",
};
const statusClass: Record<Status, string> = {
  received: "bg-[#fff3d9] text-[#a87419]",
  preparing: "bg-[#e8f0fc] text-[#5177b0]",
  ready: "bg-[#e5f5e8] text-[#388050]",
  paid: "bg-[#e5f5e8] text-[#388050]",
  cancelled: "bg-[#fdeaea] text-[#c0392b]",
  confirmed: "bg-[#fff3d9] text-[#a87419]",
  dispatched: "bg-[#f3e8fc] text-[#8e44ad]",
  delivered: "bg-[#e5f5e8] text-[#388050]",
};

// S9 (D25): o relógio da sessão abre com 15 min no banco
// (supabase/12_sessao_ociosa.sql, `interval '15 minutes'`) e o aviso começa
// nos últimos 5. As duas constantes andam juntas.
const IDLE_WARNING_MS = 5 * 60 * 1000;
// Janela da faixa de aviso do kick: some sozinha depois disso.
const NOTICE_MS = 6000;
// Reenvio do fecho no 0:00 enquanto a sessão seguir ativa - o aparelho é o
// fallback do pg_cron (D30).
const IDLE_RETRY_MS = 15_000;

function Badge({ status }: { status: Status }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-bold ${statusClass[status]}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {statusText[status]}
    </span>
  );
}

function ProductCard({ product, onClick }: { product: Product; onClick: () => void }) {
  // D9 do spec S4: estoque zerado o produto CONTINUA visível - só perde o
  // botão. D11: "Últimas N" é o gatilho de escassez, só entre 1 e 5.
  const stock = product.stockQty;
  const soldOut = stock === 0;
  const lastUnits = stock !== null && stock > 0 && stock <= 5;
  return (
    <article
      className={`group overflow-hidden rounded-2xl border border-[var(--card-border)] bg-[var(--card-bg)] ${
        soldOut
          ? ""
          : "transition-all hover:-translate-y-0.5 hover:border-[var(--accent)] hover:shadow-[var(--card-shadow)]"
      }`}
    >
      <button
        className="block w-full text-left disabled:cursor-not-allowed"
        onClick={onClick}
        disabled={soldOut}
        aria-label={`Ver opções de ${product.name}`}
      >
        <div className="relative h-[190px] overflow-hidden bg-[var(--soft-bg)] sm:h-[200px]">
          {product.image && (
            <img
              src={product.image}
              alt={product.name}
              className={`h-full w-full object-cover transition-transform duration-500 group-hover:scale-105 ${
                soldOut ? "opacity-70 saturate-50" : ""
              }`}
            />
          )}
          <div className="absolute right-4 top-4 flex flex-col items-end gap-2">
            {product.popular && (
              <span className="flex items-center gap-1 rounded-full bg-[var(--surface)] px-2.5 py-1.5 text-[10px] font-bold text-[var(--text)] shadow-sm">
                <Sparkles size={11} className="text-[var(--accent)]" /> Mais pedido
              </span>
            )}
            {soldOut && (
              <span className="rounded-full bg-[#fdecea] px-2.5 py-1.5 text-[10px] font-bold text-[#c4674c] shadow-sm">
                Esgotado
              </span>
            )}
            {lastUnits && (
              <span className="rounded-full bg-[#fff8e8] px-2.5 py-1.5 text-[10px] font-bold text-[#8a6a20] shadow-sm">
                Últimas {stock}
              </span>
            )}
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-[16px] font-bold tracking-[-0.025em] text-[var(--text)]">
              {product.name}
            </h3>
            <Price
              price={product.price}
              compareAtPrice={product.compareAtPrice}
              className="text-[15px] font-bold text-[var(--price)]"
            />
          </div>
          <p className="mt-2 line-clamp-2 min-h-[40px] text-[12px] leading-[1.65] text-[var(--muted)]">
            {product.description}
          </p>
          <div className="mt-4 flex items-center justify-between border-t border-[var(--card-border)] pt-4">
            <span className="text-[11px] font-medium text-[var(--muted)]">{product.category}</span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[11px] font-bold transition-colors ${
                soldOut
                  ? "bg-[var(--soft-bg)] text-[var(--muted)] opacity-60"
                  : "bg-[var(--soft-bg)] text-[var(--soft-fg)] group-hover:bg-[var(--accent)] group-hover:text-[var(--btn-fg)]"
              }`}
            >
              <Plus size={14} /> Adicionar
            </span>
          </div>
        </div>
      </button>
    </article>
  );
}

// S9 (D28): modal bloqueante de ociosidade. `role="alertdialog"` e sem sair
// por clique no fundo - ou é "Continuar na mesa" (+15 min a partir do
// clique, D26), ou "Encerrar agora", ou o relógio zera e a sessão fecha
// sozinha (D30: o aparelho é o fallback do cron).
function IdleWarning({
  table,
  accent,
  expiresAt,
  keep,
  end,
}: {
  table: number;
  accent: string;
  expiresAt: string;
  keep: () => Promise<{ ok: boolean; error?: string }>;
  end: (beforeExpiry: boolean) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [, setTick] = useState(0);
  const [busy, setBusy] = useState<"" | "keep" | "end">("");
  const [error, setError] = useState("");
  const expiresMs = new Date(expiresAt).getTime();
  const warnMs = expiresMs - IDLE_WARNING_MS;
  // O modal pode sumir no meio de uma chamada (outro aparelho clicou em
  // Continuar, um pedido novo derrubou a condição): a resposta não pode mais
  // mexer no estado de um componente desmontado.
  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    // S9 (depuração): prova de vida do componente (monta junto com a sessão,
    // mesmo fora da janela de aviso - o que aparece mesmo é o log "VISIVEL").
    console.info("[S9 idle] componente do aviso montado", { table, expiresAt });
    return () => {
      aliveRef.current = false;
      console.info("[S9 idle] componente do aviso desmontado", { table });
    };
  }, [table, expiresAt]);

  // Timer único até o início da janela + contador de 1 s dentro dela. Em
  // `visibilitychange`/`focus` reagenda recalculando a partir de `expiresAt`:
  // browsers throttlam timer em aba de fundo e o novo agendamento não tem
  // drift. Atualiza no mesmo efeito quando o `expiresAt` muda (keep de outro
  // aparelho chega pelo canal e fecha a janela recém-aberta).
  useEffect(() => {
    let timeout = 0;
    let interval = 0;
    const clear = () => {
      window.clearTimeout(timeout);
      window.clearInterval(interval);
    };
    const arm = () => {
      clear();
      setTick((value) => value + 1);
      const delay = warnMs - Date.now();
      if (delay <= 0) {
        interval = window.setInterval(() => setTick((value) => value + 1), 1000);
        return;
      }
      timeout = window.setTimeout(() => {
        setTick((value) => value + 1);
        interval = window.setInterval(() => setTick((value) => value + 1), 1000);
      }, delay);
    };
    arm();
    const wake = () => arm();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    return () => {
      clear();
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
    };
  }, [expiresAt, warnMs]);

  const remaining = expiresMs - Date.now();
  const past = remaining <= 0;

  // 0:00: dispara o fecho no servidor e repete a cada 15 s enquanto a sessão
  // seguir ativa. Sucesso expulsa na hora (a prop `idle` some e o retry morre
  // junto); falha mantém o modal na tela com o contador zerado (spec: sem cron
  // o modal é a única imposição). Fica antes do `return null` de propósito:
  // a contagem de hooks não pode mudar quando a janela abre.
  useEffect(() => {
    if (!past) return;
    let alive = true;
    let timer = 0;
    const fire = async () => {
      console.info("[S9 idle] 0:00 - chamando end_table_session", { table });
      const result = await end(false);
      if (!alive) return;
      console.info("[S9 idle] 0:00 - resposta", {
        ok: result.ok,
        error: result.error ?? null,
      });
      if (!result.ok && result.error) setError(result.error);
      timer = window.setTimeout(fire, IDLE_RETRY_MS);
    };
    void fire();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [past]);

  // Fora da janela de aviso → nada na tela ("Continuar" empurra o relógio
  // para longe e o modal some até a próxima janela).
  const naJanela = remaining <= IDLE_WARNING_MS;
  useEffect(() => {
    if (!naJanela) return;
    const rest = Math.max(0, Math.ceil(remaining / 1000));
    console.info("[S9 idle] MODAL VISIVEL na tela", {
      table,
      contagem: `${Math.floor(rest / 60)}:${String(rest % 60).padStart(2, "0")}`,
      jaVencido: rest === 0,
    });
  }, [naJanela, table]);
  if (!naJanela) return null;
  const seconds = Math.max(0, Math.ceil(remaining / 1000));
  const countdown = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  const run = (action: "keep" | "end") => async () => {
    if (busy) return;
    setBusy(action);
    setError("");
    const result = action === "keep" ? await keep() : await end(true);
    if (!aliveRef.current) return;
    setBusy("");
    if (!result.ok && result.error) setError(result.error);
    // Sucesso nos dois: `keep` faz o pai trocar `expiresAt` (sai da janela e
    // o modal some); `end` faz o pai expulsar (a prop `idle` some).
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#10251b]/60 p-5">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label="Sua comanda será encerrada"
        className="w-full max-w-[420px] rounded-3xl border border-[var(--card-border)] bg-[var(--card-bg)] p-6 text-center shadow-2xl"
      >
        <div
          className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--soft-bg)]"
          style={{ color: accent }}
        >
          <Clock3 size={24} />
        </div>
        <h2 className="text-[21px] font-extrabold tracking-[-0.03em] text-[var(--text)]">
          Você ainda vai pedir?
        </h2>
        <p className="mt-2 text-[13px] leading-5 text-[var(--muted)]">
          Sua comanda da Mesa {String(table).padStart(2, "0")}{" "}
          {past ? (
            "está sendo encerrada agora."
          ) : (
            <>
              será encerrada em <strong className="text-[var(--text)]">{countdown}</strong>.
            </>
          )}
        </p>
        {error && (
          <p role="alert" className="mt-3 text-[12px] font-semibold leading-5 text-[#c4674c]">
            {error}
          </p>
        )}
        <button
          type="button"
          onClick={run("keep")}
          disabled={busy !== ""}
          className="btn-primary mt-5 w-full justify-center disabled:cursor-not-allowed disabled:opacity-60"
          style={{ background: accent }}
        >
          {busy === "keep" ? "Continuando..." : "Continuar na mesa"}
        </button>
        <button
          type="button"
          onClick={run("end")}
          disabled={busy !== ""}
          className="mt-3 w-full rounded-[var(--btn-radius)] border border-[var(--card-border)] bg-[var(--card-bg)] px-4 py-3 text-[13px] font-bold text-[var(--muted)] transition-colors hover:text-[var(--text)] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy === "end" ? "Encerrando..." : "Encerrar agora"}
        </button>
      </div>
    </div>
  );
}

// Fase 4 (S10): recorte da conta que o PWA precisa (fetchOpenBill não traz
// status/scope; closeBill devolve BillSummary completo - ambos cabem aqui).
type PayBill = {
  billId: string;
  subtotal: number;
  serviceFee: number;
  discount: number;
  tip: number;
  total: number;
  paidAmount: number;
};

// P1: janela de cancelamento do cliente (60s após o pedido - o servidor
// revalida; migração 39). A UI só mostra o botão enquanto a janela está aberta.
const CANCEL_WINDOW_MS = 60_000;

export default function Customer({
  table,
  startAtIdentification = false,
  products,
  orders,
  name,
  setName,
  onOrder,
  planBlocked = false,
  extras,
  restaurantName,
  accent,
  style,
  publicUrl,
  suggestions,
  // S6
  billClosed,
  onNpsDone,
  onRate,
  onCloseBill,
  embedded = false,
  // S8
  gate,
  comandaPin,
  onOpenTable,
  onVerifyPin,
  gps,
  // S9
  sessionNotice,
  idle,
  // Fase 4 (S10)
  tableUid = null,
  restaurantId = null,
  qrKey = null,
  onWaiterCall,
  onCancelOrder,
}: Props) {
  const venueName = restaurantName ?? "Casa do Pátio";
  // Cor do restaurante; sem identidade salva, o verde da marca.
  const accentColor = accent || "#1e4433";
  const themeStyle = style ?? DEFAULT_THEME;
  const vars = themeVars(themeStyle, accentColor);
  const fontHref = fontLinkHref(themeStyle);
  // Tinta do hero: contraste com a cor do restaurante (accent claro pede texto
  // escuro - o branco fixo sumiria). A entrada usa a foto do dono ou a primeira
  // do cardápio; sem nenhuma, o herói fica só com o texto.
  const heroInk = contrastInk(accentColor);
  const entranceImage = themeStyle.entranceImage || products[0]?.image || null;
  const [view, setView] = useState<"menu" | "orders" | "identify" | "pay">(
    startAtIdentification ? "identify" : "menu",
  );
  const [draftName, setDraftName] = useState(name);
  // Sem nome não há cardápio: as abas somem e a identificação vira etapa
  // obrigatória, sem como pular.
  const identified = Boolean(name.trim());
  // S8: o gate vem antes da identificação: enquanto a comanda não está aberta
  // não há o que identificar (D4/D21), e a aba anônima de teste precisa cair
  // direto no gate (D4/D20). Quem pula o gate - equipe logada com a comanda
  // em uso - recebe `gate = undefined` do QrCustomer, então só `enabled`
  // decide aqui: uma mesa livre mostra o "Abrir comanda" para todo mundo.
  const gated = gate?.enabled ? gate.view : null;
  const activeView = billClosed ? "thanks" : (gated ?? (identified ? view : "identify"));

  // P1: tique de 1s enquanto a comanda está aberta - mantém a contagem
  // regressiva do cancelamento honesta sem depender do polling de 10s.
  const [cancelNow, setCancelNow] = useState(() => Date.now());
  useEffect(() => {
    if (activeView !== "orders") return;
    const id = window.setInterval(() => setCancelNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeView]);

  // P1: "Cancelar pedido" na comanda - só os próprios pedidos, Aguardando/
  // Preparando, dentro dos 60s (o servidor revalida tudo). Sucesso: o App
  // recarrega a comanda e o pedido desaparece (RPC devolve só abertos).
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelCandidate, setCancelCandidate] = useState<Order | null>(null);
  const cancelOwnOrder = (order: Order) => {
    if (!onCancelOrder || cancelBusy) return;
    setCancelCandidate(order);
  };
  const confirmCancelOwnOrder = async () => {
    if (!onCancelOrder || !cancelCandidate || cancelBusy) return;
    setCancelBusy(true);
    const result = await onCancelOrder(cancelCandidate.id);
    setCancelBusy(false);
    setCancelCandidate(null);
    setNotice(result.ok ? "Pedido cancelado." : (result.error ?? "Não foi possível cancelar."));
  };

  // S9 (depuração): o App já mandou o relógio mas a view pode segurar o modal
  // (ele só entra em "menu"/"orders"). Log do lado de cá cobre esse pedaço.
  const hasIdle = Boolean(idle);
  const idleViewOk = activeView === "menu" || activeView === "orders";
  useEffect(() => {
    if (!hasIdle || !idle) return;
    console.info("[S9 idle] modal liberado pelo App", {
      activeView,
      modalNaTela: idleViewOk,
      expiresAt: idle.expiresAt,
      faltamSeg: Math.round((new Date(idle.expiresAt).getTime() - Date.now()) / 1000),
    });
  }, [hasIdle, activeView, idleViewOk, idle?.expiresAt]);

  // S8: rascunho do PIN. Zera ao trocar de view para não reaproveitar dígitos
  // e zera quando o servidor recusa a tentativa (D2).
  const [pinDraft, setPinDraft] = useState("");
  useEffect(() => {
    setPinDraft("");
  }, [activeView]);
  useEffect(() => {
    if (gate?.error) setPinDraft("");
  }, [gate?.error]);
  const pushDigit = (digit: string) => {
    if (gate?.busy) return;
    const next = `${pinDraft}${digit}`.slice(0, 4);
    setPinDraft(next);
    // 4 dígitos já dispara a conferência - a casa não tem botão de enviar.
    if (next.length === 4) onVerifyPin?.(next);
  };
  const [category, setCategory] = useState("Todos");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Product | null>(null);
  const social = useSocialMenuData(restaurantId);
  const [cartOpen, setCartOpen] = useState(false);
  const [cart, setCart] = useState<OrderItem[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [doneness, setDoneness] = useState("Ao ponto");
  const [selectedExtras, setSelectedExtras] = useState<string[]>([]);
  const [note, setNote] = useState("");
  // Fase 1 (item 1): só os adicionais VINCULADOS ao produto aberto aparecem
  // (product_extra_links, migração 27); sem nenhum, a seção some inteira.
  const productExtras = selected
    ? (extras ?? []).filter((extra) => extra.productIds.includes(selected.id))
    : [];
  const [notice, setNotice] = useState("");
  // Fase 1 (item 3): chamadas de garçom/conta do cardápio. O hook lê pela
  // RPC em poll de 10 s; `available` esconde os botões quando o banco não
  // responde a da migração 29 (e demo/preview, sem tableUid, ficam ocultos
  // por construção).
  const waiter = useTableWaiterCalls(tableUid, qrKey);
  const waiterCall = waiter.calls.find((call) => call.type === "waiter") ?? null;
  const billCall = waiter.calls.find((call) => call.type === "bill") ?? null;
  const [waiterBusy, setWaiterBusy] = useState(false);

  const waiterErrorText = (error: string | undefined) => {
    if (error === "no_session" || error === "pin_invalid") {
      return "Abra a comanda da mesa para chamar.";
    }
    if (error === "table_inactive") return "Esta mesa não está disponível no momento.";
    return "Não foi possível enviar o chamado. Tente de novo.";
  };

  const callWaiter = async (type: WaiterCallType) => {
    if (!onWaiterCall || waiterBusy) return;
    setWaiterBusy(true);
    try {
      const result = await onWaiterCall(type);
      if (result.kind === "ok") {
        // Leitura é em poll de 10 s; recarrega na hora para a pill aparecer.
        waiter.reload();
        return;
      }
      if (result.kind === "cooldown") {
        setNotice(`Aguarde ${result.retryAfter} segundos para chamar de novo.`);
      } else {
        setNotice(waiterErrorText(result.kind === "error" ? result.error : undefined));
      }
      window.setTimeout(() => setNotice(""), 4000);
    } finally {
      setWaiterBusy(false);
    }
  };
  const [copied, setCopied] = useState(false);
  // S9: faixa de aviso do kick. O texto vem do QrCustomer (motivo do fecho,
  // D32) e a faixa some sozinha em 6 s ou no clique.
  const [visibleNotice, setVisibleNotice] = useState("");
  useEffect(() => {
    setVisibleNotice(sessionNotice ?? "");
    if (!sessionNotice) return;
    const timer = window.setTimeout(() => setVisibleNotice(""), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [sessionNotice]);
  // S6: estado da avaliação NPS.
  const [score, setScore] = useState(0);
  const [comment, setComment] = useState("");
  const [ratingSent, setRatingSent] = useState(false);
  // S5: pop-up de venda cruzada. Guardamos o produto de origem junto do
  // recorte de ids já filtrado na hora de abrir (D9) - assim a linha continua
  // na tela virando "✓ No carrinho" em vez de sumir do meio do popup.
  const [suggestion, setSuggestion] = useState<{ source: Product; ids: string[] } | null>(null);
  // Origens dispensadas nesta sessão (D8): a mesma origem não reabre até a
  // página recarregar; a de outro produto continua podendo abrir.
  const dismissedSources = useRef<Set<string>>(new Set());

  const copyPublicUrl = async () => {
    if (!publicUrl) return;
    const ok = await copyText(publicUrl);
    if (!ok) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2500);
  };
  // Sem identificação não fica modal nem carrinho abertos por cima.
  useEffect(() => {
    if (identified) return;
    setSelected(null);
    setCartOpen(false);
    setSuggestion(null);
  }, [identified]);
  // S6: ao entrar na tela de obrigado, zera a avaliação anterior (reload
  // preserva `billClosed` no localStorage, D12).
  useEffect(() => {
    if (!billClosed) return;
    setScore(0);
    setComment("");
    setRatingSent(false);
  }, [billClosed]);
  // S6 (D11): quando o nome muda (limpa guest no onNpsDone), zera o rascunho
  // do formulário de identificação - evita voltar pré-preenchido.
  useEffect(() => {
    setDraftName(name);
  }, [name]);
  const tableOrders = orders.filter((order) => order.table === table);
  // S4 (D12): primeira filtragem é disponibilidade + janela de venda. É ela que
  // alimenta os chips de categoria - antes da seleção e da busca, senão o
  // próprio chip selecionado sumiria quando a janela fechar.
  const listed = products.filter((product) => product.available && isOpenNow(product.windows));
  const chipCategories = [...new Set(listed.map((product) => product.category))];
  const filtered = listed.filter(
    (product) =>
      (category === "Todos" || product.category === category) &&
      `${product.name} ${product.description}`.toLowerCase().includes(search.toLowerCase()),
  );
  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartTotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const people = useMemo(() => [...new Set(tableOrders.map((order) => order.name))], [tableOrders]);
  const total = tableOrders.reduce((sum, order) => sum + orderTotal(order), 0);

  const openProduct = (product: Product) => {
    setSelected(product);
    setQuantity(1);
    setDoneness("Ao ponto");
    setSelectedExtras([]);
    setNote("");
  };
  // Filtro único do cross-sell (D9), aplicado na hora de abrir: existe na
  // lista → disponível → na janela de venda (S4) → com estoque diferente de
  // zero → fora do carrinho. A ordem é a de `position` e o corte é em 3.
  const suggestionIdsFor = (source: Product, cartItems: OrderItem[]) =>
    (suggestions?.[source.id] ?? [])
      .map((id) => products.find((product) => product.id === id))
      .filter(
        (product): product is Product =>
          product !== undefined &&
          product.available &&
          isOpenNow(product.windows) &&
          product.stockQty !== 0 &&
          !cartItems.some((item) => item.productId === product.id),
      )
      .slice(0, 3)
      .map((product) => product.id);

  const addItem = () => {
    if (!selected) return;
    const price =
      selected.price +
      productExtras
        .filter((extra) => selectedExtras.includes(extra.label))
        .reduce((sum, extra) => sum + extra.price, 0);
    const item: OrderItem = {
      id: crypto.randomUUID(),
      productId: selected.id,
      name: selected.name,
      price,
      quantity,
      extras: selectedExtras,
      note: note.trim(),
      doneness: selected.category === "Lanches" ? doneness : undefined,
    };
    const nextCart = [...cart, item];
    setCart(nextCart);
    setSelected(null);
    // D4: o popup abre no fim do addItem. D7: havendo sugestão válida ele
    // substitui o toast - o título dele já confirma o que foi adicionado.
    const ids = suggestionIdsFor(selected, nextCart);
    if (ids.length && !dismissedSources.current.has(selected.id)) {
      setNotice("");
      setSuggestion({ source: selected, ids });
      return;
    }
    setNotice(`${selected.name} adicionado ao carrinho`);
    window.setTimeout(() => setNotice(""), 3000);
  };
  // D5: tocar na sugestão adiciona direto - mesmo `OrderItem` de sempre, sem
  // modal e sem toast enquanto o popup está aberto.
  const addSuggestion = (product: Product) => {
    setCart([
      ...cart,
      {
        id: crypto.randomUUID(),
        productId: product.id,
        name: product.name,
        price: product.price,
        quantity: 1,
        extras: [],
        note: "",
        doneness: product.category === "Lanches" ? "Ao ponto" : undefined,
      },
    ]);
  };
  // D8: fechar pelo botão ou pelo backdrop registra a origem dispensada.
  const closeSuggestion = () => {
    if (suggestion) dismissedSources.current.add(suggestion.source.id);
    setSuggestion(null);
  };
  // S8 (D8): fora do raio definido no painel o pedido não sai. `unverified`
  // (permissão negada, timeout ou raio sem coordenada) segue permitido - só
  // marca o pedido para conferência na cozinha.
  const gpsBlocked = Boolean(gps?.required && gps.state === "outside");
  const submitOrder = () => {
    if (!cart.length) return;
    if (gpsBlocked) return;
    if (planBlocked) return; // modo consulta: o envio trava no botão; cinto e suspensório
    if (!name.trim()) {
      setCartOpen(false);
      setView("identify");
      return;
    }
    onOrder({
      id: String(Date.now()).slice(-6),
      table,
      name: name.trim(),
      items: cart,
      status: "received",
      createdAt: Date.now(),
    });
    setCart([]);
    setCartOpen(false);
    setView("orders");
    setNotice("Pedido enviado para a cozinha!");
    window.setTimeout(() => setNotice(""), 4000);
  };

  // ---- Fase 4 (S10): pagamento Pix no PWA do cliente --------------------
  // Conta aberta (extrato da view orders + alvo do Pix), QR em tela e a
  // confirmação vinda do canal table-payments. Sem tableUid/restaurantId
  // (demo/preview) nenhuma chamada de rede acontece.
  const [payCfg, setPayCfg] = useState<PaymentConfig | null>(null);
  const [payBill, setPayBill] = useState<PayBill | null>(null);
  const [payQr, setPayQr] = useState<string | null>(null);
  const [payDynamic, setPayDynamic] = useState(false);
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState("");
  const [payConfirmed, setPayConfirmed] = useState(false);
  const [payDeadline, setPayDeadline] = useState(0);
  const [payNow, setPayNow] = useState(() => Date.now());
  const [payCopied, setPayCopied] = useState(false);

  // Config da loja (chave Pix estático / integração ativa). Leitura única por
  // visita; sem linha ou banco antigo → defaults (Pix só liga com chave).
  useEffect(() => {
    if (!restaurantId) return;
    let cancelled = false;
    void fetchPaymentConfig(restaurantId).then((config) => {
      if (!cancelled) setPayCfg(config ?? DEFAULT_PAYMENT_CONFIG);
    });
    return () => {
      cancelled = true;
    };
  }, [restaurantId]);

  // Extrato da conta aberta - "a view orders ganha o resumo ... se houver"
  // (spec Fase 4). A mesma leitura alimenta a view pay.
  useEffect(() => {
    if (!tableUid || (view !== "orders" && view !== "pay")) return;
    let cancelled = false;
    void fetchOpenBill(tableUid, qrKey).then((bill) => {
      if (!cancelled) setPayBill(bill);
    });
    return () => {
      cancelled = true;
    };
  }, [tableUid, qrKey, view]);

  // Relógio do Pix dinâmico (10 min): só tica com QR dinâmico em tela.
  useEffect(() => {
    if (view !== "pay" || !payDynamic || !payDeadline) return;
    const id = window.setInterval(() => setPayNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [view, payDynamic, payDeadline]);

  // Confirmação do gateway: o webhook aprova a transação da mesa e o canal
  // `table-payments:{tableUid}` entrega o evento. Conta quitada saiu do
  // filtro "aberta" - aí conferimos se sobrou pedido para distinguir de
  // "caixa liberou a mesa sem faturar" (banco antigo nem publica a tabela,
  // então este ramo não existe lá).
  const handlePayEvent = useCallback(() => {
    if (!tableUid) return;
    void fetchOpenBill(tableUid, qrKey).then(async (bill) => {
      if (bill) {
        setPayBill(bill);
        return;
      }
      const open = await fetchTableOrders(tableUid, qrKey);
      if (!open.length) {
        setPayConfirmed(true);
      } else {
        setPayQr(null);
        setPayError("A conta foi encerrada pelo caixa. Fale com a equipe.");
      }
    });
  }, [tableUid, qrKey]);
  useTablePayments(tableUid, handlePayEvent);

  const payRemaining = payBill ? Math.max(payBill.total - payBill.paidAmount, 0) : 0;
  const pixConfigured = Boolean(
    payCfg &&
    (isValidPixKey(payCfg.staticPixKey ?? "") || payCfg.activeIntegration === "mercadopago"),
  );
  const payEnabled = Boolean(tableUid && restaurantId && pixConfigured);
  const payExpired = payDynamic && payDeadline > 0 && payNow >= payDeadline;
  const payCountdown = Math.max(0, Math.ceil((payDeadline - payNow) / 1000));
  const payCountdownText = `${String(Math.floor(payCountdown / 60)).padStart(2, "0")}:${String(
    payCountdown % 60,
  ).padStart(2, "0")}`;

  // Gerar o QR: abre a conta pendente se ainda não houver (D7 força
  // status pending para quem não é equipe) e emite o código - dinâmico
  // (Mercado Pago, espera webhook) ou estático (payload local, baixa manual).
  const generatePix = async () => {
    if (!tableUid || !restaurantId || payBusy || !payCfg) return;
    setPayBusy(true);
    setPayError("");
    try {
      let bill = payBill;
      if (!bill) {
        const opened = await closeBill({
          restaurantId,
          tableUid,
          scope: "mesa",
          method: "pix",
          status: "pending",
        });
        if (opened.error || !opened.bill) {
          setPayError(opened.error ?? "Não foi possível abrir a conta agora.");
          return;
        }
        bill = opened.bill;
        setPayBill(bill);
      }
      const amount = Math.max(Math.round((bill.total - bill.paidAmount) * 100) / 100, 0);
      if (amount <= 0) {
        setPayConfirmed(true);
        return;
      }
      if (payCfg.activeIntegration === "mercadopago") {
        const charge = await pixCharge({ restaurantId, billId: bill.billId, amount });
        if (charge.error || !charge.qrPayload) {
          setPayError(charge.error ?? "Não foi possível gerar o Pix agora.");
          return;
        }
        setPayQr(charge.qrPayload);
        setPayDynamic(true);
        setPayDeadline(Date.now() + 10 * 60 * 1000);
        setPayNow(Date.now());
      } else {
        // Pix estático (MVP gratuito): payload EMV montado no aparelho (Fase
        // 3A), sem gateway e sem webhook - a baixa é do caixa, pelo comprovante.
        setPayQr(
          buildPixPayload({
            key: payCfg.staticPixKey ?? "",
            merchantName: payCfg.staticPixHolder ?? "",
            merchantCity: payCfg.staticPixCity ?? "",
            amount,
            txid: `MESA${table}`,
          }),
        );
        setPayDynamic(false);
        setPayDeadline(0);
      }
    } catch {
      setPayError("Não foi possível gerar o Pix agora. Tente de novo.");
    } finally {
      setPayBusy(false);
    }
  };

  const copyPixCode = async () => {
    if (!payQr) return;
    const ok = await copyText(payQr);
    if (!ok) return;
    setPayCopied(true);
    window.setTimeout(() => setPayCopied(false), 2500);
  };

  return (
    <div
      className="menu"
      style={
        embedded
          ? { ...vars, backgroundColor: "transparent", backgroundImage: "none" }
          : vars
      }
    >
      {fontHref && <link rel="stylesheet" href={fontHref} />}
      <div className="mb-7 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.15em] text-[var(--muted)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" /> Experiência do cliente
          </div>
          <h1 className="page-title">
            Cardápio digital{" "}
            <span className="font-normal opacity-55">/ Mesa {String(table).padStart(2, "0")}</span>
          </h1>
          <p className="mt-2 text-[13px] text-[var(--muted)]">
            Uma experiência deliciosa, do primeiro clique ao último pedido.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* S8: banner do PIN (spec - "PIN da Mesa: 4821 · Compartilhe com
          seus amigos"). Fica no cabeçalho, visível em qualquer tela e em
          qualquer view, enquanto este aparelho tiver o código: quem abriu a
          comanda ou a equipe logada (que lê o PIN no banco). */}
          {comandaPin && (
            <span
              className="flex items-center gap-2 rounded-xl px-4 py-3 text-[13px] font-extrabold tracking-[0.14em] text-[var(--btn-fg)]"
              style={{ background: accentColor }}
            >
              <Lock size={16} />
              PIN {comandaPin}
              <span className="text-[11px] font-semibold tracking-normal opacity-75">
                · Compartilhe com seus amigos
              </span>
            </span>
          )}
          <span className="flex items-center gap-2 rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)] px-4 py-3 text-[12px] font-semibold text-[var(--text)]">
            <MapPin size={16} /> Você está na Mesa {String(table).padStart(2, "0")}
          </span>
          {/* S8 (D8): chip de localização - só quando o raio está ligado no
          painel. `unverified` (sem permissão/timeout) continua podendo pedir,
          mas deixa a marcação para a conferência da cozinha. */}
          {gps?.required && (
            <span
              className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-[12px] font-semibold ${
                gps.state === "inside"
                  ? "border-[#d9ead9] bg-[#f1f8ef] text-[#388050]"
                  : gps.state === "outside"
                    ? "border-[#f3d4cd] bg-[#fdefec] text-[#c4674c]"
                    : "border-[#f0e2bf] bg-[#fff8e8] text-[#8a6a20]"
              }`}
            >
              <MapPin size={16} />
              {gps.state === "inside"
                ? "Localização confirmada"
                : gps.state === "outside"
                  ? "Fora do raio do restaurante"
                  : "Localização não confirmada"}
            </span>
          )}
          {identified && activeView === "menu" && (
            <button
              onClick={() => setView("orders")}
              className="flex items-center gap-2 rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)] px-4 py-3 text-[12px] font-semibold text-[var(--text)] transition-colors hover:bg-[var(--soft-bg)]"
            >
              <ShoppingBag size={16} /> Ver comanda
            </button>
          )}
          {/* Fase 1 (item 3): chamar garçom / pedir a conta. Pill quando já
          existe chamada (aberta = em andamento; atendida na janela de 30 min
          da RPC, que devolve "Atendido ✓") e botão quando não existe - o
          `available` do hook esconde tudo sem a migração 29. */}
          {identified && activeView === "menu" && onWaiterCall && waiter.available && (
            <>
              {waiterCall ? (
                <span className="flex items-center gap-2 rounded-xl border border-[#d9ead9] bg-[#f1f8ef] px-4 py-3 text-[12px] font-semibold text-[#388050]">
                  {waiterCall.status === "open" ? <BellRing size={16} /> : <Check size={16} />}
                  {waiterCall.status === "open" ? "Chamando garçom" : "Garçom atendido"}
                </span>
              ) : (
                <button
                  onClick={() => void callWaiter("waiter")}
                  disabled={waiterBusy}
                  className="flex items-center gap-2 rounded-xl px-4 py-3 text-[12px] font-bold text-[var(--btn-fg)] transition-opacity hover:opacity-90 disabled:opacity-60"
                  style={{ background: accentColor }}
                >
                  <BellRing size={16} /> Chamar garçom
                </button>
              )}
              {billCall ? (
                <span className="flex items-center gap-2 rounded-xl border border-[#d9ead9] bg-[#f1f8ef] px-4 py-3 text-[12px] font-semibold text-[#388050]">
                  {billCall.status === "open" ? <Receipt size={16} /> : <Check size={16} />}
                  {billCall.status === "open" ? "Conta pedida" : "Conta atendida"}
                </span>
              ) : (
                <button
                  onClick={() => void callWaiter("bill")}
                  disabled={waiterBusy}
                  className="flex items-center gap-2 rounded-xl px-4 py-3 text-[12px] font-bold text-[var(--btn-fg)] transition-opacity hover:opacity-90 disabled:opacity-60"
                  style={{ background: accentColor }}
                >
                  <Receipt size={16} /> Pedir a conta
                </button>
              )}
            </>
          )}
          {publicUrl && (
            <>
              <button
                onClick={copyPublicUrl}
                className="flex items-center gap-2 rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)] px-4 py-3 text-[12px] font-semibold text-[var(--text)] transition-colors hover:bg-[var(--soft-bg)]"
              >
                {copied ? <Check size={16} /> : <Copy size={16} />}
                {copied ? "Link copiado!" : "Copiar link"}
              </button>
              <a
                href={publicUrl}
                target="_blank"
                rel="noreferrer"
                style={{ background: accent }}
                className="flex items-center gap-2 rounded-xl px-4 py-3 text-[12px] font-semibold text-[var(--btn-fg)] transition-transform hover:-translate-y-0.5"
              >
                <ExternalLink size={16} /> Abrir link
              </a>
            </>
          )}
        </div>
      </div>

      {/* S9: faixa de aviso do kick (D32) - aparece só quando o QrCustomer
      limpou algo nesta visita (PIN ou nome), no motivo do fecho. `role="status"`
      anuncia a mudança sem roubar o foco; clique dispensa antes dos 6 s. */}
      {visibleNotice && (
        <div
          role="status"
          className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-[#f0e2bf] bg-[#fff8e8] px-4 py-3 text-[13px] font-semibold text-[#8a6a20]"
        >
          <span>{visibleNotice}</span>
          <button
            type="button"
            aria-label="Dispensar aviso"
            onClick={() => setVisibleNotice("")}
            className="shrink-0 rounded-full p-1 text-[#8a6a20] hover:bg-[#f7ecd0]"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* S6: tela de obrigado + NPS 1-5 (D3, D10). Prioridade sobre as demais views (D7). */}
      {activeView === "thanks" ? (
        <div className="grid min-h-[550px] overflow-hidden rounded-[24px] border border-[var(--card-border)] bg-[var(--card-bg)] lg:grid-cols-2">
          {/* Celular: a imagem de entrada vira faixa no topo do cartão (o painel
              da direita só existe em lg+). Sem cadastro, `entranceImage` já cai
              na primeira foto do cardápio - a promessa da config. */}
          {entranceImage && (
            <div className="relative h-44 overflow-hidden rounded-t-[24px] lg:hidden">
              <img
                src={entranceImage}
                alt=""
                className="absolute inset-0 h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/45 to-transparent" />
            </div>
          )}
          <div className="flex flex-col justify-center p-7 sm:p-12 lg:p-16">
            <div className="mb-7 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--accent)] text-[var(--btn-fg)]">
              <Check size={23} />
            </div>
            <span className="eyebrow" style={{ color: "var(--accent)" }}>
              COMANDA FECHADA
            </span>
            <h2 className="mt-3 max-w-md text-[38px] font-extrabold leading-[1.12] tracking-[-0.05em] text-[var(--text)] sm:text-[48px]">
              Obrigado, {name}!
            </h2>
            <p className="mt-5 max-w-sm text-[14px] leading-7 text-[var(--muted)]">
              Sua conta foi fechada. Como foi a sua experiência na mesa{" "}
              {String(table).padStart(2, "0")}?
            </p>
            {ratingSent ? (
              <div className="mt-7 flex items-center gap-3 rounded-xl border border-[var(--card-border)] bg-[var(--soft-bg)] px-4 py-4">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--btn-fg)]">
                  <Check size={18} />
                </span>
                <p className="text-[13px] font-bold text-[var(--text)]">Obrigado pelo feedback!</p>
              </div>
            ) : (
              <>
                <div className="mt-7 flex flex-wrap gap-2" role="group" aria-label="Nota de 1 a 5">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-label={`Nota ${n} de 5`}
                      aria-pressed={score === n}
                      onClick={() => setScore(n)}
                      className={`h-12 w-12 rounded-[var(--btn-radius)] border text-[15px] font-bold transition-colors ${
                        score === n
                          ? "border-transparent bg-[var(--accent)] text-[var(--btn-fg)]"
                          : "border-[var(--card-border)] bg-[var(--card-bg)] text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <p className="mt-3 text-[11px] font-semibold text-[var(--muted)]">
                  1 Péssimo · 2 Ruim · 3 Regular · 4 Bom · 5 Excelente
                </p>
                <label
                  htmlFor="nps-comment"
                  className="mt-7 block text-[12px] font-bold text-[var(--text)]"
                >
                  Quer contar mais? (opcional)
                </label>
                <textarea
                  id="nps-comment"
                  value={comment}
                  onChange={(event) => setComment(event.target.value)}
                  maxLength={300}
                  placeholder="Sua opinião nos ajuda a melhorar..."
                  className="input-field mt-3 min-h-[90px] w-full resize-none"
                />
                <div className="mt-7 flex flex-col gap-3 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => {
                      onRate?.({ score, comment: comment.trim(), guestName: name });
                      setRatingSent(true);
                      window.setTimeout(() => onNpsDone?.(), 1500);
                    }}
                    disabled={score === 0}
                    className="btn-primary flex-1 justify-center"
                    aria-disabled={score === 0}
                  >
                    Enviar avaliação
                  </button>
                  <button
                    type="button"
                    onClick={() => onNpsDone?.()}
                    className="rounded-[var(--btn-radius)] border border-[var(--card-border)] bg-[var(--card-bg)] px-4 py-3 text-[12px] font-bold text-[var(--muted)] hover:text-[var(--text)]"
                  >
                    Pular
                  </button>
                </div>
              </>
            )}
          </div>
          <div
            className="relative hidden min-h-[550px] lg:block"
            style={{ background: accentColor }}
          >
            {entranceImage && (
              <img
                src={entranceImage}
                alt=""
                className="absolute inset-0 h-full w-full object-cover opacity-75"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
            <div className="absolute bottom-10 left-10 text-white">
              <p className="text-[11px] font-bold tracking-[0.2em] text-white/80">
                FEITO COM CARINHO
              </p>
              <p className="mt-2 text-[28px] font-bold tracking-tight">
                Bons momentos começam aqui.
              </p>
            </div>
          </div>
        </div>
      ) : // S8 (D1): mesa sem comanda aberta - abrir é ação de mesa, não de
      // pessoa. A casa só existe quando o gate do QrCustomer está ligado.
      activeView === "open" ? (
        <div className="grid min-h-[550px] overflow-hidden rounded-[24px] border border-[var(--card-border)] bg-[var(--card-bg)] lg:grid-cols-2">
          {/* Celular: a imagem de entrada vira faixa no topo do cartão (o painel
              da direita só existe em lg+). Sem cadastro, `entranceImage` já cai
              na primeira foto do cardápio - a promessa da config. */}
          {entranceImage && (
            <div className="relative h-44 overflow-hidden rounded-t-[24px] lg:hidden">
              <img
                src={entranceImage}
                alt=""
                className="absolute inset-0 h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/45 to-transparent" />
            </div>
          )}
          <div className="flex flex-col justify-center p-7 sm:p-12 lg:p-16">
            <div
              style={{ background: accentColor }}
              className="mb-7 flex h-12 w-12 items-center justify-center rounded-2xl text-[var(--btn-fg)]"
            >
              <Lock size={23} />
            </div>
            <span className="eyebrow" style={{ color: accentColor }}>
              COMANDA DA MESA {String(table).padStart(2, "0")}
            </span>
            <h2 className="mt-3 max-w-md text-[38px] font-extrabold leading-[1.12] tracking-[-0.05em] text-[var(--text)] sm:text-[48px]">
              Abra a comanda da mesa.
            </h2>
            <p className="mt-5 max-w-sm text-[14px] leading-7 text-[var(--muted)]">
              Quem está sentado aqui abre a comanda e recebe um PIN de 4 dígitos. É esse código que
              libera os pedidos para todo mundo na Mesa {String(table).padStart(2, "0")}.
            </p>
            <button
              type="button"
              onClick={onOpenTable}
              disabled={gate?.busy}
              style={{ background: accentColor }}
              className="btn-primary mt-8 w-full max-w-sm justify-center disabled:opacity-70"
            >
              {gate?.busy ? "Abrindo a comanda..." : "Abrir comanda"} <ArrowRight size={17} />
            </button>
            {gate?.error && (
              <p className="mt-4 max-w-sm text-[12px] font-semibold text-[#c4674c]">{gate.error}</p>
            )}
            <p className="mt-5 max-w-sm text-[11px] leading-5 text-[var(--muted)]">
              Já tem gente na mesa? Peça o PIN de 4 dígitos para quem abriu.
            </p>
          </div>
          <div
            style={{ background: accentColor }}
            className="relative hidden min-h-[550px] lg:block"
          >
            {entranceImage && (
              <img
                src={entranceImage}
                alt=""
                className="absolute inset-0 h-full w-full object-cover opacity-75"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
            <div className="absolute bottom-10 left-10 text-white">
              <p className="text-[11px] font-bold tracking-[0.2em] text-white/80">
                FEITO COM CARINHO
              </p>
              <p className="mt-2 text-[28px] font-bold tracking-tight">
                Bons momentos começam aqui.
              </p>
            </div>
          </div>
        </div>
      ) : activeView === "pin" ? (
        <div className="grid min-h-[550px] overflow-hidden rounded-[24px] border border-[var(--card-border)] bg-[var(--card-bg)] lg:grid-cols-2">
          {/* Celular: a imagem de entrada vira faixa no topo do cartão (o painel
              da direita só existe em lg+). Sem cadastro, `entranceImage` já cai
              na primeira foto do cardápio - a promessa da config. */}
          {entranceImage && (
            <div className="relative h-44 overflow-hidden rounded-t-[24px] lg:hidden">
              <img
                src={entranceImage}
                alt=""
                className="absolute inset-0 h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/45 to-transparent" />
            </div>
          )}
          <div className="flex flex-col justify-center p-7 sm:p-12 lg:p-16">
            <div
              style={{ background: accentColor }}
              className="mb-7 flex h-12 w-12 items-center justify-center rounded-2xl text-[var(--btn-fg)]"
            >
              <Lock size={23} />
            </div>
            <span className="eyebrow" style={{ color: accentColor }}>
              COMANDA JÁ ABERTA
            </span>
            {gate?.pin && (
              <div className="mt-3 flex items-center gap-3 rounded-xl bg-[var(--accent)]/10 p-3 text-[var(--accent)] border border-[var(--accent)]/30">
                <Lock size={20} />
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.1em]">
                    Seu PIN para compartilhar
                  </p>
                  <p className="text-[28px] font-extrabold tracking-[0.3em] tabular-nums">
                    {gate.pin}
                  </p>
                </div>
              </div>
            )}
            <h2 className="mt-3 max-w-md text-[38px] font-extrabold leading-[1.12] tracking-[-0.05em] text-[var(--text)] sm:text-[48px]">
              Digite o PIN da mesa.
            </h2>
            <p className="mt-5 max-w-sm text-[14px] leading-7 text-[var(--muted)]">
              Esta mesa já está em uso. Quem abriu a comanda tem o PIN de 4 dígitos - é só digitar
              para entrar.
            </p>
            <div className="mt-8 flex gap-3" aria-label="PIN de 4 dígitos">
              {[0, 1, 2, 3].map((index) => (
                <span
                  key={index}
                  className={`flex h-14 w-12 items-center justify-center rounded-xl border text-[22px] font-extrabold ${
                    pinDraft.length === index && !gate?.busy
                      ? "border-[var(--accent)] text-[var(--accent)]"
                      : "border-[var(--card-border)] text-[var(--text)]"
                  }`}
                >
                  {pinDraft[index] ? "•" : ""}
                </span>
              ))}
            </div>
            <div className="mt-5 grid w-full max-w-[280px] grid-cols-3 gap-2">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  onClick={() => pushDigit(digit)}
                  disabled={gate?.busy}
                  className="h-12 rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)] text-[17px] font-bold text-[var(--text)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                onClick={() => !gate?.busy && setPinDraft("")}
                disabled={gate?.busy}
                className="h-12 rounded-xl border border-[var(--card-border)] bg-[var(--soft-bg)] text-[11px] font-bold text-[var(--muted)] disabled:opacity-50"
              >
                Limpar
              </button>
              <button
                type="button"
                onClick={() => !gate?.busy && setPinDraft(pinDraft.slice(0, -1))}
                disabled={gate?.busy}
                className="h-12 rounded-xl border border-[var(--card-border)] bg-[var(--soft-bg)] text-[17px] font-bold text-[var(--muted)] disabled:opacity-50"
                aria-label="Apagar último dígito"
              >
                ←
              </button>
              <button
                type="button"
                onClick={() => pushDigit("0")}
                disabled={gate?.busy}
                className="h-12 rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)] text-[17px] font-bold text-[var(--text)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
              >
                0
              </button>
            </div>
            {gate?.busy && (
              <p className="mt-4 text-[12px] font-semibold text-[var(--muted)]">
                Conferindo PIN...
              </p>
            )}
            {gate?.error && (
              <p className="mt-4 max-w-sm text-[12px] font-semibold text-[#c4674c]">{gate.error}</p>
            )}
            <p className="mt-5 max-w-sm text-[11px] leading-5 text-[var(--muted)]">
              PIN errado? Tente de novo ou chame a equipe para liberar a mesa.
            </p>
          </div>
          <div
            style={{ background: accentColor }}
            className="relative hidden min-h-[550px] lg:block"
          >
            {entranceImage && (
              <img
                src={entranceImage}
                alt=""
                className="absolute inset-0 h-full w-full object-cover opacity-75"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
            <div className="absolute bottom-10 left-10 text-white">
              <p className="text-[11px] font-bold tracking-[0.2em] text-white/80">
                FEITO COM CARINHO
              </p>
              <p className="mt-2 text-[28px] font-bold tracking-tight">
                Bons momentos começam aqui.
              </p>
            </div>
          </div>
        </div>
      ) : activeView === "identify" ? (
        <div className="grid min-h-[550px] overflow-hidden rounded-[24px] border border-[var(--card-border)] bg-[var(--card-bg)] lg:grid-cols-2">
          {/* Celular: a imagem de entrada vira faixa no topo do cartão (o painel
              da direita só existe em lg+). Sem cadastro, `entranceImage` já cai
              na primeira foto do cardápio - a promessa da config. */}
          {entranceImage && (
            <div className="relative h-44 overflow-hidden rounded-t-[24px] lg:hidden">
              <img
                src={entranceImage}
                alt=""
                className="absolute inset-0 h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/45 to-transparent" />
            </div>
          )}
          <div className="flex flex-col justify-center p-7 sm:p-12 lg:p-16">
            <div
              style={{ background: accentColor }}
              className="mb-7 flex h-12 w-12 items-center justify-center rounded-2xl text-[var(--btn-fg)]"
            >
              <Users size={23} />
            </div>
            <span className="eyebrow" style={{ color: accentColor }}>
              BEM-VINDO AO CARDÁPIO DE {venueName.toUpperCase()}
            </span>
            <h2 className="mt-3 max-w-md text-[38px] font-extrabold leading-[1.12] tracking-[-0.05em] text-[var(--text)] sm:text-[48px]">
              Sente-se. O resto é com a gente.
            </h2>
            <p className="mt-5 max-w-sm text-[14px] leading-7 text-[var(--muted)]">
              Como podemos te chamar? Só precisamos do seu nome para organizar os pedidos da mesa.
              Sem cadastro, sem complicação.
            </p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (draftName.trim()) {
                  setName(draftName.trim());
                  setView("menu");
                }
              }}
              className="mt-9 max-w-sm"
            >
              <label
                htmlFor="customer-name"
                className="mb-2 block text-[12px] font-bold text-[#334139]"
              >
                Seu nome
              </label>
              <input
                id="customer-name"
                value={draftName}
                onChange={(event) => setDraftName(event.target.value)}
                required
                maxLength={40}
                placeholder="Ex: João"
                className="input-field w-full"
              />
              <button
                type="submit"
                style={{ background: accentColor }}
                className="btn-primary mt-4 w-full justify-center"
              >
                Entrar no Cardápio <ArrowRight size={17} />
              </button>
              <p className="mt-4 text-center text-[11px] leading-5 text-[var(--muted)]">
                Ao continuar, você entra na comanda da Mesa {String(table).padStart(2, "0")}. Seu
                nome é usado por {venueName} apenas para identificar os pedidos na comanda.
              </p>
              {identified && (
                <button
                  type="button"
                  onClick={() => setView("menu")}
                  className="mt-4 w-full text-center text-[12px] font-semibold text-[var(--accent)] hover:underline"
                >
                  Voltar ao cardápio sem trocar
                </button>
              )}
            </form>
          </div>
          <div
            style={{ background: accentColor }}
            className="relative hidden min-h-[550px] lg:block"
          >
            {entranceImage && (
              <img
                src={entranceImage}
                alt=""
                className="absolute inset-0 h-full w-full object-cover opacity-75"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
            <div className="absolute bottom-10 left-10 text-white">
              <p className="text-[11px] font-bold tracking-[0.2em] text-white/80">
                FEITO COM CARINHO
              </p>
              <p className="mt-2 text-[28px] font-bold tracking-tight">
                Bons momentos começam aqui.
              </p>
            </div>
          </div>
        </div>
      ) : activeView === "orders" ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div>
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h2 className="section-title">Comanda da mesa</h2>
                <p className="mt-1 text-[12px] text-[var(--muted)]">
                  Todo mundo junto, cada pedido no seu nome.
                </p>
              </div>
              <span className="rounded-full bg-[var(--soft-bg)] px-3 py-1.5 text-[11px] font-bold text-[var(--soft-fg)]">
                {people.length} {people.length === 1 ? "pessoa" : "pessoas"}
              </span>
            </div>
            <div className="space-y-4">
              {people.length === 0 && (
                <div className="empty-state">
                  Ainda não há pedidos nesta mesa. Que tal escolher algo no cardápio?
                </div>
              )}
              {people.map((person) => {
                const personOrders = tableOrders.filter((order) => order.name === person);
                return (
                  <div
                    key={person}
                    className="rounded-2xl border border-[var(--card-border)] bg-[var(--card-bg)] p-5 sm:p-6"
                  >
                    <div className="mb-4 flex items-center justify-between border-b border-[var(--card-border)] pb-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--soft-bg)] text-[13px] font-bold text-[var(--soft-fg)]">
                          {person.slice(0, 1).toUpperCase()}
                        </div>
                        <div>
                          <p className="text-[14px] font-bold text-[var(--text)]">
                            Pedidos de {person}
                          </p>
                          <p className="text-[11px] text-[var(--muted)]">
                            {personOrders.length} pedido(s)
                          </p>
                        </div>
                      </div>
                      <span className="text-[14px] font-bold text-[var(--price)]">
                        {money(personOrders.reduce((sum, order) => sum + orderTotal(order), 0))}
                      </span>
                    </div>
                    {/* P1: bloco POR PEDIDO (antes era flatMap de itens) - o
                        badge e o total sobem pro cabeçalho, e o "Cancelar
                        pedido" (próprio, Aguardando/Preparando, ≤60s) mora
                        aqui dentro. */}
                    <div className="space-y-4">
                      {personOrders.map((order) => {
                        const mine = order.name === name.trim();
                        const elapsed = cancelNow - order.createdAt;
                        const cancellable =
                          Boolean(onCancelOrder) &&
                          mine &&
                          (order.status === "received" || order.status === "preparing") &&
                          elapsed < CANCEL_WINDOW_MS;
                        const secondsLeft = Math.max(
                          0,
                          Math.ceil((CANCEL_WINDOW_MS - elapsed) / 1000),
                        );
                        return (
                          <div
                            key={order.id}
                            className="rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)] p-4"
                          >
                            <div className="flex items-center justify-between gap-3">
                              <Badge status={order.status} />
                              <span className="text-[13px] font-bold text-[var(--price)]">
                                {money(orderTotal(order))}
                              </span>
                            </div>
                            <div className="mt-3 space-y-2">
                              {order.items.map((item) => (
                                <div
                                  key={item.id}
                                  className="flex flex-wrap items-center justify-between gap-3"
                                >
                                  <div className="flex items-center gap-3">
                                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--surface)] text-[11px] font-bold text-[var(--text)]">
                                      {item.quantity}x
                                    </span>
                                    <div>
                                      <p className="text-[12px] font-semibold text-[var(--text)]">
                                        {item.name}
                                      </p>
                                      <p className="mt-0.5 text-[10px] text-[var(--muted)]">
                                        {item.extras.join(", ") || "Sem adicionais"}
                                      </p>
                                    </div>
                                  </div>
                                  <span className="w-[65px] text-right text-[12px] font-semibold text-[var(--price)]">
                                    {money(item.price * item.quantity)}
                                  </span>
                                </div>
                              ))}
                            </div>
                            {cancellable && (
                              <button
                                type="button"
                                onClick={() => void cancelOwnOrder(order)}
                                disabled={cancelBusy}
                                className="mt-3 flex w-full items-center justify-center gap-2 rounded-[var(--btn-radius)] border border-[#f0d6c9] bg-[#fff7f4] px-3 py-2.5 text-[11px] font-bold text-[#b0543c] transition-colors hover:bg-[#ffefe9] disabled:opacity-50"
                              >
                                Cancelar pedido · mais {secondsLeft}s
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
            {/* S6 (D6): botão demo "Fechar conta" - só aparece no QR demo
            (onCloseBill passado) e quando há pedidos na mesa. */}
            {onCloseBill && people.length > 0 && (
              <button
                onClick={onCloseBill}
                className="mt-5 w-full rounded-[var(--btn-radius)] border border-[var(--card-border)] bg-[var(--card-bg)] px-4 py-3 text-[12px] font-bold text-[var(--muted)] transition-colors hover:text-[var(--text)]"
              >
                Fechar conta (demo)
              </button>
            )}
          </div>
          <div className="h-fit rounded-2xl p-6 text-white" style={{ background: accentColor }}>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10">
              <ShoppingBag size={20} />
            </div>
            <p className="mt-6 text-[12px] text-white/60">TOTAL ACUMULADO DA MESA</p>
            <p className="mt-1 text-[32px] font-bold tracking-[-0.04em]">{money(total)}</p>
            {/* Fase 4 (S10): resumo da conta aberta - "se houver" bill no banco. */}
            {payBill && (
              <div className="mt-4 space-y-1.5 rounded-xl bg-white/8 p-3.5 text-[12px]">
                <div className="flex justify-between text-white/75">
                  <span>Subtotal</span>
                  <span className="tabular-nums">{money(payBill.subtotal)}</span>
                </div>
                {payBill.serviceFee > 0 && (
                  <div className="flex justify-between text-white/75">
                    <span>Taxa de serviço</span>
                    <span className="tabular-nums">{money(payBill.serviceFee)}</span>
                  </div>
                )}
                {payBill.discount > 0 && (
                  <div className="flex justify-between text-[#c8f179]">
                    <span>Desconto</span>
                    <span className="tabular-nums">−{money(payBill.discount)}</span>
                  </div>
                )}
                {payBill.tip > 0 && (
                  <div className="flex justify-between text-white/75">
                    <span>Gorjeta</span>
                    <span className="tabular-nums">{money(payBill.tip)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-white/15 pt-2 font-bold text-white">
                  <span>{payBill.paidAmount > 0 ? "Restante" : "A pagar"}</span>
                  <span className="tabular-nums">{money(payRemaining)}</span>
                </div>
              </div>
            )}
            <div className="my-6 h-px bg-white/15" />
            <p className="text-[12px] leading-relaxed text-white/65">
              Pague direto pelo celular com Pix ou finalize no caixa - e pode continuar pedindo.
            </p>
            {payEnabled && (
              <button
                onClick={() => {
                  setPayError("");
                  setView("pay");
                }}
                className="mt-5 flex w-full items-center justify-between rounded-xl bg-[#c8f179] px-4 py-3 text-[12px] font-bold text-[#203b29] hover:bg-[#d9fa99]"
              >
                Pagar com Pix <QrCode size={16} />
              </button>
            )}
            <button
              onClick={() => setView("menu")}
              className={`mt-3 flex w-full items-center justify-between rounded-xl px-4 py-3 text-[12px] font-bold transition-colors ${
                payEnabled
                  ? "border border-white/25 bg-white/10 text-white hover:bg-white/15"
                  : "mt-7 bg-[#c8f179] text-[#203b29] hover:bg-[#d9fa99]"
              }`}
            >
              Pedir mais alguma coisa <ArrowRight size={16} />
            </button>
          </div>
        </div>
      ) : activeView === "pay" ? (
        /* Fase 4 (S10): checkout Pix no PWA - spec 307-415. Fluxo: abrir
        conta pendente → QR (dinâmico MP/estático local) → canal
        table-payments → "Pagamento confirmado 🟢" → pedidos fecham → thanks. */
        <div className="mx-auto max-w-[560px]">
          <div className="mb-6 flex items-center justify-between">
            <button
              onClick={() => setView("orders")}
              className="flex items-center gap-1.5 text-[12px] font-bold text-[var(--muted)] transition-colors hover:text-[var(--text)]"
            >
              <ArrowLeft size={15} /> Voltar à comanda
            </button>
            <div className="flex items-center gap-4">
              {/* Realtime fora → refetch manual do mesmo canal de leitura. */}
              <button
                onClick={() => handlePayEvent()}
                className="text-[11px] font-bold text-[var(--muted)] transition-colors hover:text-[var(--text)]"
              >
                Atualizar
              </button>
              <span className="eyebrow" style={{ color: "var(--accent)" }}>
                PAGAMENTO PIX
              </span>
            </div>
          </div>
          {!tableUid || !restaurantId ? (
            <div className="empty-state">Pagamento Pix indisponível - fale com a equipe.</div>
          ) : !payCfg ? (
            <div className="empty-state">Carregando…</div>
          ) : payConfirmed ? (
            <div className="rounded-2xl border border-[var(--card-border)] bg-[var(--card-bg)] p-8 text-center">
              <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#e5f5e8] text-[#388050]">
                <Check size={26} />
              </div>
              <h2 className="text-[24px] font-extrabold tracking-[-0.04em] text-[var(--text)]">
                Pagamento confirmado 🟢
              </h2>
              <p className="mt-3 text-[13px] leading-6 text-[var(--muted)]">
                Recebemos o Pix da mesa {String(table).padStart(2, "0")}. Já estamos finalizando sua
                conta - obrigado!
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="rounded-2xl border border-[var(--card-border)] bg-[var(--card-bg)] p-5">
                <span className="eyebrow">EXTRATO DA CONTA</span>
                {payBill ? (
                  <div className="mt-4 space-y-2 text-[13px]">
                    <div className="flex justify-between text-[var(--muted)]">
                      <span>Subtotal</span>
                      <span className="tabular-nums text-[var(--text)]">
                        {money(payBill.subtotal)}
                      </span>
                    </div>
                    {payBill.serviceFee > 0 && (
                      <div className="flex justify-between text-[var(--muted)]">
                        <span>Taxa de serviço</span>
                        <span className="tabular-nums text-[var(--text)]">
                          {money(payBill.serviceFee)}
                        </span>
                      </div>
                    )}
                    {payBill.discount > 0 && (
                      <div className="flex justify-between text-[#388050]">
                        <span>Desconto</span>
                        <span className="tabular-nums">−{money(payBill.discount)}</span>
                      </div>
                    )}
                    {payBill.tip > 0 && (
                      <div className="flex justify-between text-[var(--muted)]">
                        <span>Gorjeta</span>
                        <span className="tabular-nums text-[var(--text)]">
                          {money(payBill.tip)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-[var(--card-border)] pt-2.5 text-[15px] font-extrabold text-[var(--text)]">
                      <span>{payBill.paidAmount > 0 ? "Restante a pagar" : "Total a pagar"}</span>
                      <span className="tabular-nums text-[var(--price)]">
                        {money(payRemaining)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="mt-3 text-[13px] leading-6 text-[var(--muted)]">
                    A conta ainda não foi aberta. Gere o código Pix e ela abre junto - os pedidos da
                    mesa entram no mesmo valor.
                  </p>
                )}
              </div>
              {payError && (
                <p
                  role="alert"
                  className="rounded-xl bg-[#fdf0ec] px-4 py-3 text-[12px] font-semibold text-[#c4674c]"
                >
                  {payError}
                </p>
              )}
              {payQr ? (
                <div className="rounded-2xl border border-[var(--card-border)] bg-[var(--card-bg)] p-6 text-center">
                  <QrStyled
                    value={payQr}
                    size={210}
                    className="mx-auto rounded-xl bg-white p-2 ring-1 ring-[var(--card-border)]"
                  />
                  <p className="mt-4 text-[17px] font-extrabold text-[var(--text)]">
                    Pix de {money(payRemaining)}
                  </p>
                  <button
                    onClick={() => void copyPixCode()}
                    className="mt-3 inline-flex items-center gap-2 rounded-xl border border-[var(--card-border)] px-4 py-2.5 text-[12px] font-bold text-[var(--text)] transition-colors hover:bg-[var(--soft-bg)]"
                  >
                    <Copy size={14} /> {payCopied ? "Código copiado!" : "Copiar código Pix"}
                  </button>
                  {payDynamic ? (
                    <div className="mt-5 border-t border-[var(--card-border)] pt-4">
                      {payExpired ? (
                        <>
                          <p className="text-[12px] font-semibold text-[#c4674c]">
                            O código expirou após 10 minutos.
                          </p>
                          <button
                            onClick={() => void generatePix()}
                            disabled={payBusy}
                            className="mt-3 w-full justify-center rounded-xl bg-[var(--accent)] px-4 py-3 text-[13px] font-bold text-[var(--btn-fg)] transition-opacity hover:opacity-90 disabled:opacity-60"
                          >
                            {payBusy ? "Gerando..." : "Gerar novo código"}
                          </button>
                        </>
                      ) : (
                        <>
                          <p className="text-[14px] font-bold text-[var(--text)]">
                            Aguardando pagamento…{" "}
                            <span className="tabular-nums text-[var(--price)]">
                              {payCountdownText}
                            </span>
                          </p>
                          <p className="mt-1.5 text-[11px] leading-5 text-[var(--muted)]">
                            Assim que o Pix cair, esta tela avisa sozinha.
                          </p>
                        </>
                      )}
                    </div>
                  ) : (
                    <p className="mt-5 border-t border-[var(--card-border)] pt-4 text-[12px] leading-5 text-[var(--muted)]">
                      Após transferir, apresente o comprovante no caixa ou ao garçom. A confirmação
                      é feita pela equipe.
                    </p>
                  )}
                </div>
              ) : payEnabled ? (
                <button
                  onClick={() => void generatePix()}
                  disabled={payBusy}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-3.5 text-[14px] font-bold text-[var(--btn-fg)] transition-opacity hover:opacity-90 disabled:opacity-60"
                >
                  <QrCode size={17} /> {payBusy ? "Gerando..." : "Gerar código Pix"}
                </button>
              ) : (
                <p className="rounded-xl bg-[var(--soft-bg)] px-4 py-3 text-center text-[12px] font-semibold text-[var(--soft-fg)]">
                  Pix indisponível para esta mesa - fale com a equipe para pagar no caixa.
                </p>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-7 xl:grid-cols-[minmax(0,1fr)_300px] 2xl:grid-cols-[minmax(0,1fr)_330px]">
          <div className="min-w-0">
            <div
              className="relative mb-8 flex min-h-[222px] items-center overflow-hidden rounded-[22px] p-7 sm:p-9"
              style={{ background: accentColor, color: heroInk }}
            >
              <div className="relative z-10 max-w-[390px]">
                {/* Celular: o círculo flutuante (sm+) não cabe ao lado do texto
                    - aqui a imagem aparece acima, centralizada. */}
                {entranceImage && (
                  <img
                    src={entranceImage}
                    alt=""
                    className="mb-4 h-32 w-32 rounded-full object-cover shadow-[0_18px_40px_rgba(0,0,0,0.28)] sm:hidden"
                  />
                )}
                <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-[10px] font-bold tracking-[0.07em]">
                  <Sparkles size={12} /> SEU MOMENTO, SEU PEDIDO
                </div>
                <h2 className="text-[30px] font-bold leading-[1.08] tracking-[-0.05em] sm:text-[36px]">
                  Bom apetite,
                  <br />
                  <span style={heroInk === "#ffffff" ? { color: "#c8f179" } : undefined}>
                    {name || "bem-vindo"}!
                  </span>
                </h2>
                <p className="mt-3 max-w-[290px] text-[12px] leading-[1.7] opacity-75">
                  Escolha o que dá vontade. A gente prepara com carinho e leva até você.
                </p>
              </div>
              <div className="hero-orbit absolute -right-12 -top-24 h-[340px] w-[340px] rounded-full border-[40px] border-white/5" />
              {entranceImage && (
                <img
                  src={entranceImage}
                  alt="Prato principal"
                  className="absolute -right-6 -top-[65px] hidden h-[325px] w-[325px] rotate-[-9deg] rounded-full object-cover shadow-[0_25px_55px_rgba(0,0,0,0.3)] sm:block lg:right-0"
                />
              )}
            </div>
            <div className="mb-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <span className="eyebrow">FEITO PARA VOCÊ</span>
                <h2 className="section-title mt-1">Explore nosso cardápio</h2>
                <p className="mt-1 text-[12px] text-[var(--muted)]">
                  Sabores que fazem qualquer momento especial.
                </p>
              </div>
              <button
                onClick={() => {
                  setDraftName(name);
                  setView("identify");
                }}
                className="text-left text-[11px] font-semibold text-[var(--accent)] hover:underline"
              >
                Não é {name || "você"}? Trocar nome
              </button>
            </div>
            <div className="mb-5 flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1">
                <Search
                  size={17}
                  className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--muted)]"
                />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="O que você gostaria de comer?"
                  aria-label="Pesquisar produtos"
                  className="input-field w-full pl-11"
                />
              </div>
              <button
                className="flex h-[46px] items-center justify-center gap-2 rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)] px-4 text-[12px] font-semibold text-[var(--text)]"
                onClick={() => setCategory("Todos")}
              >
                <SlidersHorizontal size={16} /> Limpar filtros
              </button>
            </div>
            {/* Chips de categoria: fundo transparente (o tema aparece) - fora da
                regra CSS de sombra de cartão, sem o "bloco flutuante" sobre o
                fundo temático. O ativo leva a tinta de contraste do accent. */}
            <div className="no-scrollbar mb-5 flex gap-2 overflow-x-auto pb-1">
              {["Todos", ...chipCategories].map((item) => (
                <button
                  key={item}
                  onClick={() => setCategory(item)}
                  style={
                    category === item
                      ? {
                          background: accentColor,
                          color: contrastInk(accentColor),
                          borderColor: accentColor,
                        }
                      : undefined
                  }
                  className={`whitespace-nowrap rounded-full border px-4 py-2.5 text-[11px] font-bold transition-colors ${
                    category === item
                      ? ""
                      : "border-[var(--card-border)] text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
            <div className="grid w-full min-w-0 grid-cols-1 gap-5 overflow-x-hidden md:grid-cols-2 lg:grid-cols-3">
              {filtered.map((product) => (
                <SocialProductCard
                  key={product.id}
                  product={product}
                  extraMedia={social.mediaMap[product.id]}
                  metrics={social.metricsMap[product.id]}
                  liked={social.likedIds.has(product.id)}
                  accent={accentColor}
                  actionLabel="Adicionar"
                  soldOut={product.stockQty === 0}
                  lowStock={
                    product.stockQty !== null && product.stockQty > 0 && product.stockQty <= 5
                  }
                  onOpen={() => openProduct(product)}
                  onToggleLike={() => void social.toggleLike(product.id)}
                />
              ))}
            </div>
            {filtered.length === 0 && (
              <div className="empty-state">
                Nenhum produto encontrado. Tente outra busca ou categoria.
              </div>
            )}
          </div>
          <aside className="hidden xl:block">
            <div className="sticky top-[98px] rounded-2xl border border-[var(--card-border)] bg-[var(--card-bg)] p-5">
              <div className="flex items-center justify-between">
                <div>
                  <span className="eyebrow">MESA {String(table).padStart(2, "0")}</span>
                  <h3 className="mt-1 text-[17px] font-bold tracking-tight">
                    Sua mesa, sua comanda.
                  </h3>
                  {(gate?.pin || comandaPin) && (
                    <div className="mt-2 flex items-center gap-2 rounded-xl bg-[var(--accent)]/10 px-3 py-2 text-[var(--accent)] border border-[var(--accent)]/30">
                      <Lock size={16} />
                      <span className="text-[11px] font-semibold uppercase tracking-[0.1em]">
                        PIN
                      </span>
                      <span className="text-[16px] font-extrabold tracking-[0.3em] tabular-nums">
                        {gate?.pin || comandaPin}
                      </span>
                    </div>
                  )}
                </div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--soft-bg)] text-[var(--soft-fg)]">
                  <Users size={19} />
                </div>
              </div>
              <p className="mt-3 text-[12px] leading-5 text-[var(--muted)]">
                Acompanhe os pedidos de todo mundo em tempo real.
              </p>
              <div className="my-5 h-px bg-[var(--card-border)]" />
              <div className="space-y-4">
                {people.map((person) => (
                  <div key={person} className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--soft-bg)] text-[12px] font-bold text-[var(--soft-fg)]">
                      {person[0]}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-semibold text-[var(--text)]">{person}</p>
                      <p className="text-[10px] text-[var(--muted)]">
                        {tableOrders.filter((order) => order.name === person).length} pedido(s)
                      </p>
                    </div>
                    <span className="text-[12px] font-bold text-[var(--price)]">
                      {money(
                        tableOrders
                          .filter((order) => order.name === person)
                          .reduce((sum, order) => sum + orderTotal(order), 0),
                      )}
                    </span>
                  </div>
                ))}
              </div>
              <div className="mt-6 flex justify-between border-t border-[var(--card-border)] pt-5 text-[12px]">
                <span className="text-[var(--muted)]">Total da mesa</span>
                <strong className="text-[16px] text-[var(--price)]">{money(total)}</strong>
              </div>
              <button
                onClick={() => setView("orders")}
                className="mt-5 flex w-full items-center justify-between rounded-xl bg-[var(--soft-bg)] px-4 py-3 text-[12px] font-bold text-[var(--soft-fg)] hover:bg-[var(--accent)] hover:text-[var(--btn-fg)]"
              >
                Ver comanda completa <ChevronRight size={16} />
              </button>
            </div>
            <div className="mt-4 flex items-start gap-2 rounded-xl bg-[var(--soft-bg)] p-4 text-[11px] leading-5 text-[var(--soft-fg)]">
              <Clock3 size={16} className="mt-0.5 shrink-0" /> Pedidos feitos aqui são enviados
              direto para a cozinha.
            </div>
          </aside>
        </div>
      )}

      {activeView === "menu" && (
        <button
          onClick={() => setCartOpen(true)}
          style={{ background: accentColor }}
          className="fixed bottom-5 left-1/2 z-30 flex w-[calc(100%-40px)] max-w-[430px] -translate-x-1/2 items-center justify-between rounded-2xl px-5 py-4 text-[var(--btn-fg)] shadow-[0_12px_35px_rgba(20,50,35,0.3)] transition-transform hover:-translate-y-1 xl:left-auto xl:right-8 xl:w-[300px] xl:translate-x-0"
        >
          <span className="flex items-center gap-3">
            <span className="relative">
              <ShoppingBag size={21} />
              {cartCount > 0 && (
                <span className="absolute -right-2 -top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#c8f179] px-0.5 text-[9px] font-bold text-[#1e4433]">
                  {cartCount}
                </span>
              )}
            </span>
            <span className="text-[12px] font-bold">Ver carrinho ({cartCount})</span>
          </span>
          <span className="text-[13px] font-bold">{money(cartTotal)}</span>
        </button>
      )}
      {notice && (
        <div
          role="status"
          className="fixed bottom-24 left-1/2 z-[80] -translate-x-1/2 rounded-xl bg-[var(--btn-bg)] px-5 py-3 text-center text-[12px] font-semibold text-[var(--btn-fg)] shadow-xl"
        >
          {notice}
        </div>
      )}

      {cancelCandidate && (
        <div
          className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 backdrop-blur-[2px] sm:items-center sm:p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !cancelBusy) setCancelCandidate(null);
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-label="Cancelar pedido"
            className="w-full max-w-sm rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl"
          >
            <h3 className="font-['Manrope'] text-[18px] font-extrabold text-[#1c2820]">
              Cancelar este pedido?
            </h3>
            <p className="mt-2 text-[13px] leading-5 text-[#55715a]">
              Ele sai da comanda da mesa imediatamente e não será enviado para preparo.
            </p>
            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                disabled={cancelBusy}
                onClick={() => setCancelCandidate(null)}
                className="flex-1 rounded-xl border border-[#dce4d9] bg-white py-3 text-[13px] font-bold text-[#3f5044] hover:bg-[#f2f5f0] disabled:opacity-50"
              >
                Manter pedido
              </button>
              <button
                type="button"
                disabled={cancelBusy}
                onClick={() => void confirmCancelOwnOrder()}
                className="flex-1 rounded-xl bg-[#b84a39] py-3 text-[13px] font-extrabold text-white shadow-sm hover:bg-[#9f3d2e] disabled:opacity-50"
              >
                {cancelBusy ? "Cancelando..." : "Sim, cancelar"}
              </button>
            </div>
          </div>
        </div>
      )}

      {selected && (
        <ReelsFeedModal
          products={filtered}
          initialProductId={selected.id}
          restaurantName={venueName}
          mediaMap={social.mediaMap}
          metricsMap={social.metricsMap}
          likedIds={social.likedIds}
          accent={accentColor}
          actionLabel="Adicionar"
          onClose={() => setSelected(null)}
          onToggleLike={(id) => void social.toggleLike(id)}
          onActiveChange={(product) => {
            if (product.id !== selected.id) {
              setSelected(product);
              setQuantity(1);
              setSelectedExtras([]);
              setNote("");
              setDoneness("Ao ponto");
            }
          }}
          onTrackView={social.trackView}
          renderSheet={(product, closeSheet) => {
            const sheetExtras = (extras ?? []).filter((extra) =>
              extra.productIds.includes(product.id),
            );
            return (
              <div className="space-y-4">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-[12px] font-semibold text-[#55715a]">{product.category}</p>
                  <Price
                    price={product.price}
                    compareAtPrice={product.compareAtPrice}
                    className="text-[17px] font-extrabold text-[var(--price)]"
                  />
                </div>
                {product.description && (
                  <p className="text-[13px] leading-5 text-[#55715a]">{product.description}</p>
                )}
                {product.category === "Lanches" && (
                  <div className="border-t border-[#eef0ec] pt-4">
                    <h3 className="text-[13px] font-bold text-[#1c2820]">Ponto da carne</h3>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {["Mal passado", "Ao ponto", "Bem passado"].map((item) => (
                        <button
                          key={item}
                          type="button"
                          onClick={() => setDoneness(item)}
                          className={`rounded-lg border px-3 py-2 text-[11px] font-semibold ${
                            doneness === item
                              ? "border-[var(--accent)] bg-[var(--soft-bg)] text-[var(--accent)]"
                              : "border-[#dce4d9] text-[#55715a]"
                          }`}
                        >
                          {item}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {sheetExtras.length > 0 && (
                  <div className="border-t border-[#eef0ec] pt-4">
                    <h3 className="text-[13px] font-bold text-[#1c2820]">
                      Adicionais <span className="font-normal text-[#55715a]">(opcional)</span>
                    </h3>
                    <div className="mt-2.5 space-y-2">
                      {sheetExtras.map((extra) => (
                        <label
                          key={extra.label}
                          className="flex cursor-pointer items-center gap-3 rounded-xl border border-[#e6ebe4] bg-[#fafbf9] p-3"
                        >
                          <input
                            type="checkbox"
                            checked={selectedExtras.includes(extra.label)}
                            onChange={() =>
                              setSelectedExtras(
                                selectedExtras.includes(extra.label)
                                  ? selectedExtras.filter((n) => n !== extra.label)
                                  : [...selectedExtras, extra.label],
                              )
                            }
                            className="accent-[var(--accent)]"
                          />
                          <span className="flex-1 text-[12px] font-semibold text-[#1c2820]">
                            {extra.label}
                          </span>
                          <span className="text-[11px] font-bold text-[#55715a]">
                            + {money(extra.price)}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
                <div>
                  <label htmlFor="item-note" className="text-[13px] font-bold text-[#1c2820]">
                    Alguma observação?
                  </label>
                  <textarea
                    id="item-note"
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    maxLength={250}
                    placeholder="Ex: Sem cebola, molho à parte..."
                    className="input-field mt-2 min-h-[75px] w-full resize-none"
                  />
                </div>
                <div className="flex gap-3 pt-1">
                  <div className="flex items-center gap-4 rounded-xl border border-[#e3e7e0] bg-[#f7f8f6] px-3">
                    <button
                      type="button"
                      aria-label="Diminuir quantidade"
                      onClick={() => setQuantity(Math.max(1, quantity - 1))}
                    >
                      <Minus size={16} />
                    </button>
                    <span className="text-[13px] font-bold text-[#1c2820]">{quantity}</span>
                    <button
                      type="button"
                      aria-label="Aumentar quantidade"
                      onClick={() => setQuantity(quantity + 1)}
                    >
                      <Plus size={16} />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      addItem();
                      closeSheet();
                    }}
                    className="btn-primary min-w-0 flex-1 justify-center"
                    style={{ background: accentColor }}
                  >
                    Adicionar ·{" "}
                    {money(
                      (product.price +
                        sheetExtras
                          .filter((extra) => selectedExtras.includes(extra.label))
                          .reduce((sum, extra) => sum + extra.price, 0)) *
                        quantity,
                    )}
                  </button>
                </div>
              </div>
            );
          }}
        />
      )}

      {cartOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#10251b]/55"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setCartOpen(false);
          }}
          // Acessibilidade (auditoria 2026-10-29, item D-8): Esc fecha.
          onKeyDown={(event) => {
            if (event.key === "Escape") setCartOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Seu carrinho"
            tabIndex={-1}
            autoFocus
            className="absolute inset-y-0 right-0 flex w-full max-w-[440px] flex-col bg-[var(--card-bg)] shadow-2xl focus:outline-none"
          >
            <div className="flex items-center justify-between border-b border-[var(--card-border)] px-6 py-6">
              <div>
                <p className="eyebrow">
                  MESA {String(table).padStart(2, "0")} · {name}
                </p>
                <h2 className="mt-1 text-[23px] font-bold tracking-tight text-[var(--text)]">
                  Seu carrinho
                </h2>
              </div>
              <button
                aria-label="Fechar carrinho"
                onClick={() => setCartOpen(false)}
                className="rounded-full p-2 hover:bg-[var(--surface)]"
              >
                <X size={20} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-5">
              {cart.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--soft-bg)] text-[var(--soft-fg)]">
                    <ShoppingBag size={29} />
                  </div>
                  <h3 className="font-bold text-[var(--text)]">Seu carrinho está vazio</h3>
                  <p className="mt-2 max-w-[240px] text-[12px] leading-5 text-[var(--muted)]">
                    Adicione seus favoritos do cardápio e eles aparecerão aqui.
                  </p>
                  <button
                    onClick={() => setCartOpen(false)}
                    className="mt-6 text-[12px] font-bold text-[var(--accent)]"
                  >
                    Voltar ao cardápio
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {cart.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)] p-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-[13px] font-bold text-[var(--text)]">
                            {item.quantity}x {item.name}
                          </h3>
                          <p className="mt-1 text-[11px] text-[var(--muted)]">
                            {[item.doneness, ...item.extras].filter(Boolean).join(" · ") ||
                              "Sem adicionais"}
                          </p>
                          {item.note && (
                            <p className="mt-1 text-[11px] italic text-[var(--muted)]">
                              “{item.note}”
                            </p>
                          )}
                        </div>
                        <span className="whitespace-nowrap text-[12px] font-bold text-[var(--price)]">
                          {money(item.price * item.quantity)}
                        </span>
                      </div>
                      <button
                        onClick={() => setCart(cart.filter((entry) => entry.id !== item.id))}
                        className="mt-3 text-[11px] font-semibold text-[var(--accent)] hover:underline"
                      >
                        Remover
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="border-t border-[var(--card-border)] p-6">
              <div className="mb-5 flex justify-between text-[13px]">
                <span className="text-[var(--muted)]">
                  Subtotal · {cartCount} {cartCount === 1 ? "item" : "itens"}
                </span>
                <strong className="text-[20px] text-[var(--price)]">{money(cartTotal)}</strong>
              </div>
              <button
                onClick={submitOrder}
                disabled={!cart.length || gpsBlocked || planBlocked}
                className="btn-primary w-full justify-center disabled:cursor-not-allowed disabled:opacity-60"
              >
                {gpsBlocked || planBlocked ? "Pedido bloqueado" : "Enviar pedido para a cozinha"}{" "}
                <ArrowRight size={17} />
              </button>
              {/* S8 (D8): só `outside` trava o envio - a casa continua aberta
              para quem negou permissão ou ficou sem sinal de GPS. */}
              {gpsBlocked || planBlocked ? (
                <p className="mt-3 text-center text-[11px] font-semibold leading-5 text-[#c4674c]">
                  {planBlocked
                    ? "Assinatura bloqueada - assine para religar os pedidos."
                    : "Você está fora do raio deste restaurante. Se estiver aqui dentro, ative a localização do aparelho e tente de novo."}
                </p>
              ) : (
                <p className="mt-3 text-center text-[11px] text-[var(--muted)]">
                  Seu pedido será adicionado à comanda compartilhada.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {suggestion && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#10251b]/55 sm:items-center sm:p-5"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeSuggestion();
          }}
          // Acessibilidade (auditoria 2026-10-29, item D-8): Esc fecha.
          onKeyDown={(event) => {
            if (event.key === "Escape") closeSuggestion();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Sugestões"
            tabIndex={-1}
            autoFocus
            className="w-full max-w-[540px] rounded-t-3xl border border-[var(--card-border)] bg-[var(--card-bg)] p-6 shadow-2xl focus:outline-none sm:rounded-3xl"
          >
            <h2 className="max-w-[430px] text-[19px] font-bold leading-[1.3] tracking-[-0.03em] text-[var(--text)]">
              {suggestion.source.name} foi adicionado - que tal acompanhar?
            </h2>
            <div className="mt-4 space-y-2">
              {suggestion.ids.map((id) => {
                const product = products.find((entry) => entry.id === id);
                // Produto sumiu ou saiu de linha com o popup aberto: some da
                // lista (D9) - o recorte foi feito na hora de abrir.
                if (
                  !product ||
                  !product.available ||
                  !isOpenNow(product.windows) ||
                  product.stockQty === 0
                )
                  return null;
                const inCart = cart.some((item) => item.productId === id);
                return (
                  <div
                    key={id}
                    className="flex items-center gap-3 rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)] p-2.5"
                  >
                    <img
                      src={product.image}
                      alt={product.name}
                      className="h-11 w-11 shrink-0 rounded-lg bg-[var(--surface)] object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-bold text-[var(--text)]">
                        {product.name}
                      </p>
                      <p className="mt-0.5">
                        <Price
                          price={product.price}
                          compareAtPrice={product.compareAtPrice}
                          className="text-[12px] font-semibold text-[var(--price)]"
                        />
                      </p>
                    </div>
                    {inCart ? (
                      <span className="flex shrink-0 items-center gap-1.5 rounded-[var(--btn-radius)] bg-[var(--soft-bg)] px-3 py-2 text-[11px] font-bold text-[var(--soft-fg)]">
                        <Check size={14} /> No carrinho
                      </span>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Adicionar ${product.name}`}
                        title={`Adicionar ${product.name}`}
                        onClick={() => addSuggestion(product)}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--btn-radius)] bg-[var(--accent)] text-[var(--btn-fg)] transition-transform hover:-translate-y-0.5"
                      >
                        <Plus size={17} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              onClick={closeSuggestion}
              className="mt-5 w-full rounded-[var(--btn-radius)] border border-[var(--card-border)] bg-[var(--card-bg)] px-4 py-3 text-[12px] font-bold text-[var(--muted)] transition-colors hover:text-[var(--text)]"
            >
              Agora não
            </button>
          </div>
        </div>
      )}

      {/* S9 (D28): modal de ociosidade - bloqueante e por cima de carrinho e
      sugestões. Sozinho ele decide quando aparece: a janela de aviso começa
      em `expiresAt - IDLE_WARNING_MS` e some se a sessão/relógio mudar. */}
      {idle && (activeView === "menu" || activeView === "orders") && (
        <IdleWarning
          table={table}
          accent={accentColor}
          expiresAt={idle.expiresAt}
          keep={idle.keep}
          end={idle.end}
        />
      )}
    </div>
  );
}
