// Modal da venda de balcão: o botão "Venda no balcão" do caixa abre este
// diálogo com o card completo de venda (produtos + carrinho + pagamento).
// Molde de overlay do TableOpsModal (backdrop fecha, X fecha, dialog acessível).
import { X } from "lucide-react";
import CounterSaleCard from "./CounterSaleCard";
import type { CatalogExtra, PaymentConfig, Product } from "./data";
import type { CounterSaleRequest, PaymentResult } from "./lib/realdata";

export default function CounterSaleModal({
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
  onClose,
}: {
  products: Product[];
  categories: string[];
  extras: CatalogExtra[];
  paymentConfig?: PaymentConfig;
  restaurantName?: string;
  restaurantId?: string;
  available: boolean;
  unavailableMessage?: string;
  machineEnabled?: boolean;
  onSubmit: (input: CounterSaleRequest) => Promise<PaymentResult>;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-[2px] sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Venda no balcão"
        className="flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-t-3xl bg-[#f4f7f2] shadow-2xl sm:rounded-3xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[#e3eae1] bg-white px-5 py-3.5 sm:rounded-t-3xl">
          <h3 className="text-[16px] font-extrabold tracking-[-0.01em] text-[#1f3b2a]">
            Venda no balcão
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
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
          <CounterSaleCard
            products={products}
            categories={categories}
            extras={extras}
            paymentConfig={paymentConfig}
            restaurantName={restaurantName}
            restaurantId={restaurantId}
            available={available}
            unavailableMessage={unavailableMessage}
            machineEnabled={machineEnabled}
            onSubmit={onSubmit}
          />
        </div>
      </div>
    </div>
  );
}
