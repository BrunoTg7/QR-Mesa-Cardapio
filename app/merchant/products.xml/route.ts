import { createServerClient } from "@/lib/supabase/server";
import { generateMerchantFeed, MerchantProduct } from "@/lib/seo/merchant-feed";
import { NextResponse } from "next/server";

interface ProductRow {
  id: string;
  name: string;
  description: string;
  price: number;
  image: string;
  category_id: string;
  stock_qty: number | null;
  available: boolean;
  schedule: unknown;
  updated_at: string;
  category: { name: string } | { name: string }[] | null;
}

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
        "id, name, description, price, image, category_id, stock_qty, available, schedule, updated_at, category:categories(name)",
      )
      .eq("restaurant_id", r.id)
      .eq("available", true);
    if (pe) throw new Error(pe.message);
    for (const p of (products ?? []) as ProductRow[]) {
      const categoryName = Array.isArray(p.category) ? p.category[0]?.name : p.category?.name ?? "";
      allProducts.push({
        id: p.id,
        name: p.name,
        description: p.description,
        price: p.price,
        category: categoryName,
        image: p.image,
        stockQty: p.stock_qty ?? null,
        available: p.available,
        windows: p.schedule as MerchantProduct["windows"],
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
