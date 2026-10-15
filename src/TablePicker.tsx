import { ArrowRight, Users } from "lucide-react";
import type { Table } from "./data";
import { DEFAULT_THEME, fontLinkHref, themeVars, type ThemeSettings } from "./lib/theme";

type Props = {
  restaurantName?: string;
  tables: Table[];
  onPick?: (table: number) => void;
  emptyText?: string;
  action?: { label: string; onClick: () => void };
  accent?: string;
  style?: ThemeSettings;
};

export default function TablePicker({
  restaurantName,
  tables,
  onPick,
  emptyText,
  action,
  accent,
  style,
}: Props) {
  const activeTables = tables.filter((table) => table.active);
  const accentColor = accent || "#1e4433";
  const themeStyle = style ?? DEFAULT_THEME;
  const vars = themeVars(themeStyle, accentColor);
  const fontHref = fontLinkHref(themeStyle);

  return (
    <div className="menu" style={vars}>
      {fontHref && <link rel="stylesheet" href={fontHref} />}
      <div className="mx-auto max-w-3xl">
        <div className="mb-7">
          <span className="eyebrow">CARDÁPIO DIGITAL</span>
          <h1 className="page-title mt-2">Escolha a sua mesa</h1>
          <p className="mt-2 max-w-lg text-[13px] leading-6 text-[var(--muted)]">
            Toque na mesa em que você está sentado para entrar no cardápio e fazer seu pedido.
            {restaurantName ? ` Você está no ${restaurantName}.` : ""}
          </p>
        </div>

        {activeTables.length === 0 ? (
          <div className="empty-state flex flex-col items-center gap-4">
            <p>{emptyText ?? "Nenhuma mesa disponível agora."}</p>
            {action && (
              <button onClick={action.onClick} className="btn-primary">
                {action.label}
              </button>
            )}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {activeTables.map((table) => (
              <button
                key={table.id}
                onClick={() => onPick?.(table.id)}
                className="group flex items-center justify-between gap-3 rounded-2xl border border-[var(--card-border)] bg-[var(--card-bg)] p-4 text-left transition-all hover:-translate-y-0.5 hover:border-[var(--accent)] hover:shadow-[var(--card-shadow)]"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--soft-bg)] text-[15px] font-extrabold text-[var(--soft-fg)]">
                    {String(table.id).padStart(2, "0")}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-bold text-[var(--text)]">
                      Mesa {String(table.id).padStart(2, "0")}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1 text-[11px] text-[var(--muted)]">
                      <Users size={12} /> {table.seats} lugares · {table.location}
                    </span>
                  </span>
                </span>
                <ArrowRight
                  size={16}
                  className="shrink-0 text-[var(--muted)] transition-transform group-hover:translate-x-0.5"
                />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
