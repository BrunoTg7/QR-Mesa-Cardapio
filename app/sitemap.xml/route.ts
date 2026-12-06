import { getSeoCatalog } from "@/lib/server/seo-catalog";
import { generateSitemap } from "@/lib/seo/sitemap";
import { NextResponse } from "next/server";

export async function GET() {
  const catalog = await getSeoCatalog();
  const xml = generateSitemap(catalog);
  return new NextResponse(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
