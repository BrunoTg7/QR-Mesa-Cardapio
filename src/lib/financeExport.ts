// Helpers puros para o painel Financeiro: períodos (incluindo mês atual,
// mês passado e intervalo personalizado) e exportação CSV compatível com Excel pt-BR.

export type PeriodPreset = "1d" | "7d" | "30d" | "month" | "prev_month" | "custom";

export type DateBounds = {
  from: string;
  to: string;
  days: number;
  endDate: Date;
  label: string;
};

const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate());

const parseLocalDate = (raw: string): Date | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const [y, m, d] = raw.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return Number.isFinite(date.getTime()) ? date : null;
};

export const toDateInputValue = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;

const DAY_MS = 86_400_000;

export function buildPeriodBounds(
  preset: PeriodPreset,
  customFrom: string,
  customTo: string,
  now: Date = new Date(),
): { current: DateBounds; previous: { from: string; to: string } } {
  const today = startOfDay(now);
  let start = today;
  let endExclusive = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  let label = "Hoje";

  if (preset === "7d") {
    start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
    label = "Últimos 7 dias";
  } else if (preset === "30d") {
    start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 29);
    label = "Últimos 30 dias";
  } else if (preset === "month") {
    start = new Date(today.getFullYear(), today.getMonth(), 1);
    label = "Mês atual";
  } else if (preset === "prev_month") {
    start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    endExclusive = new Date(today.getFullYear(), today.getMonth(), 1);
    label = "Mês passado";
  } else if (preset === "custom") {
    const parsedFrom = parseLocalDate(customFrom);
    const parsedTo = parseLocalDate(customTo);
    if (parsedFrom && parsedTo) {
      start = parsedFrom <= parsedTo ? parsedFrom : parsedTo;
      const lastDay = parsedFrom <= parsedTo ? parsedTo : parsedFrom;
      endExclusive = new Date(lastDay.getFullYear(), lastDay.getMonth(), lastDay.getDate() + 1);
      label = `${start.toLocaleDateString("pt-BR")} – ${lastDay.toLocaleDateString("pt-BR")}`;
    } else {
      start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
      label = "Personalizado";
    }
  }

  const days = Math.max(1, Math.round((endExclusive.getTime() - start.getTime()) / DAY_MS));
  const endDate = new Date(endExclusive.getTime() - DAY_MS);
  const prevStart = new Date(start.getFullYear(), start.getMonth(), start.getDate() - days);
  const prevEnd = new Date(start.getTime());

  return {
    current: {
      from: start.toISOString(),
      to: endExclusive.toISOString(),
      days,
      endDate,
      label,
    },
    previous: {
      from: prevStart.toISOString(),
      to: prevEnd.toISOString(),
    },
  };
}

/** Escapa uma célula CSV para Excel pt-BR (separador `;` e proteção contra formula injection). */
export function escapeCsvCell(raw: unknown): string {
  let value = String(raw ?? "");
  // Evita formula injection ao abrir no Excel/Sheets
  if (/^[=+\-@\t\r]/.test(value)) {
    value = `'${value}`;
  }
  const needsQuote = /[;"\n\r]/.test(value);
  return needsQuote ? `"${value.replace(/"/g, '""')}"` : value;
}

export function buildCsv(headers: string[], rows: unknown[][]): string {
  const lines = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(";"));
  return `\uFEFF${lines.join("\r\n")}`;
}

export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
