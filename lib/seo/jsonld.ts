import { getSiteUrl } from "./site-url";
import { isProductOpen } from "../server/schedule";
import type { PlanOffer, RestaurantSeoInput, ProductSeoInput } from "./types";

export function buildOrganizationJsonLd(): object {
  const siteUrl = getSiteUrl();
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "QR Mesa Cardápio",
    url: siteUrl,
    logo: `${siteUrl}/images/logo.webp`,
    sameAs: [],
  };
}

export function buildSoftwareApplicationJsonLd(plans: PlanOffer[]): object {
  const siteUrl = getSiteUrl();
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "QR Mesa Cardápio",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    url: `${siteUrl}/`,
    offers: plans.map((plan) => ({
      "@type": "Offer",
      name: plan.name,
      price: plan.price.toFixed(2),
      priceCurrency: plan.priceCurrency,
      availability: "https://schema.org/InStock",
      url: `${siteUrl}/planos#${plan.id}`,
      description: plan.description,
    })),
  };
}

export function buildRestaurantJsonLd(input: RestaurantSeoInput): object {
  const siteUrl = getSiteUrl();
  const restaurantUrl = `${siteUrl}/${input.slug}`;
  return {
    "@context": "https://schema.org",
    "@type": "Restaurant",
    "@id": `${restaurantUrl}#restaurant`,
    name: input.name,
    url: restaurantUrl,
    description: input.description,
    image: input.bannerUrl ? `${siteUrl}${input.bannerUrl}` : `${siteUrl}/images/og-cardapio.png`,
    logo: input.logoUrl ? `${siteUrl}${input.logoUrl}` : undefined,
    telephone: input.phone ? formatPhone(input.phone) : undefined,
    address: input.address || input.city ? {
      "@type": "PostalAddress",
      streetAddress: input.address,
      addressLocality: input.city,
      addressCountry: "BR",
    } : undefined,
    areaServed: input.city ? { "@type": "City", name: input.city } : undefined,
    openingHours: input.hours || undefined,
  };
}

export function buildProductJsonLd(input: ProductSeoInput): object {
  const siteUrl = getSiteUrl();
  const productUrl = input.url || `${siteUrl}/${input.id}`;
  const isOpen = isProductOpen(input);
  const availability = availabilityForProduct(input.stockQty, isOpen);
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `${productUrl}#product`,
    name: input.name,
    description: input.description,
    category: input.category,
    image: `${siteUrl}${input.image}`,
    url: productUrl,
    offers: {
      "@type": "Offer",
      price: input.price.toFixed(2),
      priceCurrency: "BRL",
      availability,
      url: productUrl,
      seller: { "@type": "Organization", name: "QR Mesa Cardápio" },
    },
  };
}

export function buildBreadcrumbListJsonLd(items: { name: string; url: string }[]): object {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: { "@id": item.url },
    })),
  };
}

export function availabilityForProduct(stockQty: number | null, isOpen: boolean): string {
  if (!isOpen) return "https://schema.org/OutOfStock";
  if (stockQty === 0) return "https://schema.org/OutOfStock";
  return "https://schema.org/InStock";
}

function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 11) return `+55 ${digits.slice(0, 2)} ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `+55 ${digits.slice(0, 2)} ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return phone;
}