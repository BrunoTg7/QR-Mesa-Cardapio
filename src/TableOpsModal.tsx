// Modal de operações de salão: Transferir / Juntar mesa + Taxa de serviço (10%) / Couvert.
import { useEffect, useState } from "react";
import { ArrowRightLeft, Percent, X } from "lucide-react";
import type { Table } from "./data";
import {
  fetchSalonFees,
  saveSalonFees,
  transferTableOrders,
} from "./lib/restaurantOps";

export default function TableOpsModal({
  restaurantId,
  tables,
  initialSourceUid,
  onClose,
  onDone,
}: {
  restaurantId: string;
  tables: Table[];
  initialSourceUid?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const activeTables = tables.filter((t) => t.active && t.uid);
  const [tab, setTab] = useState<"transfer" | "fees">("transfer");
  const [sourceId, setSourceId] = useState(initialSourceUid || activeTables[0]?.uid || "");
  const [targetId, setTargetId] = useState(
    activeTables.find((t) => t.uid !== (initialSourceUid || activeTables[0]?.uid))?.uid || "",
  );
  const [merge, setMerge] = useState(true);
  const [serviceFeePct, setServiceFeePct] = useState("10");
  const [couvertAmount, setCouvertAmount] = useState("0");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchSalonFees(restaurantId).then((fees) => {
      if (cancelled) return;
      setServiceFeePct(String(fees.serviceFeePct));
      setCouvertAmount(String(fees.couvertAmount));
    });
    return () => {
      cancelled = true;
    };
  }, [restaurantId]);

  const handleTransfer = async () => {
    setError(null);
    setNotice(null);
    if (!sourceId || !targetId || sourceId === targetId) {
      setError("Escolha duas mesas diferentes.");
      return;
    }
    setBusy(true);
    const result = await transferTableOrders({
      sourceTableId: sourceId,
      targetTableId: targetId,
      merge,
    });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Não foi possível transferir.");
      return;
    }
    setNotice(
      `Transferido com sucesso (${result.movedOrders ?? 0} pedido(s)${
        result.merged ? " · contas unidas" : ""
      }).`,
    );
    onDone();
  };

  const handleSaveFees = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    const err = await saveSalonFees(restaurantId, {
      serviceFeePct: Number(serviceFeePct) || 0,
      couvertAmount: Number(couvertAmount) || 0,
    });
    setBusy(false);
    if (err) {
      setError(`${err} (confira se a migração 45 foi aplicada no Supabase).`);
      return;
    }
    setNotice("Taxa de serviço e couvert salvos!");
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-[2px] sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Operações de salão"
        className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-['Manrope'] text-[18px] font-extrabold text-[#1c2820]">
            Operações de salão
          </h3>
          <button
            type="button"
            aria-label="Fechar"
            onClick={onClose}
            className="rounded-full p-1.5 text-[#55715a] hover:bg-[#f2f5f0]"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mb-5 flex gap-2 rounded-xl bg-[#f3f6f1] p-1">
          <button
            type="button"
            onClick={() => {
              setTab("transfer");
              setError(null);
              setNotice(null);
            }}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-[12px] font-bold transition ${
              tab === "transfer" ? "bg-white text-[#1e4433] shadow-sm" : "text-[#55715a]"
            }`}
          >
            <ArrowRightLeft size={14} /> Transferir / Juntar
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("fees");
              setError(null);
              setNotice(null);
            }}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-[12px] font-bold transition ${
              tab === "fees" ? "bg-white text-[#1e4433] shadow-sm" : "text-[#55715a]"
            }`}
          >
            <Percent size={14} /> Taxa 10% / Couvert
          </button>
        </div>

        {tab === "transfer" ? (
          <div className="space-y-4">
            <label className="block text-[12px] font-semibold text-[#304135]">
              Mesa de origem
              <select
                value={sourceId}
                onChange={(e) => setSourceId(e.target.value)}
                className="input-field mt-1.5 w-full"
              >
                {activeTables.map((t) => (
                  <option key={t.uid} value={t.uid}>
                    Mesa {String(t.id).padStart(2, "0")} - {t.location}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-[12px] font-semibold text-[#304135]">
              Mesa de destino
              <select
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
                className="input-field mt-1.5 w-full"
              >
                {activeTables.map((t) => (
                  <option key={t.uid} value={t.uid}>
                    Mesa {String(t.id).padStart(2, "0")} - {t.location}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[#3f5044]">
              <input
                type="checkbox"
                checked={merge}
                onChange={(e) => setMerge(e.target.checked)}
                className="h-4 w-4 accent-[#1e4433]"
              />
              Juntar com a conta aberta do destino (se houver)
            </label>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleTransfer()}
              className="btn-primary w-full justify-center"
            >
              {busy ? "Transferindo..." : "Confirmar transferência"}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <label className="block text-[12px] font-semibold text-[#304135]">
              Taxa de serviço padrão (%) - opcional para o cliente
              <input
                type="number"
                min={0}
                max={30}
                step={0.5}
                value={serviceFeePct}
                onChange={(e) => setServiceFeePct(e.target.value)}
                className="input-field mt-1.5 w-full"
              />
            </label>
            <label className="block text-[12px] font-semibold text-[#304135]">
              Couvert artístico (R$ por pessoa)
              <input
                type="number"
                min={0}
                step={0.5}
                value={couvertAmount}
                onChange={(e) => setCouvertAmount(e.target.value)}
                className="input-field mt-1.5 w-full"
              />
            </label>
            <p className="text-[11px] leading-5 text-[#55715a]">
              Valores de referência usados no fechamento do salão. A taxa de serviço é facultativa
              por lei (CDC).
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveFees()}
              className="btn-primary w-full justify-center"
            >
              {busy ? "Salvando..." : "Salvar taxas"}
            </button>
          </div>
        )}

        {error && (
          <p role="alert" className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-[12px] text-red-700">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="mt-4 rounded-xl bg-[#edf7e9] px-3 py-2 text-[12px] font-semibold text-[#2d5e35]">
            {notice}
          </p>
        )}
      </div>
    </div>
  );
}
