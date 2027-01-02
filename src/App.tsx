import {
  BarChart3,
  Bell,
  BookOpen,
  ChefHat,
  ChevronDown,
  CreditCard,
  LogOut,
  Menu,
  Palette,
  Receipt,
  Settings,
  Settings2,
  Store,
  Truck,
  Utensils,
  X,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import Customer from "./Customer";
import WaiterCallBanner from "./WaiterCallBanner";
import MfaGate from "./MfaGate";
import { NotificationsModal, NotificationsPage, unreadCount } from "./Notifications";
import PlanBlockedBanner from "./PlanBlockedBanner";
import PlanCheckoutModal from "./PlanCheckoutModal";
import PlanLimitModal from "./PlanLimitModal";
import PublicSite, {
  RestaurantHeader,
  UnderConstruction,
  type LandingPurchase,
} from "./PublicSite";
import TablePicker from "./TablePicker";
import {
  DEFAULT_DEMO_SECURITY,
  DEFAULT_PAYMENT_CONFIG,
  DEFAULT_SECURITY_SETTINGS,
  DEMO_VENUE,
  groupSuggestions,
  initialOrders,
  initialProducts,
  initialSuggestions,
  initialTables,
  normalizeSecuritySettings,
  orderTotal,
  SECTION_IDS,
  type CatalogExtra,
  type DemoSecurity,
  type GpsSimulation,
  type GpsState,
  type Order,
  type PaymentConfig,
  type PrintSettings,
  type Product,
  type Role,
  type Section,
  type SecuritySettings,
  type Status,
  type Table,
  type TableSession,
  type TableSessionCloseReason,
} from "./data";
import {
  activeMfaFactor,
  authApi,
  fetchAllMemberships,
  fetchMembership,
  fetchRestaurantAsAdmin,
  getPendingMfa,
  getSupportRestaurantId,
  isSuperAdmin,
  logAdminSupportAccess,
  setPreferredRestaurantId,
  setSupportRestaurantId,
  signOut,
  type Membership,
} from "./lib/auth";
import { supabase } from "./lib/backend";
import { friendlyError, toast } from "./lib/toast";
import { usePanelData, usePublicMenu, useSession, useTableOrders } from "./lib/hooks";
import {
  attendWaiterCall,
  cancelOpenBill,
  cancelTable,
  cancelTableOrder,
  closeBill,
  confirmOrder,
  counterSale,
  createOrder,
  createWaiterCall,
  endTableSession,
  fetchPaymentConfig,
  fetchTablePins,
  keepTableSession,
  openTableSession,
  regenerateTablePin,
  registerPayment,
  releaseTableSession,
  savePaymentConfig,
  saveProductExtras,
  saveProductSuggestions,
  sessionErrorMessage,
  startPlanCheckout,
  submitNpsRating,
  syncCategories,
  syncProducts,
  syncTables,
  updateIssuer,
  updateOrderStatus,
  updatePrintSettings,
  updateRestaurantBrand,
  updateSecuritySettings,
  validateTableQr,
  verifySubscription,
  verifyTablePin,
  type CounterSaleRequest,
  type PaymentInput,
  type PaymentResult,
  type WaiterCallCreateResult,
  type WaiterCallType,
  updateDeliveryOrderStatus,
  fetchPrintSettings,
} from "./lib/realdata";
import {
  fetchMachineConfig,
  machineIsReady,
  type CardMachineConfigStatus,
} from "./lib/cardMachine";
import type { Issuer } from "./lib/issuer";
import {
  canonicalPath,
  DEMO_SLUG,
  menuUrl,
  parsePublicRoute,
  tableQrPath,
  tableQrPrefix,
} from "./lib/routes";
import { assessOrderRisk, checkGps, generatePin } from "./lib/security";
import { planStatusLabel, subscriptionState, trialDaysLeft } from "./lib/subscription";
import { DEFAULT_THEME, themeVars, type ThemeSettings } from "./lib/theme";
// Fase 1 (item 2): rota pública da TV - import direto (fora do Suspense do
// painel; o componente é pequeno e não tem estado compartilhado).
import TvOrders from "./TvOrders";
import {
  isPlatformHost,
  parseCustomDomainRoute,
  resolveRestaurantByDomain,
} from "./lib/customDomain";

const Kitchen = lazy(() => import("./Operations").then((module) => ({ default: module.Kitchen })));
const Cashier = lazy(() => import("./Cashier"));
const Closing = lazy(() => import("./Closing"));
const Finance = lazy(() => import("./Finance"));
const Manager = lazy(() => import("./Operations").then((module) => ({ default: module.Manager })));
const SuperAdmin = lazy(() =>
  import("./Operations").then((module) => ({ default: module.SuperAdmin })),
);
const AccountSettings = lazy(() => import("./Settings"));
const MenuStudio = lazy(() => import("./MenuStudio"));
const Garcom = lazy(() => import("./Garcom"));
// P3: gestão de delivery/retirada saiu do Caixa e virou seção própria.
const DeliveryOrders = lazy(() => import("./DeliveryOrders"));

const navigation: {
  id: Section;
  label: string;
  icon: typeof BookOpen;
  group: string;
}[] = [
  {
    id: "cardapio",
    label: "Meu cardápio",
    icon: Palette,
    group: "EXPERIÊNCIA",
  },
  {
    id: "customer",
    label: "Cardápio do cliente",
    icon: BookOpen,
    group: "EXPERIÊNCIA",
  },
  { id: "kitchen", label: "Cozinha & bar", icon: ChefHat, group: "OPERAÇÃO" },
  {
    id: "cashier",
    label: "Caixa & mesas",
    icon: CreditCard,
    group: "OPERAÇÃO",
  },
  {
    id: "delivery",
    label: "Delivery",
    icon: Truck,
    group: "OPERAÇÃO",
  },
  {
    id: "garcom",
    label: "Pedidos do garçom",
    icon: Utensils,
    group: "OPERAÇÃO",
  },
  {
    id: "fechamento",
    label: "Fechamento & pagamentos",
    icon: Receipt,
    group: "OPERAÇÃO",
  },
  {
    id: "notificacoes",
    label: "Notificações",
    icon: Bell,
    group: "OPERAÇÃO",
  },
  {
    id: "financeiro",
    label: "Financeiro & análise",
    icon: BarChart3,
    group: "GESTÃO",
  },
  {
    id: "manager",
    label: "Gestão do restaurante",
    icon: Settings2,
    group: "GESTÃO",
  },
];

const groups = ["EXPERIÊNCIA", "OPERAÇÃO", "GESTÃO"];

// "/app/config/" must resolve to the same guard as "/app/config", otherwise the
// trailing slash falls through to the public site.
const normalizePath = (value: string) => (value.length > 1 ? value.replace(/\/+$/, "") : value);

const allowedByRole = (role: Role): Section[] =>
  role === "cozinha"
    ? ["kitchen", "notificacoes"]
    : role === "caixa"
      ? ["cashier", "delivery", "fechamento", "notificacoes"]
      : role === "garcom"
        ? ["garcom", "notificacoes"]
        : [
            "cardapio",
            "customer",
            "kitchen",
            "cashier",
            "delivery",
            "fechamento",
            "financeiro",
            "notificacoes",
            "manager",
          ];

const roleLabel = (role: Role) =>
  ({
    dono: "Dono",
    gerente: "Gerente",
    cozinha: "Cozinha",
    caixa: "Caixa",
    garcom: "Garçom",
  })[role];

function BootScreen({ text }: { text: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f8f8f5] text-[13px] text-[#7f8f82]">
      {text}
    </div>
  );
}

function NoRestaurant({ onLogout }: { onLogout: () => void }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#f8f8f5] px-5 text-center">
      <span className="text-[13px] font-extrabold tracking-[-0.04em] text-[#204a34]">
        QR Mesa <span className="text-[#8dbf4c]">Cardápio</span>
      </span>
      <h1 className="text-[22px] font-extrabold text-[#1e3d2c]">Nenhum restaurante vinculado</h1>
      <p className="max-w-[430px] text-[13px] leading-6 text-[#7f8f82]">
        Esta conta ainda não faz parte de um restaurante. Crie sua conta em /cadastro para começar
        um teste, ou peça ao dono para adicionar seu e-mail à equipe.
      </p>
      <button onClick={onLogout} className="btn-primary">
        <LogOut size={16} /> Sair
      </button>
    </div>
  );
}

function useStoredState<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const stored = localStorage.getItem(key);
      return stored ? (JSON.parse(stored) as T) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(value));
  }, [key, value]);
  return [value, setValue] as const;
}

// Identificação do cliente: o nome fica salvo por mesa (localStorage) só
// enquanto a comanda está aberta - fechou a conta, apaga e o próximo
// cliente se identifica de novo. O TTL de 4h existe porque nada limpa o
// armazenamento se a pessoa não voltar a abrir o site: sem ele o nome de
// quem passou pela mesa ficaria gravado no celular para sempre.
const GUEST_TTL_MS = 4 * 60 * 60 * 1000;

// S6: `billClosed` guarda o fecho da comanda - em vez de limpar o convidado
// "sem aviso" (D5), mantém nome e sessão para mostrar a tela de obrigado + NPS.
type Guest = { name: string; ordered: boolean; savedAt: number; billClosed?: boolean };

// ------------------------------------------------------------------ S8 gate

type OrderContext = { pin?: string; gpsUnverified?: boolean };

// Resultado das 3 RPCs de sessão + as 2 do relógio (S9). `unavailable` =
// banco sem a migração 11/12 ou schema `private` fora do expose → o gate
// desliga e o QR segue o caminho de sempre (fail-open, mesmo critério das
// cadeias de select do repo).
type GateResult = {
  ok: boolean;
  error?: string;
  unavailable?: boolean;
  pin?: string;
  // S9: código cru da recusa (`expired`, `no_session`, ...) para o chamador
  // distinguir "mostrar a mensagem" de "tratar como sessão encerrada e
  // expulsar" - `error` já vem traduzido.
  code?: string;
  // S9: relógio novo devolvido pelo `keep` (D26).
  expiresAt?: string | null;
};

type GateDriver = {
  // `null` = não dá para saber se a comanda está aberta (banco antigo) → sem
  // gate. O demo nunca manda null: ele sintetiza uma comanda fechada.
  session: TableSession | null;
  open: () => Promise<GateResult>;
  verify: (pin: string) => Promise<GateResult>;
  // S9: relógio de ociosidade (D26/D28). O PIN vem do aparelho (dono do
  // `mesa-pin-*`), não do driver - por isso é parâmetro.
  keep?: (pin: string) => Promise<GateResult>;
  end?: (pin: string, beforeExpiry: boolean) => Promise<GateResult>;
};

// S9 (D25): o relógio abre com 15 min no banco e o front avisa nos últimos 5
// (IDLE_WARNING_MS em src/Customer.tsx) - as duas constantes andam juntas.
const IDLE_WINDOW_MS = 15 * 60 * 1000;
// S9 (módulo A): grace pós-`open`. O render logo após abrir ainda enxerga a
// mesa como inativa (`reload`/realtime são assíncronos) e não pode apagar o
// PIN recém-gerado - é o que o kick antigo tentava evitar ao virar edge.
const OPEN_GRACE_MS = 5000;
// Mesma janela dos 6 s que o Customer mostra a faixa de aviso: evita que a
// confirmação do mesmo fecho pelo canal reabra o aviso logo depois.
const NOTICE_DEDUP_MS = 6000;

// Texto da faixa de aviso do kick (spec S9, módulo A).
const kickNoticeText = (closeReason: string | null): string =>
  closeReason === "idle"
    ? "A mesa foi encerrada por inatividade: 15 minutos sem pedido."
    : closeReason === "self"
      ? "A comanda foi encerrada."
      : "A mesa foi liberada pelo caixa.";

// D20: o PIN do aparelho vai para `sessionStorage`, não `localStorage` - a
// chave vive por aba, então a aba anônima do teste cai no PIN como um celular
// novo cairia, e fechar o navegador limpa o código.
const devicePinKey = (restaurantKey: string, table: number) => `mesa-pin-${restaurantKey}-${table}`;

// S9: a chave virou JSON `{pin, openedAt}`. `openedAt` é o que distingue
// "este código é da sessão atual" de "código de uma sessão que já foi
// liberada" (spec S9, módulo A). Valor puro gravado pelo S8 é aceito como
// `{pin, openedAt: null}` - sem comparação de sessão para ele.
type DevicePinEntry = { pin: string; openedAt: string | null };

function readDevicePin(key: string): DevicePinEntry | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    try {
      const value = JSON.parse(raw) as DevicePinEntry;
      if (value && typeof value === "object" && typeof value.pin === "string") {
        return {
          pin: value.pin,
          openedAt: typeof value.openedAt === "string" ? value.openedAt : null,
        };
      }
    } catch {
      // Não é JSON: é o valor puro do S8 (4 dígitos).
    }
    return { pin: raw, openedAt: null };
  } catch {
    return null;
  }
}

function writeDevicePin(key: string, entry: DevicePinEntry | null) {
  try {
    if (entry) sessionStorage.setItem(key, JSON.stringify(entry));
    else sessionStorage.removeItem(key);
  } catch {
    // Sem sessionStorage o gate simplesmente reaparece - sem erro na tela.
  }
}

// Sessão da comanda no demo: um registro no localStorage que faz as vezes de
// `restaurant_tables.session_*` + `table_pins`, sincronizado entre as abas
// pelo mesmo BroadcastChannel dos pedidos. É o "banco" do sandbox.
// S9 (D33): `expiresAt`/`closeReason` espelham as colunas da migração 12 -
// relógio de ociosidade e motivo do fecho, sem Supabase nenhum.
type DemoSession = {
  active: boolean;
  openedBy: string;
  openedAt: string | null;
  pin: string | null;
  expiresAt: string | null;
  closeReason: TableSessionCloseReason | null;
};

const demoSessionKey = (table: number) => `mesa-demo-session-${table}`;

function readDemoSession(table: number): DemoSession | null {
  try {
    const raw = localStorage.getItem(demoSessionKey(table));
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<DemoSession>;
    if (!value || typeof value !== "object" || typeof value.active !== "boolean") return null;
    const reason = value.closeReason;
    return {
      active: value.active,
      openedBy: value.openedBy ?? "",
      openedAt: value.openedAt ?? null,
      pin: typeof value.pin === "string" ? value.pin : null,
      expiresAt: typeof value.expiresAt === "string" ? value.expiresAt : null,
      closeReason: reason === "idle" || reason === "self" || reason === "manual" ? reason : null,
    };
  } catch {
    return null;
  }
}

function writeDemoSession(table: number, value: DemoSession | null) {
  try {
    if (value) localStorage.setItem(demoSessionKey(table), JSON.stringify(value));
    else localStorage.removeItem(demoSessionKey(table));
  } catch {
    return;
  }
  const channel = new BroadcastChannel("mesa-demo");
  channel.postMessage({ type: "session" });
  channel.close();
}

// Offset da simulação "fora do raio" do sandbox: ~1,1km do centro, bem além
// dos 100m do default (0,01° de latitude ≈ 1,11km).
const OUTSIDE_OFFSET = 0.01;

// Barra de sandbox S8 - só existe na rota QR do demo (D): liga o GPS
// obrigatório, escolhe a simulação e mexe no limiar de alto valor.
function DemoSandbox({
  value,
  onChange,
}: {
  value: DemoSecurity;
  onChange: (next: DemoSecurity) => void;
}) {
  const options: { id: GpsSimulation; label: string }[] = [
    { id: "inside", label: "Dentro do raio" },
    { id: "outside", label: "Fora do raio" },
    { id: "denied", label: "Sem permissão" },
  ];
  return (
    <section className="mb-5 rounded-2xl border border-dashed border-[#cdd8c9] bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#7f8f82]">
            Sandbox S8 · anti-fraude
          </p>
          <p className="mt-1 text-[12px] text-[#7f8f82]">
            Simulação para testar PIN, localização e alerta de alto valor.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={value.requireGps}
          onClick={() => onChange({ ...value, requireGps: !value.requireGps })}
          className={`flex items-center gap-2 rounded-full px-4 py-2 text-[12px] font-bold transition-colors ${
            value.requireGps
              ? "bg-[#204a34] text-white"
              : "border border-[#e3e6df] bg-[#f8f8f5] text-[#7f8f82]"
          }`}
        >
          Localização obrigatória: {value.requireGps ? "ligada" : "desligada"}
        </button>
      </div>
      {value.requireGps && (
        <div className="mt-4 flex flex-wrap gap-2">
          {options.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => onChange({ ...value, simulate: option.id })}
              className={`rounded-full px-4 py-2 text-[12px] font-bold transition-colors ${
                value.simulate === option.id
                  ? "bg-[#8dbf4c] text-[#203b29]"
                  : "border border-[#e3e6df] bg-white text-[#7f8f82] hover:border-[#8dbf4c]"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <label htmlFor="sandbox-threshold" className="text-[12px] font-semibold text-[#334b39]">
          Alerta de alto valor (R$)
        </label>
        <input
          id="sandbox-threshold"
          type="number"
          min={0}
          step={10}
          value={value.highValueThreshold}
          onChange={(event) =>
            onChange({
              ...value,
              highValueThreshold: Math.max(0, Number(event.target.value) || 0),
            })
          }
          className="input-field w-28"
        />
        <span className="text-[11px] text-[#7f8f82]">
          Pedidos acima disso pedem conferência na cozinha.
        </span>
      </div>
    </section>
  );
}

function QrCustomer({
  table,
  restaurantKey = "demo",
  products,
  orders,
  ordersReady = true,
  onOrder,
  extras,
  restaurantName,
  accent,
  style,
  suggestions,
  onRate,
  onCloseBill,
  gate,
  security = DEFAULT_SECURITY_SETTINGS,
  gpsOverride,
  bypassGate = false,
  tablePin = null,
  tableUid = null,
  restaurantId = null,
  qrKey = null,
  onCancelOrder,
}: {
  table: number;
  // Namespace da chave salva: demo e cada restaurante não compartilham nome.
  restaurantKey?: string;
  products: Product[];
  orders: Order[];
  // Evita apagar o nome enquanto os pedidos da mesa ainda estão carregando.
  ordersReady?: boolean;
  onOrder: (order: Order, context: OrderContext) => void;
  extras?: CatalogExtra[];
  restaurantName?: string;
  accent?: string;
  style?: ThemeSettings;
  // S5: pares de cross-sell - demo usa os de `data.ts`, QR real os do banco.
  suggestions?: Record<string, string[]>;
  // S6: nota 1-5 no fecho da comanda (fire-and-forget, D8). Só o QR real passa
  // (grava no banco); o demo fica como no-op.
  onRate?: (rating: { score: number; comment: string; guestName: string }) => void;
  // S6: botão "Fechar conta (demo)" na comanda - só passado no QR demo (D6),
  // porque o demo não tem caminho de pagamento.
  onCloseBill?: () => void;
  // S8: driver da sessão da mesa (banco no QR real, localStorage no demo).
  // Sem prop não existe gate - preview do painel e banco antigo seguem iguais.
  gate?: GateDriver;
  // S8: régua anti-fraude do restaurante (raio GPS + limiar de valor).
  security?: SecuritySettings;
  // S8: posição simulada do sandbox demo. `undefined` = usar geolocation real;
  // `null` = permissão negada.
  gpsOverride?: { latitude: number; longitude: number } | null;
  // S8 (D16): quem é equipe do restaurante não digita PIN do próprio QR.
  bypassGate?: boolean;
  // PIN atual da mesa lido no banco (só equipe tem permissão - RLS da 11).
  // É o que faz o QR mostrar "PIN para compartilhar" para quem está logado,
  // mesmo sem ter sido quem abriu a comanda neste aparelho.
  tablePin?: string | null;
  // Fase 4 (S10): uid da mesa + id do restaurante para o fluxo de pagamento
  // Pix do PWA (ler a bill aberta, invocar pix-charge, canal table-payments).
  // Demo não passa → o botão "Pagar com Pix" não aparece.
  tableUid?: string | null;
  restaurantId?: string | null;
  // D-6 (migração 20): segredo do QR da mesa - o PWA manda junto nas leituras
  // de pedidos/conta (RPC table_orders/table_bill). Demo não passa.
  qrKey?: string | null;
  // P1 (migração 39): o cliente cancela o próprio pedido na comanda (≤60s,
  // janela revalidada no servidor). Demo e preview não passam.
  onCancelOrder?: (orderId: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [stored, setGuest] = useStoredState<Guest | null>(
    `mesa-guest-${restaurantKey}-${table}`,
    null,
  );
  // Formato antigo não tinha savedAt: trata como vencido e manda identificar de novo.
  const expired = Boolean(
    stored && (!stored.savedAt || Date.now() - stored.savedAt > GUEST_TTL_MS),
  );
  const guest = expired ? null : stored;
  const openOrders = orders.filter((order) => order.table === table).length;

  useEffect(() => {
    if (expired) setGuest(null);
  }, [expired, setGuest]);

  // Versões antigas guardavam só o nome, sem ciclo de vida: descarta a chave.
  useEffect(() => {
    localStorage.removeItem(`mesa-customer-name-${table}`);
  }, [table]);

  useEffect(() => {
    if (!guest || !ordersReady) return;
    if (openOrders > 0) {
      if (!guest.ordered) setGuest({ ...guest, ordered: true });
      return;
    }
    // Conta fechada depois de a comanda ter sido usada na sessão: em vez de
    // apagar o convidado (o "sem aviso" de antes), marca o fecho (idempotente)
    // e a tela de obrigado + NPS cuida do resto (D5). Quem nunca pediu fica
    // fora porque `ordered` nunca virou true.
    if (guest.ordered && !guest.billClosed) setGuest({ ...guest, billClosed: true });
  }, [guest, openOrders, ordersReady, setGuest]);

  const name = guest?.name ?? "";
  const setName = (value: string) =>
    setGuest(
      value.trim()
        ? {
            name: value.trim(),
            ordered: guest?.ordered ?? false,
            savedAt: Date.now(),
            billClosed: guest?.billClosed,
          }
        : null,
    );

  // ---- S8: gate da comanda (D1–D4) ---------------------------------------

  const pinKey = devicePinKey(restaurantKey, table);
  // O PIN do aparelho é JSON `{pin, openedAt}` desde o S9 (ver
  // `readDevicePin`); `devicePin` continua sendo só o código para a UI.
  const [devicePinEntry, setDevicePinEntry] = useState<DevicePinEntry | null>(() =>
    readDevicePin(pinKey),
  );
  const devicePin = devicePinEntry?.pin ?? null;
  // PIN que esta visita pode exibir: o do aparelho (quem abriu/digitou o PIN)
  // ou o da mesa lido no banco pela equipe logada (`tablePin`).
  const sharePin = devicePin ?? tablePin ?? null;
  // RPC inacessível (banco antigo / schema fora do expose) → gate desligado.
  const [gateOff, setGateOff] = useState(false);
  const [gateBusy, setGateBusy] = useState(false);
  const [gateError, setGateError] = useState("");

  const session = gate?.session ?? null;
  const sessionActive = session?.active ?? false;
  const gateEnabled = Boolean(gate) && !gateOff && session !== null;
  // Quem já tem o PIN no aparelho não passa pelo gate de novo (spec S8:
  // `needsGate` = sessão ativa *sem* PIN no storage) - senão o abridor ficaria
  // preso na tela de PIN com o próprio código na mão.
  // Mesa livre (`view: "open"`) é etapa de TODO visitante, equipe incluída:
  // sem comanda aberta não existe pedido, e o D16 só dispensa o PIN. A equipe
  // com a comanda EM USO nem chega aqui (o App manda `gate = undefined` nesse
  // caso). Sem essa regra o QR da equipe caía na identificação de uma mesa
  // fechada e o kick apagava o nome digitado, em loop (aviso -> nome -> aviso).
  const gateUiEnabled = Boolean(gate) && !gateOff && session !== null && !devicePin;

  // ---- S9: expulsão (módulo A) + relógio de ociosidade (módulo B) --------

  // Faixa de aviso do kick ("A mesa foi liberada pelo caixa." e afins): o
  // Customer exibe por 6 s e some; aqui fica só o texto.
  const [sessionNotice, setSessionNotice] = useState("");
  // Gatilho do reagendamento depois do grace (o kick é level-based).
  const [kickTick, setKickTick] = useState(0);
  // Momento do último `open` bem-sucedido (grace de 5 s) e do último aviso
  // publicado (dedupe: a confirmação do mesmo fecho pelo canal não pode
  // reabrir a faixa logo depois).
  const lastOpenAt = useRef(0);
  const lastNoticeAt = useRef(0);
  // Início da janela em que a mesa está inativa (0 = está ativa). É a régua
  // do kick: só apaga um nome gravado ANTES disso - veio da comanda que fechou.
  // Um nome digitado DEPOIS é de quem está se identificando agora numa mesa
  // livre; apagar transformava a identificação em loop (aviso -> nome -> aviso),
  // que é o que acontecia quando a tela de nome aparecia com a mesa fechada.
  const inactiveSince = useRef(0);
  // Relógio local: o `keep` joga o valor novo aqui na hora; o efeito zera o
  // override quando o canal `menu-tables` entrega o valor real.
  const [expiresOverride, setExpiresOverride] = useState<string | null>(null);
  const sessionExpiresAt = sessionActive ? (session?.expiresAt ?? null) : null;
  useEffect(() => {
    setExpiresOverride(null);
  }, [sessionExpiresAt]);
  const expiresAt = expiresOverride ?? sessionExpiresAt;

  const clearDevicePin = () => {
    if (!devicePin) return false;
    writeDevicePin(pinKey, null);
    setDevicePinEntry(null);
    return true;
  };

  const announceKick = (closeReason: string | null) => {
    if (Date.now() - lastNoticeAt.current <= NOTICE_DEDUP_MS) return;
    lastNoticeAt.current = Date.now();
    setSessionNotice(kickNoticeText(closeReason));
  };

  // Kick idempotente (D31/D34): limpa PIN + nome, mantém carrinho e pedidos.
  // `guest.billClosed` segura o nome - a tela de obrigado + NPS do S6 é
  // renderizada a partir dele.
  const runKick = (closeReason: string | null) => {
    const hadPin = clearDevicePin();
    // Caminhos que encerram a comanda na hora ("Encerrar agora", 0:00) chegam
    // aqui antes do canal: marca o início da janela inativa para a régua do
    // nome valer também neles. Se o efeito de kick já marcou, não reescreve.
    if (!inactiveSince.current) inactiveSince.current = Date.now();
    const clearedName = Boolean(
      guest && !guest.billClosed && guest.savedAt <= inactiveSince.current,
    );
    if (clearedName) setGuest(null);
    setGateError("");
    setExpiresOverride(null);
    // Só avisa se algo foi limpo: quem abre a URL de uma mesa já livre pela
    // primeira vez não vê aviso de nada (spec S9, módulo A).
    if (hadPin || clearedName) announceKick(closeReason);
  };

  // Gatilho level-based (spec S9, módulo A): a sessão existe e está inativa.
  // Nada de depender de `gateOff` nem de borda: o estado chega pelo canal
  // `menu-tables` mesmo com a RPC fora do expose, e é justamente esse caso
  // que tem que expulsar (bug 1: URL recarregada com a mesa já liberada).
  useEffect(() => {
    if (!session) return;
    if (session.active) {
      // Mesa em uso: a régua do nome recomeça para o próximo fecho.
      inactiveSince.current = 0;
      return;
    }
    // Primeiro render que enxerga a mesa inativa marca a janela: nome gravado
    // até aqui é da comanda que fechou (limpa, D31); de depois é novo.
    if (!inactiveSince.current) inactiveSince.current = Date.now();
    // Grace de 5 s após um `open`: o render logo após abrir ainda enxerga a
    // mesa como inativa (reload/realtime são assíncronos) e não pode apagar
    // o PIN recém-gerado.
    const sinceOpen = lastOpenAt.current
      ? Date.now() - lastOpenAt.current
      : Number.POSITIVE_INFINITY;
    if (sinceOpen < OPEN_GRACE_MS) {
      const timer = window.setTimeout(
        () => setKickTick((value) => value + 1),
        OPEN_GRACE_MS - sinceOpen + 50,
      );
      return () => window.clearTimeout(timer);
    }
    runKick(session.closeReason ?? null);
    // `kickTick` é o gatilho do reagendamento pós-grace.
  }, [session, devicePin, guest, pinKey, kickTick]);

  // Sync do `openedAt` (spec S9, módulo A): no `open` gravamos `null` porque
  // a sessão nova ainda não chegou pelo canal; quando chega, preenche - mas
  // só dentro do grace (fora dele, um `openedAt` desconhecido não pode se
  // apropriar do PIN). Os dois valores divergentes = PIN de outra sessão ->
  // limpa, sem aviso (a mesa está ativa: o gate volta ao PIN).
  useEffect(() => {
    if (!devicePinEntry || !session?.active || !session.openedAt) return;
    if (devicePinEntry.openedAt === session.openedAt) return;
    if (devicePinEntry.openedAt !== null) {
      clearDevicePin();
      setGateError("");
      return;
    }
    const sinceOpen = lastOpenAt.current
      ? Date.now() - lastOpenAt.current
      : Number.POSITIVE_INFINITY;
    if (sinceOpen >= OPEN_GRACE_MS) return;
    const next = { pin: devicePinEntry.pin, openedAt: session.openedAt };
    writeDevicePin(pinKey, next);
    setDevicePinEntry(next);
  }, [session?.active, session?.openedAt, devicePinEntry, pinKey]);

  const handleGateResult = (result: GateResult) => {
    setGateBusy(false);
    // RPC inacessível (banco antigo ou schema `private` fora do expose):
    // desliga o gate em vez de prender o cliente na tela de PIN.
    if (result.unavailable) {
      setGateOff(true);
      return;
    }
    setGateError(result.error ?? sessionErrorMessage(undefined));
  };

  const openTable = async () => {
    if (!gate || gateBusy) return;
    setGateBusy(true);
    setGateError("");
    const result = await gate.open();
    if (result.ok && result.pin) {
      // `openedAt` da sessão nova ainda não é conhecido (chega pelo canal):
      // gravamos `null` e o efeito de sync preenche dentro do grace (S9).
      lastOpenAt.current = Date.now();
      writeDevicePin(pinKey, { pin: result.pin, openedAt: null });
      setDevicePinEntry({ pin: result.pin, openedAt: null });
      setGateBusy(false);
      return;
    }
    handleGateResult(result);
  };
  const verifyPin = async (pin: string) => {
    if (!gate || gateBusy) return;
    setGateBusy(true);
    setGateError("");
    const result = await gate.verify(pin);
    if (result.ok) {
      // Sessão ativa: o `openedAt` já é conhecido e serve de identidade do
      // PIN - se a mesa for aberta por outro aparelho, ele delata o código.
      const openedAt = session?.active ? (session.openedAt ?? null) : null;
      writeDevicePin(pinKey, { pin, openedAt });
      setDevicePinEntry({ pin, openedAt });
      setGateBusy(false);
      return;
    }
    handleGateResult(result);
  };

  // ---- S9: relógio de ociosidade (módulo B) ------------------------------

  // Condições do modal (spec S9): sessão ativa com relógio, sem o bypass da
  // equipe, PIN no aparelho, nenhum pedido aberto (D27) e conta não fechada.
  // A view ("menu"/"orders") é checada dentro do Customer.
  const idleEnabled = Boolean(
    gate &&
    sessionActive &&
    expiresAt &&
    !bypassGate &&
    devicePin &&
    openOrders === 0 &&
    !guest?.billClosed,
  );

  // S9 (depuração): cada fator que arma/derruba o modal de ociosidade. Roda no
  // console do aparelho do cliente - se não apareceu o aviso dos 5 min, a
  // linha "[S9 idle]" diz qual flag estava falsa (bypassGate? sem PIN? pedido?).
  useEffect(() => {
    console.info("[S9 idle]", {
      armado: idleEnabled,
      gate: Boolean(gate),
      sessaoAtiva: sessionActive,
      expiresAt: expiresAt ?? null,
      faltamSeg: expiresAt ? Math.round((new Date(expiresAt).getTime() - Date.now()) / 1000) : null,
      bypassGate,
      temPin: Boolean(devicePin),
      pedidosAbertos: openOrders,
      contaFechada: Boolean(guest?.billClosed),
    });
  }, [
    idleEnabled,
    gate,
    sessionActive,
    expiresAt,
    bypassGate,
    devicePin,
    openOrders,
    guest?.billClosed,
  ]);

  // `expired`/`no_session` = a sessão já não existe: expulsa em vez de
  // mostrar erro em cima de uma mesa que fechou. Demais casos viram mensagem
  // (inclusive `unavailable`: modal com erro e o cron/Caixa fecha, spec).
  const idleFailure = (result: GateResult, closeReason: string | null) => {
    if (result.unavailable) return sessionErrorMessage(undefined);
    if (result.code === "expired" || result.code === "no_session") {
      runKick(closeReason);
      return sessionErrorMessage(result.code);
    }
    return result.error ?? sessionErrorMessage(undefined);
  };

  // "Continuar na mesa" (D26): sucesso joga o relógio novo no override - o
  // modal some na hora e volta a avisar 10 min depois.
  const keepSession = async (): Promise<{ ok: boolean; error?: string }> => {
    if (!gate?.keep || !devicePin) return { ok: false, error: sessionErrorMessage("no_session") };
    const result = await gate.keep(devicePin);
    if (result.ok) {
      setExpiresOverride(result.expiresAt ?? null);
      return { ok: true };
    }
    return { ok: false, error: idleFailure(result, "idle") };
  };

  // "Encerrar agora" (`beforeExpiry`) e o 0:00 (sem ele). Sucesso faz o kick
  // na hora, sem esperar o canal - o motivo é o mesmo que o banco grava.
  const endSession = async (beforeExpiry: boolean): Promise<{ ok: boolean; error?: string }> => {
    if (!gate?.end || !devicePin) return { ok: false, error: sessionErrorMessage("no_session") };
    const result = await gate.end(devicePin, beforeExpiry);
    if (result.ok) {
      runKick(beforeExpiry ? "self" : "idle");
      return { ok: true };
    }
    return { ok: false, error: idleFailure(result, beforeExpiry ? "self" : "idle") };
  };

  // ---- S8: localização (D8) ----------------------------------------------

  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const requireGps = security.requireGps;
  useEffect(() => {
    if (!requireGps) {
      setCoords(null);
      setLocating(false);
      return;
    }
    // Sandbox demo: posição simulada em vez de pedir geolocation de verdade.
    if (gpsOverride !== undefined) {
      setCoords(gpsOverride);
      setLocating(false);
      return;
    }
    if (!navigator.geolocation) {
      setCoords(null);
      setLocating(false);
      return;
    }
    setLocating(true);
    let alive = true;
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (!alive) return;
        setCoords({ latitude: position.coords.latitude, longitude: position.coords.longitude });
        setLocating(false);
      },
      () => {
        if (!alive) return;
        setCoords(null);
        setLocating(false);
      },
      // 8s de paciência: passou disso o chip vira "não confirmado" (D8).
      { timeout: 8000, maximumAge: 300000 },
    );
    return () => {
      alive = false;
    };
  }, [requireGps, gpsOverride]);

  const gpsState: GpsState = !requireGps
    ? "inside"
    : locating
      ? "checking"
      : checkGps(security, coords);

  const handleOrder = (order: Order) =>
    onOrder(order, { pin: devicePin ?? "", gpsUnverified: gpsState !== "inside" });

  // Fase 1 (item 3): chamar garçom / pedir a conta pelo cardápio. O PIN do
  // aparelho + segredo do QR provam a mesa - mesma régua dupla do pedido
  // (RPC waiter_call_create, migração 29). Sem uid da mesa (demo) devolve
  // indisponível; na prática quem decide se o botão existe é o `available`
  // do hook de leitura no Customer.
  const handleWaiterCall = useCallback(
    (type: WaiterCallType) => {
      if (!tableUid) return Promise.resolve<WaiterCallCreateResult>({ kind: "unavailable" });
      return createWaiterCall({ tableUid, qrKey, type, pin: devicePin });
    },
    [tableUid, qrKey, devicePin],
  );

  // Fechar a conta do demo também solta a mesa: o próximo aparelho volta para
  // o "abrir comanda" e este limpa o PIN da aba (D5).
  const handleCloseBill = () => {
    clearDevicePin();
    setGateError("");
    // S9 x S6 (teste 7 do spec): a sessão some no MESMO commit deste clique e
    // o kick level-based leria o guest antigo (sem `billClosed`), apagando o
    // nome antes da tela de obrigado + NPS nascer. Marcar o fecho aqui - na
    // mesma ordem de condição do efeito de `billClosed` lá em cima - faz o
    // kick enxergar `billClosed = true` e não limpar nada.
    if (guest && guest.ordered && !guest.billClosed) setGuest({ ...guest, billClosed: true });
    onCloseBill?.();
  };

  return (
    <Customer
      table={table}
      startAtIdentification={!name}
      products={products}
      orders={orders}
      name={name}
      setName={setName}
      onOrder={handleOrder}
      extras={extras}
      restaurantName={restaurantName}
      accent={accent}
      style={style}
      suggestions={suggestions}
      billClosed={Boolean(guest?.billClosed)}
      onNpsDone={() => setGuest(null)}
      onRate={onRate}
      onCloseBill={onCloseBill ? handleCloseBill : undefined}
      gate={
        gateEnabled
          ? bypassGate && session?.active
            ? undefined // equipe com a comanda em uso: não digita PIN (D16)
            : {
                enabled: gateUiEnabled,
                view: session?.active ? "pin" : "open",
                busy: gateBusy,
                error: gateError,
                pin: sharePin ?? undefined,
              }
          : undefined
      }
      comandaPin={sharePin ?? undefined}
      tableUid={tableUid}
      restaurantId={restaurantId}
      qrKey={qrKey}
      onWaiterCall={handleWaiterCall}
      onCancelOrder={onCancelOrder}
      onOpenTable={openTable}
      onVerifyPin={verifyPin}
      gps={{ required: requireGps, state: gpsState }}
      // S9: faixa de kick + modal de ociosidade (o Customer decide a view).
      sessionNotice={sessionNotice}
      idle={
        idleEnabled && expiresAt ? { expiresAt, keep: keepSession, end: endSession } : undefined
      }
    />
  );
}

export default function App() {
  // URL legada "/cardapio/..." (QR impresso, link antigo) vira a URL canônica
  // na raiz antes de virar estado - replaceState sincroniza a barra de endereço.
  const [path, setPath] = useState(() => {
    const raw = window.location.pathname;
    const canonical = canonicalPath(normalizePath(raw));
    if (canonical !== raw) window.history.replaceState({}, "", canonical + window.location.search);
    return canonical;
  });
  const go = (destination: string) => {
    window.history.pushState({}, "", destination);
    setPath(normalizePath(window.location.pathname));
    window.scrollTo(0, 0);
  };
  useEffect(() => {
    const onPopState = () => setPath(normalizePath(window.location.pathname));
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const params = new URLSearchParams(window.location.search);
  const tableRoute = path.match(/^\/mesa\/(\d+)\/?$/);
  // Fase 1 (item 2): TV de pedidos /tv/<token> - leitura pública sem login.
  const tvRoute = path.match(/^\/tv\/([A-Za-z0-9_-]+)\/?$/);
  // "/mesa" (e qualquer "/mesa/..." inválido): cliente sem mesa escolhida.
  const mesaPath = path === "/mesa" || path.startsWith("/mesa/");
  const legacyQr = path === "/" && params.has("table");
  // Domínio próprio por restaurante (migração 49): se o visitante abrir um
  // hostname que não é da plataforma, resolvemos o slug pelo Supabase.
  const isCustomHost = !isPlatformHost(window.location.hostname);
  const [customDomain, setCustomDomain] = useState<{
    status: "idle" | "loading" | "found" | "not_found";
    slug: string | null;
    name: string | null;
  }>(() => ({
    status: isCustomHost ? "loading" : "idle",
    slug: null,
    name: null,
  }));
  useEffect(() => {
    if (!isCustomHost) return;
    let cancelled = false;
    void resolveRestaurantByDomain(window.location.hostname).then((row) => {
      if (cancelled) return;
      if (row) {
        setCustomDomain({ status: "found", slug: row.slug, name: row.name });
      } else {
        setCustomDomain({ status: "not_found", slug: null, name: null });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isCustomHost]);

  // "/<slug>/mesa..." (formato na raiz) e o legado "/cardapio/<slug>/mesa...".
  // S11: a query da janela entra no parse - é de lá que sai o `?chave=` do
  // QR impresso (o estado `path` é só o pathname; sem a query o segredo
  // nunca chegava na RPC e o cliente anon não abria a comanda).
  const publicRoute =
    isCustomHost && customDomain.slug
      ? parseCustomDomainRoute(customDomain.slug, path + window.location.search)
      : parsePublicRoute(path + window.location.search);
  const mesaRoute =
    publicRoute && (publicRoute.mode === "mesaList" || publicRoute.mode === "order")
      ? publicRoute
      : null;
  const routeTable = mesaRoute?.mode === "order" ? mesaRoute.table : null;
  // S11: segredo da mesa vindo do QR (`?chave=`). Só a rota de pedido tem chave.
  const routeSecret = mesaRoute?.mode === "order" ? mesaRoute.secret : null;
  const isDemoQrVisit = mesaPath || legacyQr || mesaRoute?.slug === DEMO_SLUG;
  const demoTable = routeTable ?? Number(tableRoute?.[1] ?? (legacyQr ? params.get("table") : NaN));
  const routeSlug = mesaRoute?.slug ?? null;
  const realSlug = routeSlug && routeSlug !== DEMO_SLUG ? routeSlug : null;
  // A lista de seções vive em `SECTION_IDS`; manter aqui um regex fixo fazia
  // rotas novas (ex.: "/app/fechamento") caírem no 404 do site público.
  const isPanelRoute = path === "/app" || SECTION_IDS.some((id) => path === `/app/${id}`);
  const isSuperRoute = path === "/super-admin";
  const isConfigRoute = path === "/app/config";
  const isQrVisit = isDemoQrVisit || mesaRoute !== null;

  // "/app/..." and "/super-admin/..." are private namespaces: anything inside
  // them that is not a known private route must never fall through to the
  // public site.
  const isPrivateNamespace =
    path === "/app" || path.startsWith("/app/") || path.startsWith("/super-admin");
  const isUnknownPrivate = isPrivateNamespace && !isPanelRoute && !isConfigRoute && !isSuperRoute;
  const isPrivateRoute = isPanelRoute || isConfigRoute || isSuperRoute;

  const [section, setSection] = useState<Section>(() => {
    const fromPath = path.split("/")[2];
    return SECTION_IDS.includes(fromPath as Section) ? (fromPath as Section) : "cardapio";
  });
  useEffect(() => {
    const next = path.split("/")[2];
    if (SECTION_IDS.includes(next as Section)) setSection(next as Section);
  }, [path]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [readNotifications, setReadNotifications] = useState<string[]>([]);

  const { session, ready: authReady } = useSession();
  const userId = session?.user.id ?? null;
  const [membership, setMembership] = useState<Membership | null>(null);
  const [allMemberships, setAllMemberships] = useState<Membership[]>([]);
  const [supportMode, setSupportMode] = useState(false);
  const [membershipChecked, setMembershipChecked] = useState(false);
  const [membershipVersion, setMembershipVersion] = useState(0);
  useEffect(() => {
    if (!userId) {
      setMembership(null);
      setAllMemberships([]);
      setSupportMode(false);
      setMembershipChecked(false);
      return;
    }
    let cancelled = false;
    const supportId = isSuperAdmin(session?.user) ? getSupportRestaurantId() : null;
    void Promise.all([
      supportId ? fetchRestaurantAsAdmin(supportId) : Promise.resolve(null),
      fetchMembership(userId),
      fetchAllMemberships(userId),
    ]).then(([supportMembership, value, list]) => {
      if (cancelled) return;
      if (supportMembership) {
        setMembership(supportMembership);
        setSupportMode(true);
      } else {
        setMembership(value);
        setSupportMode(false);
      }
      setAllMemberships(list);
      setMembershipChecked(true);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, membershipVersion, session?.user]);

  const [planLimitOpen, setPlanLimitOpen] = useState(false);
  const [, setTrialTick] = useState(0);
  const subscription = membership ? subscriptionState(membership.restaurant) : null;
  const trialEndsAt = membership?.restaurant.trial_ends_at;
  // Bloqueio único de `trial vencido` e `inadimplente` (Espec S1, item 2).
  // `trial` e `desconhecido` (fail-open) deixam o painel abrir normalmente.
  const subscriptionBlocked = subscription === "vencido" || subscription === "suspenso";
  const refreshMembership = () => setMembershipVersion((value) => value + 1);
  // Reconciliação sob demanda (spec 2026-10-17): o clique no gate/banner
  // consulta o MP (plans-verify) e só então relê a membership - o webhook
  // deixa de ser a única fonte. "ativo" não manda nota: a reler destrava o
  // gate sozinho; os demais outcomes mostram o porquê na tela.
  const [verifyNote, setVerifyNote] = useState<string | null>(null);
  // Dispensa do banner de assinatura (a pedido do dono, 2026-10-28): só em
  // memória - F5 limpa e ele volta. Compartilhado pelas duas renders
  // (painel e configurações) para fechar de uma vez.
  const [planBannerDismissed, setPlanBannerDismissed] = useState(false);
  const verifyThenRefresh = async (): Promise<void> => {
    const result = await verifySubscription(membership?.restaurant.id);
    setVerifyNote(result.outcome === "ativo" ? null : result.message);
    refreshMembership();
  };
  // A nota é prop do gate/banner: quando o bloqueio cai (a membership relida
  // diz ativo), limpa - senão ela reapareceria na próxima vez que bloquear.
  useEffect(() => {
    if (!subscriptionBlocked) setVerifyNote(null);
  }, [subscriptionBlocked]);
  // Reativação (spec 2026-10-18): mesmo caminho do card Assinatura do
  // Settings - o plano vem do botão clicado e o preço é decidido no
  // servidor (plans-checkout), nunca pelo corpo. O núcleo devolve o erro
  // para o chamador exibir: no painel vira nota do banner; na landing
  // /planos o card mostra o alerta (purchase.onSubscribe).
  const runPlanCheckout = async (chosen: "basico" | "profissional"): Promise<string | null> => {
    if (!membership)
      return "Não foi possível identificar sua loja. Recarregue a página e tente de novo.";
    const result = await startPlanCheckout({
      restaurantId: membership.restaurant.id,
      plan: chosen,
    });
    if (result.error) return result.error;
    if (result.initPoint) window.location.href = result.initPoint;
    return null;
  };
  // Assinar pelo banner do painel abre o MESMO checkout transparente da
  // landing (2026-10-28, pedido do dono): cartão dentro do site; Pix/boleto
  // e o fallback hospedado saem pelo onHosted do modal (runPlanCheckout).
  const subscribeThenCheckout = async (chosen: "basico" | "profissional"): Promise<void> => {
    if (!membership) {
      setVerifyNote("Não foi possível identificar sua loja. Recarregue a página e tente de novo.");
      return;
    }
    setCheckoutModalPlan(chosen);
  };
  // Landing /planos (2026-10-18; checkout transparente 2026-10-23): o card
  // "Assinar" ABRE o PlanCheckoutModal (renderizado lá embaixo, no return da
  // landing) - cartão 100% no site, Pix/boleto vira redirect hospedado.
  // Sem sessão a landing fica como sempre esteve ("Começar teste gratuito").
  // Durante o carregamento da membership o default é dono - o servidor é
  // quem barra membro no plans-subscribe/checkout; se a loja ainda não
  // estiver pronta, o erro volta para o alerta do card (mecanismo já
  // existente) em vez de abrir um modal que não conseguiria assinar.
  const [checkoutModalPlan, setCheckoutModalPlan] = useState<"basico" | "profissional" | null>(
    null,
  );
  const landingPurchase: LandingPurchase | null = userId
    ? {
        canAssinar: (membership?.role ?? "dono") === "dono" && subscription !== "ativo",
        restaurantId: membership?.restaurant.id ?? "",
        onSubscribe: async (chosen) => {
          if (!membership)
            return "Sua loja ainda está carregando. Aguarde um instante e tente de novo.";
          setCheckoutModalPlan(chosen);
          return null;
        },
        onVerified: refreshMembership,
      }
    : null;
  // Checkout transparente compartilhado (2026-10-28): um único nó, renderizado
  // nos returns de settings, painel e landing - banner e Settings passaram a
  // abrir o modal em vez do redirect hospedado.
  const planCheckoutNode =
    checkoutModalPlan && membership ? (
      <PlanCheckoutModal
        plan={checkoutModalPlan}
        restaurantId={membership.restaurant.id}
        onHosted={runPlanCheckout}
        onVerified={refreshMembership}
        onClose={() => setCheckoutModalPlan(null)}
      />
    ) : null;
  const trialDays = trialDaysLeft(trialEndsAt);
  // Enquanto o trial está rolando, marca o instante exato do vencimento e
  // força re-render - é o gate (e o banner) que passam a ser desenhados.
  // Sem polling: um único setTimeout, agendado em blocos de 12h porque
  // browsers cortam timers acima de ~24h (Riscos 4 do spec S1).
  useEffect(() => {
    if (subscription !== "trial" || !trialEndsAt) return;
    const end = Date.parse(trialEndsAt);
    if (Number.isNaN(end)) return;
    let timer = 0;
    const schedule = () => {
      timer = window.setTimeout(
        () => {
          setTrialTick((value) => value + 1);
          if (Date.now() < end) schedule();
        },
        Math.min(Math.max(end - Date.now(), 0), 12 * 60 * 60 * 1000),
      );
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [subscription, trialEndsAt]);

  // Redirects wait a beat so a session created moments ago (login/signup)
  // has time to propagate before we bounce the user away.
  const sessionRef = useRef(session);
  sessionRef.current = session;
  useEffect(() => {
    if (!authReady) return;
    const current = sessionRef.current;
    if ((isPanelRoute || isConfigRoute) && !current) {
      const timer = window.setTimeout(() => {
        if (!sessionRef.current) go("/login");
      }, 350);
      return () => window.clearTimeout(timer);
    }
    if (isSuperRoute && (!current || !isSuperAdmin(current.user))) {
      const timer = window.setTimeout(() => {
        const latest = sessionRef.current;
        if (!latest || !isSuperAdmin(latest.user)) go("/login");
      }, 350);
      return () => window.clearTimeout(timer);
    }
    if (current && (path === "/login" || path === "/cadastro"))
      go(isSuperAdmin(current.user) ? "/super-admin" : "/app/customer");
  }, [authReady, session, path, isPanelRoute, isSuperRoute, isConfigRoute]);

  const menu = usePublicMenu(realSlug);
  const publicTable =
    realSlug && routeTable !== null
      ? (menu.tables.find((item) => item.id === routeTable && item.active) ?? null)
      : null;
  // B0.6: o QR real só pode abrir a mesa com a chave válida. A validação roda
  // antes de montar o QrCustomer para a chave errada/ausente não nem exibir o
  // cardápio; membros da equipe continuam podendo abrir sem chave (D16).
  const hasSession = Boolean(session);
  const qrKeyIdentity = publicTable?.uid
    ? `${publicTable.uid}|${routeSecret ?? ""}|${publicTable.secret ?? ""}|${hasSession ? "1" : "0"}`
    : null;
  const [qrKeyCheck, setQrKeyCheck] = useState<{
    identity: string | null;
    status: "checking" | "valid" | "invalid";
  }>({ identity: null, status: "checking" });
  const qrKeyStatus =
    qrKeyIdentity && qrKeyCheck.identity === qrKeyIdentity ? qrKeyCheck.status : "checking";
  useEffect(() => {
    if (!publicTable?.uid || !qrKeyIdentity || !authReady) return;
    let cancelled = false;
    setQrKeyCheck({ identity: qrKeyIdentity, status: "checking" });
    void validateTableQr({
      tableUid: publicTable.uid,
      qrKey: routeSecret,
      tableSecret: publicTable.secret ?? null,
      authenticated: hasSession,
    }).then((result) => {
      if (cancelled) return;
      setQrKeyCheck({
        identity: qrKeyIdentity,
        status: result === "invalid" ? "invalid" : "valid",
      });
    });
    return () => {
      cancelled = true;
    };
  }, [authReady, qrKeyIdentity, publicTable?.uid, publicTable?.secret, routeSecret, hasSession]);
  // D-6 (migração 20): o qrKey da mesa acompanha o polling - é a prova que a
  // RPC table_orders exige para o aparelho do cliente ler a própria comanda.
  // O anon nunca lê `qr_secret` da tabela (migração 16/18), então o segredo
  // da URL (`?chave=`) é a fonte dele - mesmo fallback do qrKey lá embaixo.
  const publicOrders = useTableOrders(publicTable?.uid ?? null, publicTable?.secret ?? routeSecret);

  // P1: o cliente do QR cancela o próprio pedido (janela de 60s revalidada no
  // servidor - `cancel_table_order` da migração 39). Definido aqui porque o
  // fluxo do QR (abaixo) consome; sem a migração o PWA esconde o botão.
  const onQrCancelOrder = async (orderId: string) => {
    if (!publicTable?.uid) return { ok: false, error: "Mesa não encontrada." };
    const result = await cancelTableOrder({
      tableUid: publicTable.uid,
      qrKey: publicTable.secret ?? routeSecret ?? null,
      orderId,
    });
    if (result.ok) await publicOrders.reload();
    return result;
  };

  // PIN da mesa no QR para a equipe logada: `table_pins` só devolve linhas
  // para membros do restaurante (RLS da migração 11), então o visitante
  // anônimo continua sem PIN - ele só enxerga o código de quem abriu naquele
  // aparelho. Sem sessão ativa não há linha de PIN para mostrar.
  const publicTableUid = publicTable?.uid ?? null;
  const publicSessionActive = publicTable?.session?.active ?? false;
  const staffPinWanted = Boolean(membership) && Boolean(publicTableUid) && publicSessionActive;
  const [staffTablePin, setStaffTablePin] = useState<string | null>(null);
  useEffect(() => {
    if (!staffPinWanted || !publicTableUid) {
      setStaffTablePin(null);
      return;
    }
    let alive = true;
    void fetchTablePins([publicTableUid]).then((pins) => {
      if (alive) setStaffTablePin(pins[publicTableUid] ?? null);
    });
    return () => {
      alive = false;
    };
  }, [staffPinWanted, publicTableUid, publicSessionActive]);

  const role: Role = membership?.role ?? "dono";
  const allowedSections = allowedByRole(role);
  const activeSection = allowedSections.includes(section) ? section : allowedSections[0];
  // A super admin owns no restaurant, so the panel has nothing to show them.
  const superWithoutRestaurant = Boolean(
    isPanelRoute && membershipChecked && session && isSuperAdmin(session.user) && !membership,
  );
  useEffect(() => {
    if (superWithoutRestaurant) {
      go("/super-admin");
      return;
    }
    if (isPanelRoute && membership && !allowedSections.includes(section))
      go(`/app/${allowedSections[0]}`);
  }, [superWithoutRestaurant, isPanelRoute, membership, section, allowedSections]);

  const userName =
    (session?.user.user_metadata?.name as string | undefined) ||
    session?.user.email?.split("@")[0] ||
    "Usuário";

  // Sessão aal1 com fator TOTP verificado ainda precisa do segundo fator.
  // `checked` evita piscar o painel antes da checagem (local, sem rede).
  const [mfa, setMfa] = useState<{ checked: boolean; factorId: string | null }>({
    checked: false,
    factorId: null,
  });
  useEffect(() => {
    if (!authReady) return;
    if (!session) {
      setMfa({ checked: false, factorId: null });
      return;
    }
    let cancelled = false;
    void getPendingMfa().then((value) => {
      if (cancelled) return;
      setMfa({ checked: true, factorId: value?.factorId ?? null });
    });
    return () => {
      cancelled = true;
    };
  }, [authReady, session]);

  const panel = usePanelData(isPanelRoute && membership ? membership.restaurant.id : null);

  // Fase 1 (item 3): atender a chamada do banner. Otimista - a linha some
  // na hora (o clique é do salão, a rede é lenta) - e se o update falhar a
  // releitura reconcilia e a chamada volta.
  const handleAttendWaiterCall = useCallback(
    async (id: string) => {
      panel.dismissWaiterCall(id);
      if (!(await attendWaiterCall(id))) panel.reloadWaiterCalls();
    },
    [panel.dismissWaiterCall, panel.reloadWaiterCalls],
  );

  // S10: config de pagamentos da loja (taxa, Pix estático, gorjeta) - usada
  // pelo drawer do Caixa (Fase 2) e pela aba Pagamentos (Fase 5). Banco sem
  // a migração 14 → null e a UI cai nos defaults (fail-open da cadeia).
  const [paymentConfig, setPaymentConfig] = useState<PaymentConfig>(DEFAULT_PAYMENT_CONFIG);
  useEffect(() => {
    const restaurantId = isPanelRoute && membership ? membership.restaurant.id : null;
    if (!restaurantId) {
      setPaymentConfig(DEFAULT_PAYMENT_CONFIG);
      return;
    }
    let cancelled = false;
    void fetchPaymentConfig(restaurantId).then((value) => {
      if (cancelled) return;
      setPaymentConfig(value ?? DEFAULT_PAYMENT_CONFIG);
    });
    return () => {
      cancelled = true;
    };
  }, [isPanelRoute, membership]);

  // Migração 48: maquininha de cartão - liga o fluxo assíncrono de
  // crédito/débito/vale no Caixa e no balcão. O config_status nunca devolve
  // segredo (só presença de credencial), então isso é seguro de manter em
  // memória do painel.
  const [machineStatus, setMachineStatus] = useState<CardMachineConfigStatus | null>(null);
  const reloadMachineStatus = useCallback((restaurantId: string | null) => {
    if (!restaurantId) {
      setMachineStatus(null);
      return;
    }
    void fetchMachineConfig(restaurantId).then(setMachineStatus);
  }, []);
  useEffect(() => {
    const restaurantId = isPanelRoute && membership ? membership.restaurant.id : null;
    reloadMachineStatus(restaurantId);
  }, [isPanelRoute, membership, reloadMachineStatus]);
  const machineEnabled = machineIsReady(machineStatus);

  // Standalone demo state: local + cross-tab sync, no backend.
  const [orders, setOrders] = useStoredState<Order[]>("mesa-demo-orders", initialOrders);
  // Chave -v2: o localStorage guarda o catálogo demo e tem prioridade sobre o
  // initialProducts. Quem abriu o demo com os .jpg antigos ficava com storage
  // velho (imagens 404 depois da conversão pra .webp). Nova chave descarta o
  // estado obsoleto e o demo volta pro catálogo atual.
  const [products, setProducts] = useStoredState<Product[]>(
    "mesa-demo-products-v2",
    initialProducts,
  );
  const [tables, setTables] = useStoredState<Table[]>("mesa-demo-tables", initialTables);
  const [demoName, setDemoName] = useStoredState("mesa-demo-name", "João");
  // S8: régua anti-fraude do QR demo (sandbox da rota /mesa). Guardada por
  // chave própria para não misturar com as preferências do restaurante.
  const [demoSecurity, setDemoSecurity] = useStoredState<DemoSecurity>(
    "mesa-demo-security",
    DEFAULT_DEMO_SECURITY,
  );
  // Contador só para re-render: a sessão da mesa do demo mora no localStorage
  // (lida durante o render) e é sincronizada entre abas pelo BroadcastChannel.
  const [, setDemoSessionTick] = useState(0);
  // Sem lista de categorias no demo: os chips do cardápio são derivados dos
  // produtos visíveis (spec S4, D12), então a categoria deixa de ser um
  // estado próprio aqui.

  useEffect(() => {
    const channel = new BroadcastChannel("mesa-demo");
    channel.onmessage = (event) => {
      if (event.data?.type === "orders") setOrders(event.data.value);
      if (event.data?.type === "products") setProducts(event.data.value);
      if (event.data?.type === "session") setDemoSessionTick((value) => value + 1);
    };
    return () => channel.close();
  }, [setOrders, setProducts]);

  const updateOrders = (next: Order[]) => {
    setOrders(next);
    const channel = new BroadcastChannel("mesa-demo");
    channel.postMessage({ type: "orders", value: next });
    channel.close();
  };
  const updateProducts = (next: Product[]) => {
    setProducts(next);
    const channel = new BroadcastChannel("mesa-demo");
    channel.postMessage({ type: "products", value: next });
    channel.close();
  };

  // ---- S8/S9 no demo -----------------------------------------------------
  // Driver da sessão da mesa: o localStorage do demo faz as vezes de
  // `restaurant_tables.session_*` + `table_pins` (sem Supabase nenhum).
  // S9 (D33): relógio de ociosidade e motivo do fecho espelhados em TS.
  const demoRecord = readDemoSession(demoTable);
  const demoGate: GateDriver = {
    // Nunca null: no demo toda mesa começa "comanda fechada" (é esse o teste).
    session: demoRecord ?? { active: false, openedBy: "", openedAt: null, expiresAt: null },
    open: async () => {
      const current = readDemoSession(demoTable);
      if (current?.active) return { ok: false, error: sessionErrorMessage("already_open") };
      const pin = generatePin();
      writeDemoSession(demoTable, {
        active: true,
        openedBy: "",
        openedAt: new Date().toISOString(),
        pin,
        expiresAt: new Date(Date.now() + IDLE_WINDOW_MS).toISOString(),
        closeReason: null,
      });
      setDemoSessionTick((value) => value + 1);
      return { ok: true, pin };
    },
    verify: async (pin) => {
      const current = readDemoSession(demoTable);
      if (!current?.active) return { ok: false, error: sessionErrorMessage("no_session") };
      if (current.pin !== pin) return { ok: false, error: sessionErrorMessage("pin_invalid") };
      return { ok: true };
    },
    // S9: mesmo contrato das RPCs reais (`no_session`/`pin_invalid`/`expired`).
    keep: async (pin) => {
      const current = readDemoSession(demoTable);
      if (!current?.active)
        return { ok: false, error: sessionErrorMessage("no_session"), code: "no_session" };
      if (current.pin !== pin)
        return { ok: false, error: sessionErrorMessage("pin_invalid"), code: "pin_invalid" };
      if (!current.expiresAt || new Date(current.expiresAt).getTime() <= Date.now())
        return { ok: false, error: sessionErrorMessage("expired"), code: "expired" };
      // D26: +15 min a partir do clique.
      const expiresAt = new Date(Date.now() + IDLE_WINDOW_MS).toISOString();
      writeDemoSession(demoTable, { ...current, expiresAt });
      setDemoSessionTick((value) => value + 1);
      return { ok: true, expiresAt };
    },
    end: async (pin, beforeExpiry) => {
      const current = readDemoSession(demoTable);
      if (!current?.active) return { ok: true };
      if (current.pin !== pin)
        return { ok: false, error: sessionErrorMessage("pin_invalid"), code: "pin_invalid" };
      const expired = !current.expiresAt || new Date(current.expiresAt).getTime() <= Date.now();
      if (!beforeExpiry && !expired)
        return { ok: false, error: sessionErrorMessage("not_expired"), code: "not_expired" };
      writeDemoSession(demoTable, {
        ...current,
        active: false,
        openedBy: "",
        openedAt: null,
        pin: null,
        closeReason: expired ? "idle" : "self",
      });
      setDemoSessionTick((value) => value + 1);
      return { ok: true };
    },
  };
  // Régua do demo: centro fictício em São Paulo, raio fixo de 100m (default),
  // e o limiar de valor vindo do sandbox.
  const demoSettings: SecuritySettings = {
    requireGps: demoSecurity.requireGps,
    latitude: DEMO_VENUE.latitude,
    longitude: DEMO_VENUE.longitude,
    maxDistanceMeters: DEFAULT_SECURITY_SETTINGS.maxDistanceMeters,
    highValueThreshold: demoSecurity.highValueThreshold,
  };
  const demoCoords: { latitude: number; longitude: number } | null =
    demoSecurity.simulate === "denied"
      ? null
      : demoSecurity.simulate === "outside"
        ? { latitude: DEMO_VENUE.latitude + OUTSIDE_OFFSET, longitude: DEMO_VENUE.longitude }
        : DEMO_VENUE;

  const logout = async () => {
    await signOut();
    go("/");
  };

  const current = navigation.find((item) => item.id === activeSection)!;
  const pending = panel.orders.filter((order) => order.status === "received").length;
  const unread = unreadCount(panel.orders, readNotifications);
  const markRead = (id: string) =>
    setReadNotifications((previous) => (previous.includes(id) ? previous : [...previous, id]));
  const markAllRead = () => setReadNotifications(panel.orders.map((order) => order.id));

  // Fase 1 (item 2): a TV vem antes de tudo - sem sessão, sem redirecionar
  // para /login, sem o404 de rota pública. O token é o próprio acesso.
  if (tvRoute) return <TvOrders token={tvRoute[1]} />;

  // Domínio próprio: enquanto busca o restaurante ou se não estiver vinculado.
  if (isCustomHost && customDomain.status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fafbf9] px-6 text-center">
        <p className="text-[13px] font-semibold text-[#55715a]">Carregando cardápio...</p>
      </div>
    );
  }
  if (isCustomHost && customDomain.status === "not_found") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fafbf9] px-6 text-center">
        <div className="max-w-md rounded-2xl border border-[#e6ebe4] bg-white p-8 shadow-sm">
          <h1 className="font-['Manrope'] text-[20px] font-extrabold text-[#1f3b2a]">
            Domínio não configurado
          </h1>
          <p className="mt-2 text-[13px] leading-6 text-[#5f6f60]">
            O endereço <strong>{window.location.hostname}</strong> ainda não está vinculado a
            nenhum restaurante no QR Mesa Cardápio. Configure-o no painel em{" "}
            <strong>Configurações → Restaurante → Domínio próprio</strong>.
          </p>
        </div>
      </div>
    );
  }

  if (isDemoQrVisit)
    return (
      <div className="min-h-screen bg-[#f8f8f5] text-[#202a27]">
        <header className="sticky top-0 z-30 flex h-[66px] items-center justify-between border-b border-[#e9eae5] bg-white px-5 sm:px-8">
          <a href="/">
            <span className="flex items-center gap-2.5">
              <img
                src="/images/logo.webp"
                alt=""
                aria-hidden="true"
                className="h-8 w-8 shrink-0 object-contain"
              />
              <span className="text-[20px] font-extrabold tracking-[-0.05em]">
                QR Mesa <span className="text-[#c8f179]">Cardápio</span>
              </span>
            </span>
          </a>
          <span className="text-[12px] font-bold text-[#334b39]">Casa do Pátio</span>
        </header>
        <main id="conteudo" tabIndex={-1} className="px-5 pb-16 pt-7 sm:px-8">
          {/* S8: sandbox do demo - liga/desliga a régua de localização e o
          limiar de alto valor. Só existe nesta rota (D do spec). */}
          <DemoSandbox value={demoSecurity} onChange={setDemoSecurity} />
          {tables.some((item) => item.id === demoTable && item.active) ? (
            <QrCustomer
              key={demoTable}
              table={demoTable}
              products={products}
              orders={orders}
              onOrder={(order, context) => {
                // Sem banco no demo: a régua de alto valor/GPS roda em TS
                // (assessOrderRisk é a mesma conta que a RPC faz).
                const recentTotal = orders
                  .filter((entry) => entry.table === demoTable)
                  .reduce((sum, entry) => sum + orderTotal(entry), 0);
                const risk = assessOrderRisk({
                  total: orderTotal(order),
                  recentTotal,
                  gpsUnverified: context.gpsUnverified === true,
                  settings: demoSettings,
                });
                updateOrders([
                  {
                    ...order,
                    requiresConfirmation: risk.requiresConfirmation,
                    confirmationReason: risk.reasons.join("+"),
                    gpsUnverified: context.gpsUnverified === true,
                  },
                  ...orders,
                ]);
                // S9 (D27): o relógio some no 1º pedido - mesmo efeito da RPC
                // `create_order` no QR real. Sem isso o modal voltaria a
                // aparecer se a conta do demo fosse fechada depois.
                const opened = readDemoSession(demoTable);
                if (opened?.active && opened.expiresAt) {
                  writeDemoSession(demoTable, { ...opened, expiresAt: null });
                  setDemoSessionTick((value) => value + 1);
                }
              }}
              // Demo não lê banco: os pares vêm do `data.ts` (D13), filtrados
              // contra os produtos que o dono deixou no localStorage.
              suggestions={groupSuggestions(initialSuggestions, products)}
              // S6: demo passa onCloseBill para habilitar o botão "Fechar conta (demo)"
              // na comanda; onRate é omitido (no-op, D9).
              onCloseBill={() => {
                updateOrders(orders.filter((order) => order.table !== demoTable));
                // D5: fechar a conta libera a mesa para o próximo aparelho.
                writeDemoSession(demoTable, null);
                setDemoSessionTick((value) => value + 1);
              }}
              // S8: gate e régua do sandbox demo.
              gate={demoGate}
              security={demoSettings}
              gpsOverride={demoCoords}
            />
          ) : (
            <TablePicker
              tables={tables}
              onPick={(tableNumber) => go(`/mesa/${tableNumber}`)}
              emptyText="Nenhuma mesa disponível agora. Tente novamente em instantes."
            />
          )}
        </main>
      </div>
    );

  if (realSlug) {
    if (menu.loading) return <BootScreen text="Carregando cardápio do restaurante..." />;
    const restaurant = menu.restaurant;
    // A casca ao redor do `.menu` acompanha o fundo do tema - senão as bordas
    // da página continuavam cinza no meio de um tema escuro.
    const pageBg = restaurant?.theme?.bg.color ?? "#f8f8f5";
    if (restaurant && !restaurant.published)
      return (
        <div className="min-h-screen text-[#202a27]" style={{ background: pageBg }}>
          <RestaurantHeader
            restaurant={restaurant}
            accent={restaurant.theme_color || "#1e4433"}
            style={restaurant.theme}
            onMenu={() => go(`/${realSlug}`)}
          />
          <main id="conteudo" tabIndex={-1}>
            <UnderConstruction restaurant={restaurant} go={go} />
          </main>
        </div>
      );
    if (restaurant) {
      // "Ver cardápio" some na página de pedido (/mesa/n com chave válida - o
      // cliente já está pedindo ali); na lista de mesas e na página de
      // "acesso indisponível" ele continua levando de volta à principal.
      // Logo/nome voltam pra /slug em qualquer um desses estados.
      const header = (
        <RestaurantHeader
          restaurant={restaurant}
          accent={restaurant.theme_color || "#1e4433"}
          style={restaurant.theme}
          onMenu={publicTable && qrKeyStatus === "valid" ? undefined : () => go(`/${realSlug}`)}
          onHome={() => go(`/${realSlug}`)}
        />
      );
      // Mesa escolhida no QR → cardápio; sem mesa (ou mesa inválida) → seletor.
      if (publicTable) {
        if (qrKeyStatus === "invalid") {
          return (
            <div className="min-h-screen text-[#202a27]" style={{ background: pageBg }}>
              {header}
              <main id="conteudo" tabIndex={-1} className="px-5 pb-16 pt-10 sm:px-8">
                <div className="mx-auto max-w-md rounded-3xl border border-[#e6e9e2] bg-white p-6 text-center shadow-sm">
                  <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#8dbf4c]">
                    Mesa {String(publicTable.id).padStart(2, "0")}
                  </p>
                  <h1 className="mt-2 text-[22px] font-extrabold tracking-[-0.04em] text-[#1e3d2c]">
                    Acesso à mesa indisponível
                  </h1>
                  <p className="mt-2 text-[13px] leading-relaxed text-[#66756b]">
                    {sessionErrorMessage("invalid_qr_key")}
                  </p>
                </div>
              </main>
            </div>
          );
        }
        if (qrKeyStatus !== "valid") {
          return <BootScreen text="Validando QR Code da mesa..." />;
        }
        // S8: driver real da sessão da mesa. `session === null` significa
        // banco antigo (colunas da migração 11/12 ausentes) → sem gate.
        const gate: GateDriver = {
          session: publicTable.session ?? null,
          open: async () => {
            if (!publicTable.id) return { ok: false, unavailable: true };
            // S9: sem `pin` o servidor gera. Mandar `''` fazia o SQL ver um
            // valor vazio no `coalesce` e o QR recebia `invalid_pin`.
            // S11: mandamos o segredo da mesa (do `?chave=` do QR) pra RPC exigir
            // - é o que impede um atacante remoto de abrir mesa alheia.
            const result = await openTableSession({
              slug: realSlug!,
              tableNumber: publicTable.id,
              qrSecret: routeSecret ?? publicTable.secret ?? null,
            });
            if (result.unavailable) return { ok: false, unavailable: true };
            if (result.ok && result.pin) {
              // Converge o canal logo após abrir: o kick do S9 só pode ver a
              // mesa já ativa, senão apagaria o PIN recém-gerado (grace de 5 s).
              menu.reload();
              return { ok: true, pin: result.pin };
            }
            return { ok: false, error: sessionErrorMessage(result.error), code: result.error };
          },
          verify: async (pin) => {
            if (!publicTable.uid) return { ok: false, unavailable: true };
            const result = await verifyTablePin({ tableUid: publicTable.uid, pin });
            if (result.unavailable) return { ok: false, unavailable: true };
            if (result.ok) return { ok: true };
            return { ok: false, error: sessionErrorMessage(result.error), code: result.error };
          },
          // S9 (D26): "Continuar na mesa" e "Encerrar agora"/0:00. O PIN vai
          // do aparelho (dono do `mesa-pin-*`) - o driver só traduz resposta.
          keep: async (pin) => {
            if (!publicTable.uid) return { ok: false, unavailable: true };
            const result = await keepTableSession({ tableUid: publicTable.uid, pin });
            if (result.unavailable) return { ok: false, unavailable: true };
            if (result.ok) return { ok: true, expiresAt: result.expiresAt ?? null };
            return { ok: false, error: sessionErrorMessage(result.error), code: result.error };
          },
          end: async (pin, beforeExpiry) => {
            if (!publicTable.uid) return { ok: false, unavailable: true };
            const result = await endTableSession({
              tableUid: publicTable.uid,
              pin,
              beforeExpiry,
            });
            if (result.unavailable) return { ok: false, unavailable: true };
            if (result.ok) return { ok: true };
            return { ok: false, error: sessionErrorMessage(result.error), code: result.error };
          },
        };
        const security =
          normalizeSecuritySettings(restaurant.security_settings) ?? DEFAULT_SECURITY_SETTINGS;
        return (
          <div className="min-h-screen text-[#202a27]" style={{ background: pageBg }}>
            {header}
            <main id="conteudo" tabIndex={-1} className="px-5 pb-16 pt-7 sm:px-8">
              <QrCustomer
                key={publicTable.id}
                table={publicTable.id}
                products={menu.products}
                orders={publicOrders.orders}
                ordersReady={!publicOrders.loading}
                restaurantKey={realSlug}
                extras={menu.extras}
                restaurantName={restaurant.name}
                accent={restaurant.theme_color}
                style={restaurant.theme}
                suggestions={menu.suggestions}
                // S8: gate da comanda + régua anti-fraude. Equipe logada no
                // próprio QR não digita PIN (D16).
                gate={gate}
                security={security}
                bypassGate={Boolean(membership)}
                tablePin={staffTablePin}
                // Fase 4 (S10): fluxo de pagamento Pix no PWA do cliente.
                tableUid={publicTable.uid ?? null}
                restaurantId={restaurant.id}
                // D-6 (migração 20): segredo do QR que prova ser a própria mesa
                // nas leituras RPC (pedidos/conta). Vale o do banco; o da URL é
                // o fallback para o raro banco sem qr_secret preenchido.
                qrKey={publicTable.secret ?? routeSecret ?? null}
                // P1: o cliente cancela o próprio pedido (≤60s) via RPC da 39.
                onCancelOrder={onQrCancelOrder}
                onOrder={async (order, context) => {
                  const error = await createOrder({
                    restaurantId: restaurant.id,
                    tableUid: publicTable.uid!,
                    name: order.name,
                    phone: order.phone,
                    items: order.items,
                    extraCatalog: new Map(menu.extras.map((extra) => [extra.label, extra])),
                    // S8: PIN de quem abriu a mesa + marca de localização.
                    pin: context.pin,
                    gpsUnverified: context.gpsUnverified === true,
                  });
                  if (error)
                    toast(friendlyError(error, "Não foi possível enviar o pedido."), "error");
                  await publicOrders.reload();
                }}
                // S6: QR real passa onRate para gravar a avaliação no banco
                // (best-effort, D8). Migração 36: a RPC exige o segredo do QR
                // da mesa; se o banco ainda não tem a migração, mantém o
                // insert direto da policy antiga.
                onRate={async ({ score, comment, guestName }) => {
                  if (!supabase) return;
                  const result = await submitNpsRating({
                    tableUid: publicTable.uid!,
                    qrKey: publicTable.secret ?? routeSecret ?? null,
                    score,
                    comment,
                    guestName,
                  });
                  if (!result.unavailable) return;
                  void supabase.from("nps_ratings").insert({
                    restaurant_id: restaurant.id,
                    table_id: publicTable.uid!,
                    score,
                    comment,
                    guest_name: guestName,
                  });
                }}
              />
            </main>
          </div>
        );
      }
      return (
        <div className="min-h-screen text-[#202a27]" style={{ background: pageBg }}>
          {header}
          <main id="conteudo" tabIndex={-1} className="px-5 pb-16 pt-7 sm:px-8">
            <TablePicker
              restaurantName={restaurant.name}
              tables={menu.tables}
              onPick={(tableNumber) => go(tableQrPath(realSlug, tableNumber))}
              emptyText="Nenhuma mesa ativa agora. Peça ajuda à equipe do restaurante."
              accent={restaurant.theme_color}
              style={restaurant.theme}
            />
          </main>
        </div>
      );
    }
  }

  // Todo caminho privado exige aal2 quando a conta tem 2FA ativo.
  if (isPrivateRoute && authReady && session) {
    if (!mfa.checked) return <BootScreen text="Verificando segurança..." />;
    if (mfa.factorId)
      return (
        <MfaGate
          factorId={mfa.factorId}
          onVerified={() => setMfa({ checked: true, factorId: null })}
          onLogout={logout}
        />
      );
  }

  if (isSuperRoute) {
    if (!authReady) return <BootScreen text="Carregando sessão..." />;
    if (!session || !isSuperAdmin(session.user)) return <BootScreen text="Redirecionando..." />;
    return (
      <div className="min-h-screen bg-[#f8f8f5] text-[#202a27]">
        <header className="flex h-[72px] items-center justify-between bg-[#18342d] px-5 text-white md:px-9">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-2.5">
              <img
                src="/images/logo.webp"
                alt=""
                aria-hidden="true"
                className="h-8 w-8 shrink-0 object-contain"
              />
              <span className="text-[20px] font-extrabold tracking-[-0.05em]">
                QR Mesa <span className="text-[#c8f179]">Cardápio</span>
              </span>
            </span>
            <span className="hidden border-l border-white/20 pl-4 text-[12px] font-semibold text-white/70 sm:inline">
              Administração da plataforma
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {allMemberships.length === 1 && (
              <button
                type="button"
                onClick={() => {
                  setPreferredRestaurantId(allMemberships[0].restaurant.id);
                  setMembership(allMemberships[0]);
                  go("/app");
                }}
                className="rounded-lg bg-[#c8f179] px-3 py-1.5 text-[12px] font-bold text-[#18342d] hover:bg-[#d6f598]"
              >
                Painel: {allMemberships[0].restaurant.name}
              </button>
            )}
            {allMemberships.length > 1 && (
              <select
                aria-label="Abrir painel de restaurante"
                defaultValue=""
                onChange={(e) => {
                  const chosen = allMemberships.find((m) => m.restaurant.id === e.target.value);
                  if (!chosen) return;
                  setPreferredRestaurantId(chosen.restaurant.id);
                  setMembership(chosen);
                  go("/app");
                }}
                className="rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-[12px] font-semibold text-white outline-none"
              >
                <option value="" className="text-[#18342d]">
                  Abrir painel do restaurante...
                </option>
                {allMemberships.map((m) => (
                  <option key={m.restaurant.id} value={m.restaurant.id} className="text-[#18342d]">
                    {m.restaurant.name} ({roleLabel(m.role)})
                  </option>
                ))}
              </select>
            )}
            <button
              onClick={() => go("/app/config")}
              aria-label="Configurações"
              title="Configurações"
              className="flex items-center gap-2 text-[12px] font-semibold text-white/70 hover:text-white"
            >
              <Settings size={17} />
            </button>
            <button
              onClick={logout}
              className="flex items-center gap-2 text-[12px] font-semibold text-white/80 hover:text-white"
            >
              <LogOut size={16} /> Sair
            </button>
          </div>
        </header>
        <main id="conteudo" tabIndex={-1} className="px-5 py-9 md:px-9">
          <Suspense fallback={<div className="empty-state">Carregando painel...</div>}>
            <SuperAdmin
              onOpenRestaurant={(restaurantId) => {
                setSupportRestaurantId(restaurantId);
                void logAdminSupportAccess(restaurantId);
                setSupportMode(true);
                setMembershipVersion((v) => v + 1);
                go("/app");
              }}
            />
          </Suspense>
        </main>
      </div>
    );
  }

  if (isConfigRoute) {
    if (!authReady) return <BootScreen text="Carregando sessão..." />;
    if (!session) return <BootScreen text="Redirecionando..." />;
    // Sem isto o AccountSettings monta com restaurant ainda nulo e o estado
    // dos campos fica vazio para sempre (useState lê props só na montagem).
    if (!membershipChecked) return <BootScreen text="Carregando dados da conta..." />;
    return (
      <div className="min-h-screen bg-[#f8f8f5] text-[#202a27]">
        <header className="flex h-[72px] items-center justify-between bg-[#18342d] px-5 text-white md:px-9">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-2.5">
              <img
                src="/images/logo.webp"
                alt=""
                aria-hidden="true"
                className="h-8 w-8 shrink-0 object-contain"
              />
              <span className="text-[20px] font-extrabold tracking-[-0.05em]">
                QR Mesa <span className="text-[#c8f179]">Cardápio</span>
              </span>
            </span>
            <span className="hidden border-l border-white/20 pl-4 text-[12px] font-semibold text-white/70 sm:inline">
              Configurações da conta
            </span>
          </div>
          <div className="flex items-center gap-4">
            <button
              onClick={() =>
                go(isSuperAdmin(session.user) ? "/super-admin" : `/app/${allowedSections[0]}`)
              }
              className="text-[12px] font-semibold text-white/70 hover:text-white"
            >
              ← Voltar
            </button>
            <button
              onClick={logout}
              className="flex items-center gap-2 text-[12px] font-semibold text-white/80 hover:text-white"
            >
              <LogOut size={16} /> Sair
            </button>
          </div>
        </header>
        <main id="conteudo" tabIndex={-1} className="px-5 py-9 md:px-9">
          {/* Modo consulta (spec 2026-10-18): o painel abre; o banner explica
              e é o caminho de reativação - conta e assinatura seguem vivas. */}
          {(subscription === "vencido" || subscription === "suspenso") && !planBannerDismissed && (
            <PlanBlockedBanner
              state={subscription}
              plan={membership?.restaurant.plan ?? "basico"}
              note={verifyNote}
              onSubscribe={subscribeThenCheckout}
              onVerify={verifyThenRefresh}
              onDismiss={() => setPlanBannerDismissed(true)}
            />
          )}
          <Suspense fallback={<div className="empty-state">Carregando configurações...</div>}>
            <AccountSettings
              email={session.user.email ?? ""}
              accountLabel={
                isSuperAdmin(session.user) ? "Administrador da plataforma" : roleLabel(role)
              }
              userId={session.user.id}
              name={userName}
              restaurant={membership?.restaurant ?? null}
              canEditRestaurant={role === "dono"}
              mfaEnabled={Boolean(activeMfaFactor(session))}
              mfaFactorId={activeMfaFactor(session)?.id ?? null}
              refreshMembership={refreshMembership}
              onCheckout={setCheckoutModalPlan}
              onLogout={logout}
            />
          </Suspense>
          {planCheckoutNode}
        </main>
      </div>
    );
  }

  if (isPanelRoute) {
    if (!authReady) return <BootScreen text="Carregando sessão..." />;
    if (!session) return <BootScreen text="Redirecionando..." />;
    if (!membershipChecked) return <BootScreen text="Carregando restaurante..." />;
    if (!membership)
      return superWithoutRestaurant ? (
        <BootScreen text="Redirecionando..." />
      ) : (
        <NoRestaurant onLogout={logout} />
      );
    if (!allowedSections.includes(section))
      return <BootScreen text="Sem permissão para acessar esta seção..." />;
    const restaurant = membership.restaurant;
    const qrPrefix = tableQrPrefix(restaurant.slug);
    // Status honesto (2026-10-28): "Sem plano" para quem nunca contratou,
    // nunca "Plano Básico" enganoso - fonte única em lib/subscription.
    const planLabel = planStatusLabel(subscription, restaurant.plan);
    const planDot =
      subscription === "ativo"
        ? "bg-[#61b770]"
        : subscription === "trial"
          ? "bg-[#eab308]"
          : subscription === null || subscription === "desconhecido"
            ? "bg-[#9ca3af]"
            : "bg-[#e2574c]";
    const initials = userName
      .split(" ")
      .map((part) => part[0])
      .slice(0, 2)
      .join("")
      .toUpperCase();
    // Migração 47: a linha técnica do balcão só existe para o card do caixa;
    // todas as demais telas do painel (salão, garçom, fechamento, gestão de
    // mesas, preview do cliente) recebem apenas as mesas físicas.
    const salaoTables = panel.tables.filter((item) => !item.isCounter);
    const previewTables = salaoTables.filter((item) => item.active);
    const panelTable = previewTables[0]?.id ?? salaoTables[0]?.id ?? 1;
    // /app/customer: a página inteira (não só o bloco do cardápio) veste o
    // fundo do tema - cor + estampa do estúdio - para não sobrar a moldura
    // cinza do painel separando o "sistema" do "cardápio".
    const customerPage = activeSection === "customer" && previewTables.length > 0;
    const customerVars = customerPage
      ? themeVars(restaurant.theme ?? DEFAULT_THEME, restaurant.theme_color || "#1e4433")
      : null;
    const customerPageStyle = customerVars
      ? {
          ...customerVars,
          backgroundColor: String(customerVars["--menu-bg"] ?? "#f8f8f5"),
          backgroundImage: String(customerVars["--menu-pattern"] ?? "none"),
          backgroundSize: String(customerVars["--menu-pattern-size"] ?? "auto"),
          backgroundPosition: String(customerVars["--menu-pattern-position"] ?? "0 0"),
        }
      : undefined;
    const notify = (error: string | null) => {
      if (error) toast(friendlyError(error, "Não foi possível salvar."), "error");
    };
    // Modo consulta (spec 2026-10-18): mutações de produto/config recusadas
    // com aviso - a saída real é o banner de assinatura no topo do painel.
    const blockedNotice =
      "Assinatura bloqueada - assine para religar o cardápio e voltar a editar.";
    const blockedAlert = () => toast(blockedNotice, "info");
    const onPanelOrder = async (order: Order) => {
      if (subscriptionBlocked) return blockedAlert();
      const table = salaoTables.find((item) => item.id === panelTable);
      if (!table?.uid) {
        toast("Mesa não encontrada para registrar o pedido.", "error");
        return;
      }
      const error = await createOrder({
        restaurantId: restaurant.id,
        tableUid: table.uid,
        name: order.name,
        phone: order.phone,
        items: order.items,
        extraCatalog: new Map(panel.extras.map((extra) => [extra.label, extra])),
      });
      notify(error);
      await panel.reloadOrders();
    };
    // Novo pedido manual (garçom/caixa): mesmo caminho do preview do cliente,
    // mas a mesa vem do drawer do Caixa e o erro volta para o modal exibir.
    const onStaffOrder = async (tableNumber: number, order: Order): Promise<string | null> => {
      const table = salaoTables.find((item) => item.id === tableNumber);
      if (!table?.uid) return "Mesa não encontrada para registrar o pedido.";
      // Fase 2 (D3): idempotência - o front gera o requestId e o reenvia
      // se a chamada falhar por rede; o servidor devolve o pedido já criado.
      const requestId = crypto.randomUUID();
      const error = await createOrder({
        restaurantId: restaurant.id,
        tableUid: table.uid,
        name: order.name,
        phone: order.phone,
        items: order.items,
        extraCatalog: new Map(panel.extras.map((extra) => [extra.label, extra])),
        // Membro logado no painel: sem GPS a confirmar (S8) - o pedido não
        // precisa da conferência amarela da cozinha.
        gpsUnverified: false,
        requestId,
      });
      if (!error) await panel.reloadOrders();
      return error;
    };
    // Migração 47: venda de balcão sem mesa - pedido + conta + pagamento são
    // fechados atomicamente no servidor; o estoque baixa por trigger, então
    // recarregamos pedidos e produtos (o estoque exibido no card atualiza).
    const onCounterSale = async (input: CounterSaleRequest): Promise<PaymentResult> => {
      const result = await counterSale({ restaurantId: restaurant.id, ...input });
      if (!result.error) await Promise.all([panel.reloadOrders(), panel.reloadProducts()]);
      return result;
    };
    const onPanelUpdate = async (id: string, status: Status) => {
      const uid = panel.orders.find((order) => order.id === id)?.uid;
      if (!uid) return;
      notify(await updateOrderStatus(uid, status));
      await panel.reloadOrders();
    };
    // Fase 3: atualiza status de delivery/retirada (vêm de delivery_orders)
    const onPanelDeliveryUpdate = async (orderId: string, newStatus: string) => {
      notify(await updateDeliveryOrderStatus(orderId, newStatus as any));
      await panel.reloadDeliveryOrders();
    };
    // Fase 3: imprime comanda de delivery/retirada
    const onPrintDeliveryOrder = async (order: Order) => {
      const { getPrinterState, isBridgeConfigured, print, printViaBridge, ticketEscpos } =
        await import("./lib/printer");
      const printSettings = await import("./lib/realdata").then((m) =>
        m.fetchPrintSettings(restaurant.id),
      );
      if (!printSettings) return;
      const bytes = ticketEscpos(
        {
          ...order,
          table: 0,
          name: order.name ?? "Cliente",
          items: order.items,
          status: order.status,
        },
        { restaurantName: restaurant.name, paperWidth: printSettings.paperWidth },
      );
      const error =
        getPrinterState().status !== "connected" && isBridgeConfigured(printSettings)
          ? await printViaBridge({
              bridgeUrl: printSettings.bridgeUrl,
              host: printSettings.printerHost,
              port: printSettings.printerPort,
              token: printSettings.bridgeToken,
              bytes,
            })
          : await print(bytes);
      if (error) notify(error);
    };
    // S7: preferências do KDS (largura do papel + auto-print). Salva, avisa
    // no padrão `notify` e recarrega a membership para o valor voltar do
    // banco - aí o papel escolhido sobrevive ao reload (verificação 9).
    const onPrintSettings = async (next: PrintSettings) => {
      // Modo consulta: configuração do KDS entra na regra de leitura-só.
      if (subscriptionBlocked) return blockedNotice;
      const error = await updatePrintSettings(restaurant.id, next);
      notify(error);
      if (!error) setMembershipVersion((value) => value + 1);
      return error;
    };
    const onPanelPay = async (
      tableNumber: number,
      person?: string,
      payment?: PaymentInput,
    ): Promise<PaymentResult> => {
      const table = salaoTables.find((item) => item.id === tableNumber);
      if (!table?.uid) return { error: "Mesa não encontrada." };
      // S10: o total deixa de vir daqui - a RPC recalcula no servidor (D4) e
      // devolve a conta gravada. `payment` carrega a composição do drawer
      // (taxa/desconto/gorjeta/cupom/método/troco); sem ele o comportamento
      // é o de sempre: dinheiro, integral, aprovado na hora.
      const result = await closeBill({
        restaurantId: restaurant.id,
        tableUid: table.uid,
        scope: person ? "pessoa" : "mesa",
        person,
        serviceFeeEnabled: payment?.serviceFeeEnabled ?? false,
        discount: payment?.discount ?? 0,
        tip: payment?.tip ?? 0,
        couponCode: payment?.couponCode,
        method: payment?.method ?? "cash",
        amount: payment?.amount,
        received: payment?.received,
        status: payment?.status ?? "approved",
        idempotencyKey: payment?.idempotencyKey,
        closedBy: session.user.id,
      });
      if (!result.error) await panel.reloadOrders();
      return result;
    };
    // Rateio (D13): as parcelas de depois da primeira entram na MESMA bill
    // via register_payment. Só quem já tem bill é que chega aqui.
    const onRegisterPayment = async (input: {
      billId: string;
      method: PaymentInput["method"];
      amount?: number;
      received?: number;
    }): Promise<PaymentResult> => {
      const result = await registerPayment(input);
      if (!result.error) await panel.reloadOrders();
      return result;
    };
    // S8: confirmação da régua anti-fraude no KDS (D3) - limpa a flag e
    // recarrega; o card amarelo some e o "Iniciar preparo" destrava.
    const onPanelConfirm = async (id: string) => {
      const uid = panel.orders.find((order) => order.id === id)?.uid;
      if (!uid) return;
      notify(await confirmOrder(uid));
      await panel.reloadOrders();
    };
    // S8: régua anti-fraude do QR (raio + limiar). Mesmo molde do
    // onPrintSettings: salva e recarrega a membership para o valor voltar.
    const onSecuritySettings = async (next: SecuritySettings) => {
      if (subscriptionBlocked) return blockedNotice; // Manager mostra no erro dele
      const error = await updateSecuritySettings(restaurant.id, next);
      notify(error);
      if (!error) setMembershipVersion((value) => value + 1);
      return error;
    };
    // S10 Fase 5: config de pagamentos da loja (aba Pagamentos do Manager).
    // Mesmo molde do onSecuritySettings - salva e sincroniza o estado que o
    // Caixa (e agora o Manager) já lê.
    const onPaymentConfig = async (next: PaymentConfig) => {
      if (subscriptionBlocked) return blockedNotice; // Manager mostra no erro dele
      const error = await savePaymentConfig({ restaurantId: restaurant.id, config: next });
      notify(error);
      if (!error) {
        setPaymentConfig(next);
        reloadMachineStatus(restaurant.id);
      }
      return error;
    };
    // Emitente do recibo (spec 2026-12-24) - mesmo molde: salva, avisa e
    // recarrega a membership (o valor volta do banco para o card do Manager).
    const onIssuer = async (next: Issuer) => {
      if (subscriptionBlocked) return blockedNotice;
      const error = await updateIssuer(restaurant.id, next);
      notify(error);
      if (!error) setMembershipVersion((value) => value + 1);
      return error;
    };
    // S8: ações do Caixa sobre a sessão da mesa (D5/D10). Os erros voltam
    // para o Cashier mostrar (ele já traduz o contexto); aqui só recarregamos
    // mesas e PINs, que é de onde a lista lê.
    const onRegeneratePin = async (tableUid: string) => {
      const result = await regenerateTablePin(tableUid);
      await panel.reloadTables();
      return result;
    };
    const onReleaseSession = async (tableUid: string) => {
      const error = await releaseTableSession(tableUid);
      // S10: liberar mesa sem faturar cancela as contas abertas dela (senão
      // os pedidos ficariam presos na bill pela unique de bill_orders).
      // No-op no banco sem a migração 14.
      if (!error) await cancelOpenBill(tableUid);
      await panel.reloadTables();
      return error;
    };
    // P1: cancelar um pedido do salão (drawer do Caixa) - mesmo caminho de
    // status do KDS (`updateOrderStatus` + reload).
    const onPanelCancelOrder = async (id: string): Promise<string | null> => {
      const uid = panel.orders.find((order) => order.id === id)?.uid;
      if (!uid) return "Pedido não encontrado.";
      const error = await updateOrderStatus(uid, "cancelled");
      if (!error) await panel.reloadOrders();
      return error;
    };
    // P1: "Cancelar mesa" (migração 39 - pedidos + contas + sessão, atômico).
    const onPanelCancelTable = async (tableUid: string) => {
      const result = await cancelTable(tableUid);
      if (result.ok) await Promise.all([panel.reloadTables(), panel.reloadOrders()]);
      return result;
    };
    const onPanelTables = async (next: Table[]) => {
      const result = await syncTables(next, {
        restaurantId: restaurant.id,
        current: panel.tables,
        plan: restaurant.plan,
      });
      // `table_limit` abre o modal de upgrade; os demais codes caem no
      // alert() de sempre (D9 do spec S1).
      if (result?.code === "table_limit") setPlanLimitOpen(true);
      else notify(result ? result.message : null);
      await panel.reloadTables();
    };
    // D15 do S5: os pares de cross-sell só são gravados se o sync do produto
    // der certo - assim o insert do produto (novo id nasce no cliente) sempre
    // precede o dos pares e um erro de sync não deixa sugestão órfã. Fase 1
    // (item 1): os vínculos de adicional seguem a mesma ordem.
    const onPanelProducts = async (
      next: Product[],
      edit?: { productId: string; ids: string[]; extraIds?: string[] },
    ) => {
      if (subscriptionBlocked) return blockedAlert();
      const error = await syncProducts(next, {
        restaurantId: restaurant.id,
        current: panel.products,
        categories: panel.categories,
      });
      notify(error);
      if (!error && edit) {
        notify(
          await saveProductSuggestions({
            restaurantId: restaurant.id,
            productId: edit.productId,
            ids: edit.ids,
          }),
        );
        notify(
          await saveProductExtras({
            restaurantId: restaurant.id,
            productId: edit.productId,
            ids: edit.extraIds ?? [],
          }),
        );
      }
      await panel.reloadProducts();
    };
    const onPanelCategories = async (next: string[]) => {
      if (subscriptionBlocked) return blockedAlert();
      notify(
        await syncCategories(next, {
          restaurantId: restaurant.id,
          current: panel.categories,
        }),
      );
      await panel.reloadCategories();
      await panel.reloadProducts();
    };

    return (
      <div className="app-shell min-h-screen bg-[#f8f8f5] text-[#202a27] lg:flex">
        {sidebarOpen && (
          <button
            aria-label="Fechar menu"
            className="fixed inset-0 z-40 bg-black/40 lg:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}
        <aside
          className={`sidebar fixed inset-y-0 left-0 z-50 flex w-[252px] flex-col bg-[#18342d] text-white transition-transform duration-300 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
            sidebarOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <div className="flex h-[70px] items-center gap-2.5 border-b border-white/10 px-5">
            <img
              src="/images/logo.webp"
              alt=""
              aria-hidden="true"
              className="h-9 w-9 shrink-0 object-contain"
            />
            <span className="max-w-[130px] text-[17px] font-extrabold leading-[1.1] tracking-[-0.05em]">
              QR Mesa <span className="text-[#c8f179]">Cardápio</span>
            </span>
            <button
              className="ml-auto lg:hidden"
              aria-label="Fechar menu"
              onClick={() => setSidebarOpen(false)}
            >
              <X size={20} />
            </button>
          </div>
          {/* Clique na loja abre as Configurações (2026-10-28, pedido do dono:
              a "img" do menu vira atalho de configuração). */}
          <button
            onClick={() => {
              go("/app/config");
              setSidebarOpen(false);
            }}
            aria-label="Abrir configurações"
            title="Configurações"
            className="mx-4 mt-4 flex items-center gap-3 rounded-xl border border-white/10 bg-white/7 p-2.5 text-left transition-colors hover:bg-white/10"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#e8d9b9] text-[#725237]">
              <Store size={17} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold">{restaurant.name}</span>
              <span className="mt-0.5 block text-[11px] text-white/50">{planLabel}</span>
            </span>
            <ChevronDown size={14} className="text-white/50" />
          </button>
          {allMemberships.length > 1 && (
            <div className="mx-4 mt-2">
              <select
                aria-label="Trocar de restaurante"
                value={restaurant.id}
                onChange={(e) => {
                  const chosen = allMemberships.find((m) => m.restaurant.id === e.target.value);
                  if (!chosen) return;
                  setSupportRestaurantId(null);
                  setSupportMode(false);
                  setPreferredRestaurantId(chosen.restaurant.id);
                  setMembership(chosen);
                  setMembershipVersion((v) => v + 1);
                }}
                className="w-full rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-white outline-none"
              >
                {allMemberships.map((m) => (
                  <option key={m.restaurant.id} value={m.restaurant.id} className="text-[#18342d]">
                    {m.restaurant.name} ({roleLabel(m.role)})
                  </option>
                ))}
              </select>
            </div>
          )}
          {isSuperAdmin(session.user) && (
            <button
              type="button"
              onClick={() => {
                if (supportMode) {
                  setSupportRestaurantId(null);
                  setSupportMode(false);
                  setMembershipVersion((v) => v + 1);
                }
                go("/super-admin");
                setSidebarOpen(false);
              }}
              className="mx-4 mt-2 rounded-lg border border-[#c8f179]/40 bg-[#c8f179]/10 px-3 py-1.5 text-left text-[11px] font-bold text-[#c8f179] hover:bg-[#c8f179]/20"
            >
              {supportMode ? "← Sair do modo suporte" : "← Admin da plataforma"}
            </button>
          )}
          <nav
            className="sidebar-scroll mt-5 flex-1 overflow-y-auto px-3"
            aria-label="Navegação principal"
          >
            {groups.map((group) => {
              const items = navigation.filter(
                (item) => item.group === group && allowedSections.includes(item.id),
              );
              if (!items.length) return null;
              return (
                <div key={group} className="mb-5">
                  <p className="mb-1.5 px-4 text-[10px] font-bold tracking-[0.19em] text-white/60">
                    {group}
                  </p>
                  {items.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => {
                        setSection(item.id);
                        go(`/app/${item.id}`);
                        setSidebarOpen(false);
                      }}
                      className={`flex w-full items-center gap-3 rounded-xl px-4 py-2.5 text-left text-[14px] font-medium transition-colors ${
                        activeSection === item.id
                          ? "bg-[#c8f179] text-[#18342d] shadow-sm"
                          : "text-white/70 hover:bg-white/10 hover:text-white"
                      }`}
                    >
                      <item.icon size={19} strokeWidth={1.9} />{" "}
                      <span className="flex-1">{item.label}</span>
                      {item.id === "kitchen" && pending > 0 && (
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                            activeSection === item.id
                              ? "bg-[#18342d] text-white"
                              : "bg-[#df744e] text-white"
                          }`}
                        >
                          {pending}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              );
            })}
          </nav>
          {/* Rodapé do menu (2026-10-28, pedido do dono): sumiram os botões
              Configurações/Sair - o avatar vai pras Configurações e o ícone
              de sair ficou ao lado do nome (antes era um "?" que não fazia
              nada). */}
          <div className="flex items-center gap-3 border-t border-white/10 px-6 py-4">
            <button
              onClick={() => {
                go("/app/config");
                setSidebarOpen(false);
              }}
              aria-label="Abrir configurações"
              title="Configurações"
              className="flex min-w-0 flex-1 items-center gap-3 text-left"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#d9c1aa] text-xs font-bold text-[#463527]">
                {initials}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold">{userName}</span>
                <span className="block text-[11px] text-white/50">{roleLabel(role)}</span>
              </span>
            </button>
            <button
              onClick={logout}
              aria-label="Sair"
              title="Sair"
              className="shrink-0 rounded-lg p-2 text-white/45 transition-colors hover:bg-white/10 hover:text-white"
            >
              <LogOut size={17} strokeWidth={1.9} />
            </button>
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-30 flex h-[72px] items-center justify-between border-b border-[#e9eae5] bg-white/95 px-5 backdrop-blur-md md:px-9">
            <div className="flex items-center gap-3">
              <button
                className="mr-1 rounded-lg p-2 hover:bg-gray-100 lg:hidden"
                aria-label="Abrir menu"
                onClick={() => setSidebarOpen(true)}
              >
                <Menu size={21} />
              </button>
              <span className="hidden text-[13px] text-[#617460] sm:inline">{restaurant.name}</span>
              <span className="hidden text-[#d3d9d2] sm:inline">/</span>
              <span className="text-[13px] font-semibold text-[#26332d]">{current.label}</span>
            </div>
            <div className="flex items-center gap-3 sm:gap-5">
              <span className="hidden items-center gap-1.5 rounded-full bg-[#eaf6e4] px-3 py-1.5 text-[11px] font-semibold text-[#39704a] sm:flex">
                <span className={`h-1.5 w-1.5 rounded-full ${planDot}`} /> {planLabel}
              </span>
              <button
                aria-label={`Notificações${unread > 0 ? ` (${unread} não lidas)` : ""}`}
                onClick={() => setNotificationsOpen(true)}
                className="relative rounded-lg p-1.5 text-[#67726b] hover:bg-gray-100"
              >
                <Bell size={19} />
                {unread > 0 && (
                  <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#e86842] px-1 text-[9px] font-bold text-white ring-2 ring-white">
                    {unread > 9 ? "9+" : unread}
                  </span>
                )}
              </button>
              <div className="h-7 w-px bg-[#e8eae5]" />
              <button
                onClick={() => go("/app/config")}
                aria-label="Abrir configurações"
                title="Configurações"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#d9c1aa] text-[10px] font-bold text-[#463527] transition-transform hover:scale-105"
              >
                {initials}
              </button>
            </div>
          </header>
          <main
            id="conteudo"
            tabIndex={-1}
            className={`px-5 pb-16 pt-8 md:px-9 md:pt-10 ${
              customerPage ? "min-h-[calc(100vh-72px)]" : ""
            }`}
            style={customerPageStyle}
          >
            {/* Fase 1 (item 3): chamadas de garçom/conta - fixo no topo e
                presente em todas as seções. `waiterCalls` null = banco sem a
                migração 29 e o componente nem monta. */}
            {panel.waiterCalls && (
              <WaiterCallBanner calls={panel.waiterCalls} onAttend={handleAttendWaiterCall} />
            )}
            {/* Modo consulta (spec 2026-10-18): assinatura bloqueada não derruba
                mais o painel - o banner no topo é o caminho de reativação. */}
            {(subscription === "vencido" || subscription === "suspenso") &&
              !planBannerDismissed && (
                <PlanBlockedBanner
                  state={subscription}
                  plan={restaurant.plan}
                  note={verifyNote}
                  onSubscribe={subscribeThenCheckout}
                  onVerify={verifyThenRefresh}
                  onDismiss={() => setPlanBannerDismissed(true)}
                />
              )}
            {subscription === "trial" && trialDays !== null && (
              <div className="mb-5 flex flex-col gap-3 rounded-xl border border-[#f0e2bd] bg-[#fff8e8] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[12.5px] font-semibold leading-5 text-[#7a5c1e]">
                  {trialDays > 1
                    ? `Seu teste termina em ${trialDays} dias`
                    : trialDays === 1
                      ? "Seu teste termina amanhã"
                      : "Seu teste termina hoje"}
                </p>
                <button
                  onClick={() => go("/planos")}
                  className="shrink-0 self-start rounded-lg border border-[#e2c98a] bg-white px-3.5 py-1.5 text-[12px] font-bold text-[#7a5c1e] hover:bg-[#fffcf4] sm:self-auto"
                >
                  Ver planos
                </button>
              </div>
            )}
            {panel.loading ? (
              <div className="rounded-2xl border border-[#e8ece5] bg-white p-10 text-[13px] text-[#7f8f82]">
                Carregando dados do restaurante...
              </div>
            ) : (
              <Suspense
                fallback={
                  <div className="rounded-2xl border border-[#e8ece5] bg-white p-10 text-[13px] text-[#7f8f82]">
                    Carregando painel...
                  </div>
                }
              >
                {activeSection === "cardapio" && (
                  <MenuStudio
                    restaurant={restaurant}
                    products={panel.products}
                    categories={panel.categories.map((category) => category.name)}
                    tables={salaoTables}
                    canEdit={(role === "dono" || role === "gerente") && !subscriptionBlocked}
                    go={go}
                    onSaved={() => setMembershipVersion((value) => value + 1)}
                  />
                )}
                {activeSection === "customer" &&
                  (previewTables.length === 0 ? (
                    <TablePicker
                      tables={[]}
                      emptyText="Nenhuma mesa ativa no momento. Cadastre uma mesa para ver a experiência do cliente."
                      action={{ label: "Cadastrar mesa", onClick: () => go("/app/cashier") }}
                      accent={restaurant.theme_color}
                      style={restaurant.theme}
                    />
                  ) : (
                    <Customer
                      table={panelTable}
                      products={panel.products}
                      orders={panel.orders}
                      name={demoName}
                      setName={setDemoName}
                      onOrder={onPanelOrder}
                      planBlocked={subscriptionBlocked}
                      extras={panel.extras}
                      restaurantName={restaurant.name}
                      accent={restaurant.theme_color}
                      style={restaurant.theme}
                      suggestions={panel.suggestions}
                      publicUrl={menuUrl(restaurant.slug)}
                      embedded
                    />
                  ))}
                {activeSection === "kitchen" && (
                  <Kitchen
                    orders={panel.orders}
                    onUpdate={onPanelUpdate}
                    restaurantName={restaurant.name}
                    printSettings={restaurant.print_settings}
                    onPrintSettings={onPrintSettings}
                    onConfirm={onPanelConfirm}
                  />
                )}
                {activeSection === "cashier" && (
                  <Cashier
                    orders={panel.orders}
                    tables={panel.tables}
                    onTables={onPanelTables}
                    onPay={onPanelPay}
                    onRegisterPayment={onRegisterPayment}
                    restaurantId={restaurant.id}
                    paymentConfig={paymentConfig}
                    canDiscount={role === "dono" || role === "gerente"}
                    planBlocked={subscriptionBlocked}
                    qrPrefix={qrPrefix}
                    restaurantName={restaurant.name}
                    qrStyle={restaurant.qr_style}
                    logoUrl={restaurant.logo_url}
                    plan={restaurant.plan}
                    go={go}
                    pins={panel.pins}
                    onRegeneratePin={onRegeneratePin}
                    onRelease={onReleaseSession}
                    onCancelOrder={onPanelCancelOrder}
                    onCancelTable={onPanelCancelTable}
                    products={panel.products}
                    categories={panel.categories.map((category) => category.name)}
                    extras={panel.extras}
                    onStaffOrder={onStaffOrder}
                    onCounterSale={onCounterSale}
                    onReloadOrders={panel.reloadOrders}
                    machineEnabled={machineEnabled}
                  />
                )}
                {/* P3: delivery/retirada é seção própria - o Caixa ficou só
                    com Salão + Balcão. */}
                {activeSection === "delivery" && (
                  <DeliveryOrders
                    restaurantId={restaurant.id}
                    orders={panel.deliveryOrders}
                    onUpdate={onPanelDeliveryUpdate}
                    onPrint={onPrintDeliveryOrder}
                  />
                )}
                {activeSection === "garcom" && (
                  <Garcom
                    tables={salaoTables}
                    orders={panel.orders}
                    products={panel.products}
                    categories={panel.categories.map((category) => category.name)}
                    extras={panel.extras}
                    restaurantName={restaurant.name}
                    accent={restaurant.theme_color}
                    planBlocked={subscriptionBlocked}
                    plan={restaurant.plan}
                    go={go}
                    onStaffOrder={onStaffOrder}
                  />
                )}
                {activeSection === "fechamento" && (
                  <Closing
                    restaurantId={restaurant.id}
                    restaurantName={restaurant.name}
                    orders={panel.orders}
                    tables={salaoTables}
                    paymentConfig={paymentConfig}
                    canDiscount={role === "dono" || role === "gerente"}
                    onPay={onPanelPay}
                    onRegisterPayment={onRegisterPayment}
                    onRelease={onReleaseSession}
                    reloadOrders={panel.reloadOrders}
                    go={go}
                    role={role}
                  />
                )}
                {activeSection === "financeiro" && (
                  <Finance
                    restaurantId={restaurant.id}
                    restaurantName={restaurant.name}
                    selfId={session.user.id}
                    go={go}
                  />
                )}
                {activeSection === "manager" && (
                  <Manager
                    products={panel.products}
                    categories={panel.categories.map((category) => category.name)}
                    tables={salaoTables}
                    suggestions={panel.suggestions}
                    menuExtras={panel.extras}
                    onProducts={onPanelProducts}
                    onCategories={onPanelCategories}
                    restaurantId={restaurant.id}
                    selfId={session.user.id}
                    slug={restaurant.slug}
                    qrPrefix={qrPrefix}
                    canManageTeam={role === "dono" && !subscriptionBlocked}
                    planBlocked={subscriptionBlocked}
                    restaurantName={restaurant.name}
                    logoUrl={restaurant.logo_url}
                    accent={restaurant.theme_color}
                    qrStyle={restaurant.qr_style}
                    onQrStyle={async (style) => {
                      if (subscriptionBlocked) return blockedAlert();
                      const error = await updateRestaurantBrand({
                        restaurantId: restaurant.id,
                        qrStyle: style,
                      });
                      notify(error);
                      if (!error) setMembershipVersion((value) => value + 1);
                    }}
                    security={restaurant.security_settings}
                    onSecurity={onSecuritySettings}
                    canManagePayments={role === "dono" || role === "gerente"}
                    paymentConfig={paymentConfig}
                    onPaymentConfig={onPaymentConfig}
                    issuer={restaurant.issuer}
                    onIssuer={onIssuer}
                    go={go}
                  />
                )}
                {activeSection === "notificacoes" && (
                  <NotificationsPage
                    orders={panel.orders}
                    readIds={readNotifications}
                    onRead={markRead}
                    onReadAll={markAllRead}
                    onNavigate={go}
                  />
                )}
              </Suspense>
            )}
          </main>
          <NotificationsModal
            open={notificationsOpen}
            onClose={() => setNotificationsOpen(false)}
            orders={panel.orders}
            readIds={readNotifications}
            onRead={markRead}
            onReadAll={markAllRead}
            onNavigate={go}
          />
          <PlanLimitModal open={planLimitOpen} onClose={() => setPlanLimitOpen(false)} go={go} />
          {planCheckoutNode}
        </div>
      </div>
    );
  }

  const publicSitePath = isQrVisit
    ? "/404"
    : isUnknownPrivate
      ? "/pagina-nao-encontrada"
      : isCustomHost && customDomain.slug
        ? path === "/" || path === ""
          ? `/${customDomain.slug}`
          : path.startsWith(`/${customDomain.slug}`)
            ? path
            : `/${customDomain.slug}${path}`
        : path;

  return (
    <>
      <PublicSite
        path={publicSitePath}
        go={go}
        products={products}
        authApi={authApi}
        purchase={landingPurchase}
      />
      {/* Checkout transparente (spec 2026-10-23; 2026-10-28: landing, banner
          e Settings abrem o MESMO modal - nó compartilhado planCheckoutNode). */}
      {planCheckoutNode}
    </>
  );
}
