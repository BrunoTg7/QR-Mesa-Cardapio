import { getSiteUrl } from "./site-url";
import { availabilityForProduct } from "./jsonld";
import { isProductOpen } from "../server/schedule";

export interface MerchantProduct {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image: string;
  stockQty: number | null;
  available: boolean;
  windows: import("@/lib/seo/types").ProductWindow[];
  updatedAt: string;
  restaurantSlug: string;
  restaurantName: string;
}

export function generateMerchantFeed(products: MerchantProduct[]): string {
  const siteUrl = getSiteUrl();
  const items = products
    .filter((p) => p.available && isProductOpen(p))
    .map((p) => {
      const availability = availabilityForProduct(p.stockQty, isProductOpen(p));
      const gAvailability = availability === "https://schema.org/InStock" ? "in stock" : "out of stock";
      return `
    <item>
      <g:id>${p.id}</g:id>
      <g:title>${escapeXml(p.name)}</g:title>
      <g:description>${escapeXml(p.description)}</g:description>
      <g:link>${siteUrl}/${p.restaurantSlug}/produto/${p.id}</g:link>
      <g:image_link>${siteUrl}${p.image}</g:image_link>
      <g:brand>${escapeXml(p.restaurantName)}</g:brand>
      <g:condition>new</g:condition>
      <g:availability>${gAvailability}</g:availability>
      <g:price>${p.price.toFixed(2)} BRL</g:price>
      <g:item_group_id>${p.restaurantSlug}</g:item_group_id>
    </item>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>QR Mesa Cardápio - Produtos</title>
    <link>${siteUrl}</link>
    <description>Produtos dos restaurantes no QR Mesa Cardápio</description>
    ${items}
  </channel>
</rss>`;
}

function escapeXml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}