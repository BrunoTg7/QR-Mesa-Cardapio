import { beforeEach, afterAll, test, expect, vi } from "vitest";
import { buildRobots } from "./robots";
import { getSiteUrl } from "./site-url";

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("SITE_URL", "https://example.com");
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", undefined);
  vi.stubEnv("VERCEL_URL", undefined);
  vi.stubEnv("NODE_ENV", undefined);
});

afterAll(() => {
  vi.unstubAllEnvs();
});

test("allows root and disallows private paths, includes sitemap", () => {
  const robots = buildRobots();
  expect(robots).toContain("User-agent: *");
  expect(robots).toContain("Allow: /");
  expect(robots).toContain("Disallow: /app/");
  expect(robots).toContain("Disallow: /super-admin/");
  expect(robots).toContain("Disallow: /mesa/");
  expect(robots).toContain("Disallow: /login");
  expect(robots).toContain("Disallow: /cadastro");
  expect(robots).toContain("Disallow: /esqueci-senha");
  expect(robots).toContain("Disallow: /redefinir-senha");
  expect(robots).toContain("Disallow: /api/");
  expect(robots).toContain("Sitemap: https://example.com/sitemap.xml");
});

test("uses SITE_URL for sitemap", () => {
  vi.stubEnv("SITE_URL", "https://meusite.com.br");
  const robots = buildRobots();
  expect(robots).toContain("Sitemap: https://meusite.com.br/sitemap.xml");
});