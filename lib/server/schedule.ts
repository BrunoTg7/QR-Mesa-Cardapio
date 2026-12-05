import type { ProductWindow } from "@/lib/seo/types";

export function isProductOpen(product: { windows: ProductWindow[]; available: boolean }, now = new Date()): boolean {
  if (!product.available) return false;
  if (!Array.isArray(product.windows) || product.windows.length === 0) return true;
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes() - 180;
  const today = (now.getUTCDay() + 6) % 7;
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