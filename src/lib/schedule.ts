// Janelas de venda por produto (spec S4 - cardápio programado).
// Puro, sem React: é importado pelo painel, pelo cardápio do cliente e pela
// pré-visualização - mesma função de "está aberto agora" nos três lugares.
import type { ProductWindow } from "../data";

/** Índice = `Date.getDay()`: 0 = Dom … 6 = Sáb. */
export const DAY_LABELS_PT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

function parseTime(value: unknown): number | null {
  if (typeof value !== "string" || !TIME_PATTERN.test(value)) return null;
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

/**
 * Whitelist campo a campo do jsonb guardado em `products.schedule`.
 * Descarta janela inválida (dias vazios/fora de 0-6, "HH:MM" malformado),
 * deduplica e ordena dias. Nunca lança: lixo vira `[]` = sempre à venda.
 */
export function normalizeWindows(raw: unknown): ProductWindow[] {
  if (!Array.isArray(raw)) return [];
  const windows: ProductWindow[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    if (!Array.isArray(row.days)) continue;
    const days = [
      ...new Set(
        row.days.filter(
          (day): day is number =>
            typeof day === "number" && Number.isInteger(day) && day >= 0 && day <= 6,
        ),
      ),
    ].sort((a, b) => a - b);
    if (!days.length) continue;
    if (parseTime(row.from) === null || parseTime(row.to) === null) continue;
    windows.push({ days, from: String(row.from), to: String(row.to) });
  }
  return windows;
}

/**
 * `[]` (ou nada) = produto sempre à venda. Senão: qualquer janela aberta no
 * relógio local do cliente (D10) já basta.
 *
 * `to < from` cruza a meia-noite (D8): 17h→02h vale da parte da tarde do dia
 * que abre até 23h59 e da 00h até 02h **se o dia anterior também estava nos
 * `days`** - ex.: Sex e Sáb, 17h→02h.
 */
export function isOpenNow(windows: ProductWindow[], now = new Date()): boolean {
  // Array.isArray de propósito: o demo guarda produtos em localStorage de
  // versões anteriores ao S4, onde o campo ainda não existia. `undefined` é
  // "sem agendamento", não erro.
  if (!Array.isArray(windows) || windows.length === 0) return true;

  const minutes = now.getHours() * 60 + now.getMinutes();
  const today = now.getDay();
  const yesterday = (today + 6) % 7;

  for (const window of windows) {
    if (!window || !Array.isArray(window.days)) continue;
    const from = parseTime(window.from);
    const to = parseTime(window.to);
    if (from === null || to === null) continue;
    // Mesmo dia (cobre o caso normal, em que from <= to).
    if (window.days.includes(today) && minutes >= from && minutes <= to) return true;
    if (to < from) {
      if (window.days.includes(yesterday) && minutes <= to) return true;
      if (window.days.includes(today) && minutes >= from) return true;
    }
  }
  return false;
}

function dayLabel(days: number[]): string {
  if (days.length === 7) return "Todos";
  // Fim de semana é o par que a ordem cronológica não junta ("Sáb e Dom").
  if (days.length === 2 && days.includes(0) && days.includes(6)) return "Sáb e Dom";
  const runs: number[][] = [];
  for (const day of days) {
    const last = runs[runs.length - 1];
    if (last && day === last[last.length - 1] + 1) last.push(day);
    else runs.push([day]);
  }
  const labels = runs.map((run) =>
    run.length === 1
      ? DAY_LABELS_PT[run[0]]
      : `${DAY_LABELS_PT[run[0]]}–${DAY_LABELS_PT[run[run.length - 1]]}`,
  );
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]} e ${labels[1]}`;
  return `${labels.slice(0, -1).join(", ")} e ${labels[labels.length - 1]}`;
}

/** "Seg–Sex · 11:00–15:00" - badge do painel e resumo no modal. */
export function windowLabel(window: ProductWindow): string {
  const [normalized] = normalizeWindows([window]);
  if (!normalized) return "";
  return `${dayLabel(normalized.days)} · ${normalized.from}–${normalized.to}`;
}
