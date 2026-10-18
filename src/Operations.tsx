import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChefHat,
  ChevronDown,
  Clock3,
  CreditCard,
  ExternalLink,
  Filter,
  LayoutGrid,
  MoreHorizontal,
  Package,
  Plus,
  Printer,
  QrCode,
  Search,
  ShieldAlert,
  ShoppingBag,
  Smartphone,
  ToggleLeft,
  ToggleRight,
  Trash2,
  TriangleAlert,
  Users,
  UtensilsCrossed,
  Wallet,
  X,
} from "lucide-react";
import { QrStyled } from "./QrStyled";
import QrStudio from "./QrStudio";
import PlanLimitModal from "./PlanLimitModal";
import { createPortal } from "react-dom";
import { useEffect, useRef, useState } from "react";
import {
  DEFAULT_PAYMENT_CONFIG,
  DEFAULT_PRINT_SETTINGS,
  DEFAULT_SECURITY_SETTINGS,
  money,
  normalizeSecuritySettings,
  defaultQrStyle,
  normalizeQrStyle,
  type Coupon,
  type DiscountType,
  type Order,
  type PaymentConfig,
  type PrintSettings,
  type Product,
  type ProductWindow,
  type QrStyle,
  type Role,
  type SecuritySettings,
  type Status,
  type Table,
} from "./data";
import { printTicket } from "./lib/print";
import {
  connectSerial,
  connectUsb,
  disconnect,
  getPrinterState,
  isPrinterSupported,
  print as printEscpos,
  restorePrinter,
  subscribePrinter,
  ticketEscpos,
  type PrinterState,
} from "./lib/printer";
import ImageField from "./ImageField";
import {
  addTeamMember,
  fetchAdminRestaurants,
  fetchBills,
  fetchCoupons,
  fetchOauthStatus,
  fetchTeam,
  removeTeamMember,
  saveCoupon,
  updateAdminRestaurantStatus,
  updateTeamRole,
  type AdminRestaurant,
  type Bill,
  type OauthStatus,
  type TeamMember,
} from "./lib/realdata";
import { subscriptionState, trialDaysLeft, trialEndsIn } from "./lib/subscription";
import { DAY_LABELS_PT, isOpenNow, normalizeWindows, windowLabel } from "./lib/schedule";
import {
  demotePlatformAdmin,
  invitePlatformAdmin,
  listPlatformAdmins,
  promotePlatformAdmin,
  type PlatformAdmin,
} from "./lib/platform";
import { Heading, Stat } from "./PanelUi";

const QR_FG_PRESETS = ["#1e4433", "#204a34", "#0f172a", "#7a1f2b", "#1d4ed8"];
const QR_BG_PRESETS = ["#ffffff", "#fdfdf6", "#f2f7f1"];

// SVG do QR -> PNG no navegador (sem lib): serializa, desenha num canvas
// e dispara o download. O logo remoto pode bloquear o canvas por CORS; aí
// mostramos o aviso em vez de falhar silenciosamente.
const downloadQrPng = (card: Element | null, filename: string) => {
  const svg = card?.querySelector("svg");
  if (!svg) return;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const size = 1024;
  clone.setAttribute("width", String(size));
  clone.setAttribute("height", String(size));
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const source = new XMLSerializer().serializeToString(clone);
  const url = URL.createObjectURL(new Blob([source], { type: "image/svg+xml;charset=utf-8" }));
  const image = new Image();
  image.onload = () => {
    URL.revokeObjectURL(url);
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.drawImage(image, 0, 0, size, size);
    try {
      const link = document.createElement("a");
      link.href = canvas.toDataURL("image/png");
      link.download = `${filename}.png`;
      link.click();
    } catch {
      window.alert(
        "Não foi possível gerar o PNG (imagem do logo bloqueada pelo navegador). Use Imprimir / Salvar PDF.",
      );
    }
  };
  image.onerror = () => {
    URL.revokeObjectURL(url);
    window.alert("Não foi possível gerar o PNG. Use Imprimir / Salvar PDF.");
  };
  image.src = url;
};

const statusLabel: Record<Status, string> = {
  received: "Recebidos",
  preparing: "Em preparo",
  ready: "Prontos",
};
const columnStyle: Record<
  Status,
  {
    surface: string;
    dot: string;
    border: string;
    button: string;
  }
> = {
  received: {
    surface: "bg-[#fff8e9]",
    dot: "bg-[#e7ac40]",
    border: "border-[#f4dca8]",
    button: "bg-[#eeb94e] hover:bg-[#e2a938] text-[#48351b]",
  },
  preparing: {
    surface: "bg-[#ecf4fd]",
    dot: "bg-[#6d9dd3]",
    border: "border-[#c6dbf1]",
    button: "bg-[#6e9ed4] hover:bg-[#5d8ec6] text-white",
  },
  ready: {
    surface: "bg-[#ebf7ed]",
    dot: "bg-[#69b97d]",
    border: "border-[#cde9d3]",
    button: "bg-[#39885a] hover:bg-[#2e764d] text-white",
  },
};

// S8 (módulo 3): motivos que vêm do banco em `confirmation_reason`, já
// concatenados por "+" na mesma ordem da RPC (valor, acumulado, gps).
const REASON_LABEL: Record<string, string> = {
  value: "valor do pedido acima do limite",
  accumulated: "acumulado da mesa acima do limite",
  gps: "localização não confirmada",
};

const confirmationReasons = (order: Order) =>
  (order.confirmationReason ?? "")
    .split("+")
    .map((key) => REASON_LABEL[key] ?? "")
    .filter(Boolean);

export function Kitchen({
  orders,
  onUpdate,
  restaurantName = "Casa do Pátio",
  printSettings = null,
  onPrintSettings,
  onConfirm,
}: {
  orders: Order[];
  onUpdate: (id: string, status: Status) => void;
  restaurantName?: string;
  // `null` = banco antigo sem a migração 10; o default entra aqui (D4).
  printSettings?: PrintSettings | null;
  onPrintSettings?: (settings: PrintSettings) => Promise<string | null>;
  // S8 (D3): confirmação da régua anti-fraude — limpa `requires_confirmation`
  // e libera o "Iniciar preparo". Sem prop o card simplesmente não trava.
  onConfirm?: (id: string) => void;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // ---------------------------------------------------------------- S7 impressão
  const [settings, setSettings] = useState<PrintSettings>(printSettings ?? DEFAULT_PRINT_SETTINGS);
  useEffect(() => {
    setSettings(printSettings ?? DEFAULT_PRINT_SETTINGS);
  }, [printSettings]);

  const [printerOpen, setPrinterOpen] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [printer, setPrinter] = useState<PrinterState>(getPrinterState);
  useEffect(() => subscribePrinter(() => setPrinter(getPrinterState())), []);
  // Reaproveita o que o navegador já autorizou (sem chooser) ao abrir o KDS.
  useEffect(() => {
    void restorePrinter();
  }, []);
  const supported = isPrinterSupported();
  const connected = printer.status === "connected";

  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(null);
  const toastTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);
  const showToast = (text: string, error = false) => {
    setToast({ text, error });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 5000);
  };

  // Otimista: aplica na hora e volta ao valor anterior se o save falhar
  // (o alert de erro é do App, no notify padrão).
  const saveSettings = async (next: PrintSettings) => {
    const previous = settings;
    setSettings(next);
    const error = (await onPrintSettings?.(next)) ?? null;
    if (error) setSettings(previous);
  };

  const connect = async (kind: "usb" | "serial") => {
    setConnecting(true);
    const error = kind === "usb" ? await connectUsb() : await connectSerial();
    setConnecting(false);
    if (error) showToast(error, true);
  };

  // D9: um só botão — conectada sai ESC/POS, senão abre o diálogo do SO.
  const emit = async (order: Order) => {
    const options = { restaurantName, paperWidth: settings.paperWidth };
    if (getPrinterState().status === "connected") {
      const error = await printEscpos(ticketEscpos(order, options));
      showToast(error ?? "Comanda enviada para a impressora", Boolean(error));
      return;
    }
    const error = printTicket(order, options);
    showToast(error ?? "Comanda aberta para impressão", Boolean(error));
  };

  // D8: diff de ids `received` a partir da montagem — o que já estava no KDS
  // não imprime (não vira backlog) e a emissão automática não exibe toast.
  const seenReceived = useRef<Set<string> | null>(null);
  useEffect(() => {
    const received = orders.filter((order) => order.status === "received");
    const known = seenReceived.current;
    if (known === null) {
      seenReceived.current = new Set(received.map((order) => order.id));
      return;
    }
    const fresh = received.filter((order) => !known.has(order.id));
    for (const order of received) known.add(order.id);
    if (!fresh.length || !settings.autoPrint || getPrinterState().status !== "connected") return;
    for (const order of fresh) {
      void printEscpos(
        ticketEscpos(order, { restaurantName, paperWidth: settings.paperWidth }),
      ).then((error) => {
        if (error) showToast(error, true);
      });
    }
  }, [orders, settings, restaurantName]);

  const count = (status: Status) => orders.filter((order) => order.status === status).length;
  return (
    <div>
      <Heading
        eyebrow="OPERAÇÃO / KDS"
        title="Painel da cozinha"
        description="Cada pedido no seu tempo. Tudo em um só lugar."
        action={
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#dcebd7] bg-[#eff8eb] px-4 py-2 text-[11px] font-semibold text-[#45844b]">
              <span className="h-2 w-2 rounded-full bg-[#65bd6a]" /> Atualizações em tempo real
            </span>
            <button type="button" onClick={() => setPrinterOpen(true)} className="btn-secondary">
              <Printer size={15} /> Impressora
            </button>
          </div>
        }
      />
      <div className="mb-7 grid gap-4 sm:grid-cols-3">
        <Stat
          label="Pedidos recebidos"
          value={String(count("received")).padStart(2, "0")}
          detail="Aguardando início do preparo"
          icon={ShoppingBag}
          tone="orange"
        />
        <Stat
          label="Em produção"
          value={String(count("preparing")).padStart(2, "0")}
          detail="Sendo preparados agora"
          icon={ChefHat}
          tone="blue"
        />
        <Stat
          label="Prontos para servir"
          value={String(count("ready")).padStart(2, "0")}
          detail="Aguardando entrega na mesa"
          icon={Check}
        />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-3">
        {(["received", "preparing", "ready"] as Status[]).map((status) => (
          <div
            key={status}
            className={`min-h-[420px] rounded-2xl p-3 sm:p-4 ${columnStyle[status].surface}`}
          >
            <div className="mb-4 flex items-center justify-between px-2 pt-1">
              <div className="flex items-center gap-2.5">
                <span className={`h-2.5 w-2.5 rounded-full ${columnStyle[status].dot}`} />
                <h2 className="text-[12px] font-extrabold uppercase tracking-[0.08em] text-[#38473e]">
                  {statusLabel[status]}
                </h2>
              </div>
              <span className="flex h-6 min-w-6 items-center justify-center rounded-md bg-white px-1.5 text-[11px] font-bold text-[#607166]">
                {count(status)}
              </span>
            </div>
            <div className="space-y-3">
              {orders
                .filter((order) => order.status === status)
                .map((order) => {
                  // S8 (D3): pedido sinalizado pela régua ainda espera o
                  // garçom — card amarelo e "Iniciar preparo" travado.
                  const needsConfirm = order.requiresConfirmation === true;
                  const reasons = confirmationReasons(order);
                  return (
                    <article
                      key={order.id}
                      className={`rounded-xl border p-4 shadow-[0_2px_8px_rgba(20,40,25,0.03)] ${
                        needsConfirm
                          ? "border-[#e9c667] bg-[#fffbef]"
                          : `bg-white ${columnStyle[status].border}`
                      }`}
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <p className="text-[15px] font-extrabold text-[#25382c]">
                            Mesa {String(order.table).padStart(2, "0")}{" "}
                            <span className="font-normal text-[#9ba59b]">—</span> {order.name}
                          </p>
                          <p className="mt-1 text-[10px] text-[#9ba59c]">Pedido #{order.id}</p>
                        </div>
                        <span
                          className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold ${
                            status === "received"
                              ? "bg-[#fff3da] text-[#ad7523]"
                              : status === "preparing"
                                ? "bg-[#e9f2fb] text-[#608abd]"
                                : "bg-[#e7f5e9] text-[#398450]"
                          }`}
                        >
                          <Clock3 size={12} />{" "}
                          {Math.max(1, Math.floor((now - order.createdAt) / 60000))} min
                        </span>
                      </div>
                      {needsConfirm && (
                        <div className="mt-3 rounded-lg border border-[#efd587] bg-[#fff5d6] px-3 py-3">
                          <p className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.1em] text-[#9a6c11]">
                            <TriangleAlert size={13} /> Conferir antes de preparar
                          </p>
                          <p className="mt-1.5 text-[11px] leading-5 text-[#8a6a20]">
                            {reasons.length
                              ? `Motivo: ${reasons.join(", ")}.`
                              : "Pedido sinalizado pela régua anti-fraude."}
                          </p>
                          <button
                            type="button"
                            onClick={() => onConfirm?.(order.id)}
                            className="mt-2.5 w-full rounded-lg bg-[#e9b93c] px-3 py-2.5 text-[12px] font-bold text-[#48351b] transition-colors hover:bg-[#dda825]"
                          >
                            Confirmar pedido
                          </button>
                        </div>
                      )}
                      <div className="my-4 border-t border-dashed border-[#e4e9e0]" />
                      <div className="space-y-3">
                        {order.items.map((item) => (
                          <div key={item.id}>
                            <p className="text-[12px] font-bold text-[#35443a]">
                              {item.quantity}x {item.name}
                            </p>
                            {(item.extras.length > 0 || item.doneness) && (
                              <p className="mt-1 pl-4 text-[11px] text-[#7d8c7e]">
                                {[item.doneness, ...item.extras].filter(Boolean).join(" · ")}
                              </p>
                            )}
                            {item.note && (
                              <p className="mt-1 rounded-md bg-[#fff5e4] px-2.5 py-1.5 text-[11px] font-semibold text-[#9f6c29]">
                                Obs: {item.note}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                      <div className="mt-5 space-y-2">
                        {status !== "ready" && (
                          <button
                            onClick={() =>
                              onUpdate(order.id, status === "received" ? "preparing" : "ready")
                            }
                            disabled={needsConfirm}
                            title={
                              needsConfirm
                                ? "Confirme o pedido antes de iniciar o preparo."
                                : undefined
                            }
                            className={`flex w-full items-center justify-center gap-2 rounded-lg px-3 py-3 text-[12px] font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${columnStyle[status].button}`}
                          >
                            {status === "received" ? "Iniciar preparo" : "Marcar como pronto"}{" "}
                            <ArrowRight size={15} />
                          </button>
                        )}
                        {status === "ready" && (
                          <a
                            href={`https://wa.me/${order.phone || ""}?text=${encodeURIComponent(`Olá, ${order.name}! Seu pedido da Mesa ${String(order.table).padStart(2, "0")} está pronto. Equipe ${restaurantName}.`)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#e4f5e7] px-3 py-3 text-[12px] font-bold text-[#308052] hover:bg-[#d3eed9]"
                          >
                            <Smartphone size={15} /> Avisar no WhatsApp <ExternalLink size={12} />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => void emit(order)}
                          className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#e2e8de] bg-white px-3 py-2.5 text-[12px] font-bold text-[#55715a] transition-colors hover:bg-[#f4f8f2]"
                        >
                          <Printer size={14} /> Imprimir
                        </button>
                      </div>
                    </article>
                  );
                })}
              {count(status) === 0 && (
                <div className="rounded-xl border border-dashed border-[#d3ddd0] px-5 py-12 text-center text-[12px] text-[#8f9d8f]">
                  Nenhum pedido por aqui.
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Elemento oculto que a camada A preenche antes do window.print().
          Fica fora do #root (portal) para que `display:none` no app não
          esconda a comanda e ela flua em ordem normal, quebrando de folha. */}
      {createPortal(
        <pre className="ticket-print hidden" data-paper={settings.paperWidth} aria-hidden="true" />,
        document.body,
      )}

      {printerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#10251b]/55 p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPrinterOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Impressora da cozinha"
            className="w-full max-w-[470px] rounded-2xl bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="section-title">Impressora da cozinha</h2>
              <button
                type="button"
                aria-label="Fechar"
                onClick={() => setPrinterOpen(false)}
                className="rounded-lg p-2 hover:bg-gray-100"
              >
                <X size={19} />
              </button>
            </div>

            <p className="mt-6 text-[12px] font-semibold text-[#6c7b70]">Estado</p>
            <p
              className={`mt-1 text-[13px] font-bold ${
                connected
                  ? "text-[#39885a]"
                  : printer.status === "error"
                    ? "text-[#bd6a4d]"
                    : "text-[#8c968e]"
              }`}
            >
              {connected
                ? `Conectada ✓ — ${printer.label ?? "impressora"}`
                : printer.status === "error"
                  ? "Falha na conexão"
                  : "Não conectada"}
            </p>

            {supported ? (
              <>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={connecting}
                    onClick={() => void connect("usb")}
                  >
                    Conectar (USB)
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={connecting}
                    onClick={() => void connect("serial")}
                  >
                    Conectar (Serial)
                  </button>
                  {connected && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => void disconnect()}
                    >
                      Desconectar
                    </button>
                  )}
                </div>
                <p className="mt-3 text-[11px] leading-5 text-[#8c968e]">
                  Se o Windows bloquear a USB (driver <code>usbprint.sys</code>), use Conectar
                  (Serial) — chips CH340/CP2102. Último recurso: instale o driver WinUSB com o
                  Zadig.
                </p>
              </>
            ) : (
              <p className="mt-4 rounded-xl border border-[#edf0ea] bg-[#fafbf8] px-4 py-3 text-[12px] leading-5 text-[#7f8f82]">
                Impressão direta disponível só em Chrome/Edge (desktop). Neste navegador a comanda
                sai pelo diálogo de impressão do sistema.
              </p>
            )}

            <p className="mt-6 text-[12px] font-semibold">Largura do papel</p>
            <div className="mt-2 flex gap-2">
              {([58, 80] as const).map((width) => (
                <button
                  key={width}
                  type="button"
                  onClick={() => void saveSettings({ ...settings, paperWidth: width })}
                  className={`flex-1 rounded-lg border px-3 py-2.5 text-[12px] font-bold transition-colors ${
                    settings.paperWidth === width
                      ? "border-[#2d6040] bg-[#2d6040] text-white"
                      : "border-[#e3e9e0] bg-white text-[#55715a] hover:bg-[#f1f6ef]"
                  }`}
                >
                  {width}mm
                </button>
              ))}
            </div>

            <p className="mt-6 text-[12px] font-semibold">Impressão automática</p>
            <label
              className={`mt-2 flex cursor-pointer items-start gap-3 rounded-xl border p-4 ${
                connected ? "border-[#e3e9e0]" : "cursor-not-allowed border-[#edf0ea] bg-[#fafbf8]"
              }`}
            >
              <input
                type="checkbox"
                className="mt-0.5 accent-[#2d6040]"
                checked={settings.autoPrint}
                disabled={!connected}
                onChange={(event) =>
                  void saveSettings({ ...settings, autoPrint: event.target.checked })
                }
              />
              <span>
                <span className="block text-[12px] font-bold text-[#294032]">
                  Imprimir automático ao chegar pedido
                </span>
                <span className="mt-1 block text-[11px] leading-5 text-[#8c968e]">
                  {connected
                    ? "A comanda nova sai sozinha, sem clique."
                    : supported
                      ? "Conecte uma impressora para ativar."
                      : "Indisponível sem impressão direta (Chrome/Edge desktop)."}
                </span>
              </span>
            </label>
          </div>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className={`fixed bottom-7 right-7 z-50 max-w-[340px] rounded-xl px-5 py-3 text-[12px] font-semibold text-white shadow-xl ${
            toast.error ? "bg-[#a5462f]" : "bg-[#1e4433]"
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

const roleOptions: { value: Role; label: string }[] = [
  { value: "dono", label: "Dono" },
  { value: "gerente", label: "Gerente" },
  { value: "cozinha", label: "Cozinha" },
  { value: "caixa", label: "Caixa" },
];

// S10: legenda dos métodos de payment_transactions na aba Fechamentos.
const METHOD_LABELS: Record<string, string> = {
  pix: "Pix",
  credit_card: "Crédito",
  debit_card: "Débito",
  cash: "Dinheiro",
  meal_voucher: "Voucher",
};

const BILL_STATUS_LABELS: Record<string, { label: string; className: string }> = {
  quitada: { label: "Quitada", className: "bg-[#f3f9ef] text-[#315e40]" },
  aberta: { label: "Aberta", className: "bg-[#fff9ec] text-[#9a6c11]" },
  cancelled: { label: "Cancelada", className: "bg-[#fdeee8] text-[#bd6a4d]" },
};

type PeriodKey = "today" | "7d" | "30d" | "custom";

const PERIODS: { id: PeriodKey; label: string }[] = [
  { id: "today", label: "Hoje" },
  { id: "7d", label: "7 dias" },
  { id: "30d", label: "30 dias" },
  { id: "custom", label: "Personalizado" },
];

const startOfDay = (value: Date) => {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
};

const addDays = (value: Date, days: number) => {
  const date = new Date(value);
  date.setDate(date.getDate() + days);
  return date;
};

// Data no formato que <input type="date"> espera, no fuso do navegador
// (nunca via toISOString: ele viraria a dia anterior em UTC-).
const isoDay = (value: Date) => {
  const date = startOfDay(value);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
};

// `from` inclusive, `to` exclusive, sempre em ISO completo (fuso do navegador).
const periodRange = (period: PeriodKey, from: string, to: string) => {
  const today = startOfDay(new Date());
  const endOfToday = addDays(today, 1).toISOString();
  if (period === "today") return { from: today.toISOString(), to: endOfToday };
  if (period === "7d") return { from: addDays(today, -6).toISOString(), to: endOfToday };
  if (period === "30d") return { from: addDays(today, -29).toISOString(), to: endOfToday };
  const startInput = new Date(`${from}T00:00:00`);
  const finishInput = new Date(`${to}T00:00:00`);
  const start = Number.isNaN(startInput.getTime()) ? today : startOfDay(startInput);
  const finish = Number.isNaN(finishInput.getTime()) ? today : startOfDay(finishInput);
  const fromMs = Math.min(start.getTime(), finish.getTime());
  const toMs = Math.max(start.getTime(), finish.getTime());
  return {
    from: new Date(fromMs).toISOString(),
    to: addDays(new Date(toMs), 1).toISOString(),
  };
};

const formatDay = (iso: string) =>
  new Date(iso).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

// Chips do form de janelas: semana começando na segunda ("Seg…Dom"), na ordem
// que o dono espera ler. O valor continua sendo `Date.getDay()` (0 = Dom).
const WEEKDAY_CHIPS = [1, 2, 3, 4, 5, 6, 0].map((day) => ({
  day,
  label: DAY_LABELS_PT[day],
}));

// Coluna Status da tabela de produtos: quatro estados, nesta precedência (S4).
function productStatus(product: Product): { label: string; className: string } {
  if (!product.available) return { label: "Pausado", className: "bg-[#f3f1ec] text-[#928f82]" };
  if (product.stockQty === 0)
    return { label: "Esgotado", className: "bg-[#fdecea] text-[#c4674c]" };
  if (!isOpenNow(product.windows))
    return { label: "Fora de janela", className: "bg-[#e9eef7] text-[#5f77a8]" };
  return { label: "Disponível", className: "bg-[#e7f5e8] text-[#4c8a55]" };
}

// Rascunho do modal de cupom (S10 Fase 5): campos em texto para os inputs
// ficarem livres; validação e conversão acontecem no save.
type CouponDraft = {
  id?: string;
  code: string;
  discountType: DiscountType;
  discountValue: string;
  minOrderValue: string;
  validFrom: string;
  validUntil: string;
  usageLimit: string;
  isActive: boolean;
};

export function Manager({
  products,
  categories,
  tables,
  suggestions,
  onProducts,
  onCategories,
  restaurantId,
  selfId,
  qrPrefix = "/mesa/",
  canManageTeam = true,
  planBlocked = false,
  restaurantName = "",
  logoUrl = "",
  qrStyle,
  onQrStyle,
  security = null,
  onSecurity,
  canManagePayments = false,
  paymentConfig = null,
  onPaymentConfig,
}: {
  products: Product[];
  categories: string[];
  tables: Table[];
  // S5: pares já salvos (origem → ids), usados para pré-preencher o modal.
  suggestions: Record<string, string[]>;
  // O 2º argumento é opcional: só o save de produto leva o payload de
  // sugestões (D15) — toggles, renomear categoria e delete continuam sem.
  onProducts: (products: Product[], suggestions?: { productId: string; ids: string[] }) => void;
  onCategories: (categories: string[]) => void;
  restaurantId: string;
  selfId: string;
  qrPrefix?: string;
  canManageTeam?: boolean;
  // Modo consulta (spec 2026-10-18): assinatura bloqueada — os mutadores
  // internos (cupom/equipe) recusam; os demais caminhos já voltam pelo App.
  planBlocked?: boolean;
  restaurantName?: string;
  logoUrl?: string;
  qrStyle?: QrStyle | null;
  onQrStyle?: (style: QrStyle) => void;
  // S8: régua anti-fraude do QR (jsonb da migração 11). `null` = banco antigo
  // ou coluna nula — o formulário abre com os defaults (D14).
  security?: SecuritySettings | null;
  onSecurity?: (settings: SecuritySettings) => Promise<string | null>;
  // S10 Fase 5 (D15): aba "Pagamentos". Sem canManagePayments a aba abre
  // somente leitura; paymentConfig null = sem migração 14 (defaults na UI).
  canManagePayments?: boolean;
  paymentConfig?: PaymentConfig | null;
  onPaymentConfig?: (config: PaymentConfig) => Promise<string | null>;
}) {
  const [tab, setTab] = useState<
    "products" | "categories" | "team" | "qr" | "bills" | "security" | "payments"
  >("products");
  const [qrDraft, setQrDraft] = useState<QrStyle>(() =>
    normalizeQrStyle(qrStyle ?? defaultQrStyle),
  );
  // S8: formulário da aba "Segurança". Mesmo molde do qrDraft — rascunho
  // local, save explícito, e o valor volta do banco no reload.
  const [securityDraft, setSecurityDraft] = useState<SecuritySettings>(
    () => normalizeSecuritySettings(security) ?? DEFAULT_SECURITY_SETTINGS,
  );
  const [savingSecurity, setSavingSecurity] = useState(false);
  const [securityNotice, setSecurityNotice] = useState("");
  useEffect(() => {
    setSecurityDraft(normalizeSecuritySettings(security) ?? DEFAULT_SECURITY_SETTINGS);
  }, [security]);
  const saveSecurity = async () => {
    if (!onSecurity) return;
    setSavingSecurity(true);
    const error = await onSecurity(securityDraft);
    setSavingSecurity(false);
    if (error) {
      window.alert(`Não foi possível salvar: ${error}`);
      return;
    }
    setSecurityNotice("Régua anti-fraude salva.");
    window.setTimeout(() => setSecurityNotice(""), 4000);
  };
  // S10 Fase 5: formulário da aba "Pagamentos" — mesmo molde do securityDraft
  // (rascunho local, save explícito; o valor volta do banco no reload).
  const [payDraft, setPayDraft] = useState<PaymentConfig>(
    () => paymentConfig ?? DEFAULT_PAYMENT_CONFIG,
  );
  const [savingPayments, setSavingPayments] = useState(false);
  const [paymentsNotice, setPaymentsNotice] = useState("");
  useEffect(() => {
    setPayDraft(paymentConfig ?? DEFAULT_PAYMENT_CONFIG);
  }, [paymentConfig]);
  const savePayments = async () => {
    if (!onPaymentConfig) return;
    setSavingPayments(true);
    const error = await onPaymentConfig(payDraft);
    setSavingPayments(false);
    if (error) {
      window.alert(`Não foi possível salvar: ${error}`);
      return;
    }
    setPaymentsNotice("Pagamentos salvos.");
    window.setTimeout(() => setPaymentsNotice(""), 4000);
  };
  // Cupons e status de credencial (D19): as duas leituras só rodam quando a
  // aba abre — nada de rede nas outras abas.
  const [coupons, setCoupons] = useState<Coupon[] | null>(null);
  const [couponsMissing, setCouponsMissing] = useState(false);
  const [oauthStatus, setOauthStatus] = useState<OauthStatus | null>(null);
  const [oauthNotice, setOauthNotice] = useState("");
  const [couponDraft, setCouponDraft] = useState<CouponDraft | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  useEffect(() => {
    if (tab !== "payments") return;
    let cancelled = false;
    void fetchCoupons(restaurantId).then((rows) => {
      if (cancelled) return;
      if (rows) setCoupons(rows);
      else {
        setCoupons([]);
        setCouponsMissing(true);
      }
    });
    void fetchOauthStatus(restaurantId).then((status) => {
      if (!cancelled) setOauthStatus(status);
    });
    return () => {
      cancelled = true;
    };
  }, [tab, restaurantId]);
  const reloadCoupons = async () => {
    const rows = await fetchCoupons(restaurantId);
    if (rows) setCoupons(rows);
  };
  const applyCouponToggle = async (coupon: Coupon) => {
    // Ativo/inativo sem modal: save reenvia a linha inteira (o toggle é a
    // única coluna que muda; sem DELETE na tabela, is_active desliga o cupom.
    if (planBlocked) {
      window.alert("Assinatura bloqueada — assine para religar o cardápio.");
      return;
    }
    const error = await saveCoupon({
      id: coupon.id,
      restaurantId,
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: coupon.discountValue,
      minOrderValue: coupon.minOrderValue,
      maxDiscountAmount: coupon.maxDiscountAmount,
      validFrom: coupon.validFrom,
      validUntil: coupon.validUntil,
      usageLimit: coupon.usageLimit,
      isActive: !coupon.isActive,
    });
    if (error) {
      window.alert(`Não foi possível atualizar: ${error}`);
      return;
    }
    await reloadCoupons();
  };
  const openCouponEdit = (coupon: Coupon) =>
    setCouponDraft({
      id: coupon.id,
      code: coupon.code,
      discountType: coupon.discountType,
      discountValue: String(coupon.discountValue),
      minOrderValue: String(coupon.minOrderValue),
      validFrom: coupon.validFrom.slice(0, 10),
      validUntil: coupon.validUntil.slice(0, 10),
      usageLimit: coupon.usageLimit === null ? "" : String(coupon.usageLimit),
      isActive: coupon.isActive,
    });
  const saveCouponDraft = async () => {
    if (!couponDraft) return;
    if (planBlocked) {
      window.alert("Assinatura bloqueada — assine para religar o cardápio.");
      return;
    }
    const code = couponDraft.code.trim().toUpperCase();
    const value = Number(couponDraft.discountValue);
    if (!code) {
      window.alert("Informe o código do cupom.");
      return;
    }
    if (!Number.isFinite(value) || value <= 0) {
      window.alert("Informe o valor do desconto.");
      return;
    }
    if (couponDraft.discountType === "percentage" && value > 100) {
      window.alert("Percentual de desconto não pode passar de 100.");
      return;
    }
    if (!couponDraft.validFrom || !couponDraft.validUntil) {
      window.alert("Informe a validade do cupom.");
      return;
    }
    if (couponDraft.validUntil < couponDraft.validFrom) {
      window.alert("A data final deve ser depois da data inicial.");
      return;
    }
    setCouponBusy(true);
    const error = await saveCoupon({
      id: couponDraft.id,
      restaurantId,
      code,
      discountType: couponDraft.discountType,
      discountValue: value,
      minOrderValue: Number(couponDraft.minOrderValue) || 0,
      validFrom: couponDraft.validFrom,
      validUntil: couponDraft.validUntil,
      usageLimit: couponDraft.usageLimit === "" ? null : Number(couponDraft.usageLimit),
      isActive: couponDraft.isActive,
    });
    const rows = error ? null : await fetchCoupons(restaurantId);
    setCouponBusy(false);
    if (error || !rows) {
      window.alert(`Não foi possível salvar: ${error ?? "tente de novo."}`);
      return;
    }
    setCoupons(rows);
    setCouponDraft(null);
  };
  // Preenche lat/lng com a posição do dono (o mesmo geolocation do QR).
  const useMyLocation = () => {
    if (!navigator.geolocation) {
      window.alert("Este navegador não expõe localização.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) =>
        setSecurityDraft((current) => ({
          ...current,
          latitude: Number(position.coords.latitude.toFixed(6)),
          longitude: Number(position.coords.longitude.toFixed(6)),
        })),
      () => window.alert("Não foi possível ler a localização. Digite as coordenadas à mão."),
      { timeout: 8000 },
    );
  };
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  // S5: acompanhamentos marcados no modal (pré-preenchidos ao abrir) + busca
  // da lista de sugestões, no mesmo padrão de input do resto do painel.
  const [suggestedIds, setSuggestedIds] = useState<string[]>([]);
  const [suggestionSearch, setSuggestionSearch] = useState("");
  const [form, setForm] = useState({
    name: "",
    description: "",
    price: "",
    category: "Lanches",
    image: "",
    // S4: estoque e agenda são campos separados do `Product` por causa da
    // checagem "Controlar estoque" (D1: `stockQty` pode ser null) e do
    // toggle "Disponibilizar em horários específicos" (D2: `windows` vazio).
    stockControl: false,
    stock: "",
    windows: [] as ProductWindow[],
  });
  const [newCategory, setNewCategory] = useState("");
  const [editingCategory, setEditingCategory] = useState<string | null>(null);
  const [categoryDraft, setCategoryDraft] = useState("");
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [teamError, setTeamError] = useState("");
  const [teamVersion, setTeamVersion] = useState(0);
  const [addingMember, setAddingMember] = useState(false);
  const [member, setMember] = useState<{ email: string; role: Role }>({
    email: "",
    role: "cozinha",
  });
  useEffect(() => {
    let cancelled = false;
    void fetchTeam(restaurantId, selfId).then((rows) => {
      if (!cancelled) setTeam(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [restaurantId, selfId, teamVersion]);
  const [period, setPeriod] = useState<PeriodKey>("7d");
  const [customFrom, setCustomFrom] = useState(() => isoDay(new Date()));
  const [customTo, setCustomTo] = useState(() => isoDay(new Date()));
  const [bills, setBills] = useState<Bill[]>([]);
  const [billsLoading, setBillsLoading] = useState(true);
  const [billsError, setBillsError] = useState("");
  const [billsVersion, setBillsVersion] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setBillsLoading(true);
    const range = periodRange(period, customFrom, customTo);
    void fetchBills(restaurantId, range).then((rows) => {
      if (cancelled) return;
      if (rows === null) {
        setBillsError("Não foi possível carregar os fechamentos. Tente novamente.");
        setBills([]);
      } else {
        setBillsError("");
        setBills(rows);
      }
      setBillsLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [restaurantId, period, customFrom, customTo, billsVersion]);
  // S10: Faturado soma paid_amount das quitadas — dinheiro que entrou de
  // fato. Conta aberta (rateio em andamento) ou cancelada não conta.
  const settledBills = bills.filter((bill) => bill.status === "quitada");
  const billed = settledBills.reduce((sum, bill) => sum + bill.paidAmount, 0);
  const ticket = settledBills.length ? billed / settledBills.length : 0;
  const activeRange = periodRange(period, customFrom, customTo);
  // S5: o produto aberto nunca aparece na própria lista (o banco nem aceita
  // auto-sugestão) e a busca filtra por nome dentro de cada categoria.
  const editingId = editing && editing !== "new" ? editing.id : null;
  const suggestionQuery = suggestionSearch.trim().toLowerCase();
  const suggestionGroups = categories
    .map((category) => ({
      name: category,
      items: products.filter(
        (product) =>
          product.category === category &&
          product.id !== editingId &&
          product.name.toLowerCase().includes(suggestionQuery),
      ),
    }))
    .filter((group) => group.items.length > 0);
  const openEdit = (product: Product | "new") => {
    // Modo consulta (spec 2026-10-18): sem o editor não existe "novo produto"
    // nem "editar" — os cards continuam legíveis.
    if (planBlocked) return;
    setEditing(product);
    setSuggestionSearch("");
    setSuggestedIds(
      product === "new"
        ? []
        : (suggestions[product.id] ?? []).filter((id) => products.some((p) => p.id === id)),
    );
    setForm(
      product === "new"
        ? {
            name: "",
            description: "",
            price: "",
            category: categories[0] || "Lanches",
            image: "",
            stockControl: false,
            stock: "",
            windows: [],
          }
        : {
            name: product.name,
            description: product.description,
            price: String(product.price),
            category: product.category,
            image: product.image,
            // Campos novos nascem preenchidos do produto: editar sem mexer
            // neles não zera nada (o diff do syncProducts confirma).
            stockControl: product.stockQty !== null,
            stock: product.stockQty === null ? "" : String(product.stockQty),
            windows: (product.windows ?? []).map((w) => ({ ...w, days: [...w.days] })),
          },
    );
  };
  const saveProduct = () => {
    if (!form.name.trim() || !Number(form.price) || !editing) return;
    if (form.stockControl && !form.stock.trim()) {
      window.alert("Informe quantas unidades há em estoque, ou desmarque o controle.");
      return;
    }
    if (form.windows.some((w) => !w.days.length || !w.from || !w.to)) {
      window.alert("Marque pelo menos um dia e preencha início e fim em todas as janelas.");
      return;
    }
    const data = {
      name: form.name.trim(),
      description: form.description.trim(),
      price: Number(form.price),
      category: form.category,
      image: form.image.trim() || "/images/product-placeholder.jpg",
      stockQty: form.stockControl ? Math.max(0, Math.floor(Number(form.stock) || 0)) : null,
      windows: normalizeWindows(form.windows),
    };
    // D15: o payload de sugestões sai só daqui (os outros call sites de
    // `onProducts` continuam sem). O id do produto novo nasce no cliente, então
    // os pares usam o mesmo id — e o insert do produto roda antes no App,
    // mantendo a FK segura.
    if (editing === "new") {
      const id = crypto.randomUUID();
      onProducts([...products, { ...data, id, available: true }], {
        productId: id,
        ids: suggestedIds,
      });
    } else {
      onProducts(
        products.map((product) => (product.id === editing.id ? { ...product, ...data } : product)),
        { productId: editing.id, ids: suggestedIds },
      );
    }
    setEditing(null);
  };
  return (
    <div>
      <Heading
        eyebrow="GESTÃO / RESTAURANTE"
        title="Gestão do restaurante"
        description="Seu cardápio, sua equipe e suas mesas, organizados em um lugar só."
        action={
          <button
            onClick={() => {
              setTab("products");
              openEdit("new");
            }}
            disabled={planBlocked}
            className="btn-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Plus size={17} /> Novo produto
          </button>
        }
      />
      <div className="mb-7 grid gap-4 sm:grid-cols-3">
        <Stat
          label="Produtos no cardápio"
          value={String(products.length).padStart(2, "0")}
          detail={`${products.filter((p) => p.available).length} disponíveis agora`}
          icon={Package}
        />
        <Stat
          label="Categorias"
          value={String(categories.length).padStart(2, "0")}
          detail="Organizadas para seus clientes"
          icon={LayoutGrid}
          tone="blue"
        />
        <Stat
          label="Membros da equipe"
          value={String(team.length).padStart(2, "0")}
          detail="Com acesso ao sistema"
          icon={Users}
          tone="orange"
        />
      </div>
      <div className="overflow-hidden rounded-2xl border border-[#e8ece5] bg-white">
        <div className="no-scrollbar flex gap-1 overflow-x-auto border-b border-[#edf0ea] px-5 pt-4">
          {(
            [
              { id: "products", label: "Produtos", icon: Package },
              { id: "categories", label: "Categorias", icon: LayoutGrid },
              { id: "team", label: "Equipe & permissões", icon: Users },
              { id: "qr", label: "QR Codes das mesas", icon: QrCode },
              { id: "security", label: "Segurança", icon: ShieldAlert },
              { id: "payments", label: "Pagamentos", icon: CreditCard },
              { id: "bills", label: "Fechamentos", icon: Wallet },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`flex shrink-0 items-center gap-2 border-b-2 px-4 pb-4 pt-2 text-[12px] font-semibold transition-colors ${
                tab === item.id
                  ? "border-[#315e40] text-[#315e40]"
                  : "border-transparent text-[#99a399] hover:text-[#35513d]"
              }`}
            >
              <item.icon size={16} /> {item.label}
            </button>
          ))}
        </div>
        <div className="p-5 sm:p-7">
          {tab === "products" && (
            <>
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="section-title">Seus produtos</h2>
                  <p className="mt-1 text-[12px] text-[#9aa59a]">
                    Edite preços e disponibilidade em tempo real.
                  </p>
                </div>
                <div className="relative">
                  <Search
                    size={15}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9da79e]"
                  />
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Buscar produto..."
                    className="input-field h-10 pl-9 text-[12px]"
                  />
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left">
                  <thead>
                    <tr className="border-y border-[#edf0ea] bg-[#fafbf8] text-[10px] font-bold uppercase tracking-wider text-[#a3ada4]">
                      <th className="py-3 pl-4">Produto</th>
                      <th>Categoria</th>
                      <th>Preço</th>
                      <th>Status</th>
                      <th>Estoque</th>
                      <th className="pr-4 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {products
                      .filter((product) =>
                        product.name.toLowerCase().includes(search.toLowerCase()),
                      )
                      .map((product) => {
                        const status = productStatus(product);
                        return (
                          <tr key={product.id} className="border-b border-[#f0f2ed] last:border-0">
                            <td className="py-3 pl-4">
                              <div className="flex items-center gap-3">
                                <img
                                  src={product.image}
                                  alt=""
                                  className="h-11 w-11 rounded-lg bg-[#edf0e9] object-cover"
                                />
                                <div>
                                  <p className="text-[12px] font-bold text-[#304135]">
                                    {product.name}
                                  </p>
                                  <p className="mt-0.5 max-w-[240px] truncate text-[10px] text-[#a1aba0]">
                                    {product.description}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="text-[11px] text-[#7f8d81]">{product.category}</td>
                            <td className="text-[12px] font-bold">{money(product.price)}</td>
                            <td>
                              <span
                                className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[10px] font-semibold ${status.className}`}
                              >
                                {status.label}
                              </span>
                              {/* Resumo da agenda: é o que explica o "fora de janela". */}
                              {product.windows.length > 0 && (
                                <p className="mt-1 max-w-[150px] truncate text-[10px] text-[#a1aba0]">
                                  {windowLabel(product.windows[0])}
                                  {product.windows.length > 1
                                    ? ` +${product.windows.length - 1}`
                                    : ""}
                                </p>
                              )}
                            </td>
                            <td>
                              {product.stockQty === null || product.stockQty === undefined ? (
                                <span className="text-[12px] text-[#a1aba0]">—</span>
                              ) : (
                                <span className="flex items-center gap-2">
                                  <span
                                    className={`text-[12px] font-bold ${
                                      product.stockQty === 0 ? "text-[#c4674c]" : "text-[#304135]"
                                    }`}
                                  >
                                    {product.stockQty}
                                  </span>
                                  {product.stockQty === 0 && (
                                    <span className="whitespace-nowrap rounded-full bg-[#fdecea] px-2 py-1 text-[9px] font-bold text-[#c4674c]">
                                      Esgotado
                                    </span>
                                  )}
                                </span>
                              )}
                            </td>
                            <td className="pr-4 text-right">
                              <div className="flex items-center justify-end gap-2">
                                <button
                                  title={product.available ? "Pausar produto" : "Ativar produto"}
                                  aria-label={
                                    product.available
                                      ? `Pausar ${product.name}`
                                      : `Ativar ${product.name}`
                                  }
                                  disabled={planBlocked}
                                  onClick={() =>
                                    onProducts(
                                      products.map((p) =>
                                        p.id === product.id ? { ...p, available: !p.available } : p,
                                      ),
                                    )
                                  }
                                  className="rounded-lg p-2 text-[#8a9a89] hover:bg-[#f2f5ef] disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  {product.available ? (
                                    <ToggleRight size={21} className="text-[#5c9c60]" />
                                  ) : (
                                    <ToggleLeft size={21} />
                                  )}
                                </button>
                                <button
                                  onClick={() => openEdit(product)}
                                  disabled={planBlocked}
                                  className="rounded-lg border border-[#e6ebe4] px-3 py-1.5 text-[11px] font-semibold text-[#527457] hover:bg-[#f4f8f1] disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  Editar
                                </button>
                                <button
                                  aria-label={`Excluir ${product.name}`}
                                  title="Excluir produto"
                                  disabled={planBlocked}
                                  onClick={() => {
                                    if (window.confirm(`Excluir ${product.name} do cardápio?`))
                                      onProducts(products.filter((p) => p.id !== product.id));
                                  }}
                                  className="rounded-lg p-2 text-[#b1bcb0] hover:bg-[#fdf0ed] hover:text-[#c56b59] disabled:cursor-not-allowed disabled:opacity-40"
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {tab === "categories" && (
            <div>
              <h2 className="section-title">Categorias do cardápio</h2>
              <p className="mt-1 text-[12px] text-[#9aa59a]">
                Ajude seus clientes a encontrar o que procuram.
              </p>
              {categories.length === 0 && (
                <div className="empty-state mt-6 flex flex-col items-center gap-2">
                  <LayoutGrid size={22} className="text-[#a9b5a8]" />
                  <p>
                    <strong>Nenhuma categoria ainda.</strong> Crie a primeira abaixo: o cardápio
                    precisa de pelo menos uma para ser publicado.
                  </p>
                </div>
              )}
              {categories.length > 0 && (
                <div className="mt-6 grid gap-3 sm:grid-cols-2">
                  {categories.map((category, index) => (
                    <div
                      key={category}
                      className="flex items-center gap-4 rounded-xl border border-[#e9ece6] p-4"
                    >
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ecf4e7] text-[13px] font-bold text-[#59824e]">
                        0{index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        {editingCategory === category ? (
                          <input
                            autoFocus
                            aria-label={`Novo nome de ${category}`}
                            value={categoryDraft}
                            onChange={(event) => setCategoryDraft(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === "Escape") setEditingCategory(null);
                              if (event.key === "Enter") {
                                const next = categoryDraft.trim();
                                if (
                                  next &&
                                  !categories.some(
                                    (item) =>
                                      item !== category &&
                                      item.toLowerCase() === next.toLowerCase(),
                                  )
                                ) {
                                  onCategories(
                                    categories.map((item) => (item === category ? next : item)),
                                  );
                                  onProducts(
                                    products.map((product) =>
                                      product.category === category
                                        ? { ...product, category: next }
                                        : product,
                                    ),
                                  );
                                  setEditingCategory(null);
                                }
                              }
                            }}
                            className="input-field h-9 w-full"
                          />
                        ) : (
                          <p className="text-[13px] font-bold">{category}</p>
                        )}
                        <p className="mt-0.5 text-[11px] text-[#a0aaa0]">
                          {products.filter((p) => p.category === category).length} produto(s)
                        </p>
                      </div>
                      {editingCategory === category ? (
                        <button
                          aria-label="Salvar categoria"
                          onClick={() => {
                            const next = categoryDraft.trim();
                            if (
                              next &&
                              !categories.some(
                                (item) =>
                                  item !== category && item.toLowerCase() === next.toLowerCase(),
                              )
                            ) {
                              onCategories(
                                categories.map((item) => (item === category ? next : item)),
                              );
                              onProducts(
                                products.map((product) =>
                                  product.category === category
                                    ? { ...product, category: next }
                                    : product,
                                ),
                              );
                              setEditingCategory(null);
                            }
                          }}
                          className="rounded-lg p-2 text-[#528956]"
                        >
                          <Check size={16} />
                        </button>
                      ) : (
                        <button
                          onClick={() => {
                            // Modo consulta: não entra no rename inline.
                            if (planBlocked) return;
                            setEditingCategory(category);
                            setCategoryDraft(category);
                          }}
                          disabled={planBlocked}
                          className="text-[11px] font-semibold text-[#638267] hover:underline disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          Editar
                        </button>
                      )}
                      <button
                        aria-label={`Excluir ${category}`}
                        disabled={products.some((p) => p.category === category) || planBlocked}
                        title={
                          planBlocked
                            ? "Assinatura bloqueada"
                            : products.some((p) => p.category === category)
                              ? "Mova os produtos antes de excluir"
                              : "Excluir categoria"
                        }
                        onClick={() => onCategories(categories.filter((c) => c !== category))}
                        className="rounded-lg p-2 text-[#b8beb5] hover:bg-[#fdf0ed] hover:text-[#c56b59] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <form
                className="mt-6 flex max-w-md gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (planBlocked) return;
                  if (
                    newCategory.trim() &&
                    !categories.some((c) => c.toLowerCase() === newCategory.trim().toLowerCase())
                  ) {
                    onCategories([...categories, newCategory.trim()]);
                    setNewCategory("");
                  }
                }}
              >
                <input
                  value={newCategory}
                  onChange={(event) => setNewCategory(event.target.value)}
                  placeholder="Nome da nova categoria"
                  disabled={planBlocked}
                  className="input-field min-w-0 flex-1"
                  required
                />
                <button
                  className="btn-primary disabled:cursor-not-allowed disabled:opacity-60"
                  type="submit"
                  disabled={planBlocked}
                >
                  <Plus size={16} /> Adicionar
                </button>
              </form>
            </div>
          )}
          {tab === "team" && (
            <div>
              <div className="flex flex-wrap justify-between gap-3">
                <div>
                  <h2 className="section-title">Equipe & permissões</h2>
                  <p className="mt-1 text-[12px] text-[#9aa59a]">
                    {canManageTeam
                      ? "Cada pessoa com acesso ao que precisa."
                      : "Somente o dono pode alterar papéis e membros."}
                  </p>
                </div>
                {canManageTeam && (
                  <button onClick={() => setAddingMember(true)} className="btn-secondary">
                    <Plus size={16} /> Adicionar membro
                  </button>
                )}
              </div>
              <div className="mt-6 space-y-3">
                {team.map((entry) => (
                  <div
                    key={entry.userId}
                    className="flex flex-wrap items-center gap-3 rounded-xl border border-[#e9ece6] p-4"
                  >
                    <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#e5eedf] text-[12px] font-bold text-[#5b7b55]">
                      {entry.name
                        .split(" ")
                        .map((part) => part[0])
                        .slice(0, 2)
                        .join("")
                        .toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[12px] font-bold">
                        {entry.name}
                        {entry.self && (
                          <span className="ml-2 text-[10px] font-semibold text-[#9aa696]">
                            (você)
                          </span>
                        )}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#a0aaa0]">{entry.email}</p>
                    </div>
                    <select
                      aria-label={`Permissão de ${entry.name}`}
                      value={entry.role}
                      disabled={entry.self || !canManageTeam}
                      title={
                        entry.self
                          ? "Você não pode alterar a própria permissão"
                          : !canManageTeam
                            ? "Somente o dono altera papéis"
                            : undefined
                      }
                      onChange={async (event) => {
                        setTeamError("");
                        const error = await updateTeamRole({
                          restaurantId,
                          userId: entry.userId,
                          role: event.target.value as Role,
                        });
                        if (error) setTeamError(error);
                        setTeamVersion((value) => value + 1);
                      }}
                      className="rounded-lg border border-[#e7ebe4] bg-white px-3 py-2 text-[11px] font-semibold text-[#5b795a] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {roleOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    {!entry.self && canManageTeam && (
                      <button
                        aria-label={`Remover ${entry.name}`}
                        onClick={async () => {
                          if (!window.confirm(`Remover ${entry.name} da equipe?`)) return;
                          setTeamError("");
                          const error = await removeTeamMember({
                            restaurantId,
                            userId: entry.userId,
                          });
                          if (error) setTeamError(error);
                          setTeamVersion((value) => value + 1);
                        }}
                        className="p-2 text-[#aab3a8] hover:text-[#bd6b5b]"
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                ))}
                {team.length === 0 && (
                  <div className="empty-state">Carregando equipe do restaurante...</div>
                )}
              </div>
              {canManageTeam && addingMember && (
                <form
                  className="mt-5 grid gap-3 rounded-xl bg-[#f7f9f4] p-4 sm:grid-cols-3"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    setTeamError("");
                    const error = await addTeamMember({
                      restaurantId,
                      email: member.email.trim(),
                      role: member.role,
                    });
                    if (error) {
                      setTeamError(error);
                      return;
                    }
                    setMember({ email: "", role: "cozinha" });
                    setAddingMember(false);
                    setTeamVersion((value) => value + 1);
                  }}
                >
                  <input
                    required
                    type="email"
                    placeholder="E-mail da pessoa"
                    value={member.email}
                    onChange={(event) => setMember({ ...member, email: event.target.value })}
                    className="input-field"
                  />
                  <select
                    aria-label="Permissão do novo membro"
                    value={member.role}
                    onChange={(event) =>
                      setMember({
                        ...member,
                        role: event.target.value as Role,
                      })
                    }
                    className="input-field"
                  >
                    {roleOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <button type="submit" className="btn-primary justify-center">
                    Adicionar à equipe
                  </button>
                </form>
              )}
              {teamError && (
                <p
                  role="alert"
                  className="mt-3 rounded-lg bg-[#fff1ed] px-3 py-2 text-[12px] text-[#ba604d]"
                >
                  {teamError}
                </p>
              )}
              <p className="mt-5 text-[11px] text-[#a0aaa0]">
                Equipe gerenciada em nuvem: o novo membro precisa ter uma conta (peça para se
                cadastrar em /cadastro) e depois recebe um papel com permissões específicas.
              </p>
            </div>
          )}
          {tab === "qr" && (
            <QrStudio
              qrStyle={qrStyle}
              onQrStyle={onQrStyle}
              qrPrefix={qrPrefix}
              logoUrl={logoUrl}
              restaurantName={restaurantName}
              tables={tables}
            />
          )}
          {tab === "security" && (
            <div className="max-w-[720px]">
              <div className="mb-5">
                <h2 className="section-title">Segurança anti-fraude</h2>
                <p className="mt-1 text-[12px] text-[#9aa59a]">
                  Regras que valem para quem pede pelo QR da mesa: localização obrigatória e alerta
                  para pedido de valor alto.
                </p>
              </div>
              <div className="space-y-5 rounded-xl border border-[#e8ece5] p-4 sm:p-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-[13px] font-bold text-[#304135]">Exigir localização no QR</p>
                    <p className="mt-1 text-[11px] leading-5 text-[#9aa59a]">
                      Só quem estiver dentro do raio consegue enviar pedido. Quem negar permissão
                      continua podendo ver o cardápio, mas o pedido sai marcado para conferência.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={securityDraft.requireGps}
                    aria-label="Exigir localização no QR"
                    onClick={() =>
                      setSecurityDraft((current) => ({
                        ...current,
                        requireGps: !current.requireGps,
                      }))
                    }
                    className={`flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-[12px] font-bold transition-colors ${
                      securityDraft.requireGps
                        ? "bg-[#315e40] text-white"
                        : "border border-[#dfe6dc] bg-white text-[#7e897f]"
                    }`}
                  >
                    {securityDraft.requireGps ? "Obrigatória" : "Opcional"}
                  </button>
                </div>

                {securityDraft.requireGps && (
                  <div className="space-y-4 rounded-lg border border-[#edf0ea] bg-[#fbfcfa] p-4">
                    <div className="flex flex-wrap items-end gap-3">
                      <label className="text-[11px] font-semibold text-[#7e897f]">
                        Latitude
                        <input
                          type="number"
                          step="0.000001"
                          value={securityDraft.latitude ?? ""}
                          onChange={(event) =>
                            setSecurityDraft((current) => ({
                              ...current,
                              latitude:
                                event.target.value === "" ? null : Number(event.target.value),
                            }))
                          }
                          placeholder="-23.550500"
                          className="input-field mt-1.5 h-10 w-[170px] text-[12px]"
                        />
                      </label>
                      <label className="text-[11px] font-semibold text-[#7e897f]">
                        Longitude
                        <input
                          type="number"
                          step="0.000001"
                          value={securityDraft.longitude ?? ""}
                          onChange={(event) =>
                            setSecurityDraft((current) => ({
                              ...current,
                              longitude:
                                event.target.value === "" ? null : Number(event.target.value),
                            }))
                          }
                          placeholder="-46.633300"
                          className="input-field mt-1.5 h-10 w-[170px] text-[12px]"
                        />
                      </label>
                      <button type="button" onClick={useMyLocation} className="btn-secondary h-10">
                        Usar localização atual
                      </button>
                    </div>
                    <label className="block text-[11px] font-semibold text-[#7e897f]">
                      Raio permitido (metros)
                      <input
                        type="number"
                        min={10}
                        step={10}
                        value={securityDraft.maxDistanceMeters}
                        onChange={(event) =>
                          setSecurityDraft((current) => ({
                            ...current,
                            maxDistanceMeters: Math.max(10, Number(event.target.value) || 10),
                          }))
                        }
                        className="input-field mt-1.5 h-10 w-[140px] text-[12px]"
                      />
                    </label>
                    <p className="text-[11px] leading-5 text-[#a0aaa0]">
                      Sem coordenadas o cartão de localização fica "não confirmado" e os pedidos são
                      sinalizados para a cozinha conferir.
                    </p>
                  </div>
                )}

                <label className="block text-[11px] font-semibold text-[#7e897f]">
                  Alerta de valor alto (R$)
                  <input
                    type="number"
                    min={0}
                    step={10}
                    value={securityDraft.highValueThreshold}
                    onChange={(event) =>
                      setSecurityDraft((current) => ({
                        ...current,
                        highValueThreshold: Math.max(0, Number(event.target.value) || 0),
                      }))
                    }
                    className="input-field mt-1.5 h-10 w-[160px] text-[12px]"
                  />
                </label>
                <p className="text-[11px] leading-5 text-[#a0aaa0]">
                  Pedido de valor igual ou maior que o limite — ou acumulado da mesa acima dele —
                  chega amarelo na cozinha e só prepara depois da conferência. Use 0 para desligar
                  apenas esta régua.
                </p>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void saveSecurity()}
                  disabled={savingSecurity || planBlocked}
                  className="btn-primary disabled:opacity-70"
                >
                  {savingSecurity ? "Salvando..." : "Salvar segurança"}
                </button>
                {securityNotice && (
                  <span className="text-[12px] font-semibold text-[#39885a]">{securityNotice}</span>
                )}
              </div>
              <p className="mt-4 text-[11px] leading-5 text-[#a0aaa0]">
                O PIN de 4 dígitos de cada mesa é gerado sozinho quando alguém abre a comanda no QR
                — ele aparece em <strong>Caixa &amp; mesas</strong> e é de lá que a equipe regenera
                ou libera a mesa.
              </p>
            </div>
          )}
          {tab === "payments" && (
            <div>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="section-title">Pagamentos</h2>
                  <p className="mt-1 text-[12px] text-[#9aa59a]">
                    Provedor Pix, taxa de serviço, gorjeta e cupons de desconto.
                  </p>
                </div>
                {!canManagePayments && (
                  <span className="rounded-full bg-[#f3f5f1] px-3 py-1.5 text-[11px] font-bold text-[#7e897f]">
                    Somente leitura
                  </span>
                )}
              </div>

              <div className="mt-6 space-y-6">
                {/* Provedor ativo — o checkout do PWA lê exatamente este campo. */}
                <div>
                  <h3 className="text-[13px] font-extrabold text-[#1e3d2c]">Provedor ativo</h3>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {(
                      [
                        { id: "static_pix", label: "Pix Estático", hint: "QR fixo, sem gateway" },
                        { id: "mercadopago", label: "Mercado Pago", hint: "QR dinâmico + webhook" },
                        { id: "itau_oauth", label: "Itaú", hint: "OAuth bancário" },
                        { id: "inter_oauth", label: "Banco Inter", hint: "OAuth bancário" },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        disabled={!canManagePayments}
                        onClick={() => setPayDraft({ ...payDraft, activeIntegration: item.id })}
                        className={`rounded-xl border p-4 text-left transition-colors ${
                          payDraft.activeIntegration === item.id
                            ? "border-[#86ad82] bg-[#f3f9ef]"
                            : "border-[#e9ece6] hover:border-[#b9c8ba]"
                        } ${!canManagePayments ? "cursor-default opacity-75" : ""}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[12px] font-bold text-[#1e3d2c]">{item.label}</p>
                          {payDraft.activeIntegration === item.id && (
                            <Check size={14} className="shrink-0 text-[#39885a]" />
                          )}
                        </div>
                        <p className="mt-1 text-[11px] text-[#89958a]">{item.hint}</p>
                        {(item.id === "itau_oauth" || item.id === "inter_oauth") && (
                          <span
                            className={`mt-2 inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              oauthStatus === null
                                ? "bg-[#f3f5f1] text-[#7e897f]"
                                : (item.id === "itau_oauth" ? oauthStatus.itau : oauthStatus.inter)
                                  ? "bg-[#e5f5e8] text-[#39885a]"
                                  : "bg-[#fff9ec] text-[#9a6c11]"
                            }`}
                          >
                            {oauthStatus === null
                              ? "Verificando…"
                              : (item.id === "itau_oauth" ? oauthStatus.itau : oauthStatus.inter)
                                ? "Conectado"
                                : "Em homologação"}
                          </span>
                        )}
                        {item.id === "mercadopago" && oauthStatus?.mercadopago && (
                          <span className="mt-2 inline-block rounded-full bg-[#e5f5e8] px-2 py-0.5 text-[10px] font-bold text-[#39885a]">
                            Token conectado
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Campos dinâmicos do provedor escolhido. */}
                <div className="rounded-xl border border-[#e9ece6] p-5">
                  {payDraft.activeIntegration === "static_pix" && (
                    <div className="space-y-4">
                      <label className="block">
                        <span className="text-[11px] font-bold text-[#7e897f]">CHAVE PIX</span>
                        <input
                          value={payDraft.staticPixKey ?? ""}
                          disabled={!canManagePayments}
                          onChange={(event) =>
                            setPayDraft({ ...payDraft, staticPixKey: event.target.value })
                          }
                          className="input-field mt-1.5 w-full"
                          placeholder="CPF, CNPJ, e-mail ou chave aleatória"
                        />
                      </label>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <label className="block">
                          <span className="text-[11px] font-bold text-[#7e897f]">
                            NOME DO FAVORECIDO
                          </span>
                          <input
                            value={payDraft.staticPixHolder ?? ""}
                            disabled={!canManagePayments}
                            onChange={(event) =>
                              setPayDraft({ ...payDraft, staticPixHolder: event.target.value })
                            }
                            className="input-field mt-1.5 w-full"
                            placeholder="Como aparece no comprovante"
                          />
                        </label>
                        <label className="block">
                          <span className="text-[11px] font-bold text-[#7e897f]">CIDADE</span>
                          <input
                            value={payDraft.staticPixCity ?? ""}
                            disabled={!canManagePayments}
                            onChange={(event) =>
                              setPayDraft({ ...payDraft, staticPixCity: event.target.value })
                            }
                            className="input-field mt-1.5 w-full"
                            placeholder="São Paulo"
                          />
                        </label>
                      </div>
                      <p className="text-[11px] leading-5 text-[#a0aaa0]">
                        O QR é montado no aparelho do cliente e a confirmação é feita pelo
                        comprovante no caixa — sem custo de gateway.
                      </p>
                    </div>
                  )}
                  {payDraft.activeIntegration === "mercadopago" && (
                    <div className="space-y-4">
                      <label className="block">
                        <span className="text-[11px] font-bold text-[#7e897f]">
                          PUBLIC KEY (MERCADO PAGO)
                        </span>
                        <input
                          value={payDraft.mpPublicKey ?? ""}
                          disabled={!canManagePayments}
                          onChange={(event) =>
                            setPayDraft({ ...payDraft, mpPublicKey: event.target.value })
                          }
                          className="input-field mt-1.5 w-full"
                          placeholder="APP_USR-..."
                        />
                      </label>
                      <p className="text-[11px] leading-5 text-[#a0aaa0]">
                        O access token fica só nos segredos do servidor (nunca aparece aqui) —{" "}
                        <strong className="font-bold text-[#35513d]">
                          {oauthStatus === null
                            ? "verificando…"
                            : oauthStatus.mercadopago
                              ? "conectado"
                              : "não conectado"}
                        </strong>
                        . O QR dinâmico e a baixa automática dependem dele.
                      </p>
                    </div>
                  )}
                  {(payDraft.activeIntegration === "itau_oauth" ||
                    payDraft.activeIntegration === "inter_oauth") && (
                    <div>
                      {(() => {
                        const provider =
                          payDraft.activeIntegration === "itau_oauth" ? "itau" : "inter";
                        const configured = oauthStatus ? oauthStatus[provider] : false;
                        return (
                          <>
                            <button
                              type="button"
                              disabled={!canManagePayments || oauthStatus === null || !configured}
                              onClick={() => {
                                setOauthNotice(
                                  "Parceria ativa: o link de autorização do banco é enviado pelo suporte enquanto o ambiente de homologação não é liberado.",
                                );
                                window.setTimeout(() => setOauthNotice(""), 8000);
                              }}
                              className="rounded-xl border border-[#315e40] px-4 py-2.5 text-[12px] font-bold text-[#315e40] transition-colors hover:bg-[#f3f9ef] disabled:cursor-not-allowed disabled:border-[#e9ece6] disabled:text-[#9aa59a]"
                            >
                              Conectar Conta Bancária
                            </button>
                            <p className="mt-3 text-[11px] leading-5 text-[#a0aaa0]">
                              {oauthStatus === null
                                ? "Verificando credenciais…"
                                : configured
                                  ? "Credenciais ativas em private.payment_secrets — o fluxo entra em produção após a homologação do banco (D19)."
                                  : "Em homologação: o banco ainda não emitiu client_id/secret para esta loja (parceria pendente)."}
                            </p>
                            {oauthNotice && (
                              <p className="mt-2 text-[11px] font-semibold text-[#39885a]">
                                {oauthNotice}
                              </p>
                            )}
                          </>
                        );
                      })()}
                    </div>
                  )}
                </div>

                {/* Taxa de serviço — a mesma que o drawer do caixa aplica. */}
                <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-[#e9ece6] p-5">
                  <div className="max-w-[420px]">
                    <p className="text-[13px] font-bold text-[#1e3d2c]">Taxa de serviço</p>
                    <p className="mt-1 text-[11px] leading-5 text-[#a0aaa0]">
                      Percentual somado automaticamente na conta da mesa. O caixa pode pular a taxa
                      em um fechamento específico.
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={payDraft.serviceFeePercentage}
                      disabled={!canManagePayments || !payDraft.serviceFeeEnabled}
                      onChange={(event) =>
                        setPayDraft({
                          ...payDraft,
                          serviceFeePercentage: Math.min(
                            100,
                            Math.max(0, Number(event.target.value) || 0),
                          ),
                        })
                      }
                      className="input-field w-[90px] text-right"
                      aria-label="Percentual da taxa de serviço"
                    />
                    <span className="text-[12px] font-bold text-[#7e897f]">%</span>
                    <button
                      type="button"
                      disabled={!canManagePayments}
                      onClick={() =>
                        setPayDraft({ ...payDraft, serviceFeeEnabled: !payDraft.serviceFeeEnabled })
                      }
                      className="flex items-center gap-1.5 text-[12px] font-bold"
                      aria-pressed={payDraft.serviceFeeEnabled}
                    >
                      {payDraft.serviceFeeEnabled ? (
                        <>
                          <ToggleRight size={20} className="text-[#39885a]" /> Ligada
                        </>
                      ) : (
                        <>
                          <ToggleLeft size={20} className="text-[#a0aaa0]" /> Desligada
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Gorjeta — libera o campo no PWA do cliente. */}
                <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-[#e9ece6] p-5">
                  <div className="max-w-[420px]">
                    <p className="text-[13px] font-bold text-[#1e3d2c]">Gorjeta</p>
                    <p className="mt-1 text-[11px] leading-5 text-[#a0aaa0]">
                      Campo de gorjeta no PWA do cliente, somado à conta e repassado no fechamento.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={!canManagePayments}
                    onClick={() => setPayDraft({ ...payDraft, tipEnabled: !payDraft.tipEnabled })}
                    className="flex items-center gap-1.5 text-[12px] font-bold"
                    aria-pressed={payDraft.tipEnabled}
                  >
                    {payDraft.tipEnabled ? (
                      <>
                        <ToggleRight size={20} className="text-[#39885a]" /> Liberada
                      </>
                    ) : (
                      <>
                        <ToggleLeft size={20} className="text-[#a0aaa0]" /> Desligada
                      </>
                    )}
                  </button>
                </div>

                {canManagePayments && (
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void savePayments()}
                      disabled={savingPayments || planBlocked}
                      className="btn-primary disabled:opacity-70"
                    >
                      {savingPayments ? "Salvando..." : "Salvar pagamentos"}
                    </button>
                    {paymentsNotice && (
                      <span className="text-[12px] font-semibold text-[#39885a]">
                        {paymentsNotice}
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Cupons (D7: escrita é de dono/gerente — o RLS cobra junto). */}
              <div className="mt-8 border-t border-[#edf0ea] pt-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-[13px] font-extrabold text-[#1e3d2c]">Cupons</h3>
                    <p className="mt-1 text-[11px] text-[#a0aaa0]">
                      Código de desconto validado no drawer do caixa e no fechamento.
                    </p>
                  </div>
                  {canManagePayments && (
                    <button
                      type="button"
                      onClick={() =>
                        setCouponDraft({
                          code: "",
                          discountType: "percentage",
                          discountValue: "",
                          minOrderValue: "",
                          validFrom: new Date().toISOString().slice(0, 10),
                          validUntil: new Date(Date.now() + 30 * 86_400_000)
                            .toISOString()
                            .slice(0, 10),
                          usageLimit: "",
                          isActive: true,
                        })
                      }
                      className="btn-primary"
                    >
                      <Plus size={15} /> Novo cupom
                    </button>
                  )}
                </div>
                <div className="mt-4 overflow-x-auto">
                  {coupons === null ? (
                    <p className="py-6 text-center text-[12px] text-[#a0aaa0]">
                      Carregando cupons…
                    </p>
                  ) : couponsMissing ? (
                    <p className="py-6 text-center text-[12px] text-[#a0aaa0]">
                      Cupons indisponíveis — a migração de pagamentos ainda não foi aplicada neste
                      banco.
                    </p>
                  ) : coupons.length === 0 ? (
                    <div className="empty-state">Nenhum cupom cadastrado ainda.</div>
                  ) : (
                    <table className="w-full min-w-[720px] border-collapse text-left">
                      <thead>
                        <tr className="border-b border-[#edf0ea] text-[10px] uppercase tracking-[0.06em] text-[#9aa59a]">
                          <th className="px-3 py-2.5 font-bold">Código</th>
                          <th className="px-3 py-2.5 font-bold">Tipo</th>
                          <th className="px-3 py-2.5 font-bold">Valor</th>
                          <th className="px-3 py-2.5 font-bold">Válido até</th>
                          <th className="px-3 py-2.5 font-bold">Limite</th>
                          <th className="px-3 py-2.5 font-bold">Usos</th>
                          <th className="px-3 py-2.5 font-bold">Ativo</th>
                          <th className="px-3 py-2.5" />
                        </tr>
                      </thead>
                      <tbody>
                        {coupons.map((coupon) => (
                          <tr key={coupon.id} className="border-b border-[#f2f4f0] text-[12px]">
                            <td className="px-3 py-3 font-bold text-[#1e3d2c]">{coupon.code}</td>
                            <td className="px-3 py-3 text-[#617460]">
                              {coupon.discountType === "percentage" ? "Percentual" : "Valor fixo"}
                            </td>
                            <td className="px-3 py-3 font-semibold text-[#315e40]">
                              {coupon.discountType === "percentage"
                                ? `${coupon.discountValue}%`
                                : money(coupon.discountValue)}
                            </td>
                            <td className="px-3 py-3 text-[#617460]">
                              {formatDay(coupon.validUntil)}
                            </td>
                            <td className="px-3 py-3 text-[#617460]">
                              {coupon.usageLimit === null ? "—" : `${coupon.usageLimit}x`}
                            </td>
                            <td className="px-3 py-3 text-[#617460]">{coupon.timesUsed}</td>
                            <td className="px-3 py-3">
                              <button
                                type="button"
                                disabled={!canManagePayments}
                                onClick={() => void applyCouponToggle(coupon)}
                                className="flex items-center gap-1.5 font-bold disabled:cursor-default"
                                aria-pressed={coupon.isActive}
                              >
                                {coupon.isActive ? (
                                  <>
                                    <ToggleRight size={18} className="text-[#39885a]" />
                                    <span className="text-[#39885a]">Sim</span>
                                  </>
                                ) : (
                                  <>
                                    <ToggleLeft size={18} className="text-[#a0aaa0]" />
                                    <span className="text-[#a0aaa0]">Não</span>
                                  </>
                                )}
                              </button>
                            </td>
                            <td className="px-3 py-3 text-right">
                              <button
                                type="button"
                                disabled={!canManagePayments}
                                onClick={() => openCouponEdit(coupon)}
                                className="text-[11px] font-bold text-[#315e40] hover:underline disabled:opacity-50"
                              >
                                Editar
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>

              {/* Modal de cadastro/edição no molde do PlanLimitModal. */}
              {couponDraft && (
                <div
                  className="fixed inset-0 z-50 flex items-center justify-center bg-[#10251b]/55 p-4"
                  onMouseDown={(event) => {
                    if (event.target === event.currentTarget && !couponBusy) setCouponDraft(null);
                  }}
                >
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="coupon-modal-title"
                    className="max-h-[90vh] w-full max-w-[460px] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <h2 id="coupon-modal-title" className="section-title">
                        {couponDraft.id ? "Editar cupom" : "Novo cupom"}
                      </h2>
                      <button
                        type="button"
                        aria-label="Fechar"
                        onClick={() => setCouponDraft(null)}
                        disabled={couponBusy}
                        className="text-[13px] font-semibold text-[#8b988c] hover:text-[#1e3d2c]"
                      >
                        <X size={18} />
                      </button>
                    </div>

                    <div className="mt-4 space-y-4">
                      <label className="block">
                        <span className="text-[11px] font-bold text-[#7e897f]">CÓDIGO</span>
                        <input
                          value={couponDraft.code}
                          onChange={(event) =>
                            setCouponDraft({
                              ...couponDraft,
                              code: event.target.value.toUpperCase(),
                            })
                          }
                          className="input-field mt-1.5 w-full"
                          placeholder="BEMVINDO10"
                          maxLength={32}
                        />
                      </label>
                      <div className="grid grid-cols-2 gap-4">
                        <label className="block">
                          <span className="text-[11px] font-bold text-[#7e897f]">TIPO</span>
                          <select
                            value={couponDraft.discountType}
                            onChange={(event) =>
                              setCouponDraft({
                                ...couponDraft,
                                discountType:
                                  event.target.value === "fixed" ? "fixed" : "percentage",
                              })
                            }
                            className="input-field mt-1.5 w-full"
                          >
                            <option value="percentage">Percentual</option>
                            <option value="fixed">Valor fixo</option>
                          </select>
                        </label>
                        <label className="block">
                          <span className="text-[11px] font-bold text-[#7e897f]">VALOR</span>
                          <div className="mt-1.5 flex items-center gap-2">
                            <input
                              type="number"
                              min={0}
                              step={0.5}
                              value={couponDraft.discountValue}
                              onChange={(event) =>
                                setCouponDraft({
                                  ...couponDraft,
                                  discountValue: event.target.value,
                                })
                              }
                              className="input-field w-full"
                              placeholder="10"
                            />
                            <span className="text-[12px] font-bold text-[#7e897f]">
                              {couponDraft.discountType === "percentage" ? "%" : "R$"}
                            </span>
                          </div>
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <label className="block">
                          <span className="text-[11px] font-bold text-[#7e897f]">VÁLIDO DE</span>
                          <input
                            type="date"
                            value={couponDraft.validFrom}
                            onChange={(event) =>
                              setCouponDraft({ ...couponDraft, validFrom: event.target.value })
                            }
                            className="input-field mt-1.5 w-full"
                          />
                        </label>
                        <label className="block">
                          <span className="text-[11px] font-bold text-[#7e897f]">VÁLIDO ATÉ</span>
                          <input
                            type="date"
                            value={couponDraft.validUntil}
                            onChange={(event) =>
                              setCouponDraft({ ...couponDraft, validUntil: event.target.value })
                            }
                            className="input-field mt-1.5 w-full"
                          />
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <label className="block">
                          <span className="text-[11px] font-bold text-[#7e897f]">
                            PEDIDO MÍNIMO (R$)
                          </span>
                          <input
                            type="number"
                            min={0}
                            step={0.5}
                            value={couponDraft.minOrderValue}
                            onChange={(event) =>
                              setCouponDraft({
                                ...couponDraft,
                                minOrderValue: event.target.value,
                              })
                            }
                            className="input-field mt-1.5 w-full"
                            placeholder="0"
                          />
                        </label>
                        <label className="block">
                          <span className="text-[11px] font-bold text-[#7e897f]">
                            LIMITE DE USOS
                          </span>
                          <input
                            type="number"
                            min={1}
                            value={couponDraft.usageLimit}
                            onChange={(event) =>
                              setCouponDraft({ ...couponDraft, usageLimit: event.target.value })
                            }
                            className="input-field mt-1.5 w-full"
                            placeholder="Ilimitado"
                          />
                        </label>
                      </div>
                      <label className="flex cursor-pointer items-center gap-2 text-[12px] font-semibold text-[#35513d]">
                        <input
                          type="checkbox"
                          checked={couponDraft.isActive}
                          onChange={(event) =>
                            setCouponDraft({ ...couponDraft, isActive: event.target.checked })
                          }
                          className="accent-[#315e40]"
                        />
                        Cupom ativo
                      </label>
                    </div>

                    <div className="mt-6 flex gap-3">
                      <button
                        type="button"
                        onClick={() => void saveCouponDraft()}
                        disabled={couponBusy}
                        className="btn-primary flex-1 justify-center disabled:opacity-70"
                      >
                        {couponBusy ? "Salvando..." : "Salvar cupom"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCouponDraft(null)}
                        disabled={couponBusy}
                        className="btn-secondary disabled:opacity-70"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
          {tab === "bills" && (
            <div>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="section-title">Fechamentos do caixa</h2>
                  <p className="mt-1 text-[12px] text-[#9aa59a]">
                    Contas fechadas entre {formatDay(activeRange.from)} e{" "}
                    {formatDay(new Date(new Date(activeRange.to).getTime() - 1).toISOString())}.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {PERIODS.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => setPeriod(item.id)}
                      className={`rounded-full border px-3.5 py-1.5 text-[11px] font-semibold transition-colors ${
                        period === item.id
                          ? "border-[#315e40] bg-[#315e40] text-white"
                          : "border-[#dfe6dc] bg-white text-[#7e897f] hover:border-[#b9c8ba] hover:text-[#35513d]"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {period === "custom" && (
                <div className="mt-5 flex flex-wrap items-end gap-3 rounded-xl border border-[#e8ece5] bg-[#fbfcfa] p-4">
                  <label className="text-[11px] font-semibold text-[#7e897f]">
                    De
                    <input
                      type="date"
                      value={customFrom}
                      max={customTo}
                      onChange={(event) => setCustomFrom(event.target.value || isoDay(new Date()))}
                      className="input-field mt-1.5 h-10 w-[160px] text-[12px]"
                    />
                  </label>
                  <label className="text-[11px] font-semibold text-[#7e897f]">
                    Até
                    <input
                      type="date"
                      value={customTo}
                      min={customFrom}
                      onChange={(event) => setCustomTo(event.target.value || isoDay(new Date()))}
                      className="input-field mt-1.5 h-10 w-[160px] text-[12px]"
                    />
                  </label>
                  <p className="pb-2.5 text-[11px] text-[#a0aaa0]">O fim é incluído no período.</p>
                </div>
              )}

              <div className="mt-5 grid gap-4 sm:grid-cols-3">
                <Stat
                  label="Faturado no período"
                  value={money(billed)}
                  detail="Pagamentos quitados no período"
                  icon={Wallet}
                />
                <Stat
                  label="Fechamentos"
                  value={String(bills.length).padStart(2, "0")}
                  detail="Contas encerradas"
                  icon={Clock3}
                  tone="blue"
                />
                <Stat
                  label="Ticket médio"
                  value={money(ticket)}
                  detail="Por fechamento"
                  icon={ArrowUpRight}
                  tone="orange"
                />
              </div>

              {billsLoading ? (
                <div className="empty-state">Carregando fechamentos...</div>
              ) : billsError ? (
                <div className="empty-state">
                  <p>{billsError}</p>
                  <button
                    onClick={() => setBillsVersion((value) => value + 1)}
                    className="btn-secondary mt-4"
                  >
                    Tentar novamente
                  </button>
                </div>
              ) : bills.length === 0 ? (
                <div className="empty-state">Nenhum fechamento neste período.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left">
                    <thead>
                      <tr className="border-b border-[#edf0ea] text-[10px] font-bold uppercase tracking-[0.12em] text-[#9aa59a]">
                        <th className="px-4 py-3">Data</th>
                        <th className="px-4 py-3">Mesa</th>
                        <th className="px-4 py-3">Cliente</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Método</th>
                        <th className="px-4 py-3 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bills.map((bill) => (
                        <tr key={bill.id} className="border-b border-[#f0f2ed] last:border-0">
                          <td className="px-4 py-3 text-[12px] text-[#7e897f]">
                            {new Date(bill.createdAt).toLocaleString("pt-BR", {
                              day: "2-digit",
                              month: "2-digit",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </td>
                          <td className="px-4 py-3 text-[12px] font-semibold text-[#293b30]">
                            {bill.table ? `Mesa ${String(bill.table).padStart(2, "0")}` : "—"}
                          </td>
                          <td className="px-4 py-3 text-[12px] text-[#7e897f]">
                            {bill.scope === "pessoa"
                              ? (bill.customerName ?? "Por pessoa")
                              : "Mesa inteira"}
                          </td>
                          <td className="px-4 py-3 text-[11px]">
                            <span
                              className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
                                (BILL_STATUS_LABELS[bill.status] ?? BILL_STATUS_LABELS.quitada)
                                  .className
                              }`}
                            >
                              {
                                (BILL_STATUS_LABELS[bill.status] ?? BILL_STATUS_LABELS.quitada)
                                  .label
                              }
                            </span>
                          </td>
                          <td className="px-4 py-3 text-[12px] text-[#7e897f]">
                            {bill.methods.length
                              ? bill.methods
                                  .map((method) => METHOD_LABELS[method] ?? method)
                                  .join(" + ")
                              : "—"}
                          </td>
                          <td className="px-4 py-3 text-right text-[12px] font-bold text-[#293b30]">
                            {money(bill.status === "quitada" ? bill.paidAmount : bill.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      {editing && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#10251b]/55 sm:items-center sm:p-5"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setEditing(null);
          }}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              saveProduct();
            }}
            className="w-full max-h-[92vh] max-w-[500px] overflow-y-auto rounded-t-2xl bg-white p-6 shadow-2xl sm:rounded-2xl"
          >
            <div className="mb-5 flex items-center justify-between">
              <div>
                <p className="eyebrow">CARDÁPIO</p>
                <h2 className="mt-1 text-[22px] font-bold">
                  {editing === "new" ? "Novo produto" : "Editar produto"}
                </h2>
              </div>
              <button type="button" aria-label="Fechar" onClick={() => setEditing(null)}>
                <X size={20} />
              </button>
            </div>
            <div className="space-y-4">
              <label className="block text-[12px] font-semibold">
                Nome do produto
                <input
                  required
                  value={form.name}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                  className="input-field mt-2 w-full"
                />
              </label>
              <label className="block text-[12px] font-semibold">
                Descrição
                <textarea
                  value={form.description}
                  onChange={(event) => setForm({ ...form, description: event.target.value })}
                  className="input-field mt-2 min-h-[72px] w-full resize-none"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-[12px] font-semibold">
                  Preço (R$)
                  <input
                    required
                    min="0.01"
                    step="0.01"
                    type="number"
                    value={form.price}
                    onChange={(event) => setForm({ ...form, price: event.target.value })}
                    className="input-field mt-2 w-full"
                  />
                </label>
                <label className="text-[12px] font-semibold">
                  Categoria
                  <select
                    value={form.category}
                    onChange={(event) => setForm({ ...form, category: event.target.value })}
                    className="input-field mt-2 w-full"
                  >
                    {categories.map((category) => (
                      <option key={category}>{category}</option>
                    ))}
                  </select>
                </label>
              </div>
              <ImageField
                value={form.image}
                onChange={(image) => setForm({ ...form, image })}
                restaurantId={restaurantId}
                kind="product"
                label="Foto do produto"
                previewClass="h-36 w-full"
                hint="Uma foto apetitosa vende mais. Se ficar vazia, usamos a foto padrão."
              />
              <div className="rounded-xl border border-[#edf0ea] bg-[#fafbf8] p-4">
                <p className="text-[12px] font-semibold text-[#304135]">Estoque</p>
                <label className="mt-3 flex cursor-pointer items-center gap-2 text-[12px] text-[#5f7163]">
                  <input
                    type="checkbox"
                    checked={form.stockControl}
                    onChange={(event) => setForm({ ...form, stockControl: event.target.checked })}
                    className="h-4 w-4 accent-[#315e40]"
                  />
                  Controlar estoque
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  required={form.stockControl}
                  disabled={!form.stockControl}
                  value={form.stock}
                  onChange={(event) => setForm({ ...form, stock: event.target.value })}
                  placeholder="Quantidade em estoque"
                  className="input-field mt-3 w-full disabled:cursor-not-allowed disabled:opacity-50"
                />
                <p className="mt-2 text-[11px] leading-4 text-[#9aa59a]">
                  Zerar o estoque deixa o produto como Esgotado no cardápio. Cada pedido baixa o que
                  foi pedido automaticamente.
                </p>
              </div>
              <div className="rounded-xl border border-[#edf0ea] bg-[#fafbf8] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[12px] font-semibold text-[#304135]">Vendas agendadas</p>
                    <p className="mt-1 text-[11px] leading-4 text-[#9aa59a]">
                      Fora das janelas o produto some do cardápio do cliente
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={form.windows.length > 0}
                    aria-label="Disponibilizar em horários específicos"
                    onClick={() =>
                      setForm({
                        ...form,
                        windows: form.windows.length
                          ? []
                          : [{ days: [1, 2, 3, 4, 5], from: "11:00", to: "15:00" }],
                      })
                    }
                    className={`shrink-0 rounded-full px-3 py-1.5 text-[11px] font-bold ${
                      form.windows.length
                        ? "bg-[#315e40] text-white"
                        : "border border-[#e0e6de] bg-white text-[#8b988c]"
                    }`}
                  >
                    {form.windows.length ? "Ligado" : "Desligado"}
                  </button>
                </div>
                {form.windows.length > 0 && (
                  <div className="mt-3 space-y-3">
                    {form.windows.map((w, index) => (
                      <div key={index} className="rounded-lg border border-[#e8ece5] bg-white p-3">
                        <div className="flex flex-wrap gap-1.5">
                          {WEEKDAY_CHIPS.map((chip) => {
                            const active = w.days.includes(chip.day);
                            return (
                              <button
                                key={chip.day}
                                type="button"
                                aria-pressed={active}
                                onClick={() =>
                                  setForm({
                                    ...form,
                                    windows: form.windows.map((row, rowIndex) =>
                                      rowIndex === index
                                        ? {
                                            ...row,
                                            days: active
                                              ? row.days.filter((day) => day !== chip.day)
                                              : [...row.days, chip.day].sort((a, b) => a - b),
                                          }
                                        : row,
                                    ),
                                  })
                                }
                                className={`h-7 rounded-full px-2.5 text-[10px] font-bold ${
                                  active
                                    ? "bg-[#315e40] text-white"
                                    : "border border-[#e0e6de] bg-white text-[#8b988c] hover:border-[#315e40] hover:text-[#315e40]"
                                }`}
                              >
                                {chip.label}
                              </button>
                            );
                          })}
                        </div>
                        <div className="mt-2.5 flex items-center gap-2">
                          <input
                            type="time"
                            required
                            aria-label="Início da janela"
                            value={w.from}
                            onChange={(event) =>
                              setForm({
                                ...form,
                                windows: form.windows.map((row, rowIndex) =>
                                  rowIndex === index ? { ...row, from: event.target.value } : row,
                                ),
                              })
                            }
                            className="input-field h-8 w-[112px] px-2 text-[11px]"
                          />
                          <span className="text-[11px] text-[#9aa59a]">até</span>
                          <input
                            type="time"
                            required
                            aria-label="Fim da janela"
                            value={w.to}
                            onChange={(event) =>
                              setForm({
                                ...form,
                                windows: form.windows.map((row, rowIndex) =>
                                  rowIndex === index ? { ...row, to: event.target.value } : row,
                                ),
                              })
                            }
                            className="input-field h-8 w-[112px] px-2 text-[11px]"
                          />
                          <button
                            type="button"
                            aria-label={`Remover janela ${index + 1}`}
                            title="Remover janela"
                            onClick={() =>
                              setForm({
                                ...form,
                                windows: form.windows.filter((_, rowIndex) => rowIndex !== index),
                              })
                            }
                            className="ml-auto rounded-lg p-1.5 text-[#b1bcb0] hover:bg-[#fdf0ed] hover:text-[#c56b59]"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setForm({
                          ...form,
                          windows: [
                            ...form.windows,
                            { days: [1, 2, 3, 4, 5], from: "18:00", to: "21:00" },
                          ],
                        })
                      }
                      className="flex items-center gap-1.5 rounded-lg border border-dashed border-[#cdd7cb] px-3 py-2 text-[11px] font-semibold text-[#527457] hover:bg-[#f4f8f1]"
                    >
                      <Plus size={13} /> Adicionar janela
                    </button>
                    <p className="text-[11px] font-semibold leading-4 text-[#5f7163]">
                      {form.windows.map(windowLabel).filter(Boolean).join("   ·   ")}
                    </p>
                  </div>
                )}
              </div>
              <div className="rounded-xl border border-[#edf0ea] bg-[#fafbf8] p-4">
                <p className="text-[12px] font-semibold text-[#304135]">Sugestões</p>
                <p className="mt-1 text-[11px] leading-4 text-[#9aa59a]">
                  Aparece como pop-up discreto quando o cliente adiciona este item
                </p>
                <div className="relative mt-3">
                  <Search
                    size={15}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9da79e]"
                  />
                  <input
                    value={suggestionSearch}
                    onChange={(event) => setSuggestionSearch(event.target.value)}
                    placeholder="Buscar produto..."
                    aria-label="Buscar produto para sugerir"
                    className="input-field h-10 pl-9 text-[12px]"
                  />
                </div>
                {suggestionGroups.length === 0 ? (
                  <p className="mt-3 text-[11px] leading-4 text-[#a0aaa0]">
                    {products.filter((product) => product.id !== editingId).length === 0
                      ? "Cadastre um segundo produto para sugerir acompanhamentos."
                      : "Nenhum produto encontrado."}
                  </p>
                ) : (
                  <div className="mt-3 max-h-[260px] space-y-3 overflow-y-auto pr-1">
                    {suggestionGroups.map((group) => (
                      <div key={group.name}>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#a3ada4]">
                          {group.name}
                        </p>
                        <div className="mt-1.5 space-y-1.5">
                          {group.items.map((product) => {
                            const checked = suggestedIds.includes(product.id);
                            return (
                              <label
                                key={product.id}
                                className="flex cursor-pointer items-center gap-3 rounded-lg border border-[#e8ece5] bg-white p-2.5"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setSuggestedIds(
                                      checked
                                        ? suggestedIds.filter((id) => id !== product.id)
                                        : [...suggestedIds, product.id],
                                    )
                                  }
                                  className="h-4 w-4 accent-[#315e40]"
                                />
                                <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-[#304135]">
                                  {product.name}
                                </span>
                                <span className="whitespace-nowrap text-[11px] font-semibold text-[#7f8d81]">
                                  {money(product.price)}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {suggestedIds.length > 0 && (
                  <p className="mt-2.5 text-[11px] font-semibold leading-4 text-[#5f7163]">
                    {suggestedIds.length} marcado(s) · o pop-up mostra até 3
                  </p>
                )}
              </div>
            </div>
            <button
              type="submit"
              disabled={planBlocked}
              className="btn-primary mt-6 w-full justify-center disabled:cursor-not-allowed disabled:opacity-60"
            >
              Salvar produto <Check size={16} />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

const avatarPalette = [
  "bg-[#e3eedb] text-[#4b7a4b]",
  "bg-[#fbe7d9] text-[#b5734d]",
  "bg-[#e7eaf5] text-[#777eaf]",
  "bg-[#f3e9e2] text-[#9b7d69]",
  "bg-[#f8e8e8] text-[#bc7070]",
];
const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

function PlatformAdmins() {
  const [admins, setAdmins] = useState<PlatformAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [version, setVersion] = useState(0);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [alert, setAlert] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void listPlatformAdmins().then(({ admins: rows, error }) => {
      if (cancelled) return;
      setAdmins(rows);
      setLoadError(error ?? "");
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [version]);

  const run = async (kind: "invite" | "promote") => {
    const value = email.trim();
    if (!value) {
      setAlert("Informe um e-mail.");
      return;
    }
    setNotice("");
    setAlert("");
    setBusy(kind);
    try {
      const error =
        kind === "invite" ? await invitePlatformAdmin(value) : await promotePlatformAdmin(value);
      if (error) {
        setAlert(error);
        return;
      }
      setNotice(
        kind === "invite"
          ? `Convite enviado para ${value}. A conta será administradora ao aceitar.`
          : `${value} agora é administrador da plataforma.`,
      );
      setEmail("");
      setVersion((value2) => value2 + 1);
    } finally {
      setBusy("");
    }
  };

  const remove = async (admin: PlatformAdmin) => {
    if (!window.confirm(`Remover ${admin.email} como administrador da plataforma?`)) return;
    setNotice("");
    setAlert("");
    const error = await demotePlatformAdmin(admin.id);
    if (error) {
      setAlert(error);
      return;
    }
    setNotice(`${admin.email} deixou de ser administrador.`);
    setVersion((value) => value + 1);
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-[#e8ece5] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-4 p-6">
        <div>
          <h2 className="section-title">Administradores da plataforma</h2>
          <p className="mt-1 text-[12px] text-[#a0aaa0]">
            Contas que acessam este painel. Somente administradores podem alterar esta lista.
          </p>
        </div>
      </div>

      <div className="border-t border-[#edf0ea] p-6">
        <label className="text-[12px] font-bold text-[#354e3b]" htmlFor="platform-admin-email">
          E-mail da conta
        </label>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <input
            id="platform-admin-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="colega@empresa.com"
            className="input-field h-11 w-full max-w-[340px] flex-1"
          />
          <button
            onClick={() => void run("promote")}
            disabled={!!busy || !email.trim()}
            className="btn-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy === "promote" ? "Promovendo..." : "Promover conta existente"}
          </button>
          <button
            onClick={() => void run("invite")}
            disabled={!!busy || !email.trim()}
            className="btn-secondary disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy === "invite" ? "Enviando..." : "Convidar por e-mail"}
          </button>
        </div>
        <p className="mt-2 text-[11px] text-[#a0aaa0]">
          "Promover" vale para quem já tem conta. "Convidar" envia um e-mail de acesso para quem
          ainda não tem.
        </p>

        {alert && (
          <p className="mt-4 rounded-lg bg-[#fff1ed] px-3 py-2 text-[12px] text-[#ba604d]">
            {alert}
          </p>
        )}
        {notice && (
          <p
            role="status"
            className="mt-4 flex items-start gap-2 rounded-lg bg-[#edf7e9] px-3 py-2 text-[12px] text-[#3e774a]"
          >
            <Check size={15} className="mt-px shrink-0" />
            <span>{notice}</span>
          </p>
        )}
      </div>

      {loading ? (
        <div className="empty-state">Carregando administradores...</div>
      ) : loadError ? (
        <div className="empty-state">
          <p>{loadError}</p>
          <p className="mt-2 text-[11px] text-[#97a398]">
            Se esta função nunca foi implantada, publique supabase/functions/admin-users.
          </p>
          <button onClick={() => setVersion((value) => value + 1)} className="btn-secondary mt-4">
            Tentar novamente
          </button>
        </div>
      ) : admins.length === 0 ? (
        <div className="empty-state">Nenhum administrador listado.</div>
      ) : (
        <ul className="border-t border-[#edf0ea]">
          {admins.map((admin, index) => (
            <li
              key={admin.id}
              className="flex flex-wrap items-center gap-3 border-b border-[#f0f2ed] px-6 py-4 last:border-0"
            >
              <span
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[11px] font-extrabold ${avatarPalette[index % avatarPalette.length]}`}
              >
                {initialsOf(admin.name)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12px] font-bold text-[#354e3b]">{admin.email}</p>
                <p className="mt-0.5 truncate text-[10px] text-[#a0aaa0]">{admin.name}</p>
              </div>
              <button
                onClick={() => void remove(admin)}
                className="flex shrink-0 items-center gap-1.5 rounded-lg border border-[#f0dcd6] px-3 py-1.5 text-[11px] font-semibold text-[#ba604d] transition-colors hover:bg-[#fff5f2]"
              >
                <Trash2 size={13} />
                Remover
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Badge do SuperAdmin: rótulo e cor derivam do predicado único (spec S1).
function subscriptionBadge(restaurant: AdminRestaurant): { label: string; className: string } {
  const state = subscriptionState({
    status: restaurant.status,
    trial_ends_at: restaurant.trialEndsAt,
  });
  switch (state) {
    case "trial":
      return {
        label: `Teste · ${Math.max(0, trialDaysLeft(restaurant.trialEndsAt) ?? 0)}d`,
        className: "bg-[#e9f1fb] text-[#6585b0]",
      };
    case "desconhecido":
      // É um teste, só não se sabe quando vence (banco sem a migração 04).
      return { label: "Teste", className: "bg-[#e9f1fb] text-[#6585b0]" };
    case "vencido":
      return { label: "Vencido", className: "bg-[#fff0e8] text-[#d07c57]" };
    case "suspenso":
      return { label: "Inadimplente", className: "bg-[#fff0e8] text-[#d07c57]" };
    default:
      return { label: "Ativo", className: "bg-[#e7f5e8] text-[#4c8a55]" };
  }
}

// O filtro casa pelo `state` derivado, não pelo rótulo cru — `desconhecido`
// entra em "Teste" junto com `trial`.
function subscriptionFilterMatches(restaurant: AdminRestaurant, filter: string): boolean {
  if (filter === "Todos") return true;
  const state = subscriptionState({
    status: restaurant.status,
    trial_ends_at: restaurant.trialEndsAt,
  });
  if (filter === "Ativo") return state === "ativo";
  if (filter === "Teste") return state === "trial" || state === "desconhecido";
  if (filter === "Vencido") return state === "vencido";
  if (filter === "Inadimplente") return state === "suspenso";
  return true;
}

export function SuperAdmin() {
  const [restaurants, setRestaurants] = useState<AdminRestaurant[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [version, setVersion] = useState(0);
  const [filter, setFilter] = useState("Todos");
  const [search, setSearch] = useState("");
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void fetchAdminRestaurants().then((rows) => {
      if (cancelled) return;
      if (rows === null) {
        setLoadError("Não foi possível carregar os dados. Tente novamente em instantes.");
        setRestaurants([]);
      } else {
        setLoadError("");
        setRestaurants(rows);
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [version]);
  // Contagens e badges falam pelo predicado único do front (spec S1) — nada de
  // comparar `status`/`trial_ends_at` na mão aqui.
  const stateOf = (restaurant: AdminRestaurant) =>
    subscriptionState({ status: restaurant.status, trial_ends_at: restaurant.trialEndsAt });
  const active = restaurants.filter((restaurant) => stateOf(restaurant) === "ativo");
  const testing = restaurants.filter((restaurant) => stateOf(restaurant) === "trial").length;
  const expiring = restaurants
    .map((restaurant) => ({ restaurant, days: trialDaysLeft(restaurant.trialEndsAt) }))
    .filter(
      (item) =>
        stateOf(item.restaurant) === "trial" &&
        item.days !== null &&
        item.days >= 0 &&
        item.days <= 7,
    )
    .sort((a, b) => (a.days ?? 0) - (b.days ?? 0));
  const professional = restaurants.filter(
    (restaurant) => restaurant.plan === "Profissional",
  ).length;
  const proPct = restaurants.length ? Math.round((professional / restaurants.length) * 100) : 0;
  const basicPct = restaurants.length ? 100 - proPct : 0;
  return (
    <div>
      <Heading
        eyebrow="VISÃO EXECUTIVA"
        title="Visão geral do negócio"
        description="Os números que importam, sempre à vista."
        action={
          <span className="flex items-center gap-2 rounded-full border border-[#e3eadf] bg-white px-4 py-2 text-[11px] font-semibold text-[#66806b]">
            <span className="h-2 w-2 rounded-full bg-[#72bb74]" /> Dados reais da plataforma
          </span>
        }
      />
      <div className="mb-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Receita recorrente (MRR)"
          value={money(active.reduce((sum, restaurant) => sum + restaurant.revenue, 0))}
          detail="Assinaturas ativas na plataforma"
          icon={Wallet}
        />
        <Stat
          label="Churn rate"
          value="—"
          detail="Sem histórico suficiente de cancelamentos"
          icon={ArrowDownRight}
          tone="orange"
        />
        <Stat
          label="Restaurantes ativos"
          value={String(active.length).padStart(2, "0")}
          detail="Estabelecimentos pagantes"
          icon={UtensilsCrossed}
          tone="blue"
        />
        <Stat
          label="Em período de teste"
          value={String(testing).padStart(2, "0")}
          detail="Aguardando conversão"
          icon={ArrowUpRight}
        />
      </div>
      {expiring.length > 0 && (
        <div className="mb-7 rounded-2xl border border-[#e8ece5] bg-white p-6">
          <h2 className="section-title">Trials vencendo em até 7 dias</h2>
          <p className="mt-1 text-[12px] text-[#a0aaa0]">
            {expiring.length === 1
              ? "1 teste a conversão iminente."
              : `${expiring.length} testes com conversão iminente.`}
          </p>
          <ul className="mt-4 space-y-3">
            {expiring.map(({ restaurant, days }) => (
              <li
                key={restaurant.uid}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0f2ed] pb-3 last:border-0 last:pb-0"
              >
                <div>
                  <p className="text-[12px] font-bold">{restaurant.name}</p>
                  <p className="mt-0.5 text-[10px] text-[#a0aaa0]">
                    {days === 0 ? "vence hoje" : `falta ${days} ${days === 1 ? "dia" : "dias"}`}
                  </p>
                </div>
                <span className="rounded-full bg-[#e9f1fb] px-2.5 py-1 text-[10px] font-semibold text-[#6585b0]">
                  {restaurant.plan}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mb-7 grid gap-5 lg:grid-cols-[1.6fr_1fr]">
        <div className="relative flex min-h-[240px] flex-col justify-between overflow-hidden rounded-2xl bg-[#1e4433] p-7 text-white">
          <div className="relative z-10">
            <p className="text-[11px] font-bold uppercase tracking-[0.17em] text-[#c8f179]">
              CRESCIMENTO SUSTENTÁVEL
            </p>
            <h2 className="mt-3 max-w-[420px] text-[27px] font-bold leading-tight tracking-[-0.04em]">
              Tecnologia que faz bons negócios acontecerem.
            </h2>
            <p className="mt-3 max-w-[370px] text-[12px] leading-6 text-white/60">
              Acompanhe sua operação de ponta a ponta e tome decisões com mais clareza.
            </p>
          </div>
          <div className="relative z-10 mt-5 flex items-center gap-2 text-[11px] font-semibold text-[#c8f179]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#c8f179]" /> Plataforma em operação
          </div>
          <div className="absolute -bottom-36 -right-20 h-[360px] w-[360px] rounded-full border-[65px] border-white/5" />
        </div>
        <div className="rounded-2xl border border-[#e8ece5] bg-white p-6">
          <div className="flex items-center justify-between">
            <h3 className="text-[15px] font-bold">Distribuição de planos</h3>
            <MoreHorizontal size={19} className="text-[#a6b0a6]" />
          </div>
          <p className="mt-1 text-[11px] text-[#a2aca2]">Estabelecimentos na plataforma</p>
          <div className="mt-9 flex h-3 overflow-hidden rounded-full bg-[#edf1e9]">
            <div className="bg-[#285a40]" style={{ width: `${proPct}%` }} />
            <div className="bg-[#c8f179]" style={{ width: `${basicPct}%` }} />
          </div>
          <div className="mt-6 flex flex-wrap justify-between gap-3 text-[11px]">
            <div>
              <p className="flex items-center gap-2 text-[#8e9b8d]">
                <i className="h-2 w-2 rounded-full bg-[#285a40]" /> Profissional
              </p>
              <p className="mt-1 pl-4 text-[19px] font-bold">{proPct}%</p>
            </div>
            <div>
              <p className="flex items-center gap-2 text-[#8e9b8d]">
                <i className="h-2 w-2 rounded-full bg-[#c8f179]" /> Básico
              </p>
              <p className="mt-1 pl-4 text-[19px] font-bold">{basicPct}%</p>
            </div>
          </div>
        </div>
      </div>
      <div className="overflow-hidden rounded-2xl border border-[#e8ece5] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 p-6">
          <div>
            <h2 className="section-title">Estabelecimentos</h2>
            <p className="mt-1 text-[12px] text-[#a0aaa0]">
              Gerencie as assinaturas da plataforma.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9da79e]"
              />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar restaurante"
                className="input-field h-10 w-[175px] pl-9 text-[12px]"
              />
            </div>
            <div className="relative">
              <Filter
                size={14}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9da79e]"
              />
              <select
                aria-label="Filtrar por status"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                className="input-field h-10 appearance-none pl-8 pr-8 text-[11px]"
              >
                <option>Todos</option>
                <option>Ativo</option>
                <option>Teste</option>
                <option>Vencido</option>
                <option>Inadimplente</option>
              </select>
              <ChevronDown
                size={13}
                className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9da79e]"
              />
            </div>
          </div>
        </div>
        {loading ? (
          <div className="empty-state">Carregando estabelecimentos...</div>
        ) : loadError ? (
          <div className="empty-state">
            <p>{loadError}</p>
            <button onClick={() => setVersion((value) => value + 1)} className="btn-secondary mt-4">
              Tentar novamente
            </button>
          </div>
        ) : restaurants.length === 0 ? (
          <div className="empty-state">
            Nenhum estabelecimento cadastrado ainda. Crie contas em /cadastro para vê-las aqui.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left">
              <thead>
                <tr className="border-y border-[#edf0ea] bg-[#fafbf8] text-[10px] font-bold uppercase tracking-wider text-[#a3ada4]">
                  <th className="py-3 pl-6">Restaurante</th>
                  <th>Plano</th>
                  <th>Mensalidade</th>
                  <th>Status</th>
                  <th className="pr-6 text-right">Gerenciar</th>
                </tr>
              </thead>
              <tbody>
                {restaurants
                  .filter(
                    (restaurant) =>
                      subscriptionFilterMatches(restaurant, filter) &&
                      restaurant.name.toLowerCase().includes(search.toLowerCase()),
                  )
                  .map((restaurant, index) => {
                    const badge = subscriptionBadge(restaurant);
                    return (
                      <tr key={restaurant.uid} className="border-b border-[#f0f2ed] last:border-0">
                        <td className="py-4 pl-6">
                          <div className="flex items-center gap-3">
                            <span
                              className={`flex h-10 w-10 items-center justify-center rounded-xl text-[11px] font-extrabold ${
                                avatarPalette[index % avatarPalette.length]
                              }`}
                            >
                              {initialsOf(restaurant.name)}
                            </span>
                            <div>
                              <p className="text-[12px] font-bold">{restaurant.name}</p>
                              <p className="mt-0.5 text-[10px] text-[#a0aaa0]">{restaurant.city}</p>
                            </div>
                          </div>
                        </td>
                        <td className="text-[11px] text-[#7f8d81]">{restaurant.plan}</td>
                        <td className="text-[12px] font-bold">{money(restaurant.revenue)}</td>
                        <td>
                          <span
                            className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                        </td>
                        <td className="pr-6 text-right">
                          <select
                            aria-label={`Status de ${restaurant.name}`}
                            value={restaurant.status}
                            onChange={async (event) => {
                              const value = event.target.value as AdminRestaurant["status"];
                              setRestaurants((current) =>
                                current.map((item) =>
                                  item.uid === restaurant.uid
                                    ? {
                                        ...item,
                                        status: value,
                                        // D13: voltar para "Teste" reescreve a
                                        // data — espelha o que o update grava.
                                        trialEndsAt:
                                          value === "Teste" ? trialEndsIn() : item.trialEndsAt,
                                      }
                                    : item,
                                ),
                              );
                              const error = await updateAdminRestaurantStatus(
                                restaurant.uid,
                                value,
                              );
                              if (error) {
                                window.alert(`Não foi possível atualizar: ${error}`);
                                setVersion((current) => current + 1);
                              }
                            }}
                            className="rounded-lg border border-[#e8ece5] bg-white px-2 py-1.5 text-[11px] text-[#708072]"
                          >
                            <option>Ativo</option>
                            <option>Inadimplente</option>
                            <option>Teste</option>
                          </select>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="mt-5">
        <PlatformAdmins />
      </div>
    </div>
  );
}
