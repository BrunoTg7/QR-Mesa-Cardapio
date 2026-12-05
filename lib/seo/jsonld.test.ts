import { beforeAll, test, expect, vi } from "vitest";
import {
  buildOrganizationJsonLd,
  buildSoftwareApplicationJsonLd,
  buildRestaurantJsonLd,
  buildProductJsonLd,
  buildBreadcrumbListJsonLd,
  availabilityForProduct,
} from "./jsonld";

beforeAll(() => {
  vi.stubEnv("SITE_URL", "https://example.com");
});

function asRecord(obj: object): Record<string, unknown> {
  return obj as Record<string, unknown>;
}

test("Organization has required fields", () => {
  const json = asRecord(buildOrganizationJsonLd());
  expect(json["@context"]).toBe("https://schema.org");
  expect(json["@type"]).toBe("Organization");
  expect(json["name"]).toBe("QR Mesa Cardápio");
  expect(json["url"]).toBe("https://example.com");
  expect(json["logo"]).toBe("https://example.com/images/logo.webp");
  expect(json["sameAs"]).toBeInstanceOf(Array);
});

test("SoftwareApplication with two offers", () => {
  const json = asRecord(buildSoftwareApplicationJsonLd([
    { id: "basico", name: "Básico", price: 49.90, priceCurrency: "BRL", description: "Até 15 mesas" },
    { id: "profissional", name: "Profissional", price: 89.90, priceCurrency: "BRL", description: "Mesas ilimitadas" },
  ]));
  expect(json["@type"]).toBe("SoftwareApplication");
  expect(json["offers"]).toHaveLength(2);
  const offers = json["offers"] as Record<string, unknown>[];
  expect(offers[0]["price"]).toBe("49.90");
  expect(offers[0]["priceCurrency"]).toBe("BRL");
  expect(offers[0]["availability"]).toBe("https://schema.org/InStock");
});

test("Restaurant includes address when city exists", () => {
  const json = asRecord(buildRestaurantJsonLd({
    id: "r1", name: "Casa do Pátio", slug: "casa-do-patio",
    city: "São Paulo", logoUrl: "/logo.webp", bannerUrl: "/banner.jpg",
    description: "Melhor cardápio", hours: "11h–23h", address: "Rua A, 123", phone: "(11) 99999-9999",
  }));
  expect(json["@type"]).toBe("Restaurant");
  const address = json["address"] as Record<string, unknown>;
  expect(address["@type"]).toBe("PostalAddress");
  expect(address["addressLocality"]).toBe("São Paulo");
  expect(address["addressCountry"]).toBe("BR");
  expect(json["telephone"]).toBe("+55 11 99999-9999");
  const areaServed = json["areaServed"] as Record<string, unknown>;
  expect(areaServed["@type"]).toBe("City");
  expect(areaServed["name"]).toBe("São Paulo");
  expect(json["openingHours"]).toBe("11h–23h");
});

test("Restaurant omits address when city not provided", () => {
  const json = asRecord(buildRestaurantJsonLd({
    id: "r1", name: "Casa do Pátio", slug: "casa-do-patio",
    city: null, logoUrl: "/logo.webp", bannerUrl: "/banner.jpg",
    description: "Melhor cardápio", hours: "11h–23h", address: "", phone: "",
  }));
  expect(json["address"]).toBeUndefined();
  expect(json["areaServed"]).toBeUndefined();
  expect(json["telephone"]).toBeUndefined();
});

test("Product availability maps stockQty=0 to OutOfStock", () => {
  const json = asRecord(buildProductJsonLd({
    id: "p1", name: "Burger", description: "Delicious", price: 29.90, category: "Lanches",
    image: "/burger.jpg", stockQty: 0, available: true, windows: [],
  }));
  const offers = json["offers"] as Record<string, unknown>;
  expect(offers["availability"]).toBe("https://schema.org/OutOfStock");
});

test("Product availability maps stockQty>0 to InStock", () => {
  const json = asRecord(buildProductJsonLd({
    id: "p1", name: "Burger", description: "Delicious", price: 29.90, category: "Lanches",
    image: "/burger.jpg", stockQty: 10, available: true, windows: [],
  }));
  const offers = json["offers"] as Record<string, unknown>;
  expect(offers["availability"]).toBe("https://schema.org/InStock");
});

test("Product availability maps closed window to OutOfStock", () => {
  const json = asRecord(buildProductJsonLd({
    id: "p1", name: "Burger", description: "Delicious", price: 29.90, category: "Lanches",
    image: "/burger.jpg", stockQty: 10, available: true, windows: [{ days: [1], from: "12:00", to: "14:00" }],
  }));
  const offers = json["offers"] as Record<string, unknown>;
  expect(offers["availability"]).toBe("https://schema.org/OutOfStock");
});

test("BreadcrumbList builds correct hierarchy", () => {
  const json = asRecord(buildBreadcrumbListJsonLd([
    { name: "Início", url: "https://example.com/" },
    { name: "Planos", url: "https://example.com/planos" },
  ]));
  expect(json["@type"]).toBe("BreadcrumbList");
  const items = json["itemListElement"] as Record<string, unknown>[];
  expect(items).toHaveLength(2);
  expect(items[0]["item"]).toEqual({ "@id": "https://example.com/" });
  expect(items[1]["position"]).toBe(2);
});

test("availabilityForProduct helper", () => {
  expect(availabilityForProduct(0, true)).toBe("https://schema.org/OutOfStock");
  expect(availabilityForProduct(5, true)).toBe("https://schema.org/InStock");
  expect(availabilityForProduct(null, true)).toBe("https://schema.org/InStock");
  expect(availabilityForProduct(10, false)).toBe("https://schema.org/OutOfStock");
});