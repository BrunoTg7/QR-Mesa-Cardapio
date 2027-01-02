import {
  ArrowRight,
  ArrowRightLeft,
  ArrowUpRight,
  Banknote,
  Check,
  Copy,
  CreditCard,
  KeyRound,
  LayoutGrid,
  Plus,
  Printer,
  QrCode,
  Search,
  ShoppingBag,
  ToggleLeft,
  ToggleRight,
  UtensilsCrossed,
  Wallet,
  X,
} from "lucide-react";
import { QrStyled } from "./QrStyled";
import { PrintCard } from "./QrFrame";
import PlanLimitModal from "./PlanLimitModal";
import {
  setPrintPageRule,
  computePrintLayout,
  waitForQrReady,
  PRINT_MARGIN_MM,
  PRINT_GAP_MM,
} from "./lib/qrExport";
import { createPortal } from "react-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import { tableQrSecretPath } from "./lib/routes";
import {
  DEFAULT_PAYMENT_CONFIG,
  money,
  orderTotal,
  defaultQrStyle,
  normalizeQrStyle,
  type CatalogExtra,
  type Order,
  type OrderItem,
  type PaymentConfig,
  type Product,
  type QrStyle,
  type Table,
} from "./data";
import { copyText } from "./lib/clipboard";
import { buildPixPayload, isValidPixKey } from "./lib/pix";
import {
  fetchOpenBill,
  validateCoupon,
  type CounterSaleRequest,
  type CouponPreview,
  type PaymentInput,
  type PaymentResult,
} from "./lib/realdata";
import { usePanelPayments } from "./lib/hooks";
import { tableLimit } from "./lib/subscription";
import { Heading, Stat } from "./PanelUi";
import TableOpsModal from "./TableOpsModal";
import CounterSaleModal from "./CounterSaleModal";
import {
  cancelMachineCharge,
  chargeTableOnMachine,
  isCardMachineMethod,
  machineFailureText,
  machineStateText,
  pollMachineCharge,
  type CardChargeState,
} from "./lib/cardMachine";

type StaffCartLine = {
  id: string;
  product: Product;
  quantity: number;
  note: string;
  extras: string[];
};

// Pedido manual do garçom/caixa (v1): nome + busca/categoria + quantidade e
// observação por item. Extras ficam de fora - "sem cebola" e afins vão no
// campo de nota. Janelas de horário não valem aqui: quem vende é a equipe.
function StaffOrderModal({
  table,
  products,
  categories,
  extras,
  onClose,
  onSubmit,
}: {
  table: number;
  products: Product[];
  categories: string[];
  extras: CatalogExtra[];
  onClose: () => void;
  onSubmit: (name: string, items: OrderItem[]) => Promise<string | null>;
}) {
  const [customerName, setCustomerName] = useState("Balcão");
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState("Todos");
  const [cart, setCart] = useState<StaffCartLine[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const categoryChips = ["Todos", ...categories];
  const visible = products.filter((product) => {
    if (activeCategory !== "Todos" && product.category !== activeCategory) return false;
    const needle = query.trim().toLowerCase();
    if (needle && !product.name.toLowerCase().includes(needle)) return false;
    return true;
  });
  const total = cart.reduce(
    (sum, line) =>
      sum +
      (line.product.price +
        line.extras
          .map((label) => {
            const extra = extras.find((e) => e.label === label);
            return extra?.price ?? 0;
          })
          .reduce((a, b) => a + b, 0)) *
        line.quantity,
    0,
  );

  const addProduct = (product: Product) => {
    if (!product.available || product.stockQty === 0) return;
    setCart((current) => {
      const index = current.findIndex((line) => line.product.id === product.id);
      if (index >= 0) {
        return current.map((line, position) =>
          position === index ? { ...line, quantity: line.quantity + 1 } : line,
        );
      }
      return [...current, { id: crypto.randomUUID(), product, quantity: 1, note: "", extras: [] }];
    });
  };
  const changeQuantity = (id: string, delta: number) => {
    setCart((current) =>
      current
        .map((line) => (line.id === id ? { ...line, quantity: line.quantity + delta } : line))
        .filter((line) => line.quantity > 0),
    );
  };
  const setNote = (id: string, note: string) => {
    setCart((current) => current.map((line) => (line.id === id ? { ...line, note } : line)));
  };
  const submit = async () => {
    if (!cart.length || busy) return;
    setBusy(true);
    setError("");
    const submitError = await onSubmit(
      customerName.trim() || "Balcão",
      cart.map((line) => ({
        id: line.id,
        productId: line.product.id,
        name: line.product.name,
        price: line.product.price,
        quantity: line.quantity,
        extras: line.extras,
        note: line.note.trim(),
      })),
    );
    setBusy(false);
    if (submitError) {
      setError(submitError);
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#10251b]/55 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Novo pedido - Mesa ${table}`}
        className="flex max-h-[86vh] w-full max-w-[560px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between border-b border-[#edf0ea] p-5">
          <div>
            <p className="eyebrow">NOVO PEDIDO</p>
            <h2 className="mt-1 text-[22px] font-bold tracking-tight">
              Mesa {String(table).padStart(2, "0")}
            </h2>
          </div>
          <button
            aria-label="Fechar"
            className="rounded-lg p-2 hover:bg-gray-100"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>

        <div className="border-b border-[#edf0ea] px-5 py-4">
          <label className="mb-2 block text-[11px] font-bold uppercase tracking-[0.08em] text-[#869087]">
            Nome do cliente
          </label>
          <input
            value={customerName}
            onChange={(event) => setCustomerName(event.target.value)}
            placeholder="Balcão"
            className="w-full rounded-xl border border-[#e2e7e0] px-3.5 py-2.5 text-[14px] outline-none focus:border-[#3f7a58]"
          />
          <div className="relative mt-3">
            <Search
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#9aa69c]"
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar item (ex.: Coca)"
              className="w-full rounded-xl border border-[#e2e7e0] py-2.5 pl-9 pr-3.5 text-[14px] outline-none focus:border-[#3f7a58]"
            />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {categoryChips.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => setActiveCategory(chip)}
                className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition-colors ${
                  activeCategory === chip
                    ? "bg-[#2f5b45] text-white"
                    : "bg-[#f1f4ef] text-[#5f6b61] hover:bg-[#e7ece5]"
                }`}
              >
                {chip}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {visible.length ? (
            <div className="space-y-2">
              {visible.map((product) => {
                const soldOut = product.stockQty === 0;
                const paused = !product.available;
                const disabled = soldOut || paused;
                const inCart = cart.find((line) => line.product.id === product.id)?.quantity ?? 0;
                return (
                  <button
                    key={product.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => addProduct(product)}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3 text-left transition-colors ${
                      disabled
                        ? "border-[#eceeeb] bg-[#f7f8f6] opacity-60"
                        : "border-[#e9ece5] hover:border-[#c9d6c6] hover:bg-[#f7faf5]"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-semibold text-[#26382d]">
                        {product.name}
                      </p>
                      <p className="mt-0.5 truncate text-[12px] text-[#929c93]">
                        {product.description || product.category}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {soldOut && (
                        <span className="rounded-full bg-[#fdeae4] px-2 py-0.5 text-[10px] font-bold text-[#b4552f]">
                          Esgotado
                        </span>
                      )}
                      {paused && (
                        <span className="rounded-full bg-[#fff1e6] px-2 py-0.5 text-[10px] font-bold text-[#a06b1f]">
                          Pausado
                        </span>
                      )}
                      {inCart > 0 && (
                        <span className="rounded-full bg-[#e6f1e5] px-2 py-0.5 text-[10px] font-bold text-[#39885a]">
                          {inCart}x
                        </span>
                      )}
                      <span className="text-[13px] font-bold text-[#2f5b45]">
                        {money(product.price)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="empty-state">Nenhum item encontrado.</div>
          )}
        </div>

        <div className="border-t border-[#edf0ea] px-5 py-4">
          {cart.length > 0 && (
            <div className="mb-3 space-y-2">
              {cart.map((line) => (
                <div key={line.id} className="rounded-xl border border-[#e9ece5] p-3">
                  <div className="flex items-center justify-between gap-3">
                    <p className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[#26382d]">
                      {line.product.name}
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label={`Diminuir ${line.product.name}`}
                        onClick={() => changeQuantity(line.id, -1)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#e2e7e0] text-[#5f6b61] hover:bg-[#f3f6f1]"
                      >
                        −
                      </button>
                      <span className="w-5 text-center text-[13px] font-bold text-[#26382d]">
                        {line.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label={`Aumentar ${line.product.name}`}
                        onClick={() => changeQuantity(line.id, 1)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#e2e7e0] text-[#5f6b61] hover:bg-[#f3f6f1]"
                      >
                        +
                      </button>
                    </div>
                  </div>
                  <input
                    value={line.note}
                    onChange={(event) => setNote(line.id, event.target.value)}
                    placeholder="Observação (ex.: sem cebola)"
                    className="mt-2 w-full rounded-lg border border-[#edf0ea] px-3 py-2 text-[12px] outline-none focus:border-[#3f7a58]"
                  />
                  {/* Adicionais da linha (Fase 1 item 1) */}
                  {(() => {
                    const productExtras = extras.filter((extra) =>
                      extra.productIds.includes(line.product.id),
                    );
                    if (productExtras.length === 0) return null;
                    return (
                      <div
                        key={`${line.id}-extras`}
                        className="mt-2 flex flex-wrap gap-1.5"
                        role="group"
                        aria-label={`Adicionais de ${line.product.name}`}
                      >
                        {productExtras.map((extra) => (
                          <button
                            key={extra.id}
                            type="button"
                            role="button"
                            aria-pressed={line.extras.includes(extra.label)}
                            onClick={() =>
                              setCart((current) =>
                                current.map((l) =>
                                  l.id === line.id
                                    ? {
                                        ...l,
                                        extras: l.extras.includes(extra.label)
                                          ? l.extras.filter((e) => e !== extra.label)
                                          : [...l.extras, extra.label],
                                      }
                                    : l,
                                ),
                              )
                            }
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-medium transition ${
                              line.extras.includes(extra.label)
                                ? "bg-[#2f5b45] text-white"
                                : "border border-[#e3e9df] text-[#647469] hover:bg-[#f3f8f0]"
                            }`}
                          >
                            <span>
                              {extra.label} +{money(extra.price)}
                            </span>
                          </button>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              ))}
            </div>
          )}
          {error && <p className="mb-3 text-[12px] font-semibold text-[#b4552f]">{error}</p>}
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[12px] font-bold uppercase tracking-[0.08em] text-[#869087]">
              Total
            </span>
            <span className="text-[18px] font-bold text-[#26382d]">{money(total)}</span>
          </div>
          <button
            type="button"
            disabled={!cart.length || busy}
            onClick={() => void submit()}
            className="btn-primary w-full justify-center disabled:opacity-50"
          >
            <ShoppingBag size={17} /> {busy ? "Enviando..." : "Enviar para a cozinha"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function Cashier({
  orders,
  onPay,
  onRegisterPayment,
  restaurantId,
  paymentConfig,
  canDiscount = false,
  planBlocked = false,
  tables,
  onTables,
  qrPrefix = "/mesa/",
  restaurantName = "Casa do Pátio",
  qrStyle = null,
  logoUrl = "",
  plan = "basico",
  go,
  pins = {},
  onRegeneratePin,
  onRelease,
  onCancelOrder,
  onCancelTable,
  products = [],
  categories = [],
  extras = [],
  onStaffOrder,
  onCounterSale,
  onReloadOrders,
  machineEnabled,
}: {
  orders: Order[];
  // S10 (Fase 2): o drawer manda a composição (taxa/desconto/gorjeta/cupom/
  // método/troco) e recebe a conta gravada de volta - sem `total`, que agora
  // é recalculado no servidor (D4).
  onPay: (table: number, name?: string, payment?: PaymentInput) => Promise<PaymentResult>;
  // Rateio (D13): parcelas 2..N entram na mesma bill via register_payment.
  onRegisterPayment?: (input: {
    billId: string;
    method: PaymentInput["method"];
    amount?: number;
    received?: number;
  }) => Promise<PaymentResult>;
  restaurantId?: string;
  paymentConfig?: PaymentConfig;
  // D7: desconto manual e cupom são de dono/gerente - o caixa não negocia.
  canDiscount?: boolean;
  // Modo consulta (spec 2026-10-18): assinatura bloqueada - o cadastro de
  // mesas trava, mas o caixa continua vivo (fechar conta/pedido do salão).
  planBlocked?: boolean;
  tables: Table[];
  onTables: (tables: Table[]) => void;
  qrPrefix?: string;
  restaurantName?: string;
  qrStyle?: QrStyle | null;
  logoUrl?: string;
  plan?: string;
  go?: (destination: string) => void;
  // S8 (D5/D10): PIN de cada mesa com comanda aberta (chave = uid) e as duas
  // ações do caixa. Sem props o bloco de sessão simplesmente não aparece.
  pins?: Record<string, string>;
  onRegeneratePin?: (tableUid: string) => Promise<{ pin?: string; error?: string }>;
  onRelease?: (tableUid: string) => Promise<string | null>;
  // P1: cancelar um pedido do salão (drawer) e a mesa inteira (bloco de
  // sessão). Sem a prop o botão simplesmente não aparece.
  onCancelOrder?: (orderId: string) => Promise<string | null>;
  onCancelTable?: (tableUid: string) => Promise<{
    ok: boolean;
    error?: string;
    cancelledOrders?: number;
    cancelledBills?: number;
  }>;
  // Novo pedido manual (garçom/caixa): catálogo da mesa + envio. Sem as props
  // o botão "+ Novo pedido" simplesmente não aparece no drawer.
  products?: Product[];
  categories?: string[];
  extras?: CatalogExtra[];
  onStaffOrder?: (table: number, order: Order) => Promise<string | null>;
  // Migração 47: venda rápida sem mesa (fechamento atômico no servidor).
  onCounterSale?: (input: CounterSaleRequest) => Promise<PaymentResult>;
  onReloadOrders?: () => void;
  // Migração 48: maquininha conectada - cartão de crédito/débito/vale do
  // drawer vai para o terminal em vez de baixa manual.
  machineEnabled?: boolean;
}) {
  const navigate = go ?? ((destination: string) => window.location.assign(destination));
  const style = normalizeQrStyle(qrStyle ?? defaultQrStyle);
  const [selectedTable, setSelectedTable] = useState<number | null>(null);
  const [salaoTab, setSalaoTab] = useState<"salao" | "balcao">("salao");
  const [mode, setMode] = useState<"full" | "person" | "split" | "fixed">("full");
  const [person, setPerson] = useState("");
  const [message, setMessage] = useState("");
  const [editingTable, setEditingTable] = useState<Table | null>(null);
  const [planLimitOpen, setPlanLimitOpen] = useState(false);
  const [printTable, setPrintTable] = useState<number | null>(null);
  // Novo pedido manual (garçom/caixa): modal de catálogo aberto por mesa.
  const [staffOrderOpen, setStaffOrderOpen] = useState(false);
  const [tableOpsOpen, setTableOpsOpen] = useState(false);
  // Migração 47: venda de balcão atrás de um botão + modal (o card não fica
  // mais fixo na tela do caixa).
  const [counterSaleOpen, setCounterSaleOpen] = useState(false);
  // Migração 48: cartão na maquininha (drawer) - assíncrono: a conta nasce
  // pendente e só quita quando o provedor confirma (polling aqui na UI).
  const [machineCharge, setMachineCharge] = useState<{
    chargeId: string;
    total: number;
  } | null>(null);
  const [machineWaiting, setMachineWaiting] = useState(false);
  const [machineState, setMachineState] = useState<CardChargeState | null>(null);
  const machineRunRef = useRef(0);
  useEffect(() => {
    // Trocar/fechar a mesa abandona a espera (a cobrança segue no provedor
    // até expirar lá; o botão Cancelar da espera encerra de vez).
    machineRunRef.current += 1;
    setMachineWaiting(false);
    setMachineCharge(null);
    setMachineState(null);
  }, [selectedTable]);
  useEffect(
    () => () => {
      machineRunRef.current += 1;
    },
    [],
  );
  // S10 Fase 2 (D16): drawer em 2 passos - resumo/composição → recebimento.
  const [step, setStep] = useState<"summary" | "receive">("summary");
  const [feeOn, setFeeOn] = useState(true);
  const [discountMode, setDiscountMode] = useState<"value" | "percent">("value");
  const [discountInput, setDiscountInput] = useState("");
  const [couponInput, setCouponInput] = useState("");
  const [couponApplied, setCouponApplied] = useState<{
    code: string;
    preview: CouponPreview;
  } | null>(null);
  const now = Date.now();
  const [couponError, setCouponError] = useState("");
  const [tipInput, setTipInput] = useState("");
  const [splitCount, setSplitCount] = useState(2);
  const [fixedValues, setFixedValues] = useState<Record<string, string>>({});
  const [method, setMethod] = useState<PaymentInput["method"] | null>(null);
  const [receivedInput, setReceivedInput] = useState("");
  const [parts, setParts] = useState<number[]>([]);
  const [partsDone, setPartsDone] = useState(0);
  const [activeBillId, setActiveBillId] = useState<string | null>(null);
  const [liveRemaining, setLiveRemaining] = useState<number | null>(null);
  const [payBusy, setPayBusy] = useState(false);
  const [pixCopied, setPixCopied] = useState(false);
  // S10: baixa manual de Pix só depois de o caixa conferir o comprovante -
  // evita "valor pago a menor" virar perda. Zera ao trocar de método ou passo.
  const [pixProofChecked, setPixProofChecked] = useState(false);
  useEffect(() => {
    setPixProofChecked(false);
  }, [method, step]);
  // Migração 47: a linha técnica "Balcão" (isCounter, number 0) nunca é uma
  // mesa de salão - mapa, estatísticas, cadastro, QR e drawer usam só as
  // mesas físicas. O card de venda rápida usa a presença dela para saber se a
  // migração já está aplicada.
  const salaoTables = tables.filter((table) => !table.isCounter);
  const counterTable = tables.find((table) => table.isCounter) ?? null;
  const counterAvailable = Boolean(restaurantId && counterTable && onCounterSale);
  const counterUnavailableMessage = !restaurantId
    ? "Venda no balcão indisponível: serviço não configurado."
    : !onCounterSale
      ? "Venda no balcão indisponível neste painel."
      : !counterTable
        ? "Venda no balcão indisponível: aplique a migração 47 no Supabase e recarregue o painel."
        : undefined;
  const tableOrders = orders.filter((order) => order.table === selectedTable);
  // P2 (migração 40): pedidos abertos com item de rota balcão - a aba
  // "Balcão" (bebidas etc. que o caixa atende; a cozinha não vê esses itens).
  // Migração 47: pedidos da mesa técnica (table 0) também caem aqui e são
  // identificados como "Balcão", nunca "Mesa 00".
  const balcaoOrders = orders.filter(
    (order) =>
      order.table === 0 || order.items.some((item) => item.route === "balcao"),
  );
  const orderTableLabel = (order: Order) =>
    order.table === 0 ? "Balcão" : `Mesa ${String(order.table).padStart(2, "0")}`;
  const drawerTable = salaoTables.find((item) => item.id === selectedTable) ?? null;
  // S11: URL do QR de uma mesa, com o segredo embutido (`?chave=`) quando a
  // tabela tem `secret` (banco com a migração 16). O slug sai do `qrPrefix`.
  const qrSlug = qrPrefix.match(/^\/([^/]+)\/mesa\//)?.[1] ?? "";
  const tableQrValue = (tableId: number) => {
    const row = salaoTables.find((item) => item.id === tableId) ?? null;
    return `${window.location.origin}${tableQrSecretPath(qrSlug, tableId, row?.secret)}`;
  };
  const people = [...new Set(tableOrders.map((order) => order.name))];
  // Abre/reusa a mesa: zera todo o estado do fluxo (fechar o drawer também
  // passa por aqui - selectedTable vira null).
  useEffect(() => {
    const cfg = paymentConfig ?? DEFAULT_PAYMENT_CONFIG;
    setStep("summary");
    setFeeOn(cfg.serviceFeeEnabled);
    setMode("full");
    setPerson("");
    setDiscountMode("value");
    setDiscountInput("");
    setCouponInput("");
    setCouponApplied(null);
    setCouponError("");
    setTipInput("");
    setSplitCount(2);
    setFixedValues({});
    setMethod(null);
    setReceivedInput("");
    setParts([]);
    setPartsDone(0);
    setActiveBillId(null);
    setLiveRemaining(null);
    setPayBusy(false);
    setPixCopied(false);
  }, [selectedTable, paymentConfig]);
  const activeTables = salaoTables.filter((table) => table.active).length;
  // Guarda do limite em duas camadas (D8): aqui é a camada de UI. A segunda
  // é o guard dentro de `syncTables`, para a outra aba não passar por baixo.
  const limit = tableLimit(plan);
  const atLimit = limit !== null && activeTables >= limit;
  const deleteTable = (item: Table) => {
    if (planBlocked) {
      window.alert("Assinatura bloqueada - assine para religar o cadastro de mesas.");
      return;
    }
    if (orders.some((order) => order.table === item.id)) {
      window.alert("Mesa com pedidos em andamento. Finalize ou desative antes de excluir.");
      return;
    }
    const label = `Excluir a Mesa ${String(item.id).padStart(2, "0")}? Ela sai do cadastro e os QR Codes dela param de abrir.`;
    if (!window.confirm(label)) return;
    onTables(salaoTables.filter((table) => table.id !== item.id));
  };
  // ---- S8: sessão da comanda no caixa (D5/D10) ----------------------------
  const [sessionBusy, setSessionBusy] = useState<string | null>(null);
  const sessionLabel = (item: Table) => `Mesa ${String(item.id).padStart(2, "0")}`;
  const regeneratePin = async (item: Table) => {
    if (!item.uid || !onRegeneratePin || sessionBusy) return;
    const label = `Gerar um novo PIN para a ${sessionLabel(item)}? O PIN atual deixa de valer na hora.`;
    if (!window.confirm(label)) return;
    setSessionBusy(item.uid);
    const result = await onRegeneratePin(item.uid);
    setSessionBusy(null);
    if (result.error) {
      window.alert(result.error);
      return;
    }
    setMessage(`Novo PIN da ${sessionLabel(item)}: ${result.pin}`);
    window.setTimeout(() => setMessage(""), 8000);
  };
  const releaseSession = async (item: Table) => {
    if (!item.uid || !onRelease || sessionBusy) return;
    const label = `Liberar a ${sessionLabel(item)}? A comanda fecha e os aparelhos pedem o PIN de novo.`;
    if (!window.confirm(label)) return;
    setSessionBusy(item.uid);
    const error = await onRelease(item.uid);
    setSessionBusy(null);
    if (error) {
      window.alert(`Não foi possível liberar a mesa: ${error}`);
      return;
    }
    setMessage(`${sessionLabel(item)} liberada - comanda fechada.`);
    window.setTimeout(() => setMessage(""), 5000);
  };
  // ---- P1: cancelamentos (pedido individual + mesa inteira) ----------------
  const [cancelBusy, setCancelBusy] = useState<string | null>(null);
  const cancelDineInOrder = async (order: Order) => {
    if (!onCancelOrder || cancelBusy) return;
    const label = `Cancelar o pedido de ${order.name}? Ele sai do preparo e some da conta.`;
    if (!window.confirm(label)) return;
    setCancelBusy(order.id);
    const error = await onCancelOrder(order.id);
    setCancelBusy(null);
    if (error) {
      window.alert(`Não foi possível cancelar: ${error}`);
      return;
    }
    setMessage(`Pedido de ${order.name} cancelado.`);
    window.setTimeout(() => setMessage(""), 5000);
  };
  const cancelTableSession = async (item: Table) => {
    if (!item.uid || !onCancelTable || sessionBusy) return;
    const label =
      `CANCELAR a ${sessionLabel(item)}? Os pedidos abertos serão cancelados, ` +
      `as contas abertas viram canceladas e a sessão é liberada. ` +
      `Pedidos já pagos NÃO são desfeitos.`;
    if (!window.confirm(label)) return;
    setSessionBusy(item.uid);
    const result = await onCancelTable(item.uid);
    setSessionBusy(null);
    if (!result.ok) {
      window.alert(`Não foi possível cancelar a mesa: ${result.error ?? "tente de novo."}`);
      return;
    }
    setMessage(
      `${sessionLabel(item)} cancelada - ${result.cancelledOrders ?? 0} pedido(s) e ${result.cancelledBills ?? 0} conta(s).`,
    );
    window.setTimeout(() => setMessage(""), 6000);
  };
  const subtotal = tableOrders
    .filter((order) => mode !== "person" || order.name === person)
    .reduce((sum, order) => sum + orderTotal(order), 0);
  // ---- S10: composição financeira (D12) e recebimento -----------------------
  const cfg = paymentConfig ?? DEFAULT_PAYMENT_CONFIG;
  const round2 = (value: number) => Math.round(value * 100) / 100;
  const parseAmount = (value: string) => {
    const parsed = Number(value.replace(",", ".").trim());
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  };
  // Taxa só existe se a loja ligou E o caixa não removeu no passo 1 (AND do
  // servidor): cliente não zera a taxa da loja, mas o caixa pode conceder.
  const feePreview =
    cfg.serviceFeeEnabled && feeOn ? round2((subtotal * cfg.serviceFeePercentage) / 100) : 0;
  const manualDiscount = canDiscount
    ? discountMode === "percent"
      ? round2((subtotal * parseAmount(discountInput)) / 100)
      : parseAmount(discountInput)
    : 0;
  const couponDiscount = couponApplied
    ? couponApplied.preview.discountType === "percentage"
      ? Math.min(
          round2((subtotal * couponApplied.preview.discountValue) / 100),
          couponApplied.preview.maxDiscountAmount ?? Number.POSITIVE_INFINITY,
        )
      : Math.min(couponApplied.preview.discountValue, subtotal)
    : 0;
  // Acima do subtotal é recusa do servidor (discount_above_total) - a UI
  // avisa e trava o Continuar em vez de deixar o RPC derrubar depois.
  const discountAbove = manualDiscount + couponDiscount > subtotal;
  const discountPreview = Math.min(manualDiscount + couponDiscount, subtotal);
  const tipPreview = parseAmount(tipInput);
  const totalPreview = round2(subtotal + feePreview - discountPreview + tipPreview);
  const fixedSum = people.reduce((sum, name) => sum + parseAmount(fixedValues[name] ?? ""), 0);
  const fixedRestante = round2(totalPreview - fixedSum);
  const splitMode = mode === "split" || mode === "fixed";
  // Valor da próxima cobrança: parte do rateio, ou o saldo da conta (uma
  // conta reaberta com rateio anterior cobra o restante, não o total).
  const currentAmount =
    splitMode && partsDone < parts.length ? parts[partsDone] : (liveRemaining ?? totalPreview);
  // QR Pix estático (Fase 3A): payload EMV gerado aqui mesmo, sem gateway.
  // Sem chave configurada (ou chave inválida) volta null e o drawer mostra o
  // aviso de configuração - a baixa continua sendo pelo comprovante.
  const pixPayload = useMemo(() => {
    if (method !== "pix" || currentAmount <= 0) return null;
    const key = cfg.staticPixKey?.trim() ?? "";
    if (!isValidPixKey(key)) return null;
    try {
      return buildPixPayload({
        key,
        merchantName: cfg.staticPixHolder ?? "",
        merchantCity: cfg.staticPixCity ?? "",
        amount: currentAmount,
        txid: selectedTable ? `MESA${selectedTable}` : "***",
      });
    } catch {
      return null;
    }
  }, [method, currentAmount, cfg, selectedTable]);
  const copyPixCode = async () => {
    if (!pixPayload) return;
    const ok = await copyText(pixPayload);
    setPixCopied(ok);
    if (ok) window.setTimeout(() => setPixCopied(false), 2500);
  };
  const methodOptions: {
    id: PaymentInput["method"];
    label: string;
    icon: typeof QrCode;
  }[] = [
    { id: "pix", label: "Pix", icon: QrCode },
    { id: "credit_card", label: "Crédito", icon: CreditCard },
    { id: "debit_card", label: "Débito", icon: CreditCard },
    { id: "cash", label: "Dinheiro", icon: Banknote },
    { id: "meal_voucher", label: "Voucher", icon: Wallet },
  ];
  // Ocupada = comanda aberta no sistema (sessão ativa) OU pedido em aberto.
  // Com só `hasOrders` a mesa aparecia verde no mapa enquanto a equipe já
  // estava usando (QR escaneado, PIN na mão) - o caixa não enxergava.
  const occupiedTable = (table: Table) =>
    table.active &&
    (Boolean(table.session?.active) || orders.some((order) => order.table === table.id));
  const busy = salaoTables.filter(occupiedTable).length;
  const printFicha = (id: number) => {
    setPrintTable(id);
    setPrintPageRule("a4");
    // O portal só monta no próximo render e o QR só desenha quando o
    // QRCodeStyling terminar (logo incluso). Sem essa espera a ficha sai
    // impressa sem o código - o print era disparado 50ms depois do clique.
    void (async () => {
      await waitForQrReady(".table-print .qr-placemat-qr svg");
      document.body.classList.add("printing-table");
      window.addEventListener(
        "afterprint",
        () => {
          document.body.classList.remove("printing-table");
          setPrintTable(null);
        },
        { once: true },
      );
      window.print();
    })();
  };
  const fichaLayout = computePrintLayout(style.displayFormat || "tstand", "a4");
  const flash = (text: string, ms = 5000) => {
    setMessage(text);
    window.setTimeout(() => setMessage(""), ms);
  };
  // S10 Fase 5: o webhook aprova a transação → o canal panel-payments entrega
  // o evento aqui e vira o mesmo toast transitório do caixa.
  usePanelPayments(restaurantId || null, (amount) => {
    flash(`Pagamento aprovado - ${money(amount)}`);
  });
  const applyCoupon = async () => {
    const code = couponInput.trim();
    if (!code || !restaurantId) return;
    const { preview, error } = await validateCoupon({ restaurantId, code, subtotal });
    if (error || !preview) {
      setCouponApplied(null);
      setCouponError(error ?? "Cupom inválido.");
      return;
    }
    setCouponApplied({ code: code.toUpperCase(), preview });
    setCouponError("");
    setCouponInput("");
  };
  // Passo 1 → 2: congela as parcelas do rateio (D13). Valor fixo com soma
  // acima da conta é recusa antes de cobrar - o servidor recusaria depois.
  // Bill de mesa já aberta (rateio retomado) → as parcelas repartem o
  // SALDO, senão a 1ª parte seria cobrada duas vezes.
  const startReceive = async () => {
    if (!tableOrders.length) return;
    if (discountAbove) {
      flash("Desconto maior que o valor da conta.");
      return;
    }
    if (mode === "fixed" && fixedRestante < 0) {
      flash("Os valores informados somam mais que a conta.");
      return;
    }
    const openBill = drawerTable?.uid ? await fetchOpenBill(drawerTable.uid) : null;
    if (openBill) {
      setActiveBillId(openBill.billId);
      setLiveRemaining(round2(openBill.total - openBill.paidAmount));
    } else {
      setActiveBillId(null);
      setLiveRemaining(null);
    }
    const base = openBill ? round2(openBill.total - openBill.paidAmount) : totalPreview;
    let nextParts: number[] = [];
    if (mode === "split") {
      const each = splitCount > 0 ? round2(base / splitCount) : 0;
      nextParts = Array.from({ length: Math.max(splitCount - 1, 0) }, () => each);
      nextParts.push(round2(base - each * Math.max(splitCount - 1, 0)));
    } else if (mode === "fixed") {
      nextParts = people
        .map((name) => parseAmount(fixedValues[name] ?? ""))
        .filter((value) => value > 0);
    }
    setParts(nextParts);
    setPartsDone(0);
    setMethod(null);
    setReceivedInput("");
    setStep("receive");
  };
  const finishPayment = (result: { change?: number; remaining?: number }) => {
    const changePart = (result.change ?? 0) > 0 ? ` Troco: ${money(result.change ?? 0)}.` : "";
    const restPart =
      (result.remaining ?? 0) > 0 ? ` Restante: ${money(result.remaining ?? 0)}.` : "";
    flash(
      mode === "person"
        ? `Pagamento de ${person} registrado com sucesso.${changePart}${restPart}`
        : `Pagamento confirmado. Mesa ${String(selectedTable).padStart(2, "0")} liberada!${changePart}${restPart}`,
      6000,
    );
    setSelectedTable(null);
  };
  const pay = async (forceManual = false) => {
    if (selectedTable === null || payBusy) return;
    if (!tableOrders.length && !activeBillId) return;
    if (mode === "person" && !person) return;
    if (!method) {
      flash("Escolha a forma de pagamento.");
      return;
    }
    // Migração 48: com a maquininha conectada, crédito/débito/vale vão para
    // o terminal — a menos que o funcionário escolha o registro manual.
    if (
      !forceManual &&
      machineEnabled &&
      restaurantId &&
      isCardMachineMethod(method) &&
      drawerTable?.uid
    ) {
      await payOnMachine();
      return;
    }
    // Guarda extra (S10): Pix manual exige comprovante conferido - o mesmo
    // check que desabilita o botão, aqui por via das duas.
    if (method === "pix" && !pixProofChecked) {
      flash("Confira o comprovante Pix antes de concluir.");
      return;
    }
    // Último passo do rateio com saldo em aberto: cobra o restante (sem
    // `amount` o servidor calcula o saldo) em vez de uma parcela fixa.
    const collectingRestante = splitMode && partsDone >= parts.length;
    const amount = splitMode && !collectingRestante ? parts[partsDone] : undefined;
    const baseAmount = amount ?? liveRemaining ?? totalPreview;

    let received: number | undefined;
    if (method === "cash" && receivedInput.trim()) {
      const parsed = Number(receivedInput.replace(",", "."));
      // Troco negativo recusado ANTES do RPC (mesma checagem do servidor).
      if (!Number.isFinite(parsed) || parsed < baseAmount) {
        flash("Valor recebido menor que o total.");
        return;
      }
      received = parsed;
    }

    setPayBusy(true);
    const result =
      activeBillId && splitMode && onRegisterPayment
        ? await onRegisterPayment({ billId: activeBillId, method, amount, received })
        : await onPay(selectedTable, mode === "person" ? person : undefined, {
            serviceFeeEnabled: feeOn,
            discount: manualDiscount,
            tip: tipPreview,
            couponCode: couponApplied?.code,
            method,
            amount,
            received,
          });
    setPayBusy(false);

    if (result.error) {
      flash(result.error, 7000);
      return;
    }

    const remaining = result.remaining ?? 0;
    setLiveRemaining(remaining);
    if (result.bill) setActiveBillId(result.bill.billId);

    if (splitMode && remaining > 0) {
      const done = Math.min(partsDone + 1, parts.length);
      if (partsDone < parts.length) setPartsDone(partsDone + 1);
      setReceivedInput("");
      flash(
        done < parts.length
          ? `Parcela recebida - ${parts.length - done} de ${parts.length} restantes. Restante: ${money(remaining)}.`
          : `Parcela recebida. Restante: ${money(remaining)}.`,
        7000,
      );
      return; // fica no passo 2 para a próxima parcela
    }
    finishPayment({ change: result.change, remaining });
  };

  // Migração 48: cartão na maquininha - fecha a conta pendente (close_bill
  // p_status=pending dentro da edge function) e envia o valor ao terminal;
  // o polling confirma e o settle_bill quita tudo.
  const payOnMachine = async () => {
    if (!method || !drawerTable?.uid || !restaurantId || selectedTable === null) return;
    const collectingRestante = splitMode && partsDone >= parts.length;
    const amount = splitMode && !collectingRestante ? parts[partsDone] : undefined;
    setPayBusy(true);
    const result = await chargeTableOnMachine({
      restaurantId,
      tableUid: drawerTable.uid,
      method,
      scope: mode === "person" ? "pessoa" : "mesa",
      person: mode === "person" ? person : null,
      serviceFeeEnabled: feeOn,
      discount: manualDiscount,
      tip: tipPreview,
      couponCode: couponApplied?.code,
      amount,
    });
    setPayBusy(false);
    if (!result.ok) {
      flash(result.error, 7000);
      return;
    }
    setMachineCharge({ chargeId: result.chargeId, total: result.total });
    setMachineWaiting(true);
    setMachineState("created");
    const run = ++machineRunRef.current;
    const outcome = await pollMachineCharge(
      { restaurantId, chargeId: result.chargeId },
      { shouldStop: () => machineRunRef.current !== run },
    );
    // Drawer trocado/fechado no meio da espera: ninguém mais decide aqui.
    if (machineRunRef.current !== run) return;
    setMachineWaiting(false);
    setMachineCharge(null);
    if (outcome.state === "processed") {
      flash(
        mode === "person"
          ? `Pagamento de ${person} confirmado na maquininha.`
          : `Pagamento confirmado na maquininha. Mesa ${String(selectedTable).padStart(2, "0")} liberada!`,
        6000,
      );
      setSelectedTable(null);
      onReloadOrders?.();
    } else {
      flash(machineFailureText(outcome), 7000);
    }
  };

  const cancelMachineWait = async () => {
    if (!machineCharge || !restaurantId) return;
    machineRunRef.current += 1;
    setMachineWaiting(false);
    const chargeId = machineCharge.chargeId;
    setMachineCharge(null);
    const result = await cancelMachineCharge({ restaurantId, chargeId });
    flash(result.ok ? "Cobrança cancelada na maquininha." : result.error, 6000);
  };

  return (
    <div>
      <Heading
        eyebrow="OPERAÇÃO / CAIXA"
        title="Caixa & mesas"
        description="Uma visão clara do salão, do primeiro pedido ao fechamento."
        action={
          // D7: no limite o botão não fica desabilitado - vira a porta de
          // entrada do modal de upgrade. Um botão apagado com tooltip não
          // explica nada e não gera conversão.
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCounterSaleOpen(true)}
              className="btn-primary"
            >
              <ShoppingBag size={16} /> Venda no balcão
            </button>
            {restaurantId && (
              <button
                type="button"
                onClick={() => setTableOpsOpen(true)}
                disabled={planBlocked}
                title={planBlocked ? "Assinatura bloqueada" : undefined}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#dce4da] bg-white px-3.5 text-[12px] font-bold text-[#1f3b2a] transition hover:bg-[#f4f8f2] disabled:cursor-not-allowed disabled:opacity-60"
              >
                <ArrowRightLeft size={15} /> Transferir / taxas
              </button>
            )}
            <button
              onClick={() =>
                atLimit
                  ? setPlanLimitOpen(true)
                  : setEditingTable({
                      id: Math.max(0, ...salaoTables.map((item) => item.id)) + 1,
                      seats: 4,
                      location: "Salão principal",
                      active: true,
                    })
              }
              disabled={planBlocked}
              title={planBlocked ? "Assinatura bloqueada" : undefined}
              className="btn-primary disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Plus size={16} /> Nova mesa
            </button>
          </div>
        }
      />
      {counterSaleOpen && (
        <CounterSaleModal
          products={products}
          categories={categories}
          extras={extras}
          paymentConfig={paymentConfig}
          restaurantName={restaurantName}
          restaurantId={restaurantId}
          available={counterAvailable}
          unavailableMessage={counterUnavailableMessage}
          machineEnabled={machineEnabled}
          onSubmit={onCounterSale ?? (async () => ({ error: "Venda no balcão indisponível." }))}
          onClose={() => setCounterSaleOpen(false)}
        />
      )}
      <div className="mb-8 grid gap-4 sm:grid-cols-2">
        <Stat
          label="Mesas ocupadas"
          value={String(busy).padStart(2, "0")}
          detail="Com comanda aberta"
          icon={UtensilsCrossed}
          tone="orange"
        />
        <Stat
          label="Mesas disponíveis"
          value={String(salaoTables.filter((table) => table.active).length - busy).padStart(2, "0")}
          detail="Prontas para novos clientes"
          icon={LayoutGrid}
        />
      </div>
      <div className="rounded-2xl border border-[#e8ece5] bg-white p-5 sm:p-7">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="section-title">Mapa do salão</h2>
            <p className="mt-1 text-[12px] text-[#9ba49b]">
              Selecione uma mesa para visualizar a comanda.
            </p>
          </div>
          <div className="flex flex-wrap gap-4 text-[10px] font-semibold text-[#7e897f]">
            <span className="flex items-center gap-1.5">
              <i className="h-2 w-2 rounded-full bg-[#69b979]" /> Livre
            </span>
            <span className="flex items-center gap-1.5">
              <i className="h-2 w-2 rounded-full bg-[#e87969]" /> Ocupada
            </span>
            <span className="flex items-center gap-1.5">
              <i className="h-2 w-2 rounded-full bg-[#aab3aa]" /> Inativa
            </span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {salaoTables.map((item) => {
            const table = item.id;
            const occupied = occupiedTable(item);
            return (
              <button
                key={table}
                onClick={() => {
                  setSelectedTable(table);
                  setMode("full");
                  setPerson("");
                }}
                className={`group rounded-xl border p-4 text-left transition-all hover:-translate-y-0.5 hover:shadow-md ${
                  !item.active
                    ? "border-[#e5e8e3] bg-[#f4f5f3]"
                    : occupied
                      ? "border-[#f3c6bf] bg-[#fff4f1]"
                      : "border-[#dbead9] bg-[#f4faf1]"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                      occupied ? "bg-[#fbe3df] text-[#d16c5b]" : "bg-[#e3f3df] text-[#5c9a61]"
                    }`}
                  >
                    <UtensilsCrossed size={17} />
                  </span>
                  <ArrowUpRight
                    size={15}
                    className="text-[#adb8aa] opacity-0 transition-opacity group-hover:opacity-100"
                  />
                </div>
                <p className="mt-5 text-[15px] font-bold text-[#293b30]">
                  Mesa {String(table).padStart(2, "0")}
                </p>
                <p
                  className={`mt-1 text-[11px] font-semibold ${
                    occupied ? "text-[#cf7766]" : "text-[#65a36b]"
                  }`}
                >
                  {!item.active ? "Inativa" : occupied ? "Ocupada" : "Livre"}
                </p>
                <p className="mt-1 text-[10px] text-[#97a497]">
                  {item.seats} lugares · {item.location}
                </p>
                {item.session?.active && item.uid && pins[item.uid] && (
                  <p className="mt-1 flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#9a6c11]">
                    <KeyRound size={10} />
                    PIN {pins[item.uid]}
                  </p>
                )}
              </button>
            );
          })}
        </div>
      </div>
      <div className="mt-7 rounded-2xl border border-[#e8ece5] bg-white p-5 sm:p-7">
        <div className="mb-5">
          <h2 className="section-title">Cadastro e QR Codes das mesas</h2>
          <p className="mt-1 text-[12px] text-[#9ba49b]">
            Edite os lugares, a localização e o acesso de cada mesa; imprima uma ficha individual
            para o salão.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {salaoTables.map((item) => (
            <div
              key={item.id}
              className="flex items-center gap-3 rounded-xl border border-[#e7ece4] p-3"
            >
              <div className="shrink-0 rounded-lg p-1" style={{ background: style.bg }}>
                <QrStyled
                  size={76}
                  value={tableQrValue(item.id)}
                  style={style}
                  logoSrc={style.logo ? logoUrl : null}
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[12px] font-bold text-[#284331]">
                  Mesa {String(item.id).padStart(2, "0")}
                </p>
                <p className="truncate text-[10px] text-[#8b988c]">
                  {item.location} · {item.seats} lugares · {item.active ? "Ativa" : "Inativa"}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <button
                    onClick={() => setEditingTable({ ...item })}
                    disabled={planBlocked}
                    className="whitespace-nowrap text-[10px] font-bold text-[#3d7549] hover:underline disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:no-underline"
                  >
                    Editar
                  </button>
                  <button
                    onClick={() => deleteTable(item)}
                    disabled={planBlocked}
                    className="whitespace-nowrap text-[10px] font-bold text-[#bd6a4d] hover:underline disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:no-underline"
                  >
                    Excluir
                  </button>
                  <button
                    onClick={() => printFicha(item.id)}
                    className="whitespace-nowrap text-[10px] font-bold text-[#3d7549] hover:underline"
                  >
                    Imprimir ficha
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
      {editingTable && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#10251b]/55 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setEditingTable(null);
          }}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (editingTable.seats < 1 || !editingTable.location.trim()) return;
              onTables(
                [
                  ...salaoTables.filter((item) => item.id !== editingTable.id),
                  { ...editingTable, location: editingTable.location.trim() },
                ].sort((a, b) => a.id - b.id),
              );
              setEditingTable(null);
            }}
            className="w-full max-w-[430px] rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="section-title">
                {salaoTables.some((item) => item.id === editingTable.id)
                  ? "Editar mesa"
                  : "Cadastrar mesa"}{" "}
                {String(editingTable.id).padStart(2, "0")}
              </h2>
              <button type="button" aria-label="Fechar" onClick={() => setEditingTable(null)}>
                <X size={19} />
              </button>
            </div>
            <label className="mt-6 block text-[12px] font-semibold">
              Lugares
              <input
                className="input-field mt-2 w-full"
                type="number"
                min="1"
                required
                value={editingTable.seats}
                onChange={(event) =>
                  setEditingTable({
                    ...editingTable,
                    seats: Number(event.target.value),
                  })
                }
              />
            </label>
            <label className="mt-4 block text-[12px] font-semibold">
              Localização
              <input
                className="input-field mt-2 w-full"
                required
                value={editingTable.location}
                onChange={(event) =>
                  setEditingTable({
                    ...editingTable,
                    location: event.target.value,
                  })
                }
              />
            </label>
            <label className="mt-5 flex items-center gap-2 text-[12px] font-semibold">
              <input
                type="checkbox"
                className="accent-[#2d6040]"
                checked={editingTable.active}
                onChange={(event) =>
                  setEditingTable({
                    ...editingTable,
                    active: event.target.checked,
                  })
                }
              />{" "}
              Mesa ativa para pedidos pelo QR Code
            </label>
            {!editingTable.active && orders.some((order) => order.table === editingTable.id) && (
              <p className="mt-3 text-[11px] text-[#bd6a4d]">
                Esta mesa tem pedidos em andamento. Eles continuarão visíveis no caixa.
              </p>
            )}
            <button className="btn-primary mt-7 w-full justify-center" type="submit">
              Salvar mesa
            </button>
          </form>
        </div>
      )}
      {printTable !== null &&
        createPortal(
          <div className="table-print hidden">
            <div
              className="qr-print-page"
              style={{
                display: "grid",
                gridTemplateColumns: `${fichaLayout.card.widthMm}mm`,
                gridTemplateRows: `${fichaLayout.card.heightMm}mm`,
                gap: `${PRINT_GAP_MM}mm`,
                padding: `${PRINT_MARGIN_MM}mm`,
                width: `${fichaLayout.sheet.widthMm}mm`,
                height: `${fichaLayout.sheet.heightMm}mm`,
                boxSizing: "border-box",
                justifyContent: "center",
                alignContent: "center",
              }}
            >
              <div className="qr-print-cell">
                <PrintCard
                  style={style}
                  value={tableQrValue(printTable)}
                  logoSrc={style.logo ? logoUrl : null}
                  restaurantName={restaurantName}
                  tableNumber={printTable}
                  titleCallout="Aponte a câmera para ver o cardápio e fazer seu pedido."
                  url={tableQrValue(printTable)}
                />
              </div>
            </div>
          </div>,
          document.body,
        )}
      <PlanLimitModal open={planLimitOpen} onClose={() => setPlanLimitOpen(false)} go={navigate} />
      {message && (
        <div
          role="status"
          className="fixed bottom-7 right-7 z-50 rounded-xl bg-[#1e4433] px-5 py-3 text-[12px] font-semibold text-white shadow-xl"
        >
          {message}
        </div>
      )}
      {selectedTable !== null && (
        <div
          className="fixed inset-0 z-50 bg-[#10251b]/55"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setSelectedTable(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Comanda Mesa ${selectedTable}`}
            className="absolute inset-y-0 right-0 flex w-full max-w-[490px] flex-col bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-[#edf0ea] p-6">
              <div>
                <p className="eyebrow">
                  {step === "summary" ? "FECHAMENTO DE CONTA" : "RECEBIMENTO"}
                </p>
                <h2 className="mt-1 text-[25px] font-bold tracking-tight">
                  Mesa {String(selectedTable).padStart(2, "0")}
                </h2>
                <p className="mt-1 text-[12px] text-[#929c93]">
                  {people.length} pessoa(s) · {tableOrders.length} pedido(s)
                </p>
              </div>
              <div className="flex items-center gap-1">
                {step === "summary" && onStaffOrder && (
                  <button
                    type="button"
                    onClick={() => setStaffOrderOpen(true)}
                    className="flex items-center gap-1.5 rounded-lg border border-[#d7e2d5] px-3 py-2 text-[11px] font-bold text-[#2f5b45] hover:bg-[#f3f7f1]"
                  >
                    <Plus size={14} /> Novo pedido
                  </button>
                )}
                <button
                  aria-label="Fechar"
                  className="rounded-lg p-2 hover:bg-gray-100"
                  onClick={() => {
                    setStaffOrderOpen(false);
                    setSelectedTable(null);
                  }}
                >
                  <X size={20} />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-6">
              {drawerTable?.session?.active && (
                <div className="mb-5 rounded-xl border border-[#f0e2b8] bg-[#fff9ec] p-4">
                  <p className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#9a6c11]">
                    <KeyRound size={11} />
                    Comanda aberta
                    {drawerTable.session.openedBy ? ` por ${drawerTable.session.openedBy}` : ""}
                  </p>
                  <p className="mt-1 text-[18px] font-extrabold tracking-[0.18em] text-[#4a3c12]">
                    PIN {drawerTable.uid && pins[drawerTable.uid] ? pins[drawerTable.uid] : "••••"}
                  </p>
                  <div className="mt-2.5 flex gap-4">
                    <button
                      onClick={() => void regeneratePin(drawerTable)}
                      disabled={Boolean(sessionBusy)}
                      className="text-[11px] font-bold text-[#9a6c11] hover:underline disabled:opacity-50"
                    >
                      Gerar novo PIN
                    </button>
                    <button
                      onClick={() => void releaseSession(drawerTable)}
                      disabled={Boolean(sessionBusy)}
                      className="text-[11px] font-bold text-[#bd6a4d] hover:underline disabled:opacity-50"
                    >
                      Liberar mesa
                    </button>
                    {onCancelTable && (
                      <button
                        onClick={() => void cancelTableSession(drawerTable)}
                        disabled={Boolean(sessionBusy)}
                        title="Cancela os pedidos abertos, as contas abertas e libera a sessão"
                        className="text-[11px] font-bold text-[#a5462f] hover:underline disabled:opacity-50"
                      >
                        Cancelar mesa
                      </button>
                    )}
                  </div>
                </div>
              )}
              {/* Tabs: Salão / Balcão - delivery saiu do caixa (P3): a gestão
                  de pedidos de delivery mora na seção "Delivery" do painel. */}
              <div className="mb-4 flex gap-1">
                <button
                  type="button"
                  onClick={() => setSalaoTab("salao")}
                  className={`flex-1 rounded-lg px-3 py-2 text-[11px] font-bold transition ${
                    salaoTab === "salao"
                      ? "bg-[#e8f5e9] text-[#2d6040]"
                      : "text-[#7b887e] hover:bg-[#f3f8f0]"
                  }`}
                >
                  🏠 Salão
                </button>
                <button
                  type="button"
                  onClick={() => setSalaoTab("balcao")}
                  className={`flex-1 rounded-lg px-3 py-2 text-[11px] font-bold transition ${
                    salaoTab === "balcao"
                      ? "bg-[#e8f5e9] text-[#2d6040]"
                      : "text-[#7b887e] hover:bg-[#f3f8f0]"
                  }`}
                >
                  🥤 Balcão
                  {balcaoOrders.length > 0 && (
                    <span className="ml-1.5 rounded-full bg-[#2d6040] px-1.5 py-0.5 text-[9px] font-extrabold text-white">
                      {balcaoOrders.length}
                    </span>
                  )}
                </button>
              </div>
              {salaoTab === "salao" ? (
                tableOrders.length ? (
                  step === "summary" ? (
                    <>
                      <div className="space-y-5">
                        {people.map((name) => (
                          <div key={name} className="rounded-xl border border-[#e9ece5] p-4">
                            <div className="flex justify-between">
                              <p className="text-[13px] font-bold">{name}</p>
                              <strong className="text-[13px] text-[#315e40]">
                                {money(
                                  tableOrders
                                    .filter((order) => order.name === name)
                                    .reduce((sum, order) => sum + orderTotal(order), 0),
                                )}
                              </strong>
                            </div>
                            <div className="mt-3 space-y-2 border-t border-[#f0f2ec] pt-3">
                              {/* P1: bloco POR PEDIDO (antes era flatMap de
                                  itens) - é onde vive o "Cancelar pedido" do
                                  caixa, com as mesmas guardas da cozinha. */}
                              {tableOrders
                                .filter((order) => order.name === name)
                                .map((order) => (
                                  <div key={order.id} className="rounded-lg bg-[#fafbf8] p-3">
                                    {order.items.map((item) => (
                                      <div
                                        key={item.id}
                                        className="flex justify-between gap-3 text-[11px] text-[#7b887e]"
                                      >
                                        <span>
                                          {item.quantity}x {item.name}
                                        </span>
                                        <span>{money(item.price * item.quantity)}</span>
                                      </div>
                                    ))}
                                    {onCancelOrder &&
                                      (order.status === "received" ||
                                        order.status === "preparing" ||
                                        order.status === "ready") && (
                                        <button
                                          type="button"
                                          onClick={() => void cancelDineInOrder(order)}
                                          disabled={Boolean(cancelBusy)}
                                          className="mt-2 text-[10px] font-bold text-[#bd6a4d] hover:underline disabled:opacity-50"
                                        >
                                          Cancelar pedido
                                        </button>
                                      )}
                                  </div>
                                ))}
                            </div>
                          </div>
                        ))}
                      </div>
                      {/* Composição financeira (D12): taxa, desconto, cupom,
                        gorjeta - tudo validado de novo no servidor. */}
                      <div className="mt-7 space-y-3">
                        {cfg.serviceFeeEnabled && (
                          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#e9ece5] p-4">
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
                              className="shrink-0"
                            >
                              {feeOn ? (
                                <ToggleRight size={30} className="text-[#315e40]" />
                              ) : (
                                <ToggleLeft size={30} className="text-[#b7c1b8]" />
                              )}
                            </button>
                          </div>
                        )}
                        {canDiscount && (
                          <>
                            <div className="rounded-xl border border-[#e9ece5] p-4">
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
                                  className="input-field h-10 flex-1 text-right text-[12px]"
                                />
                              </div>
                              {discountAbove && (
                                <p className="mt-2 text-[11px] font-semibold text-[#bd6a4d]">
                                  Desconto maior que o valor da conta.
                                </p>
                              )}
                            </div>
                            <div className="rounded-xl border border-[#e9ece5] p-4">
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
                          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#e9ece5] p-4">
                            <div>
                              <p className="text-[12px] font-bold">Gorjeta</p>
                              <p className="mt-0.5 text-[11px] text-[#89958a]">
                                Opcional - vai integral para a equipe.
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
                      </div>
                      {/* Resumo da conta (D12). */}
                      <div className="mt-5 rounded-xl bg-[#f6f8f4] p-4 text-[12px]">
                        <div className="flex justify-between py-0.5">
                          <span className="text-[#7b887e]">Subtotal</span>
                          <span>{money(subtotal)}</span>
                        </div>
                        {feePreview > 0 && (
                          <div className="flex justify-between py-0.5">
                            <span className="text-[#7b887e]">
                              Taxa de serviço ({cfg.serviceFeePercentage}%)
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
                        <div className="mt-2 flex justify-between border-t border-[#e4e9e1] pt-2.5 text-[14px] font-bold">
                          <span>Total a pagar</span>
                          <span className="text-[#244d36]">{money(totalPreview)}</span>
                        </div>
                      </div>
                      <div className="mt-7">
                        <h3 className="mb-3 text-[13px] font-bold">Como deseja receber?</h3>
                        <label
                          className={`mb-2 flex cursor-pointer items-center gap-3 rounded-xl border p-4 ${
                            mode === "full" ? "border-[#86ad82] bg-[#f3f9ef]" : "border-[#e9ece6]"
                          }`}
                        >
                          <input
                            type="radio"
                            name="payment"
                            checked={mode === "full"}
                            onChange={() => setMode("full")}
                            className="accent-[#2d6040]"
                          />
                          <div>
                            <p className="text-[12px] font-bold">Receber total da mesa</p>
                            <p className="mt-1 text-[11px] text-[#89958a]">
                              Um único pagamento para toda a comanda.
                            </p>
                          </div>
                        </label>
                        <label
                          className={`flex cursor-pointer items-center gap-3 rounded-xl border p-4 ${
                            mode === "person" ? "border-[#86ad82] bg-[#f3f9ef]" : "border-[#e9ece6]"
                          }`}
                        >
                          <input
                            type="radio"
                            name="payment"
                            checked={mode === "person"}
                            onChange={() => {
                              setMode("person");
                              setPerson(people[0] || "");
                            }}
                            className="accent-[#2d6040]"
                          />
                          <div>
                            <p className="text-[12px] font-bold">Receber por pessoa</p>
                            <p className="mt-1 text-[11px] text-[#89958a]">
                              Cobrar individualmente, sem dividir na mão.
                            </p>
                          </div>
                        </label>
                        {mode === "person" && (
                          <select
                            aria-label="Selecionar pessoa"
                            className="input-field mt-3 w-full"
                            value={person}
                            onChange={(event) => setPerson(event.target.value)}
                          >
                            {people.map((name) => (
                              <option key={name} value={name}>
                                {name}
                              </option>
                            ))}
                          </select>
                        )}
                        <label
                          className={`mt-2 flex cursor-pointer items-center gap-3 rounded-xl border p-4 ${
                            mode === "split" ? "border-[#86ad82] bg-[#f3f9ef]" : "border-[#e9ece6]"
                          }`}
                        >
                          <input
                            type="radio"
                            name="payment"
                            checked={mode === "split"}
                            onChange={() => setMode("split")}
                            className="accent-[#2d6040]"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[12px] font-bold">Dividir em partes iguais</p>
                            <p className="mt-1 text-[11px] text-[#89958a]">
                              N cobranças na mesma conta, uma por vez.
                            </p>
                            {mode === "split" && (
                              <div className="mt-2 flex items-center gap-2">
                                <input
                                  type="number"
                                  min={1}
                                  max={20}
                                  aria-label="Número de partes"
                                  value={splitCount}
                                  onChange={(event) =>
                                    setSplitCount(
                                      Math.min(Math.max(Number(event.target.value) || 1, 1), 20),
                                    )
                                  }
                                  className="input-field h-9 w-[72px] text-[12px]"
                                />
                                <span className="text-[11px] text-[#7b887e]">
                                  partes de{" "}
                                  <strong>
                                    {money(splitCount > 0 ? totalPreview / splitCount : 0)}
                                  </strong>
                                </span>
                              </div>
                            )}
                          </div>
                        </label>
                        <label
                          className={`mt-2 flex cursor-pointer items-start gap-3 rounded-xl border p-4 ${
                            mode === "fixed" ? "border-[#86ad82] bg-[#f3f9ef]" : "border-[#e9ece6]"
                          }`}
                        >
                          <input
                            type="radio"
                            name="payment"
                            checked={mode === "fixed"}
                            onChange={() => setMode("fixed")}
                            className="mt-0.5 accent-[#2d6040]"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-[12px] font-bold">Valores fixos por pessoa</p>
                            <p className="mt-1 text-[11px] text-[#89958a]">
                              Informe quanto cada um paga; o restante aparece abaixo.
                            </p>
                            {mode === "fixed" && (
                              <div className="mt-3 space-y-2">
                                {people.map((name) => (
                                  <div key={name} className="flex items-center gap-2">
                                    <span className="w-[110px] truncate text-[11px] text-[#7b887e]">
                                      {name}
                                    </span>
                                    <input
                                      inputMode="decimal"
                                      aria-label={`Valor de ${name}`}
                                      value={fixedValues[name] ?? ""}
                                      onChange={(event) =>
                                        setFixedValues((values) => ({
                                          ...values,
                                          [name]: event.target.value,
                                        }))
                                      }
                                      placeholder="0,00"
                                      className="input-field h-9 flex-1 text-right text-[12px]"
                                    />
                                  </div>
                                ))}
                                <div className="flex justify-between border-t border-[#e4e9e1] pt-2 text-[11px] font-semibold">
                                  <span className="text-[#7b887e]">Restante</span>
                                  <span
                                    className={
                                      fixedRestante < 0 ? "text-[#bd6a4d]" : "text-[#315e40]"
                                    }
                                  >
                                    {money(fixedRestante)}
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>
                        </label>
                      </div>
                    </>
                  ) : (
                    <div className="space-y-5">
                      {splitMode && (
                        <div className="rounded-xl border border-[#e9ece5] bg-[#fbfcfa] p-4">
                          <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-[#89958a]">
                            Rateio
                          </p>
                          <p className="mt-1 text-[13px] font-bold">
                            {partsDone < parts.length
                              ? `Parcela ${partsDone + 1} de ${parts.length}`
                              : "Parcelas registradas - cobrar restante"}
                          </p>
                          {liveRemaining !== null && (
                            <p className="mt-1 text-[11px] text-[#7b887e]">
                              Restante na conta:{" "}
                              <strong className="text-[#315e40]">{money(liveRemaining)}</strong>
                            </p>
                          )}
                        </div>
                      )}
                      <div>
                        <h3 className="mb-3 text-[13px] font-bold">Forma de pagamento</h3>
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                          {methodOptions.map((option) => (
                            <button
                              key={option.id}
                              type="button"
                              onClick={() => {
                                setMethod(option.id);
                                setReceivedInput("");
                              }}
                              className={`flex flex-col items-center gap-1.5 rounded-xl border p-3.5 text-[11px] font-bold transition-colors ${
                                method === option.id
                                  ? "border-[#86ad82] bg-[#f3f9ef] text-[#244d36]"
                                  : "border-[#e9ece5] bg-white text-[#7b887e] hover:border-[#c9d6c8]"
                              }`}
                            >
                              <option.icon size={20} />
                              {option.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      {method === "cash" && (
                        <div className="rounded-xl border border-[#e9ece5] p-4">
                          <label className="block text-[12px] font-bold">
                            Valor recebido
                            <input
                              inputMode="decimal"
                              value={receivedInput}
                              onChange={(event) => setReceivedInput(event.target.value)}
                              placeholder={currentAmount.toFixed(2).replace(".", ",")}
                              className="input-field mt-2 h-10 w-full text-right"
                            />
                          </label>
                          <div className="mt-3 flex items-center justify-between rounded-lg bg-[#f3f9ef] px-3 py-2">
                            <span className="text-[12px] font-semibold text-[#315e40]">Troco</span>
                            <strong className="text-[15px] text-[#244d36]">
                              {money(Math.max(parseAmount(receivedInput) - currentAmount, 0))}
                            </strong>
                          </div>
                          {parseAmount(receivedInput) > 0 &&
                            parseAmount(receivedInput) < currentAmount && (
                              <p className="mt-2 text-[11px] font-semibold text-[#bd6a4d]">
                                Valor recebido menor que o total.
                              </p>
                            )}
                        </div>
                      )}
                      {method === "pix" && (
                        <div className="rounded-xl border border-[#e9ece5] bg-[#fbfcfa] p-4">
                          {pixPayload ? (
                            <div className="flex flex-col items-center gap-3 text-center">
                              <QrStyled
                                value={pixPayload}
                                size={184}
                                className="rounded-lg bg-white p-2 ring-1 ring-[#e9ece5]"
                              />
                              <div>
                                <p className="text-[13px] font-bold text-[#244d36]">
                                  Pix de {money(currentAmount)}
                                </p>
                                <p className="mt-1 text-[11px] leading-5 text-[#7b887e]">
                                  Aponte a câmera para pagar. Após transferir, apresente o
                                  comprovante ao caixa - a baixa é manual.
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => void copyPixCode()}
                                className="btn-secondary h-9 px-4 text-[12px]"
                              >
                                <Copy size={14} /> {pixCopied ? "Copiado!" : "Copiar código Pix"}
                              </button>
                            </div>
                          ) : (
                            <p className="text-[11px] leading-5 text-[#7b887e]">
                              Configure a chave Pix na aba Pagamentos para exibir o QR. Enquanto
                              isso, confirme o comprovante manualmente antes de concluir.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )
                ) : (
                  <div className="empty-state">Esta mesa não tem pedidos no momento.</div>
                )
              ) : (
                /* P2 (migração 40): aba "Balcão" - pedidos abertos com item de
                   rota balcão (bebidas etc. que o caixa atende; a cozinha não
                   vê). Fila pura: o pedido segue o status pelo preparo/conta. */
                <div className="space-y-4">
                  {balcaoOrders.length ? (
                    balcaoOrders.map((order) => (
                      <article
                        key={order.id}
                        className="rounded-xl border border-[#e6ebe4] bg-white p-4 shadow-sm"
                      >
                        <div className="mb-3 flex items-start justify-between">
                          <div className="min-w-0">
                            <p className="font-bold text-[#1e4433]">
                              {orderTableLabel(order)} - {order.name}
                            </p>
                            <p className="mt-1 text-[10px] text-[#9ba59c]">Pedido #{order.id}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`rounded-md px-2 py-1 text-[10px] font-bold ${
                                order.status === "received"
                                  ? "bg-blue-100 text-blue-800"
                                  : order.status === "preparing"
                                    ? "bg-yellow-100 text-yellow-800"
                                    : "bg-green-100 text-green-800"
                              }`}
                            >
                              {order.status === "received" && "Recebido"}
                              {order.status === "preparing" && "Preparando"}
                              {order.status === "ready" && "Pronto"}
                            </span>
                            <span className="text-[11px] text-[#9ba59c]">
                              {Math.max(1, Math.floor((now - order.createdAt) / 60000))} min
                            </span>
                          </div>
                        </div>
                        {order.requiresConfirmation && (
                          <p className="mb-3 rounded-md bg-[#fff5d6] px-2.5 py-1.5 text-[10.5px] font-semibold text-[#9a6c11]">
                            Sinalizado pela régua anti-fraude - a cozinha confirma antes de
                            preparar.
                          </p>
                        )}
                        <div className="space-y-2 border-t border-[#e4e9e0] pt-3">
                          {order.items
                            .filter((item) => order.table === 0 || item.route === "balcao")
                            .map((item) => (
                              <div
                                key={item.id}
                                className="flex justify-between gap-3 text-[11px] text-[#7b887e]"
                              >
                                <span>
                                  {item.quantity}x {item.name}
                                  {item.extras.length > 0 && ` · ${item.extras.join(", ")}`}
                                </span>
                                <span>{money(item.price * item.quantity)}</span>
                              </div>
                            ))}
                        </div>
                      </article>
                    ))
                  ) : (
                    <div className="empty-state flex flex-col items-center justify-center gap-3 py-12">
                      <p className="text-[13px] text-[#849287]">Nenhum item de balcão pendente.</p>
                      <p className="text-[11px] text-[#a9b5a8]">
                        Bebidas e itens marcados como "Balcão (caixa)" no produto aparecem aqui.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="border-t border-[#edf0ea] p-6">
              {step === "summary" ? (
                <>
                  <div className="mb-4 flex items-center justify-between">
                    <span className="text-[12px] text-[#89958a]">
                      {mode === "person" && person ? `Total de ${person}` : "Total a pagar"}
                    </span>
                    <strong className="text-[24px] text-[#244d36]">{money(totalPreview)}</strong>
                  </div>
                  <button
                    disabled={!tableOrders.length || discountAbove}
                    onClick={() => void startReceive()}
                    className="btn-primary w-full justify-center disabled:opacity-50"
                  >
                    Continuar <ArrowRight size={17} />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setStep("summary")}
                    className="mb-3 text-[11px] font-bold text-[#7b887e] hover:underline"
                  >
                    ← Voltar ao resumo
                  </button>
                  <div className="mb-4 flex items-center justify-between">
                    <span className="text-[12px] text-[#89958a]">
                      {splitMode
                        ? partsDone < parts.length
                          ? `Parcela ${partsDone + 1} de ${parts.length}`
                          : "Restante a cobrar"
                        : mode === "person"
                          ? `Total de ${person}`
                          : "Total da mesa"}
                    </span>
                    <strong className="text-[24px] text-[#244d36]">{money(currentAmount)}</strong>
                  </div>
                  {machineWaiting && machineCharge ? (
                    <div className="rounded-xl border border-[#cfe4c9] bg-[#f2faef] p-4 text-center">
                      <p className="text-[12px] font-extrabold text-[#244d36]">
                        Aguardando pagamento na maquininha
                      </p>
                      <p className="mt-1 text-[11px] leading-5 text-[#55745d]">
                        {machineStateText(machineState)}
                      </p>
                      <p className="mt-2 text-[14px] font-extrabold text-[#244d36]">
                        {money(machineCharge.total)}
                      </p>
                      <button
                        type="button"
                        onClick={() => void cancelMachineWait()}
                        className="btn-secondary mt-3"
                      >
                        Cancelar cobrança
                      </button>
                    </div>
                  ) : (
                    <>
                      {method === "pix" && (
                        <label className="mb-3 flex cursor-pointer items-start gap-2 text-[11px] leading-5 text-[#7b887e]">
                          <input
                            type="checkbox"
                            checked={pixProofChecked}
                            onChange={(event) => setPixProofChecked(event.target.checked)}
                            className="mt-0.5 accent-[#315e40]"
                          />
                          Conferi o comprovante Pix de {money(currentAmount)} - o valor caiu na
                          conta.
                        </label>
                      )}
                      {machineEnabled &&
                      method &&
                      isCardMachineMethod(method) &&
                      drawerTable?.uid ? (
                        <div className="space-y-2">
                          <button
                            type="button"
                            disabled={payBusy || (!tableOrders.length && !activeBillId)}
                            onClick={() => void pay(false)}
                            className="btn-primary w-full justify-center disabled:opacity-50"
                          >
                            <CreditCard size={17} />{" "}
                            {payBusy ? "Enviando..." : "Gerar cobrança na maquininha"}
                          </button>
                          <button
                            type="button"
                            disabled={payBusy || (!tableOrders.length && !activeBillId)}
                            onClick={() => void pay(true)}
                            className="btn-secondary w-full justify-center disabled:opacity-50"
                          >
                            <Check size={16} />{" "}
                            {payBusy ? "Processando..." : "Confirmar manual (sem integração)"}
                          </button>
                        </div>
                      ) : (
                        <button
                          disabled={
                            payBusy ||
                            (!tableOrders.length && !activeBillId) ||
                            (method === "pix" && !pixProofChecked)
                          }
                          onClick={() => void pay(true)}
                          className="btn-primary w-full justify-center disabled:opacity-50"
                        >
                          <Check size={17} /> {payBusy ? "Processando..." : "Confirmar pagamento"}
                        </button>
                      )}
                      {splitMode && partsDone >= parts.length && (liveRemaining ?? 0) > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            flash(
                              `Recebimentos registrados. Restante em aberto: ${money(liveRemaining ?? 0)}.`,
                              7000,
                            );
                            setSelectedTable(null);
                          }}
                          className="btn-secondary mt-2 w-full justify-center"
                        >
                          Concluir deixando {money(liveRemaining ?? 0)} em aberto
                        </button>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
      {staffOrderOpen && selectedTable !== null && (
        <StaffOrderModal
          table={selectedTable}
          products={products}
          categories={categories}
          extras={extras}
          onClose={() => setStaffOrderOpen(false)}
          onSubmit={async (name, items) => {
            if (!onStaffOrder) return "Pedido indisponível no momento.";
            const error = await onStaffOrder(selectedTable, {
              id: String(Date.now()).slice(-6),
              table: selectedTable,
              name,
              items,
              status: "received",
              createdAt: Date.now(),
            });
            if (!error) flash("Pedido enviado para a cozinha!");
            return error;
          }}
        />
      )}
      {tableOpsOpen && restaurantId && (
        <TableOpsModal
          restaurantId={restaurantId}
          tables={salaoTables}
          initialSourceUid={drawerTable?.uid}
          onClose={() => setTableOpsOpen(false)}
          onDone={() => {
            onReloadOrders?.();
            flash("Operação de salão concluída!");
          }}
        />
      )}
    </div>
  );
}

export { StaffOrderModal };
