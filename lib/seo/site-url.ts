export function getSiteUrl(): string {
  const env = process.env;
  if (env.SITE_URL) return env.SITE_URL.replace(/\/+$/, "");
  if (env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (env.VERCEL_URL) return `https://${env.VERCEL_URL}`;
  if (env.NODE_ENV === "development") return "http://localhost:3000";
  console.warn("[SEO] SITE_URL not set; using fallback. Configure SITE_URL in production.");
  return "https://qrmesacardapio.vercel.app";
}
