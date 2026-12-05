import { test, expect } from "vitest";
import { visibleProducts } from "./menu-model";
import { isProductOpen } from "@/lib/server/schedule";

const baseProduct = (overrides = {}) => ({
  id: "p1", name: "Burger", description: "D", price: 20, category: "Lanches",
  image: "/i.jpg", stockQty: 5, available: true, windows: [],
  updatedAt: new Date().toISOString(), restaurantSlug: "casa",
  ...overrides,
});

test("includes available product with stock", () => {
  const products = [baseProduct()];
  expect(visibleProducts(products, new Date())).toHaveLength(1);
});

test("excludes paused product", () => {
  const products = [baseProduct({ available: false })];
  expect(visibleProducts(products, new Date())).toHaveLength(0);
});

test("excludes out-of-stock product", () => {
  const products = [baseProduct({ stockQty: 0 })];
  expect(visibleProducts(products, new Date())).toHaveLength(0);
});

test("excludes product outside sale window", () => {
  const products = [baseProduct({ windows: [{ days: [1], from: "12:00", to: "14:00" }] })];
  const sunday = new Date("2024-01-07T13:00:00Z");
  expect(visibleProducts(products, sunday)).toHaveLength(0);
});

test("includes product in sale window", () => {
  const products = [baseProduct({ windows: [{ days: [0], from: "12:00", to: "14:00" }] })];
  // 13:00 local (UTC-3) = 16:00 UTC
  const sunday = new Date("2024-01-07T16:00:00Z");
  expect(visibleProducts(products, sunday)).toHaveLength(1);
});

test("excludes paused product even with stock", () => {
  const products = [baseProduct({ available: false, stockQty: 10 })];
  expect(visibleProducts(products, new Date())).toHaveLength(0);
});