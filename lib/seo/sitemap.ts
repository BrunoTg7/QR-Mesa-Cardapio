import type { SeoCatalog } from "@/lib/server/types";
import { getSiteUrl } from "./site-url";

export function generateSitemap(catalog: SeoCatalog): string {
  const siteUrl = getSiteUrl();
  const platformRoutes = [
    { url: "/", changefreq: "weekly", priority: 1.0 },
    { url: "/planos", changefreq: "weekly", priority: 0.8 },
    { url: "/cadastro", changefreq: "monthly", priority: 0.6 },
    { url: "/termos", changefreq: "yearly", priority: 0.3 },
    { url: "/privacidade", changefreq: "yearly", priority: 0.3 },
  ];

  const urls = [
    ...platformRoutes.map((r) => ({
      loc: `${siteUrl}${r.url}`,
      lastmod: new Date().toISOString(),
      changefreq: r.changefreq,
      priority: r.priority,
    })),
    ...catalog.restaurants.map((r) => ({
      loc: `${siteUrl}/${r.slug}`,
      lastmod: r.updatedAt,
      changefreq: "daily",
      priority: 0.9,
    })),
    ...catalog.products.map((p) => ({
      loc: `${siteUrl}/${p.restaurantSlug}/produto/${p.id}`,
      lastmod: p.updatedAt,
      changefreq: "weekly",
      priority: 0.7,
    })),
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${u.lastmod}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`).join("\n")}
</urlset>`;
  return xml;
}