import { test, expect, vi } from "vitest";
import { generateSitemap } from "./sitemap";
import { getSiteUrl } from "./site-url";

test("generates valid sitemap with platform routes and restaurants", () => {
  vi.stubEnv("SITE_URL", "https://example.com");
  const catalog = {
    restaurants: [{ slug: "casa", updatedAt: "2024-01-15T10:00:00Z" }],
    products: [{ id: "p1", restaurantSlug: "casa", updatedAt: "2024-01-10T10:00:00Z" }],
  };
  const xml = generateSitemap(catalog);
  expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
  expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
  expect(xml).toContain('<loc>https://example.com/</loc>');
  expect(xml).toContain('<loc>https://example.com/planos</loc>');
  expect(xml).toContain('<loc>https://example.com/cadastro</loc>');
  expect(xml).toContain('<loc>https://example.com/termos</loc>');
  expect(xml).toContain('<loc>https://example.com/privacidade</loc>');
  expect(xml).toContain('<loc>https://example.com/casa</loc>');
  expect(xml).toContain('<lastmod>2024-01-15T10:00:00Z</lastmod>');
  expect(xml).toContain('<loc>https://example.com/casa/produto/p1</loc>');
});