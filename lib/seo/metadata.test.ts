import { beforeEach, afterAll, test, expect, vi } from "vitest";
import { buildMetadata } from "./metadata";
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

test("generates title, description, canonical, og:url without query", () => {
  const meta = buildMetadata({
    title: "Planos e preços | QR Mesa Cardápio",
    description: "Assine a partir de R$ 49,90/mês. 7 dias grátis.",
    path: "/planos?assinatura=retorno",
  });
  expect(meta.title).toBe("Planos e preços | QR Mesa Cardápio");
  expect(meta.description).toBe("Assine a partir de R$ 49,90/mês. 7 dias grátis.");
  expect(meta.alternates?.canonical).toBe("https://example.com/planos");
  expect(meta.openGraph?.url).toBe("https://example.com/planos");
  expect(meta.robots).toBe("index, follow");
});

test("adds noindex when requested", () => {
  const meta = buildMetadata({
    title: "Login | QR Mesa Cardápio",
    path: "/login",
    noindex: true,
  });
  expect(meta.robots).toBe("noindex, follow");
});

test("uses ogImage when provided", () => {
  const meta = buildMetadata({
    title: "Restaurante X",
    path: "/restaurante-x",
    ogImage: "/images/banner.jpg",
  });
  expect(meta.openGraph?.images).toContainEqual(expect.objectContaining({ url: "https://example.com/images/banner.jpg" }));
});

test("falls back to default og:image when not provided", () => {
  const meta = buildMetadata({
    title: "Test",
    path: "/test",
  });
  expect(meta.openGraph?.images).toContainEqual(expect.objectContaining({ url: "https://example.com/images/og-cardapio.png" }));
});

test("includes twitter card metadata", () => {
  const meta = buildMetadata({
    title: "Test",
    description: "Test description",
    path: "/test",
  });
  expect(meta.twitter).toBeDefined();
  // twitter is typed as TwitterMetadata in Next 15, check at runtime
  const twitter = meta.twitter as Record<string, string> | undefined;
  expect(twitter?.card).toBe("summary_large_image");
  expect(twitter?.title).toBe("Test");
  expect(twitter?.description).toBe("Test description");
});