// P3: seção "Delivery & retirada" do painel - a gestão dos pedidos de
// delivery saiu do Caixa & mesas (que ficou com Salão + Balcão) e virou aba
// própria da barra lateral.
//
// O status segue a máquina da migração 31 (`delivery_update_status`):
//   received (online aguardando pagamento) → confirmed (cozinha; dinheiro na
//   entrega já NASCE confirmed) → preparing → ready → dispatched → delivered;
//   cancelamento de qualquer estado menos "cancelled" (entregue só a posterior).
// A cadeia antiga do Caixa mandava received→preparing direto, que a máquina
// RECUSA - aqui cada botão é a transição válida do estado atual.
import { useEffect, useState } from "react";
import { ArrowRight, Bike, Printer, Truck, X } from "lucide-react";
import { money, type Order } from "./data";
import {
  assignDeliveryDriver,
  fetchDeliveryDrivers,
  type DeliveryDriver,
} from "./lib/restaurantOps";

type Props = {
  restaurantId?: string;
  orders: Order[];
  onUpdate?: (orderId: string, newStatus: string) => Promise<void>;
  onPrint?: (order: Order) => void;
};

// Próxima transição VÁLIDA de cada estado (a máquina da 31 não aceita pulos).
const NEXT_STEP: Record<string, { to: string; label: string } | undefined> = {
  received: { to: "confirmed", label: "Confirmar pagamento" },
  confirmed: { to: "preparing", label: "Iniciar preparo" },
  preparing: { to: "ready", label: "Marcar pronto" },
  ready: { to: "dispatched", label: "Saiu para entrega" },
  dispatched: { to: "delivered", label: "Marcar entregue" },
};

const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  received: { label: "Aguardando pagamento", className: "bg-blue-100 text-blue-800" },
  confirmed: { label: "Confirmado", className: "bg-indigo-100 text-indigo-800" },
  preparing: { label: "Preparando", className: "bg-yellow-100 text-yellow-800" },
  ready: { label: "Pronto", className: "bg-green-100 text-green-800" },
  dispatched: { label: "Saiu para entrega", className: "bg-purple-100 text-purple-800" },
  delivered: { label: "Entregue", className: "bg-gray-100 text-gray-800" },
  cancelled: { label: "Cancelado", className: "bg-red-100 text-red-800" },
};

export default function DeliveryOrders({ restaurantId, orders, onUpdate, onPrint }: Props) {
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  const [drivers, setDrivers] = useState<DeliveryDriver[]>([]);
  const [assignedDrivers, setAssignedDrivers] = useState<Record<string, string>>({});
  const [driverNotice, setDriverNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!restaurantId) return;
    let cancelled = false;
    void fetchDeliveryDrivers(restaurantId).then((rows) => {
      if (!cancelled) setDrivers(rows.filter((d) => d.active));
    });
    return () => {
      cancelled = true;
    };
  }, [restaurantId]);

  const handleAssignDriver = async (orderId: string, driverId: string) => {
    setDriverNotice(null);
    const chosen = drivers.find((d) => d.id === driverId) ?? null;
    const err = await assignDeliveryDriver(orderId, chosen);
    if (err) {
      setDriverNotice(`${err} (confira se a migração 45 foi aplicada no Supabase).`);
      return;
    }
    setAssignedDrivers((prev) => ({ ...prev, [orderId]: driverId }));
  };

  // Tique de 30s para a idade do pedido (mesmo ritmo do KDS).
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const act = async (order: Order, newStatus: string, confirmLabel?: string) => {
    if (!onUpdate || busy) return;
    if (confirmLabel && !window.confirm(confirmLabel)) return;
    setBusy(order.id);
    await onUpdate(order.id, newStatus);
    setBusy(null);
  };

  const openCount = orders.filter(
    (order) => order.status !== "delivered" && order.status !== "cancelled",
  ).length;

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#9aa59a]">
            OPERAÇÃO / DELIVERY
          </span>
          <h1 className="mt-1 text-[22px] font-extrabold tracking-[-0.04em] text-[#25382c]">
            Delivery
          </h1>
          <p className="mt-1 max-w-[560px] text-[12px] leading-5 text-[#8c968e]">
            Pedidos do cardápio de delivery da sua página. Online (MP) confirma sozinho quando o
            pagamento cai; dinheiro na entrega já nasce confirmado.
          </p>
        </div>
        <span className="rounded-full bg-[#eef4ea] px-3 py-1.5 text-[11px] font-bold text-[#3f5c46]">
          {openCount} em aberto
        </span>
      </div>

      {driverNotice && (
        <p
          role="status"
          className="mb-4 rounded-xl border border-[#f0d6c9] bg-[#fff7f4] px-3 py-2 text-[12px] font-semibold text-[#b0543c]"
        >
          {driverNotice}
        </p>
      )}

      {orders.length ? (
        <div className="space-y-4">
          {orders.map((order) => {
            const next = NEXT_STEP[order.status];
            const badge = STATUS_BADGE[order.status] ?? STATUS_BADGE.received;
            const cancellable = order.status !== "delivered" && order.status !== "cancelled";
            return (
              <article
                key={order.id}
                className="rounded-xl border border-[#e6ebe4] bg-white p-4 shadow-sm"
              >
                <div className="mb-3 flex items-start justify-between">
                  <div className="flex items-center gap-2">
                    <Truck size={16} className="text-[#1e4433]" />
                    <span className="font-bold text-[#1e4433]">
                      {order.deliveryType === "takeout" ? "Retirada" : "Delivery"}
                    </span>
                    {order.zoneName && (
                      <span className="rounded bg-[#1e4433] px-2 py-0.5 text-[10px] font-bold text-white">
                        {order.zoneName}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-md px-2 py-1 text-[10px] font-bold ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                    <span className="text-[11px] text-[#9ba59c]">
                      {Math.max(1, Math.floor((now - order.createdAt) / 60000))} min
                    </span>
                  </div>
                </div>
                <div className="flex items-start justify-between">
                  <div>
                    <p className="font-bold text-[#25382c]">{order.name}</p>
                    <p className="mt-1 text-[10px] text-[#9ba59c]">Pedido #{order.id}</p>
                  </div>
                  {order.address && (
                    <p className="mt-1 max-w-[320px] text-right text-[11px] leading-4 text-[#9ba59c]">
                      {order.address}
                    </p>
                  )}
                </div>
                <div className="mt-3 space-y-2 border-t border-[#e4e9e0] pt-3">
                  {order.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex justify-between gap-3 text-[11px] text-[#7b887e]"
                    >
                      <span>
                        {item.quantity}x {item.name}
                        {item.extras.length > 0 && ` · ${item.extras.join(", ")}`}
                        {item.note && ` - obs: ${item.note}`}
                      </span>
                      <span>{money(item.price * item.quantity)}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-[#e4e9e0] pt-3">
                  <span className="text-[12px] font-bold text-[#1f3b2a]">
                    {order.paymentType === "online" ? "Online (MP)" : "Dinheiro"}
                    {order.paymentType === "cash" && order.changeForCents ? (
                      <span className="ml-2 text-[11px] text-[#89958a]">
                        Troco: {money(order.changeForCents / 100)}
                      </span>
                    ) : null}
                  </span>
                  <strong className="text-[15px] font-extrabold text-[#1f3b2a]">
                    {money(order.total ?? 0)}
                  </strong>
                </div>
                {drivers.length > 0 && order.status !== "cancelled" && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#e4e9e0] pt-3">
                    <Bike size={14} className="text-[#55715a]" />
                    <label
                      htmlFor={`driver-${order.id}`}
                      className="text-[11px] font-bold text-[#55715a]"
                    >
                      Entregador:
                    </label>
                    <select
                      id={`driver-${order.id}`}
                      value={assignedDrivers[order.id] ?? ""}
                      onChange={(e) => void handleAssignDriver(order.id, e.target.value)}
                      className="h-8 rounded-lg border border-[#dfe6dc] bg-white px-2 text-[11px] font-semibold text-[#1f3b2a] outline-none focus:border-[#3f7a58]"
                    >
                      <option value="">Não atribuído</option>
                      {drivers.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} ({money(d.feePerDeliveryCents / 100)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {(next || cancellable) && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {next && (
                      <button
                        type="button"
                        disabled={busy === order.id}
                        onClick={() => void act(order, next.to)}
                        className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#1e4433] px-3 py-2 text-[12px] font-bold text-white hover:bg-[#265540] disabled:opacity-50"
                      >
                        {next.label} <ArrowRight size={14} className="ml-1" />
                      </button>
                    )}
                    {cancellable && (
                      <button
                        type="button"
                        disabled={busy === order.id}
                        onClick={() =>
                          void act(
                            order,
                            "cancelled",
                            `Cancelar o pedido #${order.id}? A cozinha para de preparar.`,
                          )
                        }
                        className="flex items-center justify-center gap-2 rounded-lg border border-[#f0d6c9] bg-white px-3 py-2 text-[12px] font-bold text-[#b0543c] hover:bg-[#fff7f4] disabled:opacity-50"
                      >
                        <X size={14} /> Cancelar
                      </button>
                    )}
                    {onPrint && (
                      <button
                        type="button"
                        onClick={() => onPrint(order)}
                        className="flex items-center justify-center gap-2 rounded-lg border border-[#e2e8de] bg-white px-3 py-2 text-[12px] font-bold text-[#55715a] hover:bg-[#f4f8f2]"
                      >
                        <Printer size={14} /> Imprimir
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <div className="empty-state flex flex-col items-center justify-center gap-3 py-12">
          <Truck size={22} className="text-[#a9b5a8]" />
          <p className="text-[13px] text-[#849287]">Nenhum pedido de delivery no momento.</p>
          <p className="text-[11px] text-[#a9b5a8]">
            Os pedidos do cardápio de delivery da página do restaurante aparecem aqui.
          </p>
        </div>
      )}
    </div>
  );
}
