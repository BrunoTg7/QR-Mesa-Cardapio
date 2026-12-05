/// <reference types="vitest/globals" />
import { beforeEach, afterAll, test, expect, vi } from "vitest";

// Mock unstable_cache to bypass Next.js cache in tests
vi.mock("next/cache", () => ({
  unstable_cache: <T,>(fn: (...args: any[]) => Promise<T>, _keyParts: string[], _options: any) => fn,
}));

import { getSeoCatalog } from "./seo-catalog";
import { createServerClient } from "../../lib/supabase/server";

vi.mock("../../lib/supabase/server");

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

afterAll(() => {
  vi.restoreAllMocks();
});

test("getSeoCatalog returns restaurants and products with updatedAt", async () => {
  const restaurants = [{ slug: "casa", updated_at: "2024-01-01T00:00:00Z" }];
  const products = [{ id: "p1", restaurant_slug: "casa", updated_at: "2024-01-02T00:00:00Z" }];
  const mockClient = {
    from: vi.fn((table) => {
      if (table === "seo_restaurants") return { select: vi.fn().mockResolvedValue({ data: restaurants, error: null }) };
      if (table === "seo_products") return { select: vi.fn().mockResolvedValue({ data: products, error: null }) };
      return { select: vi.fn().mockResolvedValue({ data: [], error: null }) };
    }),
  };
  (createServerClient as unknown as vi.Mock).mockResolvedValue(mockClient);

  const catalog = await getSeoCatalog();
  expect(catalog.restaurants).toHaveLength(1);
  expect(catalog.products).toHaveLength(1);
  expect(catalog.restaurants[0].slug).toBe("casa");
  expect(catalog.products[0].id).toBe("p1");
});