import { createServerClient } from "../../lib/supabase/server";

// PostgREST devolve o embed many-to-one como objeto ({ name }) ou array,
// dependendo da inferência; normaliza para string.
function flattenCategory(value: unknown): string {
  if (Array.isArray(value)) return (value[0] as { name?: string } | undefined)?.name ?? "";
  if (value && typeof value === "object") return (value as { name?: string }).name ?? "";
  return "";
}

export async function fetchRestaurantBySlug(slug: string) {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("seo_restaurants")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw new Error(`SEO restaurant query failed: ${error.message}`);
  return data;
}

export async function fetchProductsByRestaurant(restaurantId: string) {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("products")
    .select(
      "id, name, description, price, image, category:categories(name), stock_qty, available, schedule, updated_at, restaurant_id",
    )
    .eq("restaurant_id", restaurantId)
    .eq("available", true)
    .order("position");
  if (error) throw new Error(`Products query failed: ${error.message}`);
  return (data ?? []).map((p) => ({ ...p, category: flattenCategory(p.category) }));
}

export async function fetchCategoriesByRestaurant(restaurantId: string) {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("categories")
    .select("name")
    .eq("restaurant_id", restaurantId)
    .order("position");
  if (error) throw new Error(`Categories query failed: ${error.message}`);
  return (data ?? []).map((c) => c.name);
}

export async function fetchProductByIdAndRestaurant(productId: string, restaurantId: string) {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("products")
    .select(
      "id, name, description, price, image, category:categories(name), stock_qty, available, schedule, updated_at, restaurant_id",
    )
    .eq("id", productId)
    .eq("restaurant_id", restaurantId)
    .eq("available", true)
    .maybeSingle();
  if (error) throw new Error(`Product query failed: ${error.message}`);
  return data ? { ...data, category: flattenCategory(data.category) } : null;
}

export async function fetchSeoCatalog() {
  const supabase = await createServerClient();
  const [{ data: restaurants, error: re }, { data: products, error: pe }] = await Promise.all([
    supabase.from("seo_restaurants").select("slug, updated_at"),
    supabase.from("seo_products").select("id, restaurant_slug, updated_at"),
  ]);
  if (re) throw new Error(`SEO restaurants query failed: ${re.message}`);
  if (pe) throw new Error(`SEO products query failed: ${pe.message}`);
  return { restaurants: restaurants ?? [], products: products ?? [] };
}
