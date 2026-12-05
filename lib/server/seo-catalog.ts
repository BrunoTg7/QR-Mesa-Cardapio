"use server";

import { unstable_cache } from "next/cache";
import { fetchSeoCatalog } from "./supabase-public";
import type { SeoCatalog } from "./types";

async function getSeoCatalogUncached(): Promise<SeoCatalog> {
  const { restaurants, products } = await fetchSeoCatalog();
  return {
    restaurants: restaurants.map((r) => ({ slug: r.slug, updatedAt: r.updated_at })),
    products: products.map((p) => ({ id: p.id, restaurantSlug: p.restaurant_slug, updatedAt: p.updated_at })),
  };
}

export const getSeoCatalog = unstable_cache(
  getSeoCatalogUncached,
  ["seo-catalog"],
  { revalidate: 300, tags: ["seo-catalog"] },
);