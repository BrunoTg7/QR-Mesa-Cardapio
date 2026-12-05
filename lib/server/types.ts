import type { ProductWindow } from "@/lib/seo/types";

export interface PublicMenuData {
  restaurant: {
    id: string; name: string; slug: string; city: string | null;
    logoUrl: string; bannerUrl: string; themeColor: string;
    description: string; hours: string; address: string; phone: string;
    updatedAt: string;
  };
  products: SeoProduct[];
  categories: string[];
}

export interface PublicProductData {
  restaurant: {
    id: string; slug: string; name: string; city: string | null;
    themeColor?: string;
  };
  product: SeoProduct;
}

export interface SeoProduct {
  id: string; name: string; description: string; price: number;
  category: string; image: string; stockQty: number | null;
  available: boolean; windows: ProductWindow[];
  updatedAt: string;
  restaurantSlug: string;
}

export interface SeoCatalog {
  restaurants: { slug: string; updatedAt: string }[];
  products: { id: string; restaurantSlug: string; updatedAt: string }[];
}