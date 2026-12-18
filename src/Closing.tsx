import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Check,
  ChevronRight,
  Clock,
  CreditCard,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  TrendingUp,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_PAYMENT_CONFIG,
  money,
  orderTotal,
  type Order,
  type PaymentConfig,
  type Role,
  type Table,
} from "./data";
import { Heading, Stat } from "./PanelUi";
import {
  billTotal,
  changeFor,
  clampDiscount,
  methodLabel,
  MOVEMENT_LABELS,
  parseAmount,
  percentOf,
  remainingOf,
  round2,
  splitEqual,
} from "./lib/closing";
import {
  closeCashSession,
  fetchBillDetail,
  fetchBillItems,
  fetchBillPayments,
  fetchCashSession,
  fetchCashSummary,
  fetchOpenBill,
  openCashSession,
  registerCashMovement,
  validateCoupon,
  type CashMovement,
  type CashSession,
  type CashSummary,
  type CouponPreview,
  type PaymentInput,
  type PaymentResult,
} from "./lib/realdata";
import { printReceipt, type ReceiptData } from "./lib/receipt";
import { friendlyError, toast } from "./lib/toast";
import { buildChannelBreakdown, type ChannelSlice } from "./lib/analytics";

type Tab = "contas" | "caixa";

type Props = {
  restaurantId: string;
  restaurantName: string;
  orders: Order[];
  tables: Table[];
  paymentConfig: PaymentConfig;
  canDiscount: boolean;
  onPay: (table: number, name?: string, payment?: PaymentInput) => Promise<PaymentResult>;
  onRegisterPayment?: (input: {
    billId: string;
    method: PaymentInput["method"];
    amount?: number;
    received?: number;
  }) => Promise<PaymentResult>;
  onRelease?: (tableUid: string) => Promise<string | null>;
  reloadOrders?: () => void | Promise<void>;
  go?: (destination: string) => void;
  // Caixa entra direto na aba do caixa do dia; dono/gerente começam nas contas.
  role?: Role;
};

const TAB_LABELS: { id: Tab; label: string }[] = [
  { id: "contas", label: "Contas abertas" },
  { id: "caixa", label: "Caixa do dia" },
];

const METHOD_OPTIONS: {
  id: PaymentInput["method"];
  label: string;
  hint: string;
  icon: typeof Banknote;
}[] = [
  {
    id: "cash",
    label: "Dinheiro",
    hint: "Informe o valor recebido para calcular o troco",
    icon: Banknote,
  },
  { id: "debit_card", label: "Débito", hint: "Maquininha da loja", icon: CreditCard },
  { id: "credit_card", label: "Crédito", hint: "Maquininha da loja", icon: CreditCard },
  { id: "pix", label: "Pix", hint: "Confira o comprovante antes de confirmar", icon: QrCode },
  { id: "meal_voucher", label: "Vale", hint: "Vale-refeição/alimentação", icon: Wallet },
];

const formatClock = (iso: string) => {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "--:--";
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
};

const minutesSince = (value: number) => Math.max(0, Math.floor((Date.now() - value) / 60000));

const elapsedLabel = (minutes: number) => {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h${String(rest).padStart(2, "0")}` : `${hours}h`;
};

export default function Closing(props: Props) {
  const [tab, setTab] = useState<Tab>(props.role === "caixa" ? "caixa" : "contas");
  const [tableId, setTableId] = useState<number | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const openTables = useMemo(
    () =>
      props.tables
        .filter((table) => table.active)
        .map((table) => ({
          table,
          rows: props.orders.filter((order) => order.table === table.id),
        }))
        .filter(({ rows }) => rows.length > 0)
        .sort((a, b) => a.table.id - b.table.id),
    [props.tables, props.orders],
  );

  const selected = openTables.find(({ table }) => table.id === tableId) ?? null;
  const totalOpen = openTables.reduce(
    (sum, { rows }) => sum + rows.reduce((sub, order) => sub + orderTotal(order), 0),
    0,
  );
  const ordersOpen = openTables.reduce((sum, { rows }) => sum + rows.length, 0);

  const refresh = () => {
    setRefreshKey((value) => value + 1);
    void props.reloadOrders?.();
  };

  return (
    <div>
      <Heading
        eyebrow="OPERAÇÃO"
        title="Fechamento & pagamentos"
        description={
          props.role === "caixa"
            ? "Abra e feche o caixa, lance sangria/suprimento e cobre as mesas."
            : "Contas, rateio, descontos, caixa do dia e comprovantes num lugar só."
        }
        action={
          <button
            type="button"
            onClick={refresh}
            className="btn-secondary h-10 gap-2 px-4 text-[12px]"
            aria-label="Atualizar dados de fechamento"
          >
            <RefreshCw size={15} /> Atualizar
          </button>
        }
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Stat
          label="Mesas em aberto"
          value={String(openTables.length)}
          detail="Com pedidos aguardando fechamento"
          icon={Users}
        />
        <Stat
          label="Valor em aberto"
          value={money(totalOpen)}
          detail="Soma dos pedidos ainda não faturados"
          icon={Receipt}
          tone="orange"
        />
        <Stat
          label="Pedidos na conta"
          value={String(ordersOpen)}
          detail="Pedidos abertos no salão"
          icon={ChevronRight}
          tone="blue"
        />
      </div>

      <div
        role="tablist"
        aria-label="Seções de fechamento"
        className="mb-5 flex flex-wrap gap-1 rounded-xl border border-[#e8ece5] bg-white p-1"
      >
        {TAB_LABELS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`flex-1 rounded-lg px-4 py-2.5 text-[12px] font-bold transition ${
              tab === item.id
                ? "bg-[#315e40] text-white"
                : "text-[#6f7f73] hover:bg-[#f3f7f0] hover:text-[#315e40]"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "contas" && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {openTables.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#dfe6db] bg-white p-10 text-center md:col-span-2 xl:col-span-3">
              <Receipt size={26} className="mx-auto mb-3 text-[#9fb3a2]" />
              <p className="text-[13px] font-bold text-[#315e40]">
                Nenhuma mesa com pedidos em aberto.
              </p>
              <p className="mt-1 text-[12px] text-[#8c968e]">
                Assim que um pedido chegar, a conta aparece aqui para fechar.
              </p>
              {props.go && (
                <button
                  type="button"
                  onClick={() => props.go?.("/app/cashier")}
                  className="btn-secondary mt-4 h-9 px-4 text-[12px]"
                >
                  Ir para o Caixa & mesas
                </button>
              )}
            </div>
          ) : (
            openTables.map(({ table, rows }) => {
              const subtotal = rows.reduce((sum, order) => sum + orderTotal(order), 0);
              const people = [...new Set(rows.map((order) => order.name))];
              const first = Math.min(...rows.map((order) => order.createdAt));
              return (
                <article
                  key={table.id}
                  className="rounded-2xl border border-[#e8ece5] bg-white p-5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#9aa79c]">
                        {table.location || "Salão"}
                      </p>
                      <h2 className="mt-1 text-[20px] font-extrabold tracking-[-0.04em] text-[#26382d]">
                        Mesa {table.id}
                      </h2>
                    </div>
                    <span className="rounded-full bg-[#f3f7f0] px-2.5 py-1 text-[11px] font-bold text-[#5f7a63]">
                      {rows.length} {rows.length === 1 ? "pedido" : "pedidos"}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#8c968e]">
                    <span className="inline-flex items-center gap-1">
                      <Users size={12} /> {people.length}{" "}
                      {people.length === 1 ? "pessoa" : "pessoas"}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock size={12} /> aberta há {elapsedLabel(minutesSince(first))}
                    </span>
                  </div>

                  <p className="mt-4 text-[11px] text-[#9aa79c]">Subtotal dos pedidos</p>
                  <p className="text-[24px] font-extrabold tracking-[-0.04em] text-[#244d36]">
                    {money(subtotal)}
                  </p>

                  <div className="mt-4 flex gap-2">
                    <button
                      type="button"
                      onClick={() => setTableId(table.id)}
                      className="btn-primary h-10 flex-1 gap-1.5 justify-center text-[12px]"
                    >
                      Cobrar <ChevronRight size={14} />
                    </button>
                    {props.onRelease && table.uid && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (!window.confirm(`Liberar a mesa ${table.id} sem faturar?`)) return;
                          const error = await props.onRelease?.(table.uid!);
                          if (error) {
                            toast(
                              friendlyError(error, "Não foi possível liberar a mesa."),
                              "error",
                            );
                            return;
                          }
                          toast(`Mesa ${table.id} liberada.`);
                          refresh();
                        }}
                        className="btn-secondary h-10 px-3 text-[12px]"
                      >
                        Liberar
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      )}

      {tab === "caixa" && (
        <CashTab
          restaurantId={props.restaurantId}
          refreshKey={refreshKey}
          onChanged={refresh}
          orders={props.orders}
        />
      )}

      {selected && (
        <BillDrawer
          table={selected.table}
          orders={selected.rows}
          restaurantId={props.restaurantId}
          restaurantName={props.restaurantName}
          paymentConfig={props.paymentConfig}
          canDiscount={props.canDiscount}
          onPay={props.onPay}
          onRegisterPayment={props.onRegisterPayment}
          onClose={() => setTableId(null)}
          onPaid={refresh}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Conta / cobrança
// ---------------------------------------------------------------------------

function BillDrawer({
  table,
  orders,
  restaurantId,
  restaurantName,
  paymentConfig,
  canDiscount,
  onPay,
  onRegisterPayment,
  onClose,
  onPaid,
}: {
  table: Table;
  orders: Order[];
  restaurantId: string;
  restaurantName: string;
  paymentConfig: PaymentConfig;
  canDiscount: boolean;
  onPay: (table: number, name?: string, payment?: PaymentInput) => Promise<PaymentResult>;
  onRegisterPayment?: (input: {
    billId: string;
    method: PaymentInput["method"];
    amount?: number;
    received?: number;
  }) => Promise<PaymentResult>;
  onClose: () => void;
  onPaid: () => void;
}) {
  const cfg = paymentConfig ?? DEFAULT_PAYMENT_CONFIG;
  const people = useMemo(() => [...new Set(orders.map((order) => order.name))], [orders]);
  const ordersSubtotal = useMemo(
    () => orders.reduce((sum, order) => sum + orderTotal(order), 0),
    [orders],
  );

  const [mode, setMode] = useState<"full" | "person" | "split" | "custom">("full");
  const [person, setPerson] = useState(people[0] ?? "");
  const [feeOn, setFeeOn] = useState(cfg.serviceFeeEnabled);
  const [discountMode, setDiscountMode] = useState<"value" | "percent">("value");
  const [discountInput, setDiscountInput] = useState("");
  const [couponInput, setCouponInput] = useState("");
  const [couponApplied, setCouponApplied] = useState<{
    code: string;
    preview: CouponPreview;
  } | null>(null);
  const [couponError, setCouponError] = useState("");
  const [tipInput, setTipInput] = useState("");
  const [splitCount, setSplitCount] = useState(2);
  const [customInput, setCustomInput] = useState("");
  const [method, setMethod] = useState<PaymentInput["method"] | null>(null);
  const [receivedInput, setReceivedInput] = useState("");
  const [pixProof, setPixProof] = useState(false);
  const [openBill, setOpenBill] = useState<Awaited<ReturnType<typeof fetchOpenBill>>>(null);
  const [paidInSession, setPaidInSession] = useState(0);
  const [parts, setParts] = useState<number[]>([]);
  const [partsDone, setPartsDone] = useState(0);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [paperWidth, setPaperWidth] = useState<58 | 80>(80);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panelRef.current?.focus();
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    if (!table.uid) return;
    void fetchOpenBill(table.uid).then((bill) => {
      if (!alive) return;
      setOpenBill(bill);
    });
    return () => {
      alive = false;
    };
  }, [table.uid]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (receipt) onPaid();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onPaid, receipt]);

  const applyBill = (bill?: PaymentResult["bill"]) => {
    // Só guarda conta ABERTA: conta quitada fecha o fluxo (e o recibo assume).
    if (!bill || bill.status !== "aberta") return;
    setOpenBill({
      billId: bill.billId,
      subtotal: bill.subtotal,
      serviceFee: bill.serviceFee,
      discount: bill.discount,
      tip: bill.tip,
      total: bill.total,
      paidAmount: bill.paidAmount,
    });
  };

  const personOrders = orders.filter((order) => order.name === person);
  const personSubtotal = personOrders.reduce((sum, order) => sum + orderTotal(order), 0);

  const subtotal = openBill
    ? openBill.subtotal
    : mode === "person"
      ? personSubtotal
      : ordersSubtotal;
  const feePreview = openBill
    ? openBill.serviceFee
    : cfg.serviceFeeEnabled && feeOn
      ? percentOf(subtotal, cfg.serviceFeePercentage)
      : 0;
  const manualDiscount =
    canDiscount && !openBill
      ? discountMode === "percent"
        ? percentOf(subtotal, parseAmount(discountInput))
        : parseAmount(discountInput)
      : 0;
  const couponDiscount =
    couponApplied && !openBill
      ? couponApplied.preview.discountType === "percentage"
        ? Math.min(
            percentOf(subtotal, couponApplied.preview.discountValue),
            couponApplied.preview.maxDiscountAmount ?? Number.POSITIVE_INFINITY,
          )
        : Math.min(couponApplied.preview.discountValue, subtotal)
      : 0;
  const discountPreview = openBill
    ? openBill.discount
    : clampDiscount(manualDiscount + couponDiscount, subtotal);
  const discountAbove = !openBill && manualDiscount + couponDiscount > subtotal;
  const tipPreview = openBill ? openBill.tip : parseAmount(tipInput);
  const totalPreview = openBill
    ? openBill.total
    : billTotal({ subtotal, serviceFee: feePreview, discount: discountPreview, tip: tipPreview });
  const remaining = openBill ? remainingOf(openBill.total, openBill.paidAmount) : totalPreview;

  const splitPreview = splitEqual(remaining, splitCount);
  const splitAmount = parts.length ? (parts[partsDone] ?? 0) : (splitPreview[0] ?? 0);

  const payAmount =
    mode === "full"
      ? remaining
      : mode === "split"
        ? splitAmount
        : mode === "custom"
          ? parseAmount(customInput)
          : totalPreview;

  const receivedPreview =
    method === "cash" && receivedInput.trim() ? parseAmount(receivedInput) : null;
  const changePreview =
    receivedPreview != null && receivedPreview >= payAmount
      ? changeFor(payAmount, receivedPreview)
      : 0;

  const isPersonModeBlocked = mode === "person" && Boolean(openBill);
  const amountAboveRemaining = mode !== "person" && payAmount > remaining + 0.001;
  const canPay =
    !busy &&
    !isPersonModeBlocked &&
    !discountAbove &&
    !amountAboveRemaining &&
    payAmount > 0 &&
    method != null &&
    !(method === "pix" && !pixProof) &&
    (!openBill || Boolean(onRegisterPayment)) &&
    Boolean(table.uid);

  const applyCoupon = async () => {
    const code = couponInput.trim();
    if (!code) return;
    const result = await validateCoupon({ restaurantId, code, subtotal });
    if (result.error || !result.preview) {
      setCouponError(result.error ?? "Cupom inválido.");
      return;
    }
    setCouponApplied({ code: code.toUpperCase(), preview: result.preview });
    setCouponInput("");
    setCouponError("");
  };

  const loadReceipt = async (billId?: string) => {
    if (!billId) return;
    const [detail, items, payments] = await Promise.all([
      fetchBillDetail(billId),
      fetchBillItems(billId),
      fetchBillPayments(billId),
    ]);
    if (!detail) {
      toast("Não foi possível montar o recibo.", "error");
      return;
    }
    const approved = payments.filter((payment) => payment.status === "approved");
    const lastPaidAt = [...approved].reverse().find((payment) => payment.paidAt)?.paidAt;
    setReceipt({
      restaurantName,
      table: detail.table ?? table.id,
      person: detail.customerName,
      billId: detail.id,
      closedAt: lastPaidAt ?? detail.createdAt,
      items,
      subtotal: detail.subtotal,
      serviceFee: detail.serviceFee,
      discount: detail.discount,
      tip: detail.tip,
      total: detail.total,
      paid: detail.paidAmount,
      payments: approved.map((payment) => ({ method: payment.method, amount: payment.amount })),
      change: approved.reduce((sum, payment) => sum + (payment.changeAmount ?? 0), 0),
    });
  };

  const handlePay = async () => {
    if (!canPay || !method) return;
    if (
      method === "cash" &&
      receivedPreview != null &&
      receivedPreview > 0 &&
      receivedPreview < payAmount
    ) {
      toast("O valor recebido é menor que o total a cobrar.", "error");
      return;
    }

    setBusy(true);
    const composition: PaymentInput = {
      serviceFeeEnabled: feeOn,
      discount: manualDiscount,
      tip: tipPreview,
      couponCode: couponApplied?.code,
      method,
      received: method === "cash" && receivedPreview != null ? receivedPreview : undefined,
    };

    try {
      let result: PaymentResult;
      if (openBill) {
        result = await onRegisterPayment!({
          billId: openBill.billId,
          method,
          amount: mode === "full" ? undefined : payAmount,
          received: composition.received,
        });
      } else if (mode === "split") {
        const list = splitEqual(totalPreview, splitCount);
        result = await onPay(table.id, undefined, { ...composition, amount: list[0] });
        if (!result.error) {
          setParts(list);
          setPartsDone(1);
        }
      } else if (mode === "custom") {
        result = await onPay(table.id, undefined, { ...composition, amount: payAmount });
      } else if (mode === "person") {
        result = await onPay(table.id, person, composition);
      } else {
        result = await onPay(table.id, undefined, composition);
      }

      if (result.error) {
        toast(friendlyError(result.error, "Não foi possível registrar o pagamento."), "error");
        return;
      }

      applyBill(result.bill);
      if (openBill && mode === "split" && parts.length) setPartsDone((value) => value + 1);
      setPaidInSession((value) => round2(value + Math.min(payAmount, remaining)));

      const after = result.bill
        ? remainingOf(result.bill.total, result.bill.paidAmount)
        : Math.max(remaining - payAmount, 0);

      if (result.change && result.change > 0) toast(`Troco: ${money(result.change)}.`);

      if (after > 0.001) {
        toast(`Recebido ${money(payAmount)}. Saldo: ${money(after)}.`);
        setMethod(null);
        setReceivedInput("");
        setPixProof(false);
        setCustomInput("");
      } else {
        toast("Conta fechada com sucesso.");
        await loadReceipt(result.bill?.billId ?? openBill?.billId);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex justify-end bg-[#14251a]/45 p-0 sm:p-4">
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={`Fechamento da mesa ${table.id}`}
        className="flex h-full w-full max-w-[760px] flex-col overflow-hidden rounded-none bg-[#fbfcf9] shadow-2xl outline-none sm:rounded-2xl"
      >
        <header className="flex items-start justify-between gap-3 border-b border-[#e8ece5] bg-white px-5 py-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#9aa79c]">
              {table.location || "Salão"}
            </p>
            <h2 className="mt-0.5 text-[20px] font-extrabold tracking-[-0.04em] text-[#26382d]">
              Mesa {table.id}
            </h2>
            <p className="mt-0.5 text-[11px] text-[#8c968e]">
              {orders.length} pedidos · {people.length} {people.length === 1 ? "pessoa" : "pessoas"}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (receipt) onPaid();
              onClose();
            }}
            aria-label="Fechar fechamento"
            className="rounded-lg p-2 text-[#7b887e] hover:bg-[#f2f5ef]"
          >
            <X size={18} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          {receipt ? (
            <div className="rounded-2xl border border-[#cfe3c9] bg-[#f4faf0] p-6 text-center">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#dceed4] text-[#315e40]">
                <Check size={24} />
              </span>
              <h3 className="mt-3 text-[18px] font-extrabold text-[#244d36]">Conta fechada!</h3>
              <p className="mt-1 text-[12px] text-[#6d8a71]">
                Total {money(receipt.total)} · pago {money(receipt.paid)}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <select
                  aria-label="Largura da impressora"
                  value={paperWidth}
                  onChange={(event) => setPaperWidth(Number(event.target.value) as 58 | 80)}
                  className="input-field h-10 w-[120px] text-[12px]"
                >
                  <option value={80}>80mm</option>
                  <option value={58}>58mm</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    const error = printReceipt(receipt, { paperWidth });
                    if (error) toast(error, "error");
                  }}
                  className="btn-secondary h-10 gap-2 px-4 text-[12px]"
                >
                  <Printer size={15} /> Imprimir recibo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onPaid();
                    onClose();
                  }}
                  className="btn-primary h-10 px-5 text-[12px]"
                >
                  Concluir
                </button>
              </div>
            </div>
          ) : (
            <>
              <section aria-labelledby="bill-items-title">
                <h3 id="bill-items-title" className="mb-2 text-[13px] font-bold text-[#26382d]">
                  Itens da conta
                </h3>
                <div className="space-y-2">
                  {people.map((name) => {
                    const rows = orders.filter((order) => order.name === name);
                    const personTotal = rows.reduce((sum, order) => sum + orderTotal(order), 0);
                    return (
                      <div key={name} className="rounded-xl border border-[#e8ece5] bg-white p-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12px] font-bold text-[#315e40]">{name}</span>
                          <span className="text-[12px] font-semibold">{money(personTotal)}</span>
                        </div>
                        <div className="mt-2 space-y-1">
                          {rows.flatMap((order) => {
                            const channel = order.deliveryType ?? "dinein";
                            const channelLabel =
                              channel === "dinein"
                                ? "Salão"
                                : channel === "delivery"
                                  ? "Delivery"
                                  : "Retirada";
                            const channelColor =
                              channel === "dinein"
                                ? "bg-[#eef4e9] text-[#315e40]"
                                : channel === "delivery"
                                  ? "bg-[#fef3e2] text-[#bd6a4d]"
                                  : "bg-[#e8f0fe] text-[#3f6f9a]";
                            return order.items.map((item) => (
                              <div
                                key={`${order.id}-${item.id}`}
                                className="flex justify-between gap-3 text-[11px] text-[#7b887e]"
                              >
                                <span className="flex items-center gap-1.5">
                                  {item.quantity}x {item.name}
                                  <span
                                    className={`rounded px-1.5 text-[9px] font-bold ${channelColor}`}
                                  >
                                    {channelLabel}
                                  </span>
                                </span>
                                <span>{money(item.price * item.quantity)}</span>
                              </div>
                            ));
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {!openBill ? (
                <section className="mt-5 space-y-3" aria-label="Composição da conta">
                  {cfg.serviceFeeEnabled && (
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-[#e9ece5] bg-white p-4">
                      <div>
                        <p className="text-[12px] font-bold">Taxa de serviço</p>
                        <p className="mt-0.5 text-[11px] text-[#89958a]">
                          {cfg.serviceFeePercentage}% sobre o subtotal · {money(feePreview)}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={feeOn}
                        aria-label="Taxa de serviço"
                        onClick={() => setFeeOn((value) => !value)}
                        className={`relative h-6 w-11 shrink-0 rounded-full transition ${
                          feeOn ? "bg-[#315e40]" : "bg-[#cfd8cd]"
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition ${
                            feeOn ? "left-[22px]" : "left-0.5"
                          }`}
                        />
                      </button>
                    </div>
                  )}

                  {canDiscount && (
                    <>
                      <div className="rounded-xl border border-[#e9ece5] bg-white p-4">
                        <p className="text-[12px] font-bold">Desconto</p>
                        <div className="mt-2 flex gap-2">
                          <select
                            aria-label="Tipo de desconto"
                            value={discountMode}
                            onChange={(event) =>
                              setDiscountMode(event.target.value as "value" | "percent")
                            }
                            className="input-field h-10 w-[104px] text-[12px]"
                          >
                            <option value="value">R$</option>
                            <option value="percent">%</option>
                          </select>
                          <input
                            inputMode="decimal"
                            value={discountInput}
                            onChange={(event) => setDiscountInput(event.target.value)}
                            placeholder={discountMode === "value" ? "0,00" : "0"}
                            aria-label="Valor do desconto"
                            className="input-field h-10 flex-1 text-right text-[12px]"
                          />
                        </div>
                        {discountAbove && (
                          <p className="mt-2 text-[11px] font-semibold text-[#bd6a4d]">
                            Desconto maior que o valor da conta.
                          </p>
                        )}
                      </div>

                      <div className="rounded-xl border border-[#e9ece5] bg-white p-4">
                        <p className="text-[12px] font-bold">Cupom</p>
                        {couponApplied ? (
                          <div className="mt-2 flex items-center justify-between rounded-lg bg-[#f3f9ef] px-3 py-2.5">
                            <span className="text-[12px] font-bold text-[#315e40]">
                              {couponApplied.code} · −{money(couponDiscount)}
                            </span>
                            <button
                              type="button"
                              onClick={() => setCouponApplied(null)}
                              className="text-[11px] font-bold text-[#bd6a4d] hover:underline"
                            >
                              remover
                            </button>
                          </div>
                        ) : (
                          <div className="mt-2 flex gap-2">
                            <input
                              value={couponInput}
                              onChange={(event) => {
                                setCouponInput(event.target.value);
                                setCouponError("");
                              }}
                              placeholder="Código"
                              aria-label="Código do cupom"
                              className="input-field h-10 flex-1 text-[12px] uppercase"
                            />
                            <button
                              type="button"
                              onClick={() => void applyCoupon()}
                              disabled={!couponInput.trim()}
                              className="btn-secondary h-10 px-4 text-[12px] disabled:opacity-50"
                            >
                              Aplicar
                            </button>
                          </div>
                        )}
                        {couponError && (
                          <p className="mt-2 text-[11px] font-semibold text-[#bd6a4d]">
                            {couponError}
                          </p>
                        )}
                      </div>
                    </>
                  )}

                  {cfg.tipEnabled && (
                    <div className="flex items-center justify-between gap-3 rounded-xl border border-[#e9ece5] bg-white p-4">
                      <div>
                        <p className="text-[12px] font-bold">Gorjeta</p>
                        <p className="mt-0.5 text-[11px] text-[#89958a]">
                          Opcional — vai integral para a equipe.
                        </p>
                      </div>
                      <input
                        inputMode="decimal"
                        value={tipInput}
                        onChange={(event) => setTipInput(event.target.value)}
                        placeholder="0,00"
                        aria-label="Gorjeta"
                        className="input-field h-10 w-[110px] text-right text-[12px]"
                      />
                    </div>
                  )}
                </section>
              ) : (
                <p className="mt-5 rounded-xl border border-[#f0e3c8] bg-[#fffaf0] px-4 py-3 text-[11px] font-semibold text-[#7a5c1e]">
                  Conta já aberta com recebimentos parciais. O saldo abaixo entra na mesma conta.
                </p>
              )}

              <section className="mt-5 rounded-xl bg-[#f4f7f1] p-4 text-[12px]" aria-label="Resumo">
                <div className="flex justify-between py-0.5">
                  <span className="text-[#7b887e]">Subtotal</span>
                  <span>{money(subtotal)}</span>
                </div>
                {feePreview > 0 && (
                  <div className="flex justify-between py-0.5">
                    <span className="text-[#7b887e]">
                      Taxa de serviço
                      {cfg.serviceFeeEnabled ? ` (${cfg.serviceFeePercentage}%)` : ""}
                    </span>
                    <span>{money(feePreview)}</span>
                  </div>
                )}
                {discountPreview > 0 && (
                  <div className="flex justify-between py-0.5">
                    <span className="text-[#7b887e]">Desconto</span>
                    <span className="text-[#bd6a4d]">− {money(discountPreview)}</span>
                  </div>
                )}
                {tipPreview > 0 && (
                  <div className="flex justify-between py-0.5">
                    <span className="text-[#7b887e]">Gorjeta</span>
                    <span>{money(tipPreview)}</span>
                  </div>
                )}
                <div className="mt-2 flex justify-between border-t border-[#e0e6db] pt-2.5 text-[14px] font-bold">
                  <span>{openBill ? "Saldo a pagar" : "Total"}</span>
                  <span className="text-[#244d36]">{money(remaining)}</span>
                </div>
                {openBill && openBill.paidAmount > 0 && (
                  <p className="mt-1 text-right text-[11px] text-[#7b887e]">
                    Já pago: {money(openBill.paidAmount)}
                  </p>
                )}
                {paidInSession > 0 && (
                  <p className="mt-0.5 text-right text-[11px] text-[#50804b]">
                    Recebido agora: {money(paidInSession)}
                  </p>
                )}
              </section>

              <section className="mt-5" aria-labelledby="bill-rateio-title">
                <h3 id="bill-rateio-title" className="mb-2 text-[13px] font-bold text-[#26382d]">
                  Como cobrar
                </h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  {[
                    {
                      id: "full" as const,
                      label: "Conta inteira",
                      hint: "Um pagamento pelo saldo",
                    },
                    {
                      id: "person" as const,
                      label: `Por pessoa${person ? `: ${person}` : ""}`,
                      hint: "Fecha só a parte de alguém",
                      disabled: Boolean(openBill) || people.length === 0,
                    },
                    { id: "split" as const, label: "Partes iguais", hint: "Divide em N parcelas" },
                    {
                      id: "custom" as const,
                      label: "Valor livre",
                      hint: "Recebe um valor parcial",
                    },
                  ].map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => {
                        setMode(option.id);
                        setParts([]);
                        setPartsDone(0);
                      }}
                      disabled={option.disabled}
                      className={`rounded-xl border p-3.5 text-left transition disabled:cursor-not-allowed disabled:opacity-40 ${
                        mode === option.id
                          ? "border-[#86ad82] bg-[#f3f9ef]"
                          : "border-[#e9ece6] bg-white hover:border-[#c9d8c3]"
                      }`}
                    >
                      <p className="text-[12px] font-bold text-[#315e40]">{option.label}</p>
                      <p className="mt-0.5 text-[11px] text-[#89958a]">{option.hint}</p>
                    </button>
                  ))}
                </div>

                {mode === "person" && !openBill && people.length > 0 && (
                  <select
                    aria-label="Pessoa a cobrar"
                    className="input-field mt-2 w-full"
                    value={person}
                    onChange={(event) => setPerson(event.target.value)}
                  >
                    {people.map((name) => (
                      <option key={name} value={name}>
                        {name} —{" "}
                        {money(
                          orders
                            .filter((order) => order.name === name)
                            .reduce((sum, order) => sum + orderTotal(order), 0),
                        )}
                      </option>
                    ))}
                  </select>
                )}

                {mode === "split" && (
                  <div className="mt-2 flex items-center gap-2 rounded-xl border border-[#e9ece6] bg-white p-3">
                    <label htmlFor="bill-split-count" className="text-[12px] text-[#6f7f73]">
                      Partes
                    </label>
                    <input
                      id="bill-split-count"
                      type="number"
                      min={1}
                      max={20}
                      value={splitCount}
                      onChange={(event) =>
                        setSplitCount(Math.min(Math.max(Number(event.target.value) || 1, 1), 20))
                      }
                      className="input-field h-9 w-[72px] text-[12px]"
                    />
                    <span className="text-[11px] text-[#7b887e]">
                      {parts.length
                        ? `Parcela ${Math.min(partsDone + 1, parts.length)} de ${parts.length}: ${money(splitAmount)}`
                        : `${money(splitAmount)} por parte`}
                    </span>
                  </div>
                )}

                {mode === "custom" && (
                  <input
                    inputMode="decimal"
                    value={customInput}
                    onChange={(event) => setCustomInput(event.target.value)}
                    placeholder="Valor a receber agora"
                    aria-label="Valor a receber"
                    className="input-field mt-2 h-11 w-full text-right text-[13px]"
                  />
                )}
              </section>

              <section className="mt-5" aria-labelledby="bill-method-title">
                <h3 id="bill-method-title" className="mb-2 text-[13px] font-bold text-[#26382d]">
                  Forma de pagamento
                </h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  {METHOD_OPTIONS.map((option) => {
                    const Icon = option.icon;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => {
                          setMethod(option.id);
                          setPixProof(false);
                        }}
                        aria-pressed={method === option.id}
                        className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition ${
                          method === option.id
                            ? "border-[#86ad82] bg-[#f3f9ef]"
                            : "border-[#e9ece6] bg-white hover:border-[#c9d8c3]"
                        }`}
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#eef4e9] text-[#315e40]">
                          <Icon size={17} />
                        </span>
                        <span>
                          <span className="block text-[12px] font-bold text-[#315e40]">
                            {option.label}
                          </span>
                          <span className="block text-[11px] text-[#89958a]">{option.hint}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                {method === "cash" && (
                  <div className="mt-2 rounded-xl border border-[#e9ece6] bg-white p-3.5">
                    <label htmlFor="bill-received" className="text-[12px] font-bold text-[#315e40]">
                      Valor recebido
                    </label>
                    <div className="mt-1.5 flex items-center gap-2">
                      <input
                        id="bill-received"
                        inputMode="decimal"
                        value={receivedInput}
                        onChange={(event) => setReceivedInput(event.target.value)}
                        placeholder="0,00"
                        className="input-field h-10 flex-1 text-right text-[12px]"
                      />
                      {changePreview > 0 && (
                        <span className="rounded-lg bg-[#f3f9ef] px-3 py-2 text-[12px] font-bold text-[#315e40]">
                          Troco {money(changePreview)}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {method === "pix" && (
                  <label className="mt-2 flex cursor-pointer items-start gap-3 rounded-xl border border-[#e9ece6] bg-white p-3.5">
                    <input
                      type="checkbox"
                      checked={pixProof}
                      onChange={(event) => setPixProof(event.target.checked)}
                      className="mt-0.5 accent-[#2d6040]"
                    />
                    <span className="text-[12px] text-[#5f6f63]">
                      Conferi o comprovante do Pix na conta da loja.
                    </span>
                  </label>
                )}
              </section>

              {(isPersonModeBlocked || amountAboveRemaining) && (
                <p className="mt-3 text-[11px] font-semibold text-[#bd6a4d]">
                  {isPersonModeBlocked
                    ? "Esta conta já tem pagamentos parciais: cobre o saldo inteiro, parte igual ou valor livre."
                    : "O valor a receber não pode passar do saldo da conta."}
                </p>
              )}
              {!table.uid && (
                <p className="mt-3 rounded-lg bg-[#fff5e5] px-3 py-2 text-[11px] font-semibold text-[#8a6420]">
                  Mesa sem vínculo com o banco (modo demonstração): não é possível faturar.
                </p>
              )}
            </>
          )}
        </div>

        {!receipt && (
          <footer className="border-t border-[#e8ece5] bg-white px-5 py-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[11px] text-[#9aa79c]">A receber agora</p>
                <p className="text-[20px] font-extrabold tracking-[-0.04em] text-[#244d36]">
                  {money(payAmount)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handlePay()}
                disabled={!canPay}
                className="btn-primary h-11 min-w-[180px] gap-2 justify-center text-[12px] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy
                  ? "Registrando..."
                  : method
                    ? `Receber ${money(payAmount)}`
                    : "Escolha a forma"}
              </button>
            </div>
          </footer>
        )}
      </div>
    </div>
  );
}

// Canal de venda (Fase 3 item 4) - componente inline para o CashTab
function ChannelBreakdown({ channels }: { channels: ChannelSlice[] }) {
  if (!channels.length) return null;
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
                · {slice.orders} pedidos · ticket {money(slice.avgTicket)}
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

// ---------------------------------------------------------------------------
// Caixa do dia
// ---------------------------------------------------------------------------

function CashTab({
  restaurantId,
  refreshKey,
  onChanged,
  orders,
}: {
  restaurantId: string;
  refreshKey: number;
  onChanged: () => void;
  orders: Order[];
}) {
  const [session, setSession] = useState<{
    open: CashSession | null;
    movements: CashMovement[];
    lastClosed: CashSession | null;
    unavailable: boolean;
  }>({ open: null, movements: [], lastClosed: null, unavailable: false });
  const [summary, setSummary] = useState<CashSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [openingInput, setOpeningInput] = useState("");
  const [movementKind, setMovementKind] = useState<"sangria" | "suprimento">("sangria");
  const [movementAmount, setMovementAmount] = useState("");
  const [movementReason, setMovementReason] = useState("");
  const [countedInput, setCountedInput] = useState("");
  const [notesInput, setNotesInput] = useState("");

  const channels = useMemo(() => buildChannelBreakdown(orders), [orders]);

  const load = useCallback(async () => {
    setLoading(true);
    const next = await fetchCashSession(restaurantId);
    setSession(next);
    if (next.open) {
      const result = await fetchCashSummary(next.open.id);
      setSummary(result.summary);
    } else {
      setSummary(null);
    }
    setLoading(false);
  }, [restaurantId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const open = session.open;
  const byMethod = summary?.byMethod ?? {};
  const cashInDrawer = summary?.expectedCash ?? null;

  const handleOpen = async () => {
    setBusy(true);
    const result = await openCashSession({
      restaurantId,
      amount: parseAmount(openingInput),
    });
    setBusy(false);
    if (!result.ok) {
      toast(friendlyError(result.error ?? "", "Não foi possível abrir o caixa."), "error");
      return;
    }
    toast("Caixa aberto.");
    setOpeningInput("");
    await load();
    onChanged();
  };

  const handleMovement = async () => {
    if (!open) return;
    const amount = parseAmount(movementAmount);
    if (amount <= 0) {
      toast("Informe um valor maior que zero.", "error");
      return;
    }
    setBusy(true);
    const result = await registerCashMovement({
      sessionId: open.id,
      kind: movementKind,
      amount,
      reason: movementReason,
    });
    setBusy(false);
    if (!result.ok) {
      toast(friendlyError(result.error ?? "", "Não foi possível lançar o movimento."), "error");
      return;
    }
    toast(`${MOVEMENT_LABELS[movementKind]} de ${money(amount)} lançada.`);
    setMovementAmount("");
    setMovementReason("");
    await load();
  };

  const handleClose = async () => {
    if (!open) return;
    const counted = parseAmount(countedInput);
    if (!window.confirm(`Fechar o caixa com ${money(counted)} em dinheiro contado?`)) return;
    setBusy(true);
    const result = await closeCashSession({
      sessionId: open.id,
      counted,
      notes: notesInput,
    });
    setBusy(false);
    if (!result.ok) {
      toast(friendlyError(result.error ?? "", "Não foi possível fechar o caixa."), "error");
      return;
    }
    const difference = result.difference ?? 0;
    toast(
      difference === 0
        ? "Caixa fechado sem diferença."
        : `Caixa fechado com ${difference > 0 ? "sobra" : "falta"} de ${money(Math.abs(difference))}.`,
      difference === 0 ? "info" : "error",
    );
    setCountedInput("");
    setNotesInput("");
    await load();
    onChanged();
  };

  if (session.unavailable) {
    return (
      <div className="rounded-2xl border border-[#f0e3c8] bg-[#fffaf0] p-6">
        <p className="text-[13px] font-bold text-[#7a5c1e]">
          Caixa do dia indisponível neste banco.
        </p>
        <p className="mt-1 text-[12px] text-[#8a7444]">
          Aplique a migração <code>23_caixa_e_fechamento.sql</code> e habilite as funções{" "}
          <code>open_cash_session</code>, <code>register_cash_movement</code>,{" "}
          <code>close_cash_session</code> e <code>cash_summary</code> em Settings → API → Functions.
          As abas de contas e histórico continuam funcionando.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {loading ? (
        <p className="rounded-2xl border border-[#e8ece5] bg-white p-8 text-center text-[12px] text-[#8c968e]">
          Carregando o caixa...
        </p>
      ) : open ? (
        <>
          {!summary && (
            <p className="rounded-xl border border-[#f0e3c8] bg-[#fffaf0] px-4 py-3 text-[12px] font-semibold text-[#7a5c1e]">
              Resumo do caixa indisponível: habilite a função <code>cash_summary</code> em Settings
              → API → Functions para ver os totais por forma e o esperado na gaveta.
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat
              label="Vendido no caixa"
              value={money(summary?.total ?? 0)}
              detail={`${summary?.bills ?? 0} contas com recebimento`}
              icon={TrendingUp}
            />
            <Stat
              label="Dinheiro recebido"
              value={money(summary?.cash ?? 0)}
              detail="Só este valor entra na gaveta"
              icon={Banknote}
            />
            <Stat
              label="Esperado na gaveta"
              value={cashInDrawer == null ? "—" : money(cashInDrawer)}
              detail={
                cashInDrawer == null
                  ? "Ative o resumo do caixa"
                  : "Fundo + dinheiro − sangrias + suprimentos"
              }
              icon={Wallet}
              tone="orange"
            />
            <Stat
              label="Caixa aberto"
              value={formatClock(open.openedAt)}
              detail={`Fundo de troco ${money(open.openingAmount)}`}
              icon={Clock}
              tone="blue"
            />
          </div>

          {summary && Object.keys(byMethod).length > 0 && (
            <div className="rounded-2xl border border-[#e8ece5] bg-white p-4">
              <p className="mb-2 text-[12px] font-bold text-[#315e40]">Recebido por forma</p>
              <div className="flex flex-wrap gap-2">
                {Object.entries(byMethod).map(([method, total]) => (
                  <span
                    key={method}
                    className="rounded-lg bg-[#f4f7f1] px-3 py-1.5 text-[11px] font-semibold text-[#4f6554]"
                  >
                    {methodLabel(method)} · {money(total)}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Canal de venda (Fase 3 item 4) */}
          {orders.length > 0 && (
            <div className="rounded-2xl border border-[#e8ece5] bg-white p-4">
              <p className="mb-2 text-[12px] font-bold text-[#315e40]">Canais de venda</p>
              <ChannelBreakdown channels={channels} />
            </div>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <section
              className="rounded-2xl border border-[#e8ece5] bg-white p-4"
              aria-labelledby="cash-move-title"
            >
              <h3 id="cash-move-title" className="text-[13px] font-bold text-[#26382d]">
                Sangria / suprimento
              </h3>
              <p className="mt-1 text-[11px] text-[#8c968e]">
                Retirada de valores ou entrada de troco durante o turno.
              </p>
              <div className="mt-3 flex gap-2">
                <select
                  aria-label="Tipo de movimento"
                  value={movementKind}
                  onChange={(event) =>
                    setMovementKind(event.target.value as "sangria" | "suprimento")
                  }
                  className="input-field h-10 w-[132px] text-[12px]"
                >
                  <option value="sangria">Sangria</option>
                  <option value="suprimento">Suprimento</option>
                </select>
                <input
                  inputMode="decimal"
                  value={movementAmount}
                  onChange={(event) => setMovementAmount(event.target.value)}
                  placeholder="0,00"
                  aria-label="Valor do movimento"
                  className="input-field h-10 w-[110px] text-right text-[12px]"
                />
                <input
                  value={movementReason}
                  onChange={(event) => setMovementReason(event.target.value)}
                  placeholder="Motivo"
                  aria-label="Motivo do movimento"
                  className="input-field h-10 min-w-0 flex-1 text-[12px]"
                />
              </div>
              <button
                type="button"
                onClick={() => void handleMovement()}
                disabled={busy || parseAmount(movementAmount) <= 0}
                className="btn-secondary mt-3 h-9 w-full text-[12px] disabled:opacity-50"
              >
                Lançar {MOVEMENT_LABELS[movementKind].toLowerCase()}
              </button>

              {session.movements.length > 0 && (
                <ul className="mt-4 divide-y divide-[#eef2eb]">
                  {session.movements.map((movement) => (
                    <li key={movement.id} className="flex items-center justify-between gap-3 py-2">
                      <span className="flex items-center gap-2 text-[11px] text-[#5f6f63]">
                        {movement.kind === "sangria" ? (
                          <ArrowUpRight size={13} className="text-[#bd6a4d]" />
                        ) : (
                          <ArrowDownLeft size={13} className="text-[#50804b]" />
                        )}
                        {MOVEMENT_LABELS[movement.kind]} · {formatClock(movement.createdAt)}
                        {movement.reason ? ` · ${movement.reason}` : ""}
                      </span>
                      <span
                        className={`text-[11px] font-bold ${
                          movement.kind === "sangria" ? "text-[#bd6a4d]" : "text-[#50804b]"
                        }`}
                      >
                        {movement.kind === "sangria" ? "−" : "+"} {money(movement.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section
              className="rounded-2xl border border-[#e8ece5] bg-white p-4"
              aria-labelledby="cash-close-title"
            >
              <h3 id="cash-close-title" className="text-[13px] font-bold text-[#26382d]">
                Fechar caixa
              </h3>
              <p className="mt-1 text-[11px] text-[#8c968e]">
                Conte o dinheiro da gaveta. O sistema mostra a diferença para o esperado.
              </p>
              <label
                htmlFor="cash-counted"
                className="mt-3 block text-[12px] font-bold text-[#315e40]"
              >
                Dinheiro contado
              </label>
              <input
                id="cash-counted"
                inputMode="decimal"
                value={countedInput}
                onChange={(event) => setCountedInput(event.target.value)}
                placeholder="0,00"
                className="input-field mt-1.5 h-11 w-full text-right text-[13px]"
              />
              <input
                value={notesInput}
                onChange={(event) => setNotesInput(event.target.value)}
                placeholder="Observação (opcional)"
                aria-label="Observação do fechamento"
                className="input-field mt-2 h-10 w-full text-[12px]"
              />
              <div className="mt-2 flex items-center justify-between rounded-lg bg-[#f6f8f4] px-3 py-2 text-[11px]">
                <span className="text-[#7b887e]">Esperado</span>
                <span className="font-bold text-[#315e40]">
                  {cashInDrawer == null ? "—" : money(cashInDrawer)}
                </span>
              </div>
              {countedInput.trim() !== "" && cashInDrawer != null && (
                <p
                  className={`mt-2 text-right text-[11px] font-bold ${
                    parseAmount(countedInput) - cashInDrawer === 0
                      ? "text-[#50804b]"
                      : "text-[#bd6a4d]"
                  }`}
                >
                  Diferença: {money(parseAmount(countedInput) - cashInDrawer)}
                </p>
              )}
              <button
                type="button"
                onClick={() => void handleClose()}
                disabled={busy || countedInput.trim() === ""}
                className="btn-primary mt-3 h-10 w-full text-[12px] disabled:opacity-50"
              >
                Fechar caixa
              </button>
            </section>
          </div>
        </>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-2xl border border-dashed border-[#dfe6db] bg-white p-6">
            <Wallet size={24} className="mb-3 text-[#9fb3a2]" />
            <h3 className="text-[15px] font-extrabold text-[#244d36]">Abrir o caixa do dia</h3>
            <p className="mt-1 text-[12px] text-[#8c968e]">
              Informe o fundo de troco que está na gaveta para começar o turno.
            </p>
            <label
              htmlFor="cash-opening"
              className="mt-4 block text-[12px] font-bold text-[#315e40]"
            >
              Fundo de troco
            </label>
            <input
              id="cash-opening"
              inputMode="decimal"
              value={openingInput}
              onChange={(event) => setOpeningInput(event.target.value)}
              placeholder="0,00"
              className="input-field mt-1.5 h-11 w-full text-right text-[13px]"
            />
            <button
              type="button"
              onClick={() => void handleOpen()}
              disabled={busy}
              className="btn-primary mt-3 h-10 w-full text-[12px] disabled:opacity-50"
            >
              Abrir caixa
            </button>
          </section>

          {session.lastClosed && (
            <section className="rounded-2xl border border-[#e8ece5] bg-white p-5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#9aa79c]">
                Último fechamento
              </p>
              <p className="mt-1 text-[15px] font-extrabold text-[#244d36]">
                {new Date(
                  session.lastClosed.closedAt ?? session.lastClosed.openedAt,
                ).toLocaleString("pt-BR")}
              </p>
              <dl className="mt-4 space-y-2 text-[12px]">
                <div className="flex justify-between">
                  <dt className="text-[#7b887e]">Esperado</dt>
                  <dd className="font-semibold">{money(session.lastClosed.expectedAmount ?? 0)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-[#7b887e]">Contado</dt>
                  <dd className="font-semibold">{money(session.lastClosed.countedAmount ?? 0)}</dd>
                </div>
                <div className="flex justify-between border-t border-[#eef2eb] pt-2">
                  <dt className="text-[#7b887e]">Diferença</dt>
                  <dd
                    className={`font-bold ${
                      (session.lastClosed.difference ?? 0) === 0
                        ? "text-[#50804b]"
                        : "text-[#bd6a4d]"
                    }`}
                  >
                    {money(session.lastClosed.difference ?? 0)}
                  </dd>
                </div>
              </dl>
              {session.lastClosed.notes && (
                <p className="mt-3 rounded-lg bg-[#f6f8f4] px-3 py-2 text-[11px] text-[#6f7f73]">
                  {session.lastClosed.notes}
                </p>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
