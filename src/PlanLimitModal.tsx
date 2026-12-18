import { BASIC_TABLE_LIMIT } from "./lib/subscription";

type Props = {
  open: boolean;
  onClose: () => void;
  go: (destination: string) => void;
};

// Único canal de cobrança do produto (D10/D16 do spec S1): /planos concentra
// o FAQ e é para onde todos os CTAs de assinatura apontam.
const PLANS_PATH = "/planos";

export default function PlanLimitModal({ open, onClose, go }: Props) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#10251b]/55 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      // Acessibilidade (auditoria 2026-10-29, item D-8): Esc fecha o modal —
      // mesmo comportamento de Notifications e PlanCheckoutModal.
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="plan-limit-title"
        // Foco inicial no diálogo ao abrir (D-8): teclado já cai dentro.
        tabIndex={-1}
        autoFocus
        className="w-full max-w-[430px] rounded-2xl bg-white p-6 shadow-2xl focus:outline-none"
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id="plan-limit-title" className="section-title">
            Limite do plano atingido
          </h2>
          <button
            type="button"
            aria-label="Fechar"
            onClick={onClose}
            className="text-[13px] font-semibold text-[#617460] hover:text-[#1e3d2c]"
          >
            Fechar
          </button>
        </div>

        <p className="mt-3 text-[13px] leading-6 text-[#617460]">
          Seu plano <strong className="font-bold text-[#1e3d2c]">Básico</strong> permite até{" "}
          <strong className="font-bold text-[#1e3d2c]">{BASIC_TABLE_LIMIT} mesas ativas</strong>. O
          plano <strong className="font-bold text-[#1e3d2c]">Profissional</strong> não tem limite de
          mesas — nem de QR Codes.
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            className="btn-primary flex-1 justify-center"
            onClick={() => {
              onClose();
              go(PLANS_PATH);
            }}
          >
            Ver planos
          </button>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Fechar
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            onClose();
            go(PLANS_PATH);
          }}
          className="mt-5 w-full text-center text-[11px] font-semibold text-[#617460] underline decoration-[#dfe5dd] underline-offset-4 hover:text-[#1e3d2c]"
        >
          Já pagou? Veja as condições em Planos
        </button>
      </div>
    </div>
  );
}
