import { Plus, Utensils, AlertCircle, Crown } from "lucide-react";
import { StaffOrderModal } from "./Cashier";
import { useState, useMemo } from "react";
import { Heading } from "./PanelUi";
import {
  money,
  type Order,
  type OrderItem,
  type Product,
  type CatalogExtra,
  type Table,
} from "./data";
import { toast } from "./lib/toast";
import { planFeatureEnabled } from "./lib/planMatrix";

type GarcomProps = {
  tables: Table[];
  orders: Order[];
  products: Product[];
  categories: string[];
  extras: CatalogExtra[];
  restaurantName: string;
  accent: string;
  planBlocked: boolean;
  /** Plano contratado - o pedido pelo garçom é exclusivo do Profissional. */
  plan?: string;
  go: (path: string) => void;
  onStaffOrder: (table: number, order: Order) => Promise<string | null>;
};

export default function Garcom({
  tables,
  orders,
  products,
  categories,
  extras,
  restaurantName,
  accent,
  planBlocked,
  plan = "basico",
  go,
  onStaffOrder,
}: GarcomProps) {
  const activeTables = tables.filter((t) => t.active);
  const [openTable, setOpenTable] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Gate de plano (Fase 2 / D5): pedido de equipe só no Profissional.
  // A mesma matriz que a landing mostra - o servidor valida de novo na RPC.
  const staffOrderAllowed = planFeatureEnabled(plan, "staff_order");
  const blocked = planBlocked || !staffOrderAllowed;

  // Agrupa pedidos por mesa (só status "received", "preparing", "ready" = abertos)
  const ordersByTable = useMemo(() => {
    const map = new Map<number, Order[]>();
    for (const order of orders) {
      if (["received", "preparing", "ready"].includes(order.status)) {
        const arr = map.get(order.table) ?? [];
        arr.push(order);
        map.set(order.table, arr);
      }
    }
    return map;
  }, [orders]);

  const handleOpenModal = (tableNumber: number) => {
    setOpenTable(tableNumber);
  };

  const handleSubmitOrder = async (name: string, items: OrderItem[]) => {
    if (!openTable) return "Mesa não selecionada.";
    setSubmitting(true);
    try {
      const now = Date.now();
      const order: Order = {
        id: crypto.randomUUID(),
        table: openTable,
        name,
        phone: "",
        items,
        status: "received",
        createdAt: now,
      };
      const error = await onStaffOrder(openTable, order);
      if (!error) {
        toast("Pedido enviado à cozinha", "success");
      }
      return error;
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseModal = () => {
    setOpenTable(null);
  };

  if (!activeTables.length) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-10 text-center bg-white rounded-2xl border border-[#edf0ea]">
        <Utensils className="w-12 h-12 text-[#c5d3b8] mx-auto mb-4" />
        <h2 className="text-[22px] font-bold text-[#1e3d2c] mb-2">Nenhuma mesa ativa</h2>
        <p className="text-[13px] text-[#7f8f82] max-w-xs mb-6">
          Cadastre mesas no painel para começar a receber pedidos pelo garçom.
        </p>
        <button onClick={() => go("/app/cashier")} className="btn-primary">
          <Plus size={16} className="mr-2" /> Cadastrar mesa
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full gap-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <Heading
            eyebrow="GARÇOM"
            title="Pedidos do Garçom"
            description={`${restaurantName} - ${activeTables.length} mesa${activeTables.length !== 1 ? "s" : ""} ativa${activeTables.length !== 1 ? "s" : ""}`}
          />
        </div>
        {blocked && (
          <div className="rounded-lg bg-[#fff5e6] border border-[#f5e0b8] px-3 py-2 text-[11px] text-[#8b6b1e]">
            <AlertCircle size={14} className="inline mr-1" />
            {planBlocked
              ? "Assinatura bloqueada - assine para religar o cardápio e voltar a editar."
              : "Plano Básico não permite pedidos da equipe."}{" "}
            <a
              href="#"
              onClick={(e) => {
                e.preventDefault();
                go("/app/settings");
              }}
              className="underline"
            >
              {planBlocked ? "Assinar" : "Faça upgrade"}
            </a>{" "}
            {planBlocked ? "para voltar a editar." : "para o Profissional."}
          </div>
        )}
      </div>

      {/* Lista de mesas */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {activeTables.map((table) => {
          const tableOrders = ordersByTable.get(table.id) ?? [];
          const totalOpen = tableOrders.reduce(
            (sum, o) => sum + o.items.reduce((s, item) => s + item.price * item.quantity, 0),
            0,
          );
          const hasOpenOrders = tableOrders.length > 0;

          return (
            <button
              key={table.id}
              onClick={() => handleOpenModal(table.id)}
              disabled={blocked || submitting}
              className={`
                relative flex flex-col p-4 rounded-2xl border transition-all
                ${
                  hasOpenOrders
                    ? "border-[#8dbf4c] bg-[#f5faf0]"
                    : "border-[#edf0ea] bg-white hover:border-[#d9e4d0]"
                }
                ${blocked || submitting ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}
              `}
              style={{ borderColor: hasOpenOrders ? accent : undefined }}
            >
              <div className="flex items-start justify-between mb-3">
                <div>
                  <p className="eyebrow text-[#8dbf4c]">MESA</p>
                  <h3 className="text-[28px] font-extrabold tracking-tight text-[#1e3d2c]">
                    {String(table.id).padStart(2, "0")}
                  </h3>
                </div>
                {hasOpenOrders && (
                  <span className="rounded-full bg-[#8dbf4c] px-2 py-0.5 text-[10px] font-bold text-white">
                    {tableOrders.length} pedido{tableOrders.length !== 1 ? "s" : ""}
                  </span>
                )}
              </div>

              {hasOpenOrders ? (
                <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                  {tableOrders.slice(0, 3).map((order) => (
                    <div
                      key={order.id}
                      className="flex items-center justify-between text-[12px] bg-white rounded-xl p-2 border border-[#edf0ea]"
                    >
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-[#1e3d2c] truncate">{order.name}</p>
                        <p className="text-[#7f8f82]">
                          {order.items.length} item{order.items.length !== 1 ? "s" : ""} -{" "}
                          {money(
                            order.items.reduce((s, item) => s + item.price * item.quantity, 0),
                          )}
                        </p>
                      </div>
                      <span
                        className={`
                        ml-2 rounded-full px-2 py-0.5 text-[10px] font-medium
                        ${
                          order.status === "received"
                            ? "bg-blue-100 text-blue-800"
                            : order.status === "preparing"
                              ? "bg-yellow-100 text-yellow-800"
                              : "bg-green-100 text-green-800"
                        }
                      `}
                      >
                        {order.status === "received" && "Recebido"}
                        {order.status === "preparing" && "Preparando"}
                        {order.status === "ready" && "Pronto"}
                      </span>
                    </div>
                  ))}
                  {tableOrders.length > 3 && (
                    <p className="text-center text-[11px] text-[#7f8f82] py-1">
                      +{tableOrders.length - 3} mais...
                    </p>
                  )}
                </div>
              ) : (
                <div className="flex-1 flex items-center justify-center text-[#c5d3b8] py-6">
                  <Utensils className="w-10 h-10 opacity-50" />
                </div>
              )}

              <div className="mt-3 flex items-center justify-between text-[11px] text-[#7f8f82]">
                <span>{totalOpen > 0 ? `Aberto: ${money(totalOpen)}` : "Sem pedidos"}</span>
                {!blocked && !submitting && (
                  <span className="flex items-center gap-1 text-[#8dbf4c] font-medium">
                    <Plus size={14} /> Novo pedido
                  </span>
                )}
                {!staffOrderAllowed && !planBlocked && (
                  <span className="flex items-center gap-1 text-[#8b6b1e] font-medium">
                    <Crown size={13} /> Exclusivo do Profissional
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Modal do pedido */}
      {openTable && (
        <StaffOrderModal
          table={openTable}
          products={products}
          categories={categories}
          extras={extras}
          onClose={handleCloseModal}
          onSubmit={handleSubmitOrder}
        />
      )}
    </div>
  );
}
