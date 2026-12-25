import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  BarChart3,
  Clock,
  CreditCard,
  Printer,
  Receipt,
  RefreshCw,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { money, type Order } from "./data";
import { Heading, Stat } from "./PanelUi";
import {
  comparePercent,
  buildChannelBreakdown,
  hourLabel,
  paymentMix,
  summarizeSales,
  type ChannelSlice,
  type DailyPoint,
  type HourPoint,
  type MethodSlice,
  type ProductSales,
} from "./lib/analytics";
import { methodLabel } from "./lib/closing";
import {
  fetchBills,
  fetchCashSessions,
  fetchOrdersInRange,
  fetchPaymentTotals,
  fetchPrintSettings,
  fetchReceiptByBill,
  fetchReceipts,
  fetchTeam,
  issueReceiptForBill,
  type Bill,
  type CashSessionHistory,
  type ReceiptRow,
  type TeamMember,
} from "./lib/realdata";
import type { ReceiptData } from "./lib/receipt";
import { ReceiptModal } from "./ReceiptActions";
import { toast } from "./lib/toast";

type Period = 1 | 7 | 30;

const PERIODS: { id: Period; label: string }[] = [
  { id: 1, label: "Hoje" },
  { id: 7, label: "7 dias" },
  { id: 30, label: "30 dias" },
];

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

// Janela atual e a anterior (mesma duração), para comparar faturamento.
const rangeBounds = (days: number, previous = false) => {
  const start = startOfDay(new Date());
  start.setDate(start.getDate() - (days - 1) - (previous ? days : 0));
  const end = startOfDay(new Date());
  end.setDate(end.getDate() + 1 - (previous ? days : 0));
  return { from: start.toISOString(), to: end.toISOString() };
};

const formatMoment = (iso: string | null) => {
  if (!iso) return "--";
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "--";
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const formatClock = (iso: string | null) => {
  if (!iso) return "--:--";
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "--:--";
  return date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
};

// Data/hora local de um timestamp (ms).
const formatMomentMs = (value: number) => {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "--/-- --:--";
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const signedMoney = (value: number) =>
  `${value > 0 ? "+" : value < 0 ? "-" : ""}${money(Math.abs(value))}`;

const pct = (value: number) => `${Math.round(value * 100)}%`;

function Card({
  title,
  hint,
  children,
  action,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-[#e8ece5] bg-white p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[13px] font-bold text-[#293b30]">{title}</h2>
          {hint && <p className="mt-0.5 text-[11px] text-[#9aa59a]">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function EmptyLine({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-[#e3e9df] bg-[#fbfcf9] px-4 py-6 text-center text-[12px] text-[#8c968e]">
      {children}
    </p>
  );
}

function DailyChart({ points }: { points: DailyPoint[] }) {
  const max = Math.max(...points.map((point) => point.revenue), 1);
  const showEvery = points.length > 14 ? 5 : 1;
  return (
    <div className="flex h-44 items-end gap-1.5">
      {points.map((point, index) => {
        const height = point.revenue > 0 ? Math.max(4, Math.round((point.revenue / max) * 100)) : 1;
        const showLabel =
          index === 0 || index === points.length - 1 || (index + 1) % showEvery === 0;
        return (
          <div
            key={point.key}
            className="flex h-full flex-1 flex-col items-center justify-end gap-1.5"
            title={`${point.label}: ${money(point.revenue)} em ${point.bills} conta(s)`}
          >
            <div className="flex w-full flex-1 items-end">
              <div
                className={`w-full rounded-t-[4px] ${
                  point.revenue > 0 ? "bg-[#6f9c74]" : "bg-[#eef2ec]"
                }`}
                style={{ height: `${height}%` }}
              />
            </div>
            <span className="h-3 whitespace-nowrap text-[9px] text-[#9aa59a]">
              {showLabel ? point.label : ""}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function PaymentMix({ mix }: { mix: MethodSlice[] }) {
  if (!mix.length) return <EmptyLine>Nenhum recebimento aprovado neste período.</EmptyLine>;
  return (
    <div className="space-y-3">
      {mix.map((slice) => (
        <div key={slice.method}>
          <div className="mb-1 flex items-center justify-between text-[11px]">
            <span className="font-semibold text-[#4b5f51]">{methodLabel(slice.method)}</span>
            <span className="text-[#7e897f]">
              {money(slice.amount)} <span className="text-[#a8b2a9]">· {pct(slice.share)}</span>
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-[#eef2ec]">
            <div
              className="h-full rounded-full bg-[#7aa27e]"
              style={{ width: `${Math.max(2, Math.round(slice.share * 100))}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function ChannelBreakdown({ channels }: { channels: ChannelSlice[] }) {
  if (!channels.length) return <EmptyLine>Nenhum pedido no período.</EmptyLine>;
  const totalRevenue = channels.reduce((sum, c) => sum + c.revenue, 0);
  return (
    <div className="space-y-3">
      {channels.map((slice) => (
        <div key={slice.channel}>
          <div className="mb-1 flex items-center justify-between text-[11px]">
            <span className="font-semibold text-[#4b5f51]">{slice.label}</span>
            <span className="text-[#7e897f]">
              {money(slice.revenue)}
              <span className="text-[#a8b2a9]">
                · {slice.orders} {slice.orders === 1 ? "pedido" : "pedidos"} · ticket{" "}
                {money(slice.avgTicket)}
                {slice.deliveryFee > 0 ? ` · taxa {money(slice.deliveryFee)}` : ""}
              </span>
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-[#eef2ec]">
            <div
              className="h-full rounded-full bg-[#7aa27e]"
              style={{
                width: `${totalRevenue > 0 ? Math.max(2, Math.round((slice.revenue / totalRevenue) * 100)) : 0}%`,
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function HoursChart({ hours }: { hours: HourPoint[] }) {
  const active = hours.filter((point) => point.orders > 0);
  if (!active.length) return <EmptyLine>Nenhum pedido no período.</EmptyLine>;
  const from = Math.max(0, Math.min(...active.map((point) => point.hour)) - 1);
  const to = Math.min(23, Math.max(...active.map((point) => point.hour)) + 1);
  const visible = hours.slice(from, to + 1);
  const max = Math.max(...visible.map((point) => point.orders), 1);
  return (
    <div className="flex h-36 items-end gap-1">
      {visible.map((point) => {
        const height = point.orders > 0 ? Math.max(5, Math.round((point.orders / max) * 100)) : 1;
        return (
          <div
            key={point.hour}
            className="flex h-full flex-1 flex-col items-center justify-end gap-1"
            title={`${hourLabel(point.hour)}: ${point.orders} pedido(s) · ${money(point.revenue)}`}
          >
            <div className="flex w-full flex-1 items-end">
              <div
                className={`w-full rounded-t-[3px] ${
                  point.orders > 0 ? "bg-[#e0a36a]" : "bg-[#f4f1e9]"
                }`}
                style={{ height: `${height}%` }}
              />
            </div>
            <span className="text-[8px] text-[#a0a99f]">{point.hour}h</span>
          </div>
        );
      })}
    </div>
  );
}

function ProductTable({ products }: { products: ProductSales[] }) {
  if (!products.length) return <EmptyLine>Nenhum item vendido no período.</EmptyLine>;
  const max = Math.max(...products.map((product) => product.quantity), 1);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-[#eef2ec] text-[10px] uppercase tracking-[0.08em] text-[#a0aaa1]">
            <th className="pb-2 font-semibold">Produto</th>
            <th className="pb-2 text-right font-semibold">Qtd</th>
            <th className="pb-2 text-right font-semibold">Receita</th>
          </tr>
        </thead>
        <tbody>
          {products.map((product) => (
            <tr key={product.name} className="border-b border-[#f4f6f2] last:border-0">
              <td className="py-2.5 pr-3 text-[12px] font-semibold text-[#405345]">
                {product.name}
                <div className="mt-1 h-1 w-full max-w-[160px] overflow-hidden rounded-full bg-[#f0f3ee]">
                  <div
                    className="h-full rounded-full bg-[#a8c3a9]"
                    style={{ width: `${Math.round((product.quantity / max) * 100)}%` }}
                  />
                </div>
              </td>
              <td className="py-2.5 text-right text-[12px] text-[#5f7163]">{product.quantity}</td>
              <td className="py-2.5 text-right text-[12px] font-bold text-[#293b30]">
                {money(product.revenue)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SessionRow({
  session,
  names,
}: {
  session: CashSessionHistory;
  names: Map<string, string>;
}) {
  const difference = session.difference ?? 0;
  const state =
    session.status === "aberta"
      ? { label: "Aberto", className: "bg-[#fff9ec] text-[#9a6c11]" }
      : difference === 0
        ? { label: "Conferido", className: "bg-[#f3f9ef] text-[#315e40]" }
        : difference > 0
          ? { label: "Sobra", className: "bg-[#eaf3fb] text-[#3f6f9a]" }
          : { label: "Falta", className: "bg-[#fdeee8] text-[#bd6a4d]" };

  return (
    <li className="grid gap-2 border-b border-[#f1f4ef] py-3 last:border-0 sm:grid-cols-[1.2fr_1fr_1fr_auto] sm:items-center">
      <div>
        <p className="text-[12px] font-bold text-[#33483a]">
          {formatMoment(session.openedAt)} →{" "}
          {session.closedAt ? formatClock(session.closedAt) : "agora"}
        </p>
        <p className="mt-0.5 text-[10px] text-[#9aa59a]">
          Abriu: {session.openedBy ? (names.get(session.openedBy) ?? "Equipe") : "—"}
          {session.closedBy ? ` · Fechou: ${names.get(session.closedBy) ?? "Equipe"}` : ""}
        </p>
      </div>
      <div className="text-[11px] text-[#7e897f]">
        <p>Fundo {money(session.openingAmount)}</p>
        <p>Esperado {session.expectedAmount == null ? "—" : money(session.expectedAmount)}</p>
      </div>
      <div className="text-[11px] text-[#7e897f]">
        <p>Contado {session.countedAmount == null ? "—" : money(session.countedAmount)}</p>
        <p className={difference === 0 ? "" : "font-semibold text-[#a4513a]"}>
          Diferença {session.difference == null ? "—" : signedMoney(difference)}
        </p>
      </div>
      <span
        className={`justify-self-start rounded-full px-2.5 py-1 text-[10px] font-bold sm:justify-self-end ${state.className}`}
      >
        {state.label}
      </span>
    </li>
  );
}

export default function Finance({
  restaurantId,
  restaurantName,
  selfId,
  go,
}: {
  restaurantId: string;
  restaurantName: string;
  selfId: string;
  go?: (destination: string) => void;
}) {
  const [days, setDays] = useState<Period>(7);
  const [version, setVersion] = useState(0);
  const [bills, setBills] = useState<Bill[]>([]);
  const [previousBills, setPreviousBills] = useState<Bill[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [payments, setPayments] = useState<Record<string, number>>({});
  const [sessions, setSessions] = useState<CashSessionHistory[]>([]);
  const [cashUnavailable, setCashUnavailable] = useState(false);
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [paperWidth, setPaperWidth] = useState<58 | 80>(80);
  // Recibo funcional (spec 2026-12-24): a lista mostra "Recibo" (quando há o
  // guardado) ou "Emitir recibo" (quando não há); o modal cuida dos 3 formatos.
  const [receipts, setReceipts] = useState<ReceiptRow[]>([]);
  const [receiptModal, setReceiptModal] = useState<ReceiptData | null>(null);
  const [emitting, setEmitting] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    const range = rangeBounds(days);
    const previous = rangeBounds(days, true);
    void Promise.all([
      fetchBills(restaurantId, range),
      fetchBills(restaurantId, previous),
      fetchOrdersInRange(restaurantId, range),
      fetchPaymentTotals(restaurantId, range),
      fetchCashSessions(restaurantId, range),
      fetchTeam(restaurantId, selfId),
    ]).then(([currentBills, pastBills, currentOrders, totals, cash, members]) => {
      if (cancelled) return;
      if (currentBills === null) {
        setError("Não foi possível carregar as contas do período. Tente novamente.");
        setBills([]);
        setPreviousBills([]);
      } else {
        setBills(currentBills);
        setPreviousBills(pastBills ?? []);
      }
      setOrders(currentOrders);
      setPayments(totals);
      setSessions(cash.rows);
      setCashUnavailable(cash.unavailable);
      setTeam(members);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [restaurantId, selfId, days, version]);

  // Recibos guardados + largura do papel (preferência persistida). Independentes
  // do período: fetchReceipts traz os mais recentes; o map casa conta → recibo.
  useEffect(() => {
    let alive = true;
    void fetchReceipts(restaurantId).then((rows) => {
      if (alive) setReceipts(rows);
    });
    void fetchPrintSettings(restaurantId).then((settings) => {
      if (alive && settings) setPaperWidth(settings.paperWidth);
    });
    return () => {
      alive = false;
    };
  }, [restaurantId, version]);

  const receiptMap = useMemo(() => {
    const map = new Map<string, ReceiptRow>();
    for (const row of receipts) if (row.billId) map.set(row.billId, row);
    return map;
  }, [receipts]);

  const summary = useMemo(() => summarizeSales(bills, orders, days), [bills, orders, days]);
  const mix = useMemo(() => paymentMix(payments), [payments]);
  const previousRevenue = useMemo(
    () =>
      previousBills
        .filter((bill) => bill.status === "quitada")
        .reduce((sum, bill) => sum + bill.paidAmount, 0),
    [previousBills],
  );
  const delta = comparePercent(summary.revenue, previousRevenue);
  const topProducts = summary.products.slice(0, 8);
  const channels = useMemo(() => buildChannelBreakdown(orders), [orders]);
  const names = useMemo(
    () => new Map(team.map((member) => [member.userId, member.name || member.email])),
    [team],
  );
  const closedSessions = sessions.filter((session) => session.status === "fechada");
  const openSession = sessions.find((session) => session.status === "aberta") ?? null;
  const totalDifference = closedSessions.reduce(
    (sum, session) => sum + (session.difference ?? 0),
    0,
  );

  // Emissão sob demanda (spec 2026-12-24): conta antiga ainda sem recibo
  // guardado — emite, recarrega o snapshot e abre o modal (os 3 formatos moram
  // em ReceiptActions; aqui só disparamos).
  const emitReceipt = async (bill: Bill) => {
    setEmitting(bill.id);
    const issued = await issueReceiptForBill(bill.id);
    setEmitting(null);
    if (!issued) {
      toast("Não foi possível emitir o recibo.", "error");
      return;
    }
    const row = await fetchReceiptByBill(bill.id);
    if (row) {
      setReceipts((current) => [
        row,
        ...current.filter((existing) => existing.billId !== row.billId),
      ]);
      setReceiptModal(row.receipt);
    }
  };

  const deltaDetail =
    delta === null
      ? "Sem base no período anterior"
      : `${delta >= 0 ? "+" : ""}${String(delta).replace(".", ",")}% vs. ${days} dia(s) anterior(es)`;

  return (
    <div>
      <Heading
        eyebrow="GESTÃO / FINANCEIRO"
        title="Financeiro & análise"
        description="Faturamento, ticket médio, produtos, horários de pico e conferência do caixa."
        action={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setVersion((value) => value + 1)}
              className="btn-secondary h-10 gap-2 px-4 text-[12px]"
              aria-label="Atualizar análise financeira"
            >
              <RefreshCw size={15} /> Atualizar
            </button>
            {go && (
              <button
                type="button"
                onClick={() => go("/app/fechamento")}
                className="btn-primary h-10 gap-2 px-4 text-[12px]"
              >
                <Wallet size={15} /> Operação de caixa
              </button>
            )}
          </div>
        }
      />

      <div className="mb-6 flex flex-wrap gap-1 rounded-xl border border-[#e8ece5] bg-white p-1 sm:inline-flex">
        {PERIODS.map((period) => (
          <button
            key={period.id}
            type="button"
            aria-pressed={days === period.id}
            onClick={() => setDays(period.id)}
            className={`rounded-lg px-4 py-2 text-[12px] font-bold transition ${
              days === period.id
                ? "bg-[#315e40] text-white"
                : "text-[#6f7f73] hover:bg-[#f3f7f0] hover:text-[#315e40]"
            }`}
          >
            {period.label}
          </button>
        ))}
      </div>

      {error && (
        <div
          role="alert"
          className="mb-5 flex items-center gap-2 rounded-xl border border-[#f0d7ce] bg-[#fdf3ef] px-4 py-3 text-[12px] font-semibold text-[#a4513a]"
        >
          <AlertTriangle size={15} /> {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-[#e8ece5] bg-white p-10 text-center text-[12px] text-[#8c968e]">
          Carregando análise…
        </div>
      ) : (
        <>
          <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat
              label="Faturamento"
              value={money(summary.revenue)}
              detail={deltaDetail}
              icon={TrendingUp}
            />
            <Stat
              label="Contas quitadas"
              value={String(summary.paidBills)}
              detail={`Ticket médio de ${money(summary.avgTicket)}`}
              icon={Receipt}
              tone="blue"
            />
            <Stat
              label="Em aberto agora"
              value={money(summary.openAmount)}
              detail={`${summary.openBills} conta(s) aguardando fechamento`}
              icon={Clock}
              tone="orange"
            />
            <Stat
              label="Itens vendidos"
              value={String(summary.itemsSold)}
              detail={`${summary.cancelledBills} conta(s) cancelada(s)`}
              icon={Users}
            />
          </div>

          <div className="mb-6 grid gap-4 lg:grid-cols-[1.35fr_1fr]">
            <Card title="Faturamento por dia" hint={`Contas quitadas nos últimos ${days} dia(s)`}>
              <DailyChart points={summary.daily} />
            </Card>
            <Card title="Formas de pagamento" hint="Recebimentos aprovados no período">
              <PaymentMix mix={mix} />
            </Card>
          </div>

          {/* Canal de venda (Fase 3 item 4): Salão / Delivery / Retirada */}
          <Card
            title="Canais de venda"
            hint={`Pedidos ${days === 1 ? "hoje" : `nos últimos ${days} dias`} por tipo`}
          >
            <ChannelBreakdown channels={channels} />
          </Card>

          <div className="mb-6 grid gap-4 lg:grid-cols-2">
            <Card title="Produtos mais vendidos" hint="Por quantidade vendida">
              <ProductTable products={topProducts} />
            </Card>
            <Card title="Horários de pico" hint="Pedidos por hora do dia">
              <HoursChart hours={summary.hours} />
            </Card>
          </div>

          <Card
            title="Contas do período"
            hint="Contas do período selecionado, com recibo numerado e 2ª via"
          >
            {bills.length === 0 ? (
              <EmptyLine>Nenhuma conta no período selecionado.</EmptyLine>
            ) : (
              <ul className="divide-y divide-[#eef2eb]">
                {bills.map((bill) => {
                  const hasReceipt = receiptMap.has(bill.id);
                  const cancelled = bill.status === "cancelled";
                  const isEmitting = emitting === bill.id;
                  return (
                    <li key={bill.id} className="flex flex-wrap items-center gap-3 py-3">
                      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#f3f7f0] text-[#5f7a63]">
                        <Receipt size={15} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[12px] font-bold text-[#315e40]">
                          {bill.table ? `Mesa ${bill.table}` : "Balcão"}
                          {bill.customerName ? ` · ${bill.customerName}` : ""}
                        </p>
                        <p className="text-[11px] text-[#8c968e]">
                          {formatMomentMs(bill.createdAt)} ·{" "}
                          {bill.methods.length
                            ? bill.methods.map(methodLabel).join(", ")
                            : "sem pagamento"}
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
                          bill.status === "quitada"
                            ? "bg-[#eaf4e5] text-[#50804b]"
                            : bill.status === "cancelled"
                              ? "bg-[#fdeee8] text-[#b26447]"
                              : "bg-[#fff4dd] text-[#8a6420]"
                        }`}
                      >
                        {bill.status === "quitada"
                          ? "Quitada"
                          : bill.status === "cancelled"
                            ? "Cancelada"
                            : "Aberta"}
                      </span>
                      <span className="w-[92px] text-right text-[12px] font-bold text-[#26382d]">
                        {money(bill.total)}
                      </span>
                      {/* Contas canceladas seguem sem recibo (histórico intacto). */}
                      {!cancelled && (
                        <button
                          type="button"
                          onClick={() => {
                            const row = receiptMap.get(bill.id);
                            if (row) setReceiptModal(row.receipt);
                            else void emitReceipt(bill);
                          }}
                          disabled={isEmitting}
                          className="btn-secondary h-9 gap-1.5 px-3 text-[11px] disabled:opacity-40"
                        >
                          <Printer size={13} />
                          {isEmitting ? "Emitindo..." : hasReceipt ? "Recibo" : "Emitir recibo"}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <div className="mt-6">
            <Card
              title="Caixa & conferência"
              hint="Abertura, fundo de troco, valores conferidos e diferenças"
              action={
                <span className="rounded-full bg-[#f5f8f2] px-3 py-1 text-[10px] font-bold text-[#5f7a63]">
                  {closedSessions.length} fechado(s)
                </span>
              }
            >
              {cashUnavailable ? (
                <EmptyLine>
                  Caixa do dia indisponível: aplique a migração{" "}
                  <code>23_caixa_e_fechamento.sql</code> para ver as sessões aqui.
                </EmptyLine>
              ) : (
                <>
                  <div className="mb-4 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-xl bg-[#f7faf5] px-4 py-3">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#9aa59a]">
                        Caixa agora
                      </p>
                      <p className="mt-1 text-[13px] font-bold text-[#33483a]">
                        {openSession ? "Aberto" : "Fechado"}
                      </p>
                      <p className="text-[10px] text-[#8c968e]">
                        {openSession
                          ? `desde ${formatMoment(openSession.openedAt)}`
                          : "Sem sessão aberta"}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#f7faf5] px-4 py-3">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#9aa59a]">
                        Diferença acumulada
                      </p>
                      <p
                        className={`mt-1 text-[13px] font-bold ${
                          totalDifference === 0 ? "text-[#33483a]" : "text-[#a4513a]"
                        }`}
                      >
                        {signedMoney(totalDifference)}
                      </p>
                      <p className="text-[10px] text-[#8c968e]">
                        Sobra (+) ou falta (−) na conferência
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#f7faf5] px-4 py-3">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#9aa59a]">
                        Fechados no período
                      </p>
                      <p className="mt-1 text-[13px] font-bold text-[#33483a]">
                        {closedSessions.length}
                      </p>
                      <p className="text-[10px] text-[#8c968e]">
                        {money(
                          closedSessions.reduce(
                            (sum, session) => sum + (session.countedAmount ?? 0),
                            0,
                          ),
                        )}{" "}
                        contados
                      </p>
                    </div>
                  </div>

                  {sessions.length === 0 ? (
                    <EmptyLine>
                      Nenhum caixa aberto ou fechado neste período.
                      {go && (
                        <button
                          type="button"
                          onClick={() => go("/app/fechamento")}
                          className="mt-3 block w-full text-[11px] font-bold text-[#315e40] underline"
                        >
                          Abrir a operação de caixa
                        </button>
                      )}
                    </EmptyLine>
                  ) : (
                    <ul>
                      {sessions.map((session) => (
                        <SessionRow key={session.id} session={session} names={names} />
                      ))}
                    </ul>
                  )}
                </>
              )}
            </Card>
          </div>

          <div className="mt-5 flex flex-wrap gap-3 text-[11px] text-[#9aa59a]">
            <span className="inline-flex items-center gap-1">
              <ArrowUpRight size={12} /> Sobra na conferência
            </span>
            <span className="inline-flex items-center gap-1">
              <ArrowDownRight size={12} /> Falta na conferência
            </span>
            <span className="inline-flex items-center gap-1">
              <Banknote size={12} /> Dinheiro é o único valor que entra na gaveta
            </span>
            <span className="inline-flex items-center gap-1">
              <CreditCard size={12} /> Cartão/Pix/vale entram nos totais por forma
            </span>
            <span className="inline-flex items-center gap-1">
              <BarChart3 size={12} /> Contas quitadas alimentam o faturamento
            </span>
          </div>
        </>
      )}

      {receiptModal && (
        <ReceiptModal
          receipt={receiptModal}
          paperWidth={paperWidth}
          onClose={() => setReceiptModal(null)}
        />
      )}
    </div>
  );
}
