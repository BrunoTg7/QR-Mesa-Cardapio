import { beforeEach, afterAll, test, expect, vi } from "vitest";
import { getSiteUrl } from "./site-url";

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("SITE_URL", undefined);
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", undefined);
  vi.stubEnv("VERCEL_URL", undefined);
  vi.stubEnv("NODE_ENV", undefined);
});

afterAll(() => {
  vi.unstubAllEnvs();
});

test("prefers SITE_URL", () => {
  vi.stubEnv("SITE_URL", "https://example.com");
  expect(getSiteUrl()).toBe("https://example.com");
});

test("falls back to VERCEL_PROJECT_PRODUCTION_URL", () => {
  vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "proj.vercel.app");
  expect(getSiteUrl()).toBe("https://proj.vercel.app");
});

test("falls back to VERCEL_URL", () => {
  vi.stubEnv("VERCEL_URL", "branch.vercel.app");
  expect(getSiteUrl()).toBe("https://branch.vercel.app");
});

test("falls back to localhost in development", () => {
  vi.stubEnv("NODE_ENV", "development");
  expect(getSiteUrl()).toBe("http://localhost:3000");
});

test("strips trailing slashes from SITE_URL", () => {
  vi.stubEnv("SITE_URL", "https://example.com///");
  expect(getSiteUrl()).toBe("https://example.com");
});
