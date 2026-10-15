import { Component, type ReactNode } from "react";
import { captureError } from "./lib/monitoring";

type Props = { children: ReactNode };
type State = { failed: boolean };

/**
 * Evita tela branca quando um erro de render estoura: mostra um fallback com
 * botão de recarregar e registra o erro na monitoria (se ligada).
 *
 * Isso NÃO substitui o tratamento de erro dos dados (o app já tem fallbacks
 * de dados e mensagens traduzidas) — é só a última linha de defesa pra um
 * crash de render não passar em silêncio.
 */
export default class MonitoringBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }): void {
    void captureError(error, { componentStack: info.componentStack ?? undefined });
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#f8f8f5] px-5 text-center">
        <span className="text-[13px] font-extrabold tracking-[-0.04em] text-[#204a34]">
          QR Mesa <span className="text-[#8dbf4c]">Cardápio</span>
        </span>
        <h1 className="text-[22px] font-extrabold text-[#1e3d2c]">Algo saiu do trilho</h1>
        <p className="max-w-[420px] text-[13px] leading-6 text-[#7f8f82]">
          Ocorreu um erro inesperado. Recarregue a página — se persistir, o problema já foi
          registrado automaticamente.
        </p>
        <button onClick={() => window.location.reload()} className="btn-primary">
          Recarregar
        </button>
      </div>
    );
  }
}
