// Painel de gestão de entregadores / motoboys (migração 45).
import { useEffect, useState } from "react";
import { Bike, Plus, Trash2 } from "lucide-react";
import { money } from "./data";
import {
  deleteDeliveryDriver,
  fetchDeliveryDrivers,
  saveDeliveryDriver,
  type DeliveryDriver,
} from "./lib/restaurantOps";

export default function DriversPanel({
  restaurantId,
  disabled = false,
}: {
  restaurantId: string;
  disabled?: boolean;
}) {
  const [drivers, setDrivers] = useState<DeliveryDriver[]>([]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [vehicle, setVehicle] = useState("Moto");
  const [fee, setFee] = useState("7.00");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    setDrivers(await fetchDeliveryDrivers(restaurantId));
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || disabled) return;
    setBusy(true);
    setNotice(null);
    const err = await saveDeliveryDriver({
      restaurantId,
      name,
      phone,
      vehicle,
      feePerDeliveryCents: Math.round((Number(fee.replace(",", ".")) || 0) * 100),
      active: true,
    });
    setBusy(false);
    if (err) {
      setNotice(`${err} (confira se a migração 45 foi aplicada no Supabase).`);
      return;
    }
    setName("");
    setPhone("");
    setNotice("Entregador cadastrado!");
    void load();
  };

  const handleToggle = async (driver: DeliveryDriver) => {
    if (disabled) return;
    await saveDeliveryDriver({ ...driver, active: !driver.active });
    void load();
  };

  const handleDelete = async (id: string) => {
    if (disabled) return;
    await deleteDeliveryDriver(id);
    void load();
  };

  return (
    <section className="rounded-2xl border border-[#e6ebe4] bg-white p-5 sm:p-6">
      <div className="mb-5">
        <span className="eyebrow">DELIVERY AVANÇADO</span>
        <h3 className="mt-1 font-['Manrope'] text-[20px] font-extrabold tracking-[-0.03em] text-[#1f3b2a]">
          Entregadores / Motoboys
        </h3>
        <p className="mt-1 text-[12px] text-[#55715a]">
          Cadastre seus entregadores e o valor por corrida para vincular nos pedidos de Delivery.
          (Integrações com marketplaces como iFood ficam disponíveis quando credenciadas.)
        </p>
      </div>

      <form onSubmit={handleAdd} className="mb-5 grid gap-3 sm:grid-cols-5">
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nome do entregador"
          disabled={disabled}
          className="input-field sm:col-span-2"
        />
        <input
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="WhatsApp"
          disabled={disabled}
          className="input-field"
        />
        <input
          type="number"
          min={0}
          step={0.5}
          value={fee}
          onChange={(e) => setFee(e.target.value)}
          placeholder="Taxa (R$)"
          disabled={disabled}
          className="input-field"
        />
        <button type="submit" disabled={busy || disabled} className="btn-primary justify-center">
          <Plus size={15} /> {busy ? "Salvando..." : "Adicionar"}
        </button>
      </form>

      {notice && (
        <p role="status" className="mb-4 rounded-xl bg-[#edf7e9] px-4 py-2.5 text-[12px] font-semibold text-[#2d5e35]">
          {notice}
        </p>
      )}

      {drivers.length === 0 ? (
        <p className="empty-state">Nenhum entregador cadastrado ainda.</p>
      ) : (
        <div className="divide-y divide-[#edf0ea] overflow-hidden rounded-2xl border border-[#e6ebe4]">
          {drivers.map((driver) => (
            <div key={driver.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#eef4ea] text-[#1e4433]">
                  <Bike size={18} />
                </span>
                <div>
                  <p className="text-[13px] font-extrabold text-[#1c2820]">{driver.name}</p>
                  <p className="text-[11px] text-[#55715a]">
                    {driver.vehicle} {driver.phone ? `· ${driver.phone}` : ""} · Taxa{" "}
                    <strong>{money(driver.feePerDeliveryCents / 100)}</strong>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => void handleToggle(driver)}
                  className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                    driver.active ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {driver.active ? "Ativo" : "Inativo"}
                </button>
                <button
                  type="button"
                  aria-label={`Remover ${driver.name}`}
                  disabled={disabled}
                  onClick={() => void handleDelete(driver.id)}
                  className="rounded-lg p-2 text-[#8a4a3a] hover:bg-red-50"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
