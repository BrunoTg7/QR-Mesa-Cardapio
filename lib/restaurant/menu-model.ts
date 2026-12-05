import type { SeoProduct } from "@/lib/server/types";
import { isProductOpen } from "../server/schedule";

export function visibleProducts(products: SeoProduct[], now = new Date()): SeoProduct[] {
  return products.filter((p) => p.available && (p.stockQty === null || p.stockQty > 0) && isProductOpen(p, now));
}