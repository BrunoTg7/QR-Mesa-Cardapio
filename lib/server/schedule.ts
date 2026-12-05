import type { ProductWindow } from "@/lib/seo/types";

export function isProductOpen(product: { windows: ProductWindow[]; available: boolean }, now = new Date()): boolean {
  if (!product.available) return false;
  if (!Array.isArray(product.windows) || product.windows.length === 0) return true;
  // Convert UTC to America/Sao_Paulo (UTC-3) by subtracting 3 hours
  const localNow = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  const minutes = localNow.getUTCHours() * 60 + localNow.getUTCMinutes();
  const today = localNow.getUTCDay();
  const yesterday = (today + 6) % 7;
  for (const w of product.windows) {
    if (!Array.isArray(w.days)) continue;
    const from = parseTime(w.from);
    const to = parseTime(w.to);
    if (from === null || to === null) continue;
    if (w.days.includes(today) && minutes >= from && minutes <= to) return true;
    if (to < from) {
      if (w.days.includes(yesterday) && minutes <= to) return true;
      if (w.days.includes(today) && minutes >= from) return true;
    }
  }
  return false;
}

function parseTime(value: string): number | null {
  const m = value.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!m) return null;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}