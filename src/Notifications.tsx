import { useEffect, useState } from "react";
import { Bell, ChefHat, ChevronRight, Clock3, Store, Truck, X } from "lucide-react";
import { money, orderTotal, type Order, type Status } from "./data";

type Props = {
  orders: Order[];
  readIds: string[];
  onRead: (id: string) => void;
  onReadAll: () => void;
  onNavigate: (path: string) => void;
};

const STATUS_META: Record<Status, { label: string; dot: string; chip: string }> = {
  received: { label: "Novo pedido", dot: "bg-[#e7ac40]", chip: "bg-[#fff3da] text-[#ad7523]" },
  preparing: { label: "Em preparo", dot: "bg-[#6d9dd3]", chip: "bg-[#e9f2fb] text-[#608abd]" },
  ready: { label: "Pronto", dot: "bg-[#69b97d]", chip: "bg-[#e7f5e9] text-[#398450]" },
  paid: { label: "Pago", dot: "bg-[#69b97d]", chip: "bg-[#e7f5e9] text-[#398450]" },
  cancelled: { label: "Cancelado", dot: "bg-[#e74c3c]", chip: "bg-[#fdeaea] text-[#c0392b]" },
  confirmed: { label: "Confirmado", dot: "bg-[#e7ac40]", chip: "bg-[#fff3da] text-[#ad7523]" },
  dispatched: {
    label: "Saiu para entrega",
    dot: "bg-[#9b59b6]",
    chip: "bg-[#f3e8fc] text-[#8e44ad]",
  },
  delivered: { label: "Entregue", dot: "bg-[#69b97d]", chip: "bg-[#e7f5e9] text-[#398450]" },
};

const ago = (timestamp: number) => {
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60000));
  if (minutes < 1) return "agora";
  if (minutes < 60) return `há ${minutes} min`;
  return `há ${Math.floor(minutes / 60)}h`;
};

// Onde cada notificação deve cair: delivery/retirada tem seção própria (P3 -
// a cozinha e o caixa não gerenciam delivery); no salão, pedido novo/preparo
// vai para a cozinha e o pronto já pode ser cobrado no caixa (comanda).
const primaryTarget = (order: Order) => {
  if (order.deliveryType) {
    return { path: "/app/delivery", label: "Ver no delivery", icon: Truck };
  }
  return order.status === "ready"
    ? { path: "/app/cashier", label: "Abrir comanda", icon: Store }
    : { path: "/app/kitchen", label: "Ver na cozinha", icon: ChefHat };
};

export function unreadCount(orders: Order[], readIds: string[]) {
  return orders.filter((order) => !readIds.includes(order.id)).length;
}

function NotificationItem({
  order,
  read,
  onRead,
  onNavigate,
}: {
  order: Order;
  read: boolean;
  onRead: () => void;
  onNavigate: (path: string) => void;
}) {
  const target = primaryTarget(order);
  return (
    <li
      className={`rounded-xl border p-4 transition-colors ${
        read ? "border-[#eef1ec] bg-white" : "border-[#f0e2c4] bg-[#fffaf1]"
      }`}
    >
      <div className="flex items-start gap-3">
        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${STATUS_META[order.status].dot}`} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[13px] font-bold text-[#2c3f33]">
              {/* Delivery/retirada NÃO tem mesa (delivery_orders nem tem
                  table_id) - nunca escrever "Mesa 00" para eles. */}
              {order.deliveryType
                ? order.deliveryType === "takeout"
                  ? "Retirada"
                  : "Delivery"
                : order.table === 0
                  ? "Balcão"
                  : `Mesa ${String(order.table).padStart(2, "0")}`}{" "}
              - {order.name}
            </p>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS_META[order.status].chip}`}
            >
              {STATUS_META[order.status].label}
            </span>
          </div>
          <p className="mt-1 flex items-center gap-1.5 text-[11px] text-[#93a094]">
            <Clock3 size={12} /> Pedido #{order.id} · {ago(order.createdAt)}
          </p>
          <p className="mt-2 truncate text-[11px] text-[#7c8a7e]">
            {order.items.map((item) => `${item.quantity}x ${item.name}`).join(" · ")}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                onRead();
                onNavigate(target.path);
              }}
              className="btn-primary min-h-[34px] rounded-lg px-3 text-[11px]"
            >
              <target.icon size={13} /> {target.label}
            </button>
            <button
              onClick={() => {
                onRead();
                onNavigate("/app/cashier");
              }}
              className="rounded-lg border border-[#e5eae2] px-3 py-1.5 text-[11px] font-bold text-[#5c7a62] hover:bg-[#f4f8f1]"
            >
              Comanda da mesa
            </button>
            <span className="ml-auto text-[11px] font-bold text-[#3d6b4a]">
              {money(orderTotal(order))}
            </span>
          </div>
        </div>
      </div>
    </li>
  );
}

export function NotificationsModal({
  open,
  onClose,
  orders,
  readIds,
  onRead,
  onReadAll,
  onNavigate,
}: Props & { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  const navigate = (path: string) => {
    onClose();
    onNavigate(path);
  };
  const sorted = [...orders].sort((a, b) => {
    const weight = (order: Order) =>
      order.status === "received" ? 0 : order.status === "preparing" ? 1 : 2;
    return weight(a) - weight(b) || b.createdAt - a.createdAt;
  });
  const unread = unreadCount(orders, readIds);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#10251b]/45 p-4 pt-[90px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Notificações"
        className="flex max-h-[75vh] w-full max-w-[440px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#edf0ea] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#edf5e8] text-[#41704a]">
              <Bell size={17} />
            </span>
            <div>
              <h2 className="text-[14px] font-extrabold text-[#26382d]">Notificações</h2>
              <p className="text-[11px] text-[#617460]">
                {unread > 0 ? `${unread} não lida(s)` : "Tudo em dia"}
              </p>
            </div>
          </div>
          <button
            aria-label="Fechar notificações"
            onClick={onClose}
            className="rounded-lg p-2 hover:bg-gray-100"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {sorted.length === 0 ? (
            <div className="empty-state py-10">
              Nenhuma notificação. Os pedidos das mesas aparecem aqui em tempo real.
            </div>
          ) : (
            <ul className="space-y-3">
              {sorted.slice(0, 20).map((order) => (
                <NotificationItem
                  key={order.id}
                  order={order}
                  read={readIds.includes(order.id)}
                  onRead={() => onRead(order.id)}
                  onNavigate={navigate}
                />
              ))}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[#edf0ea] px-5 py-3.5">
          <button
            onClick={onReadAll}
            disabled={!unread}
            className="text-[11px] font-bold text-[#5c7a62] hover:underline"
          >
            Marcar todas como lidas
          </button>
          <button
            onClick={() => navigate("/app/notificacoes")}
            className="flex items-center gap-1 text-[11px] font-bold text-[#315e40] hover:underline"
          >
            Ver página de notificações <ChevronRight size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}

const FILTERS = [
  { id: "all", label: "Todas" },
  { id: "received", label: "Novas" },
  { id: "preparing", label: "Em preparo" },
  { id: "ready", label: "Prontas" },
] as const;

export function NotificationsPage({ orders, readIds, onRead, onReadAll, onNavigate }: Props) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["id"]>("all");
  const visible = orders
    .filter((order) => filter === "all" || order.status === filter)
    .sort((a, b) => b.createdAt - a.createdAt);
  const unread = unreadCount(orders, readIds);

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">OPERAÇÃO / ALERTAS</p>
          <h1 className="page-title mt-2">Notificações</h1>
          <p className="mt-2 text-[13px] text-[#8c968e]">
            Pedidos das mesas em tempo real. Clique em uma notificação para ir direto à página que
            cuida dela.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={onReadAll} disabled={!unread} className="btn-secondary">
            Marcar todas como lidas
          </button>
          <span className="inline-flex items-center gap-2 rounded-full bg-[#eaf6e4] px-4 py-2 text-[11px] font-semibold text-[#39704a]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#61b770]" /> Tempo real
          </span>
        </div>
      </div>

      <div className="mb-5 flex flex-wrap gap-2">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            onClick={() => setFilter(item.id)}
            className={`rounded-full border px-4 py-2 text-[11px] font-bold transition-colors ${
              filter === item.id
                ? "border-[#315e40] bg-[#315e40] text-white"
                : "border-[#dfe6dc] bg-white text-[#7e897f] hover:border-[#b9c8ba]"
            }`}
          >
            {item.label}
            {item.id !== "all" && orders.some((order) => order.status === item.id) ? (
              <span className="ml-1.5 opacity-70">
                {orders.filter((order) => order.status === item.id).length}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="empty-state">Nenhuma notificação neste filtro.</div>
      ) : (
        <ul className="space-y-3">
          {visible.map((order) => (
            <NotificationItem
              key={order.id}
              order={order}
              read={readIds.includes(order.id)}
              onRead={() => onRead(order.id)}
              onNavigate={onNavigate}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
