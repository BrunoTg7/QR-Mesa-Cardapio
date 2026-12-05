export interface PlanOffer {
  id: "basico" | "profissional";
  name: string;
  price: number;
  priceCurrency: "BRL";
  description: string;
}

export interface RestaurantSeoInput {
  id: string;
  name: string;
  slug: string;
  city?: string | null;
  logoUrl?: string;
  bannerUrl?: string;
  description?: string;
  hours?: string;
  address?: string;
  phone?: string;
}

export interface ProductSeoInput {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image: string;
  stockQty: number | null;
  available: boolean;
  windows: ProductWindow[];
  url?: string;
}

export interface ProductWindow {
  days: number[];
  from: string;
  to: string;
}

export type JsonLdGraph = object | object[];