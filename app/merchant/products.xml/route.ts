import { createServerClient } from "@/lib/supabase/server";
import { generateMerchantFeed, MerchantProduct } from "@/lib/seo/merchant-feed";
import { NextResponse } from "next/server";

async function fetchMerchantProducts(): Promise<MerchantProduct[]> {
  const supabase = await createServerClient();
  const { data: restaurants, error: re } = await supabase
    .from("seo_restaurants")
    .select("id, slug, name");
  if (re) throw new Error(re.message);

  const allProducts: MerchantProduct[] = [];
  for (const r of restaurants ?? []) {
    const { data: products, error: pe } = await supabase
      .from("products")
      .select(
        "id, name, description, price, image, category, stock_qty, available, schedule, updated_at",
      )
      .eq("restaurant_id", r.id)
      .eq("available", true);
    if (pe) throw new Error(pe.message);
    for (const p of products ?? []) {
      allProducts.push({
        id: p.id,
        name: p.name,
        description: p.description,
        price: p.price,
        category: p.category,
        image: p.image,
        stockQty: p.stock_qty ?? null,
        available: p.available,
        windows: p.schedule ?? [],
        updatedAt: p.updated_at,
        restaurantSlug: r.slug,
        restaurantName: r.name,
      });
    }
  }
  return allProducts;
}

export async function GET() {
  try {
    const products = await fetchMerchantProducts();
    const xml = generateMerchantFeed(products);
    return new NextResponse(xml, {
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    });
  } catch (e) {
    console.error("[Merchant Feed] Error:", e);
    return new NextResponse("Feed generation failed", { status: 500 });
  }
}
