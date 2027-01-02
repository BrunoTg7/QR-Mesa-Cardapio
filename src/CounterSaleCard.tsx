import { useEffect, useMemo, useRef, useState } from "react";
import {
  Banknote,
  Check,
  Copy,
  CreditCard,
  Minus,
  Plus,
  QrCode,
  Search,
  ShoppingBag,
  Trash2,
  Wallet,
} from "lucide-react";
import {
  money,
  type CatalogExtra,
  type PaymentConfig,
  type PaymentMethod,
  type Product,
} from "./data";
import { parseAmount } from "./lib/closing";
import { copyText } from "./lib/clipboard";
import { buildPixPayload, isValidPixKey } from "./lib/pix";
import {
  cancelMachineCharge,
  chargeCounterOnMachine,
  isCardMachineMethod,
  machineFailureText,
  machineStateText,
  pollMachineCharge,
  type CardChargeState,
} from "./lib/cardMachine";
import { QrStyled } from "./QrStyled";
import type { CounterSaleItemInput, CounterSaleRequest, PaymentResult } from "./lib/realdata";

type CartLine = {
  id: string;
  product: Product;
  quantity: number;
  note: string;
  extras: string[];
};

type LastSale = {
  total: number;
  method: PaymentMethod;
  change: number;
  receipt?: { id: string; number: number };
  receiptFailed?: boolean;
};

const round2 = (value: number) => Math.round(value * 100) / 100;

const METHOD_OPTIONS: {
  id: PaymentMethod;
  label: string;
  icon: typeof QrCode;
}[] = [
  { id: "cash", label: "Dinheiro", icon: Banknote },
  { id: "pix", label: "Pix", icon: QrCode },
  { id: "credit_card", label: "Crédito", icon: CreditCard },
  { id: "debit_card", label: "Débito", icon: CreditCard },
  { id: "meal_voucher", label: "Voucher", icon: Wallet },
];

const methodLabel = (method: PaymentMethod) =>
  METHOD_OPTIONS.find((option) => option.id === method)?.label ?? "Pagamento";

export default function CounterSaleCard({
  products,
  categories,
  extras,
  paymentConfig,
  restaurantName,
  restaurantId,
  available,
  unavailableMessage,
  machineEnabled,
  onSubmit,
}: {
  products: Product[];
  categories: string[];
  extras: CatalogExtra[];
  paymentConfig?: PaymentConfig;
  restaurantName?: string;
  /** Migração 48: necessário para a venda de cartão direto na maquininha. */
  restaurantId?: string;
  available: boolean;
  unavailableMessage?: string;
  /** Com a maquininha conectada, cartão de crédito/débito/vale vai ao terminal. */
  machineEnabled?: boolean;
  onSubmit: (input: CounterSaleRequest) => Promise<PaymentResult>;
}) {
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState("Todos");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerName, setCustomerName] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [receivedInput, setReceivedInput] = useState("");
  const [pixProofChecked, setPixProofChecked] = useState(false);
  const [pixCopied, setPixCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [lastSale, setLastSale] = useState<LastSale | null>(null);
  const idemRef = useRef<string | null>(null);
  // Migração 48: venda de cartão na maquininha (assíncrona: polling até o
  // provedor confirmar; cancelamento libera o balcão no servidor).
  const [machineWaiting, setMachineWaiting] = useState(false);
  const [machineState, setMachineState] = useState<CardChargeState | null>(null);
  const [machineChargeId, setMachineChargeId] = useState<string | null>(null);
  const [machineTotal, setMachineTotal] = useState(0);
  const [machineNotice, setMachineNotice] = useState("");
  const machineRunRef = useRef(0);
  useEffect(
    () => () => {
      machineRunRef.current += 1;
    },
    [],
  );

  const categoryChips = ["Todos", ...categories.filter((category) => category !== "Todos")];
  const visible = products.filter((product) => {
    if (activeCategory !== "Todos" && product.category !== activeCategory) return false;
    const needle = query.trim().toLowerCase();
    if (needle && !product.name.toLowerCase().includes(needle)) return false;
    return true;
  });
  const total = round2(
    cart.reduce(
      (sum, line) =>
        sum +
        (line.product.price +
          line.extras
            .map((label) => extras.find((extra) => extra.label === label)?.price ?? 0)
            .reduce((a, b) => a + b, 0)) *
          line.quantity,
      0,
    ),
  );

  const invalidateAttempt = () => {
    idemRef.current = null;
    setError("");
    setLastSale(null);
  };

  const quantityInCart = (productId: string) =>
    cart.find((line) => line.product.id === productId)?.quantity ?? 0;

  const canAdd = (product: Product) => {
    if (!product.available || product.stockQty === 0) return false;
    if (product.stockQty !== null && quantityInCart(product.id) >= product.stockQty) return false;
    return true;
  };

  const addProduct = (product: Product) => {
    if (!canAdd(product)) return;
    invalidateAttempt();
    setCart((current) => {
      const existing = current.find((line) => line.product.id === product.id);
      if (existing) {
        return current.map((line) =>
          line.id === existing.id
            ? { ...line, quantity: Math.min(line.quantity + 1, 99) }
            : line,
        );
      }
      return [
        ...current,
        { id: crypto.randomUUID(), product, quantity: 1, note: "", extras: [] },
      ];
    });
  };

  const changeQuantity = (id: string, delta: number) => {
    invalidateAttempt();
    setCart((current) =>
      current
        .map((line) =>
          line.id === id
            ? { ...line, quantity: Math.min(99, Math.max(line.quantity + delta, 0)) }
            : line,
        )
        .filter((line) => line.quantity > 0),
    );
  };

  const setNote = (id: string, note: string) => {
    invalidateAttempt();
    setCart((current) =>
      current.map((line) => (line.id === id ? { ...line, note } : line)),
    );
  };

  const toggleExtra = (id: string, label: string) => {
    invalidateAttempt();
    setCart((current) =>
      current.map((line) =>
        line.id === id
          ? {
              ...line,
              extras: line.extras.includes(label)
                ? line.extras.filter((item) => item !== label)
                : [...line.extras, label],
            }
          : line,
      ),
    );
  };

  const removeLine = (id: string) => {
    invalidateAttempt();
    setCart((current) => current.filter((line) => line.id !== id));
  };

  const receivedValue = parseAmount(receivedInput);
  const hasReceived = method === "cash" && receivedInput.trim() !== "";
  const cashShort = hasReceived && receivedValue < total;
  const change = hasReceived && !cashShort ? round2(receivedValue - total) : 0;

  const pixPayload = useMemo(() => {
    if (method !== "pix" || !paymentConfig || total <= 0) return null;
    const key = paymentConfig.staticPixKey ?? "";
    if (!isValidPixKey(key)) return null;
    try {
      return buildPixPayload({
        key,
        merchantName: restaurantName || "RESTAURANTE",
        merchantCity: paymentConfig.staticPixCity || "SAO PAULO",
        amount: total,
      });
    } catch {
      return null;
    }
  }, [method, paymentConfig, restaurantName, total]);

  const copyPix = async () => {
    if (!pixPayload) return;
    const ok = await copyText(pixPayload);
    setPixCopied(ok);
    if (ok) window.setTimeout(() => setPixCopied(false), 2500);
  };

  const blockedReason = !available
    ? (unavailableMessage ??
      "Venda no balcão indisponível: aplique a migração 47 no Supabase e recarregue o painel.")
    : "";
  const canSubmit =
    available &&
    !busy &&
    !machineWaiting &&
    cart.length > 0 &&
    total > 0 &&
    !cashShort &&
    !(method === "pix" && !pixProofChecked);

  const buildItems = (): CounterSaleItemInput[] =>
    cart.map((line) => {
      const lineExtras = line.extras
        .map((label) =>
          extras.find(
            (extra) => extra.label === label && extra.productIds.includes(line.product.id),
          ),
        )
        .filter((extra): extra is CatalogExtra => Boolean(extra))
        .map((extra) => ({ extra_id: extra.id }));
      const item: CounterSaleItemInput = {
        product_id: line.product.id,
        quantity: line.quantity,
      };
      const note = line.note.trim();
      if (note) item.note = note;
      if (lineExtras.length) item.extras = lineExtras;
      return item;
    });

  const machineSubmit = async (items: CounterSaleItemInput[]) => {
    if (!restaurantId) return;
    setBusy(true);
    setError("");
    setMachineNotice("");
    const result = await chargeCounterOnMachine({ restaurantId, items, method });
    if (!result.ok) {
      setBusy(false);
      setError(result.error);
      return;
    }
    setMachineTotal(result.total);
    setMachineChargeId(result.chargeId);
    setMachineWaiting(true);
    setMachineState("created");
    const run = ++machineRunRef.current;
    const outcome = await pollMachineCharge(
      { restaurantId, chargeId: result.chargeId },
      { shouldStop: () => machineRunRef.current !== run },
    );
    // Modal fechou no meio da espera (ou cancelaram): o polling parou e
    // ninguém mais decide aqui - só devolve a UI pro estado de repouso.
    if (machineRunRef.current !== run) {
      setBusy(false);
      return;
    }
    setMachineWaiting(false);
    setMachineChargeId(null);
    setBusy(false);
    if (outcome.state === "processed") {
      setLastSale({ total: result.total, method, change: 0 });
      setCart([]);
      setCustomerName("");
      setReceivedInput("");
      setPixProofChecked(false);
      setPixCopied(false);
      setQuery("");
      setError("");
    } else {
      setError(machineFailureText(outcome));
    }
  };

  const cancelMachineWait = async () => {
    if (!restaurantId || !machineChargeId) return;
    machineRunRef.current += 1;
    setMachineWaiting(false);
    setBusy(false);
    const chargeId = machineChargeId;
    setMachineChargeId(null);
    const result = await cancelMachineCharge({ restaurantId, chargeId });
    setMachineNotice(
      result.ok ? "Cobrança cancelada - o balcão está livre para a próxima venda." : result.error,
    );
    window.setTimeout(() => setMachineNotice(""), 6000);
  };

  const submit = async () => {
    if (!canSubmit) return;
    const items = buildItems();
    if (machineEnabled && restaurantId && isCardMachineMethod(method)) {
      await machineSubmit(items);
      return;
    }
    const received = hasReceived ? receivedValue : undefined;
    const idempotencyKey = idemRef.current ?? crypto.randomUUID();
    idemRef.current = idempotencyKey;
    setBusy(true);
    setError("");
    const result = await onSubmit({
      items,
      method,
      received,
      customerName: customerName.trim() || undefined,
      idempotencyKey,
    });
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setLastSale({
      total: result.bill?.total ?? total,
      method,
      change: result.change ?? result.bill?.change ?? 0,
      receipt: result.receipt,
      receiptFailed: result.receiptFailed,
    });
    idemRef.current = null;
    setCart([]);
    setCustomerName("");
    setReceivedInput("");
    setPixProofChecked(false);
    setPixCopied(false);
    setQuery("");
    setError("");
  };

  return (
    <section
      aria-label="Venda no balcão"
      className="mb-7 rounded-2xl border border-[#d6e6d3] bg-white p-5 shadow-[0_12px_30px_-24px_rgba(31,59,42,0.45)] sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#e7f3e3] text-[#2f6542]">
            <ShoppingBag size={19} />
          </span>
          <div>
            <h2 className="text-[16px] font-extrabold tracking-[-0.01em] text-[#1f3b2a]">
              Venda no balcão
            </h2>
            <p className="mt-0.5 text-[12px] leading-5 text-[#7b887e]">
              Venda rápida sem abrir mesa: escolha os itens, receba e finalize na hora. Sem taxa de
              serviço.
            </p>
          </div>
        </div>
        {available && (
          <span className="rounded-full bg-[#f0f7ed] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.08em] text-[#437750]">
            Conta fechada na hora
          </span>
        )}
      </div>

      {blockedReason ? (
        <div className="mt-4 rounded-xl border border-[#f1e2c6] bg-[#fffaf0] px-4 py-3 text-[12px] leading-5 text-[#8a6326]">
          {blockedReason}
        </div>
      ) : (
        <>
          {lastSale && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#cfe4c9] bg-[#f2faef] px-4 py-3">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#3d7a50] text-white">
                  <Check size={12} />
                </span>
                <div>
                  <p className="text-[12px] font-extrabold text-[#244d36]">
                    Venda finalizada - {money(lastSale.total)} em {methodLabel(lastSale.method)}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-4 text-[#55745d]">
                    {lastSale.change > 0 && `Troco: ${money(lastSale.change)}. `}
                    {lastSale.receipt
                      ? `Recibo #${lastSale.receipt.number} emitido.`
                      : lastSale.receiptFailed
                        ? "A venda foi concluída, mas o recibo não pôde ser emitido agora."
                        : "Venda registrada no caixa."}
                  </p>
                </div>
              </div>
            </div>
          )}

          <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]">
            <div className="min-w-0">
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_190px]">
                <label className="relative block">
                  <Search
                    size={15}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8e9c91]"
                  />
                  <input
                    aria-label="Buscar produto no balcão"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Buscar produto (ex.: água, refrigerante...)"
                    className="input-field h-10 w-full pl-9 text-[12px]"
                  />
                </label>
                <input
                  aria-label="Nome do cliente no balcão (opcional)"
                  value={customerName}
                  onChange={(event) => {
                    invalidateAttempt();
                    setCustomerName(event.target.value);
                  }}
                  placeholder="Cliente (opcional)"
                  className="input-field h-10 w-full text-[12px]"
                />
              </div>

              {categoryChips.length > 1 && (
                <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
                  {categoryChips.map((category) => (
                    <button
                      key={category}
                      type="button"
                      onClick={() => setActiveCategory(category)}
                      className={`shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-bold transition-colors ${
                        activeCategory === category
                          ? "border-[#86ad82] bg-[#eef7ea] text-[#244d36]"
                          : "border-[#e6ebe4] bg-white text-[#76847a] hover:border-[#cbd8c9]"
                      }`}
                    >
                      {category}
                    </button>
                  ))}
                </div>
              )}

              <div className="mt-3 max-h-[310px] space-y-2 overflow-y-auto pr-1">
                {visible.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#dfe6dc] px-4 py-6 text-center text-[12px] text-[#8b988e]">
                    Nenhum produto encontrado.
                  </p>
                ) : (
                  visible.map((product) => {
                    const unavailable = !product.available || product.stockQty === 0;
                    const atStock =
                      product.stockQty !== null && quantityInCart(product.id) >= product.stockQty;
                    const disabled = unavailable || atStock;
                    return (
                      <button
                        key={product.id}
                        type="button"
                        onClick={() => addProduct(product)}
                        disabled={disabled}
                        aria-label={`Adicionar ${product.name}`}
                        className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                          disabled
                            ? "cursor-not-allowed border-[#edf0ec] bg-[#f7f8f6] opacity-70"
                            : "border-[#e5ebe3] bg-white hover:border-[#9fbe9a] hover:bg-[#f7fbf5]"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[12px] font-bold text-[#233d2d]">
                            {product.name}
                          </p>
                          <p className="mt-0.5 truncate text-[10px] font-medium text-[#89958a]">
                            {unavailable
                              ? "Indisponível"
                              : atStock
                                ? "Estoque máximo no carrinho"
                                : product.category || "Cardápio"}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2.5">
                          <span className="text-[12px] font-extrabold text-[#244d36]">
                            {money(product.price)}
                          </span>
                          <span
                            className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                              disabled
                                ? "bg-[#e9ede8] text-[#a7b2a8]"
                                : "bg-[#e5f2e1] text-[#2f6542]"
                            }`}
                          >
                            <Plus size={14} />
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="flex min-w-0 flex-col rounded-xl border border-[#e3eae1] bg-[#fbfcfa] p-4">
              {machineWaiting ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 py-10 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#e7f3e3] text-[#2f6542]">
                    <QrCode size={20} />
                  </span>
                  <p className="text-[13px] font-extrabold text-[#244d36]">
                    Aguardando pagamento na maquininha
                  </p>
                  <p className="max-w-[240px] text-[11px] leading-5 text-[#7b887e]">
                    {machineStateText(machineState)}
                  </p>
                  <p className="text-[14px] font-extrabold text-[#244d36]">
                    {money(machineTotal)}
                  </p>
                  <button
                    type="button"
                    onClick={() => void cancelMachineWait()}
                    className="btn-secondary"
                  >
                    Cancelar cobrança
                  </button>
                </div>
              ) : (
                <>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[12px] font-extrabold uppercase tracking-[0.06em] text-[#4d6254]">
                  Carrinho
                </h3>
                <span className="text-[11px] font-semibold text-[#89958a]">
                  {cart.reduce((sum, line) => sum + line.quantity, 0)}{" "}
                  {cart.reduce((sum, line) => sum + line.quantity, 0) === 1 ? "item" : "itens"}
                </span>
              </div>

              {cart.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
                  <ShoppingBag size={22} className="text-[#b3bfb4]" />
                  <p className="mt-2 text-[12px] font-semibold text-[#7b887e]">
                    Carrinho vazio
                  </p>
                  <p className="mt-1 max-w-[220px] text-[11px] leading-4 text-[#95a096]">
                    Clique em um produto ao lado para iniciar uma venda rápida.
                  </p>
                </div>
              ) : (
                <div className="mt-3 max-h-[280px] space-y-2.5 overflow-y-auto pr-1">
                  {cart.map((line) => {
                    const lineExtras = extras.filter((extra) =>
                      extra.productIds.includes(line.product.id),
                    );
                    return (
                      <div
                        key={line.id}
                        className="rounded-xl border border-[#e5ebe3] bg-white p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-[12px] font-bold text-[#233d2d]">
                              {line.product.name}
                            </p>
                            <p className="mt-0.5 text-[11px] font-semibold text-[#5d7564]">
                              {money(line.product.price)} cada
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`Diminuir ${line.product.name}`}
                              onClick={() => changeQuantity(line.id, -1)}
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#dfe6dc] text-[#55745d] hover:bg-[#f3f7f1]"
                            >
                              <Minus size={13} />
                            </button>
                            <span className="w-5 text-center text-[12px] font-extrabold text-[#233d2d]">
                              {line.quantity}
                            </span>
                            <button
                              type="button"
                              aria-label={`Aumentar ${line.product.name}`}
                              onClick={() => changeQuantity(line.id, 1)}
                              disabled={
                                line.quantity >= 99 ||
                                (line.product.stockQty !== null &&
                                  line.quantity >= line.product.stockQty)
                              }
                              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#dfe6dc] text-[#55745d] hover:bg-[#f3f7f1] disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Plus size={13} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Remover ${line.product.name}`}
                              onClick={() => removeLine(line.id)}
                              className="ml-1 flex h-7 w-7 items-center justify-center rounded-lg text-[#bd6a4d] hover:bg-[#fdf1ee]"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>

                        {lineExtras.length > 0 && (
                          <div
                            role="group"
                            aria-label={`Adicionais de ${line.product.name} no balcão`}
                            className="mt-2.5 flex flex-wrap gap-1.5"
                          >
                            {lineExtras.map((extra) => {
                              const active = line.extras.includes(extra.label);
                              return (
                                <button
                                  key={extra.id}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => toggleExtra(line.id, extra.label)}
                                  className={`rounded-full border px-2.5 py-1 text-[10px] font-bold transition-colors ${
                                    active
                                      ? "border-[#6f9e70] bg-[#eaf5e6] text-[#244d36]"
                                      : "border-[#e3e9e1] bg-white text-[#6e7d72] hover:border-[#bfd0bc]"
                                  }`}
                                >
                                  {extra.label}
                                  {extra.price > 0 ? ` +${money(extra.price)}` : ""}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        <input
                          aria-label={`Observação de ${line.product.name}`}
                          value={line.note}
                          onChange={(event) => setNote(line.id, event.target.value)}
                          placeholder="Observação (ex.: sem gelo)"
                          className="input-field mt-2.5 h-8 w-full text-[11px]"
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="mt-4 flex items-center justify-between border-t border-[#e3eae1] pt-3">
                <span className="text-[13px] font-bold text-[#38473e]">Total</span>
                <strong className="text-[20px] font-extrabold text-[#244d36]">
                  {money(total)}
                </strong>
              </div>

              <div className="mt-4">
                <p className="mb-2 text-[11px] font-extrabold uppercase tracking-[0.06em] text-[#4d6254]">
                  Forma de pagamento
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {METHOD_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={method === option.id}
                      onClick={() => {
                        invalidateAttempt();
                        setMethod(option.id);
                        setReceivedInput("");
                        setPixProofChecked(false);
                        setPixCopied(false);
                      }}
                      className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-[10px] font-bold transition-colors ${
                        method === option.id
                          ? "border-[#86ad82] bg-[#eef7ea] text-[#244d36]"
                          : "border-[#e3e9e1] bg-white text-[#76847a] hover:border-[#c9d6c8]"
                      }`}
                    >
                      <option.icon size={16} />
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              {method === "cash" && (
                <div className="mt-3 rounded-xl border border-[#e3e9e1] bg-white p-3">
                  <label className="block text-[11px] font-bold text-[#38473e]">
                    Valor recebido (opcional)
                    <input
                      aria-label="Valor recebido no balcão"
                      inputMode="decimal"
                      value={receivedInput}
                      onChange={(event) => {
                        invalidateAttempt();
                        setReceivedInput(event.target.value);
                      }}
                      placeholder={total.toFixed(2).replace(".", ",")}
                      className="input-field mt-1.5 h-9 w-full text-right text-[12px]"
                    />
                  </label>
                  <div className="mt-2 flex items-center justify-between rounded-lg bg-[#f3f9ef] px-3 py-1.5">
                    <span className="text-[11px] font-semibold text-[#315e40]">Troco</span>
                    <strong className="text-[13px] text-[#244d36]">{money(change)}</strong>
                  </div>
                  {cashShort && (
                    <p className="mt-1.5 text-[10px] font-semibold text-[#bd6a4d]">
                      Valor recebido menor que o total.
                    </p>
                  )}
                </div>
              )}

              {method === "pix" && (
                <div className="mt-3 rounded-xl border border-[#e3e9e1] bg-white p-3">
                  {pixPayload ? (
                    <div className="flex items-center gap-3">
                      <QrStyled
                        value={pixPayload}
                        size={92}
                        className="shrink-0 rounded-lg bg-white p-1 ring-1 ring-[#e9ece5]"
                      />
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold text-[#244d36]">
                          Pix de {money(total)}
                        </p>
                        <p className="mt-1 text-[10px] leading-4 text-[#7b887e]">
                          Mostre o QR ou copie o código para o cliente pagar.
                        </p>
                        <button
                          type="button"
                          onClick={() => void copyPix()}
                          className="btn-secondary mt-1.5 h-7 px-2.5 text-[10px]"
                        >
                          <Copy size={12} /> {pixCopied ? "Copiado!" : "Copiar Pix"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[10px] leading-4 text-[#7b887e]">
                      Configure a chave Pix na aba Pagamentos para exibir o QR. Enquanto isso,
                      confirme o comprovante manualmente.
                    </p>
                  )}
                  <label className="mt-2.5 flex cursor-pointer items-start gap-2 text-[10px] leading-4 text-[#6d7d71]">
                    <input
                      type="checkbox"
                      checked={pixProofChecked}
                      onChange={(event) => {
                        invalidateAttempt();
                        setPixProofChecked(event.target.checked);
                      }}
                      className="mt-0.5 accent-[#315e40]"
                    />
                    Conferi o comprovante Pix de {money(total)} - o valor caiu na conta.
                  </label>
                </div>
              )}

              {error && (
                <p
                  role="alert"
                  className="mt-3 rounded-lg border border-[#f0d3cb] bg-[#fdf3f0] px-3 py-2 text-[11px] font-semibold leading-4 text-[#a95743]"
                >
                  {error}
                </p>
              )}

              {machineNotice && (
                <p
                  role="status"
                  className="mt-3 rounded-lg border border-[#cfe4c9] bg-[#f2faef] px-3 py-2 text-[11px] font-semibold leading-4 text-[#315e40]"
                >
                  {machineNotice}
                </p>
              )}

              <button
                type="button"
                onClick={() => void submit()}
                disabled={!canSubmit}
                className="btn-primary mt-4 w-full justify-center disabled:opacity-50"
              >
                <Check size={16} />{" "}
                {busy ? "Finalizando venda..." : `Finalizar venda · ${money(total)}`}
              </button>
                </>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
