import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  BarChart3,
  Calendar,
  ChevronDown,
  Clock,
  CreditCard,
  Download,
  Flame,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  Sparkles,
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
  buildCsv,
  buildPeriodBounds,
  downloadCsv,
  toDateInputValue,
  type PeriodPreset,
} from "./lib/financeExport";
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

const PERIODS: { id: PeriodPreset; label: string }[] = [
  { id: "1d", label: "Hoje" },
  { id: "7d", label: "7 dias" },
  { id: "30d", label: "30 dias" },
  { id: "month", label: "Mês atual" },
  { id: "prev_month", label: "Mês passado" },
  { id: "custom", label: "Personalizado" },
];

type BillFilter = "all" | "quitada" | "aberta" | "cancelled";

const BILLS_PAGE_SIZE = 20;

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

const formatBrDecimal = (value: number) => value.toFixed(2).replace(".", ",");

const signedMoney = (value: number) =>
  `${value > 0 ? "+" : value < 0 ? "-" : ""}${money(Math.abs(value))}`;

const pct = (value: number) => `${Math.round(value * 100)}%`;

function Card({
  title,
  hint,
  children,
  action,
  className = "",
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-2xl border border-[#e6ece4] bg-white p-5 shadow-[0_1px_2px_rgba(20,40,25,0.03)] ${className}`}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[13px] font-extrabold tracking-[-0.01em] text-[#24372b]">{title}</h2>
          {hint && <p className="mt-0.5 text-[11px] text-[#8f9c91]">{hint}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function EmptyLine({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-[#e1e8de] bg-[#fafcf9] px-4 py-6 text-center text-[12px] text-[#839185]">
      {children}
    </p>
  );
}

function InsightPill({
  label,
  value,
  sub,
  icon: Icon,
}: {
  label: string;
  value: string;
  sub: string;
  icon: typeof Sparkles;
}) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-[#e6ece4] bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(20,40,25,0.02)]">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f1f6ee] text-[#315e40]">
        <Icon size={16} />
      </span>
      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#8b988d]">{label}</p>
        <p className="mt-0.5 truncate text-[14px] font-extrabold tabular-nums text-[#1f3326]">
          {value}
        </p>
        <p className="truncate text-[11px] text-[#7c8a7e]">{sub}</p>
      </div>
    </div>
  );
}

function DailyChart({ points }: { points: DailyPoint[] }) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const max = Math.max(...points.map((point) => point.revenue), 1);
  const showEvery = points.length > 20 ? 6 : points.length > 12 ? 3 : 1;
  const activePoint =
    points.find((p) => p.key === selectedKey) ??
    [...points].sort((a, b) => b.revenue - a.revenue)[0] ??
    null;

  return (
    <div>
      {activePoint && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#f5f9f3] px-3.5 py-2 text-[11px]">
          <span className="font-bold text-[#2b4a35]">
            {selectedKey ? `Dia ${activePoint.label}` : `Pico: ${activePoint.label}`}
          </span>
          <span className="font-extrabold tabular-nums text-[#1f3b2a]">
            {money(activePoint.revenue)}{" "}
            <span className="font-semibold text-[#6f8272]">
              · {activePoint.bills} {activePoint.bills === 1 ? "conta" : "contas"}
            </span>
          </span>
        </div>
      )}
      <div className="flex h-44 items-end gap-1 sm:gap-1.5">
        {points.map((point, index) => {
          const height =
            point.revenue > 0 ? Math.max(5, Math.round((point.revenue / max) * 100)) : 2;
          const showLabel =
            index === 0 || index === points.length - 1 || (index + 1) % showEvery === 0;
          const isSelected = activePoint?.key === point.key;
          return (
            <button
              key={point.key}
              type="button"
              onMouseEnter={() => setSelectedKey(point.key)}
              onFocus={() => setSelectedKey(point.key)}
              onClick={() => setSelectedKey(point.key)}
              aria-label={`${point.label}: ${money(point.revenue)} em ${point.bills} conta(s)`}
              className="group flex h-full flex-1 flex-col items-center justify-end gap-1.5 focus:outline-none"
            >
              <div className="flex w-full flex-1 items-end">
                <div
                  className={`w-full rounded-t-[5px] transition-all duration-150 ${
                    point.revenue <= 0
                      ? "bg-[#edf1eb]"
                      : isSelected
                        ? "bg-[#2f6041]"
                        : "bg-[#6f9c74] group-hover:bg-[#3f7a53]"
                  }`}
                  style={{ height: `${height}%` }}
                />
              </div>
              <span
                className={`h-3 whitespace-nowrap text-[9px] tabular-nums ${
                  isSelected ? "font-bold text-[#1f3b2a]" : "text-[#9aa59a]"
                }`}
              >
                {showLabel ? point.label : ""}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function PaymentMix({ mix }: { mix: MethodSlice[] }) {
  if (!mix.length) return <EmptyLine>Nenhum recebimento aprovado neste período.</EmptyLine>;
  return (
    <div className="space-y-3.5">
      {mix.map((slice) => (
        <div key={slice.method}>
          <div className="mb-1.5 flex items-center justify-between text-[11px]">
            <span className="font-bold text-[#384d3f]">{methodLabel(slice.method)}</span>
            <span className="tabular-nums text-[#5f7263]">
              <strong className="text-[#24372b]">{money(slice.amount)}</strong>{" "}
              <span className="text-[#95a297]">· {pct(slice.share)}</span>
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-[#eef2ec]">
            <div
              className="h-full rounded-full bg-[#52855f] transition-all"
              style={{ width: `${Math.max(3, Math.round(slice.share * 100))}%` }}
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
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {channels.map((slice) => {
        const share = totalRevenue > 0 ? slice.revenue / totalRevenue : 0;
        return (
          <div
            key={slice.channel}
            className="rounded-xl border border-[#ebf0e8] bg-[#fbfcfa] p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-extrabold text-[#2a4031]">{slice.label}</span>
              <span className="rounded-full bg-[#eaf3e7] px-2 py-0.5 text-[10px] font-bold tabular-nums text-[#315e40]">
                {pct(share)}
              </span>
            </div>
            <p className="mt-2 text-[20px] font-extrabold tabular-nums text-[#1f3326]">
              {money(slice.revenue)}
            </p>
            <p className="mt-1 text-[11px] tabular-nums text-[#7a897c]">
              {slice.orders} {slice.orders === 1 ? "pedido" : "pedidos"} · ticket{" "}
              {money(slice.avgTicket)}
              {slice.deliveryFee > 0 ? ` · taxa ${money(slice.deliveryFee)}` : ""}
            </p>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#e9eee7]">
              <div
                className="h-full rounded-full bg-[#5b8e67]"
                style={{ width: `${Math.max(2, Math.round(share * 100))}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function HoursChart({ hours }: { hours: HourPoint[] }) {
  const [selectedHour, setSelectedHour] = useState<number | null>(null);
  const active = hours.filter((point) => point.orders > 0);
  if (!active.length) return <EmptyLine>Nenhum pedido no período.</EmptyLine>;
  const from = Math.max(0, Math.min(...active.map((point) => point.hour)) - 1);
  const to = Math.min(23, Math.max(...active.map((point) => point.hour)) + 1);
  const visible = hours.slice(from, to + 1);
  const max = Math.max(...visible.map((point) => point.orders), 1);
  const current =
    visible.find((p) => p.hour === selectedHour) ??
    [...visible].sort((a, b) => b.orders - a.orders)[0];

  return (
    <div>
      {current && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#fdf6ec] px-3.5 py-2 text-[11px]">
          <span className="font-bold text-[#8a5b19]">
            {selectedHour !== null
              ? `Horário ${hourLabel(current.hour)}`
              : `Pico: ${hourLabel(current.hour)}`}
          </span>
          <span className="font-extrabold tabular-nums text-[#6d4510]">
            {current.orders} {current.orders === 1 ? "pedido" : "pedidos"}{" "}
            <span className="font-semibold text-[#9e7642]">· {money(current.revenue)}</span>
          </span>
        </div>
      )}
      <div className="flex h-36 items-end gap-1">
        {visible.map((point) => {
          const height = point.orders > 0 ? Math.max(6, Math.round((point.orders / max) * 100)) : 2;
          const isSelected = current?.hour === point.hour;
          return (
            <button
              key={point.hour}
              type="button"
              onMouseEnter={() => setSelectedHour(point.hour)}
              onFocus={() => setSelectedHour(point.hour)}
              onClick={() => setSelectedHour(point.hour)}
              aria-label={`${hourLabel(point.hour)}: ${point.orders} pedido(s) · ${money(point.revenue)}`}
              className="group flex h-full flex-1 flex-col items-center justify-end gap-1 focus:outline-none"
            >
              <div className="flex w-full flex-1 items-end">
                <div
                  className={`w-full rounded-t-[4px] transition-all ${
                    point.orders <= 0
                      ? "bg-[#f3efe7]"
                      : isSelected
                        ? "bg-[#c87d35]"
                        : "bg-[#e0a36a] group-hover:bg-[#d18d4c]"
                  }`}
                  style={{ height: `${height}%` }}
                />
              </div>
              <span
                className={`text-[9px] tabular-nums ${
                  isSelected ? "font-bold text-[#8a5b19]" : "text-[#9ca69d]"
                }`}
              >
                {point.hour}h
              </span>
            </button>
          );
        })}
      </div>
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
          <tr className="border-b border-[#eef2ec] text-[10px] uppercase tracking-[0.08em] text-[#95a196]">
            <th className="pb-2 font-semibold">#</th>
            <th className="pb-2 font-semibold">Produto</th>
            <th className="pb-2 text-right font-semibold">Qtd</th>
            <th className="pb-2 text-right font-semibold">Receita</th>
          </tr>
        </thead>
        <tbody>
          {products.map((product, index) => (
            <tr key={product.name} className="border-b border-[#f4f6f2] last:border-0">
              <td className="w-7 py-2.5 pr-2 text-[11px] font-bold tabular-nums text-[#98a499]">
                {index + 1}
              </td>
              <td className="py-2.5 pr-3 text-[12px] font-semibold text-[#33483a]">
                {product.name}
                <div className="mt-1 h-1.5 w-full max-w-[180px] overflow-hidden rounded-full bg-[#eef2ec]">
                  <div
                    className="h-full rounded-full bg-[#6d9d75]"
                    style={{ width: `${Math.round((product.quantity / max) * 100)}%` }}
                  />
                </div>
              </td>
              <td className="py-2.5 text-right text-[12px] tabular-nums text-[#5b6f5f]">
                {product.quantity}
              </td>
              <td className="py-2.5 text-right text-[12px] font-extrabold tabular-nums text-[#24372b]">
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
        <p className="mt-0.5 text-[10px] text-[#8f9c91]">
          Abriu: {session.openedBy ? (names.get(session.openedBy) ?? "Equipe") : "—"}
          {session.closedBy ? ` · Fechou: ${names.get(session.closedBy) ?? "Equipe"}` : ""}
        </p>
      </div>
      <div className="text-[11px] tabular-nums text-[#718274]">
        <p>Fundo {money(session.openingAmount)}</p>
        <p>Esperado {session.expectedAmount == null ? "—" : money(session.expectedAmount)}</p>
      </div>
      <div className="text-[11px] tabular-nums text-[#718274]">
        <p>Contado {session.countedAmount == null ? "—" : money(session.countedAmount)}</p>
        <p
          className={`inline-flex items-center gap-1 ${
            difference === 0
              ? ""
              : difference > 0
                ? "font-semibold text-[#3f6f9a]"
                : "font-semibold text-[#a4513a]"
          }`}
        >
          {difference > 0 && <ArrowUpRight size={12} />}
          {difference < 0 && <ArrowDownRight size={12} />}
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
  const [preset, setPreset] = useState<PeriodPreset>("7d");
  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return toDateInputValue(d);
  });
  const [customTo, setCustomTo] = useState(() => toDateInputValue(new Date()));
  const [exportOpen, setExportOpen] = useState(false);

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
  const [receipts, setReceipts] = useState<ReceiptRow[]>([]);
  const [receiptModal, setReceiptModal] = useState<ReceiptData | null>(null);
  const [emitting, setEmitting] = useState<string | null>(null);

  // Filtros e paginação da lista de contas
  const [billSearch, setBillSearch] = useState("");
  const [billStatus, setBillStatus] = useState<BillFilter>("all");
  const [billMethod, setBillMethod] = useState<string>("all");
  const [visibleBills, setVisibleBills] = useState(BILLS_PAGE_SIZE);

  const periodBounds = useMemo(
    () => buildPeriodBounds(preset, customFrom, customTo),
    [preset, customFrom, customTo],
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    const range = { from: periodBounds.current.from, to: periodBounds.current.to };
    const previous = periodBounds.previous;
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
  }, [restaurantId, selfId, periodBounds.current.from, periodBounds.current.to, periodBounds.previous.from, periodBounds.previous.to, version]);

  useEffect(() => {
    setVisibleBills(BILLS_PAGE_SIZE);
  }, [preset, customFrom, customTo, billSearch, billStatus, billMethod]);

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

  const summary = useMemo(
    () =>
      summarizeSales(bills, orders, periodBounds.current.days, periodBounds.current.endDate),
    [bills, orders, periodBounds.current.days, periodBounds.current.endDate],
  );
  const mix = useMemo(() => paymentMix(payments), [payments]);
  const previousRevenue = useMemo(
    () =>
      previousBills
        .filter((bill) => bill.status === "quitada")
        .reduce((sum, bill) => sum + bill.paidAmount, 0),
    [previousBills],
  );
  const delta = comparePercent(summary.revenue, previousRevenue);
  const topProducts = summary.products.slice(0, 10);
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

  // Destaques automáticos (Insights)
  const bestDay = useMemo(() => {
    const withSales = summary.daily.filter((d) => d.revenue > 0);
    if (!withSales.length) return null;
    return withSales.reduce((best, cur) => (cur.revenue > best.revenue ? cur : best));
  }, [summary.daily]);
  const peakHour = useMemo(() => {
    const withOrders = summary.hours.filter((h) => h.orders > 0);
    if (!withOrders.length) return null;
    return withOrders.reduce((best, cur) => (cur.orders > best.orders ? cur : best));
  }, [summary.hours]);
  const topChannel = useMemo(
    () => (channels.length ? [...channels].sort((a, b) => b.revenue - a.revenue)[0] : null),
    [channels],
  );
  const topMethod = mix[0] ?? null;

  const availableMethods = useMemo(() => {
    const set = new Set<string>();
    for (const bill of bills) {
      for (const m of bill.methods) set.add(m);
    }
    return [...set];
  }, [bills]);

  const filteredBills = useMemo(() => {
    const needle = billSearch.trim().toLowerCase();
    return bills.filter((bill) => {
      if (billStatus !== "all" && bill.status !== billStatus) return false;
      if (billMethod !== "all" && !bill.methods.includes(billMethod)) return false;
      if (needle) {
        const hay = `${bill.table ? `mesa ${bill.table}` : "balcão"} ${bill.customerName ?? ""} ${bill.methods.map(methodLabel).join(" ")}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [bills, billStatus, billMethod, billSearch]);

  const shownBills = filteredBills.slice(0, visibleBills);

  const exportCsv = (kind: "bills" | "products" | "cash") => {
    setExportOpen(false);
    const stamp = toDateInputValue(new Date());
    if (kind === "bills") {
      const csv = buildCsv(
        ["Data", "Origem", "Cliente", "Status", "Formas", "Total (R$)", "Pago (R$)"],
        filteredBills.map((b) => [
          formatMomentMs(b.createdAt),
          b.table ? `Mesa ${b.table}` : "Balcão",
          b.customerName ?? "",
          b.status === "quitada" ? "Quitada" : b.status === "cancelled" ? "Cancelada" : "Aberta",
          b.methods.map(methodLabel).join(", "),
          formatBrDecimal(b.total),
          formatBrDecimal(b.paidAmount),
        ]),
      );
      downloadCsv(`contas-${stamp}.csv`, csv);
      toast(`${filteredBills.length} conta(s) exportada(s) em CSV.`);
      return;
    }
    if (kind === "products") {
      const csv = buildCsv(
        ["Produto", "Quantidade", "Receita (R$)"],
        summary.products.map((p) => [p.name, p.quantity, formatBrDecimal(p.revenue)]),
      );
      downloadCsv(`produtos-vendidos-${stamp}.csv`, csv);
      toast(`${summary.products.length} produto(s) exportado(s) em CSV.`);
      return;
    }
    const csv = buildCsv(
      ["Abertura", "Fechamento", "Status", "Fundo (R$)", "Esperado (R$)", "Contado (R$)", "Diferença (R$)"],
      sessions.map((s) => [
        formatMoment(s.openedAt),
        s.closedAt ? formatMoment(s.closedAt) : "Aberto",
        s.status,
        formatBrDecimal(s.openingAmount),
        s.expectedAmount == null ? "" : formatBrDecimal(s.expectedAmount),
        s.countedAmount == null ? "" : formatBrDecimal(s.countedAmount),
        s.difference == null ? "" : formatBrDecimal(s.difference),
      ]),
    );
    downloadCsv(`fechamento-caixa-${stamp}.csv`, csv);
    toast(`${sessions.length} sessão(ões) exportada(s) em CSV.`);
  };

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
      : `${delta >= 0 ? "+" : ""}${String(delta).replace(".", ",")}% vs. período anterior`;

  return (
    <div>
      <Heading
        eyebrow="GESTÃO / FINANCEIRO"
        title="Financeiro & análise"
        description={`Painel executivo de vendas, canais, produtos, pico e caixa · ${periodBounds.current.label}.`}
        action={
          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <button
                type="button"
                onClick={() => setExportOpen((v) => !v)}
                className="btn-secondary h-10 gap-2 px-4 text-[12px]"
                aria-expanded={exportOpen}
                aria-haspopup="menu"
              >
                <Download size={15} /> Exportar CSV <ChevronDown size={14} />
              </button>
              {exportOpen && (
                <div
                  role="menu"
                  className="absolute right-0 z-20 mt-1.5 w-48 overflow-hidden rounded-xl border border-[#e3eae1] bg-white py-1 shadow-lg"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => exportCsv("bills")}
                    className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-[12px] font-semibold text-[#2d4335] hover:bg-[#f3f7f0]"
                  >
                    <Receipt size={14} /> Contas filtradas
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => exportCsv("products")}
                    className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-[12px] font-semibold text-[#2d4335] hover:bg-[#f3f7f0]"
                  >
                    <BarChart3 size={14} /> Produtos vendidos
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => exportCsv("cash")}
                    className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-[12px] font-semibold text-[#2d4335] hover:bg-[#f3f7f0]"
                  >
                    <Banknote size={14} /> Sessões de caixa
                  </button>
                </div>
              )}
            </div>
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

      {/* Barra de períodos */}
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-1 rounded-xl border border-[#e6ece4] bg-white p-1">
          {PERIODS.map((period) => (
            <button
              key={period.id}
              type="button"
              aria-pressed={preset === period.id}
              onClick={() => setPreset(period.id)}
              className={`rounded-lg px-3.5 py-2 text-[12px] font-bold transition ${
                preset === period.id
                  ? "bg-[#315e40] text-white"
                  : "text-[#637466] hover:bg-[#f3f7f0] hover:text-[#315e40]"
              }`}
            >
              {period.label}
            </button>
          ))}
        </div>

        {preset === "custom" && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#e6ece4] bg-white px-3 py-1.5 text-[12px]">
            <Calendar size={14} className="text-[#5c7862]" />
            <input
              type="date"
              aria-label="Data inicial"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="bg-transparent font-semibold text-[#293b30] outline-none"
            />
            <span className="text-[#9aa59a]">até</span>
            <input
              type="date"
              aria-label="Data final"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="bg-transparent font-semibold text-[#293b30] outline-none"
            />
          </div>
        )}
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
        <div className="rounded-2xl border border-[#e6ece4] bg-white p-10 text-center text-[12px] text-[#8c968e]">
          Carregando análise…
        </div>
      ) : (
        <>
          {/* KPIs principais */}
          <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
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

          {/* Destaques executivos */}
          <div className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <InsightPill
              icon={Sparkles}
              label="Melhor dia"
              value={bestDay ? bestDay.label : "—"}
              sub={bestDay ? `${money(bestDay.revenue)} · ${bestDay.bills} conta(s)` : "Sem vendas"}
            />
            <InsightPill
              icon={Flame}
              label="Horário de pico"
              value={peakHour ? hourLabel(peakHour.hour) : "—"}
              sub={peakHour ? `${peakHour.orders} pedido(s)` : "Sem movimento"}
            />
            <InsightPill
              icon={BarChart3}
              label="Canal líder"
              value={topChannel ? topChannel.label : "—"}
              sub={topChannel ? money(topChannel.revenue) : "Sem pedidos"}
            />
            <InsightPill
              icon={CreditCard}
              label="Pagamento líder"
              value={topMethod ? methodLabel(topMethod.method) : "—"}
              sub={topMethod ? `${pct(topMethod.share)} do recebido` : "Sem recebimentos"}
            />
          </div>

          {/* Faturamento + Mix */}
          <div className="mb-6 grid gap-4 lg:grid-cols-[1.45fr_1fr]">
            <Card
              title="Faturamento por dia"
              hint={`Toque ou passe o mouse nas barras · ${periodBounds.current.days} dia(s)`}
            >
              <DailyChart points={summary.daily} />
            </Card>
            <Card title="Formas de pagamento" hint="Recebimentos aprovados no período">
              <PaymentMix mix={mix} />
            </Card>
          </div>

          {/* Canais de venda */}
          <Card
            title="Canais de venda"
            hint={`Participação de cada canal · ${periodBounds.current.label}`}
            className="mb-6"
          >
            <ChannelBreakdown channels={channels} />
          </Card>

          {/* Produtos + Horários de pico */}
          <div className="mb-6 grid gap-4 lg:grid-cols-2">
            <Card title="Produtos mais vendidos" hint="Top 10 por quantidade vendida">
              <ProductTable products={topProducts} />
            </Card>
            <Card
              title="Horários de pico"
              hint="Toque ou passe o mouse nas barras para ver o detalhe"
            >
              <HoursChart hours={summary.hours} />
            </Card>
          </div>

          {/* Contas do período com busca, filtros e paginação */}
          <Card
            title="Contas do período"
            hint={`${filteredBills.length} de ${bills.length} conta(s) · recibo numerado e 2ª via`}
            className="mb-6"
            action={
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: "all", label: "Todas" },
                    { id: "quitada", label: "Quitadas" },
                    { id: "aberta", label: "Abertas" },
                    { id: "cancelled", label: "Canceladas" },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setBillStatus(chip.id)}
                    className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                      billStatus === chip.id
                        ? "bg-[#315e40] text-white"
                        : "bg-[#f2f6f0] text-[#5c6f60] hover:bg-[#e7efe3]"
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            }
          >
            {bills.length > 0 && (
              <div className="mb-4 flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Search
                    size={14}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#94a296]"
                  />
                  <input
                    type="search"
                    value={billSearch}
                    onChange={(e) => setBillSearch(e.target.value)}
                    placeholder="Buscar por mesa, cliente ou forma..."
                    className="h-9 w-full rounded-xl border border-[#dfe6dc] bg-[#fafcf9] pl-9 pr-3 text-[12px] text-[#26382d] outline-none focus:border-[#3f7a58] focus:bg-white"
                  />
                </div>
                {availableMethods.length > 0 && (
                  <select
                    aria-label="Filtrar por forma de pagamento"
                    value={billMethod}
                    onChange={(e) => setBillMethod(e.target.value)}
                    className="h-9 rounded-xl border border-[#dfe6dc] bg-[#fafcf9] px-3 text-[12px] font-semibold text-[#2e4436] outline-none focus:border-[#3f7a58]"
                  >
                    <option value="all">Todas as formas</option>
                    {availableMethods.map((m) => (
                      <option key={m} value={m}>
                        {methodLabel(m)}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            {filteredBills.length === 0 ? (
              <EmptyLine>
                {bills.length === 0
                  ? "Nenhuma conta no período selecionado."
                  : "Nenhuma conta corresponde aos filtros aplicados."}
              </EmptyLine>
            ) : (
              <>
                <ul className="divide-y divide-[#eef2eb]">
                  {shownBills.map((bill) => {
                    const hasReceipt = receiptMap.has(bill.id);
                    const cancelled = bill.status === "cancelled";
                    const isEmitting = emitting === bill.id;
                    return (
                      <li key={bill.id} className="flex flex-wrap items-center gap-3 py-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#f3f7f0] text-[#5f7a63]">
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
                        <span className="w-[92px] text-right text-[12px] font-extrabold tabular-nums text-[#26382d]">
                          {money(bill.total)}
                        </span>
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
                {filteredBills.length > shownBills.length && (
                  <div className="mt-4 text-center">
                    <button
                      type="button"
                      onClick={() => setVisibleBills((n) => n + BILLS_PAGE_SIZE)}
                      className="btn-secondary h-9 px-4 text-[12px]"
                    >
                      Mostrar mais ({filteredBills.length - shownBills.length} restante(s))
                    </button>
                  </div>
                )}
              </>
            )}
          </Card>

          {/* Caixa & conferência */}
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
                      className={`mt-1 text-[13px] font-bold tabular-nums ${
                        totalDifference === 0
                          ? "text-[#33483a]"
                          : totalDifference > 0
                            ? "text-[#3f6f9a]"
                            : "text-[#a4513a]"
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
                    <p className="mt-1 text-[13px] font-bold tabular-nums text-[#33483a]">
                      {closedSessions.length}
                    </p>
                    <p className="text-[10px] tabular-nums text-[#8c968e]">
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
