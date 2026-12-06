/// <reference types="vitest/globals" />
import { test, expect, vi, beforeAll } from "vitest";
import { generateMerchantFeed } from "./merchant-feed";
import { getSiteUrl } from "./site-url";

beforeAll(() => {
  vi.stubEnv("SITE_URL", "https://example.com");
});

test("generates valid Merchant Center XML with required fields", () => {
  const products = [
    { id: "p1", name: "Burger", description: "Delicious", price: 29.90, category: "Lanches",
      image: "/burger.jpg", stockQty: 5, available: true, windows: [], updatedAt: "2024-01-01T00:00:00Z",
      restaurantSlug: "casa", restaurantName: "Casa do Pátio" },
  ];
  const xml = generateMerchantFeed(products);
  expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
  expect(xml).toContain('<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">');
  expect(xml).toContain('<g:id>p1</g:id>');
  expect(xml).toContain('<g:title>Burger</g:title>');
  expect(xml).toContain('<g:description>Delicious</g:description>');
  expect(xml).toContain('<g:link>https://example.com/casa/produto/p1</g:link>');
  expect(xml).toContain('<g:image_link>https://example.com/burger.jpg</g:image_link>');
  expect(xml).toContain('<g:brand>Casa do Pátio</g:brand>');
  expect(xml).toContain('<g:condition>new</g:condition>');
  expect(xml).toContain('<g:availability>in stock</g:availability>');
  expect(xml).toContain('<g:price>29.90 BRL</g:price>');
  expect(xml).toContain('<g:item_group_id>casa</g:item_group_id>');
});

test("includes out of stock products with out of stock availability", () => {
  const products = [
    { id: "p1", name: "Burger", description: "Delicious", price: 29.90, category: "Lanches",
      image: "/burger.jpg", stockQty: 0, available: true, windows: [], updatedAt: "2024-01-01T00:00:00Z",
      restaurantSlug: "casa", restaurantName: "Casa do Pátio" },
  ];
  const xml = generateMerchantFeed(products);
  expect(xml).toContain("<item>");
  expect(xml).toContain('<g:availability>out of stock</g:availability>');
});

test("excludes unavailable products", () => {
  const products = [
    { id: "p1", name: "Burger", description: "Delicious", price: 29.90, category: "Lanches",
      image: "/burger.jpg", stockQty: 5, available: false, windows: [], updatedAt: "2024-01-01T00:00:00Z",
      restaurantSlug: "casa", restaurantName: "Casa do Pátio" },
  ];
  const xml = generateMerchantFeed(products);
  expect(xml).not.toContain("<item>");
});

test("escapes XML special characters", () => {
  const products = [
    { id: "p1", name: "Burger & Fries", description: "A < B > C", price: 29.90, category: "Lanches",
      image: "/burger.jpg", stockQty: 5, available: true, windows: [], updatedAt: "2024-01-01T00:00:00Z",
      restaurantSlug: "casa", restaurantName: "Casa do Pátio" },
  ];
  const xml = generateMerchantFeed(products);
  expect(xml).toContain("Burger &amp; Fries");
  expect(xml).toContain("A &lt; B &gt; C");
});