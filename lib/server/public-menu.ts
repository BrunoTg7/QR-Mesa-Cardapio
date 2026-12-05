"use server";

import { unstable_cache } from "next/cache";
import { fetchRestaurantBySlug, fetchProductsByRestaurant, fetchCategoriesByRestaurant, fetchProductByIdAndRestaurant } from "./supabase-public";
import { isProductOpen } from "./schedule";
import type { PublicMenuData, PublicProductData, SeoProduct } from "./types";

async function getPublicMenuUncached(slug: string): Promise<PublicMenuData | null> {
  const restaurant = await fetchRestaurantBySlug(slug);
  if (!restaurant) return null;
  const [products, categories] = await Promise.all([
    fetchProductsByRestaurant(restaurant.id),
    fetchCategoriesByRestaurant(restaurant.id),
  ]);
  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      slug: restaurant.slug,
      city: restaurant.city,
      logoUrl: restaurant.logo_url,
      bannerUrl: restaurant.banner_url,
      themeColor: restaurant.theme_color,
      description: restaurant.description,
      hours: restaurant.hours,
      address: restaurant.address,
      phone: restaurant.phone,
      updatedAt: restaurant.updated_at,
    },
    products: products.map((p): SeoProduct => ({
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
      restaurantSlug: restaurant.slug,
    })),
    categories,
  };
}

export const getPublicMenu = unstable_cache(
  getPublicMenuUncached,
  ["public-menu"],
  { revalidate: 60, tags: ["public-menu"] },
);

async function getPublicProductUncached(slug: string, productId: string): Promise<PublicProductData | null> {
  const restaurant = await fetchRestaurantBySlug(slug);
  if (!restaurant) return null;
  const product = await fetchProductByIdAndRestaurant(productId, restaurant.id);
  if (!product) return null;
  return {
    restaurant: { id: restaurant.id, slug: restaurant.slug, name: restaurant.name, city: restaurant.city, themeColor: restaurant.theme_color },
    product: {
      id: product.id,
      name: product.name,
      description: product.description,
      price: product.price,
      category: product.category,
      image: product.image,
      stockQty: product.stock_qty ?? null,
      available: product.available,
      windows: product.schedule ?? [],
      updatedAt: product.updated_at,
      restaurantSlug: restaurant.slug,
    },
  };
}

export const getPublicProduct = unstable_cache(
  getPublicProductUncached,
  ["public-product"],
  { revalidate: 60, tags: ["public-product"] },
);