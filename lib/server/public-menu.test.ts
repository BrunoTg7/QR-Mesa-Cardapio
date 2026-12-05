/// <reference types="vitest/globals" />
import { beforeEach, afterAll, test, expect, vi } from "vitest";

// Mock unstable_cache to bypass Next.js cache in tests
vi.mock("next/cache", () => ({
  unstable_cache: <T,>(fn: (...args: any[]) => Promise<T>, _keyParts: string[], _options: any) => fn,
}));

import { getPublicMenu, getPublicProduct } from "./public-menu";
import { createServerClient } from "../../lib/supabase/server";

vi.mock("../../lib/supabase/server");

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});

afterAll(() => {
  vi.restoreAllMocks();
});

test("getPublicMenu returns null for unknown slug", async () => {
  const mockClient = {
    from: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
  };
  (createServerClient as unknown as vi.Mock).mockResolvedValue(mockClient);

  const result = await getPublicMenu("nao-existe");
  expect(result).toBeNull();
});

test("getPublicMenu returns restaurant and products", async () => {
  const restaurant = {
    id: "r1", name: "Casa", slug: "casa", city: "SP",
    logo_url: "/l.webp", banner_url: "/b.jpg", theme_color: "#123",
    description: "Desc", hours: "11-23", address: "Rua A", phone: "11999999999",
    updated_at: new Date().toISOString(),
  };
  const products = [{
    id: "p1", name: "Burger", description: "D", price: 20, image: "/i.jpg",
    category: "Lanches", stock_qty: 5, available: true, schedule: [],
    updated_at: new Date().toISOString(), restaurant_id: "r1",
  }];
  const mockClient = {
    from: vi.fn((table) => {
      if (table === "seo_restaurants") {
        return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: restaurant, error: null }) };
      }
      if (table === "products") {
        return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockResolvedValue({ data: products, error: null }) };
      }
      if (table === "categories") {
        return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockResolvedValue({ data: [{ name: "Lanches" }], error: null }) };
      }
      return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) };
    }),
  };
  (createServerClient as unknown as vi.Mock).mockResolvedValue(mockClient);

  const result = await getPublicMenu("casa");
  expect(result).not.toBeNull();
  expect(result!.restaurant.name).toBe("Casa");
  expect(result!.products).toHaveLength(1);
});

test("getPublicProduct returns null for unknown product", async () => {
  const restaurant = {
    id: "r1", name: "Casa", slug: "casa", city: "SP",
    logo_url: "/l.webp", banner_url: "/b.jpg", theme_color: "#123",
    description: "Desc", hours: "11-23", address: "Rua A", phone: "11999999999",
    updated_at: new Date().toISOString(),
  };
  const mockClient = {
    from: vi.fn((table) => {
      if (table === "seo_restaurants") {
        return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: restaurant, error: null }) };
      }
      if (table === "products") {
        return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) };
      }
      return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) };
    }),
  };
  (createServerClient as unknown as vi.Mock).mockResolvedValue(mockClient);

  const result = await getPublicProduct("casa", "p999");
  expect(result).toBeNull();
});