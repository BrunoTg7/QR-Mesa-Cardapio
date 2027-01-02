# Next.js SEO Vitrine - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Migrate the public vitrine (landing, planos, auth, legal, restaurant menus, product pages) to Next.js App Router with SSR, generating robots.txt, sitemap.xml, Open Graph, JSON-LD (Organization, SoftwareApplication, Restaurant/LocalBusiness, Product/Offer, BreadcrumbList) and a Google Merchant Center feed, while preserving all existing URLs and Supabase integration.

**Architecture:** Next.js App Router with Server Components for indexable routes. Supabase SSR via `@supabase/ssr` for session and public data. Shared `lib/seo` utilities for metadata, JSON-LD builders, and sitemap/robots generators. A transitional structure keeps the legacy Vite SPA under `src/` until later phases. All canonical URLs derive from a single `getSiteUrl()` resolver.

**Tech Stack:** Next.js 16 (App Router), React 19, Tailwind CSS v4, `@supabase/ssr`, TypeScript 5.7, Vitest + jsdom, `oxfmt` formatting. Existing Supabase schema and Edge Functions unchanged.

**Spec:** `docs/superpowers/specs/2026-12-05-nextjs-seo-vitrine-design.md`

## Global Constraints

- React 19 + React DOM 19 must remain the runtime versions.
- Tailwind CSS v4 via `@tailwindcss/vite` plugin (or Next.js equivalent).
- All strings containing apostrophes use double quotes; no unescaped apostrophes in single-quoted strings.
- Components exported as default exports.
- `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:db`, `pnpm format` must pass on every commit.
- `SITE_URL` (or Vercel fallback) is the only source of canonical origin; no hardcoded domains.
- JSON-LD must use only data visible in the rendered HTML; never invent prices, ratings, FAQs, geo, or availability.
- Merchant Center feed limited to 100k items; plan documents split-by-restaurant if exceeded.
- Legacy Vite SPA stays functional until Phase 4 removal; no breaking URL changes.

## Review Focus

1. **Legacy noindex on QR routes and private paths:** the current `src/lib/seo.ts` only noindexes `/mesa/<n>` without the slug prefix, and never applies to `/app/*` or `/login`. After migration, these must be covered by Next.js metadata or middleware, else they leak into the index.
2. **Robots meta persistence bug:** `applyPageMeta` only writes `robots` when present; navigating from a `noindex` route to an indexable one leaves `noindex` in the head. Next.js metadata replaces per route, so this is fixed by design, but verify that server-rendered metadata includes explicit `robots: 'index, follow'` for indexable pages.
3. **JSON-LD parity with visible content:** every `Product`/`Offer` emitted must match the price, stock, and availability shown in the same page's HTML. Test each builder against the exact view model.
4. **Sitemap/feed includes only published, visible entities:** unpublished restaurants, paused products, out-of-window items, and private paths must be absent. The catalog query and view must enforce this.
5. **Auth pages metadata and canonical:** `/cadastro` indexable with proper title/description; `/login`, `/esqueci-senha`, `/redefinir-senha` are `noindex, follow`; canonical strips query strings.

---

### Task 1: Next.js foundation, Tailwind v4, Supabase SSR, and domain resolver

**Files:**
- Create: `package.json` (add Next.js, `@supabase/ssr`, remove Vite from prod)
- Create: `next.config.ts`
- Create: `tsconfig.json` (App Router paths)
- Create: `app/layout.tsx`
- Create: `app/globals.css`
- Create: `lib/supabase/server.ts`
- Create: `lib/seo/site-url.ts`
- Create: `middleware.ts` (auth session refresh)
- Modify: `.gitignore` (add `.next`, `next-env.d.ts`)
- Test: `lib/seo/site-url.test.ts`

**Interfaces:**
- Consumes: none
- Produces:
  - `getSiteUrl(): string` in `lib/seo/site-url.ts`
  - `createServerClient(): SupabaseClient` in `lib/supabase/server.ts`
  - Global CSS with Tailwind v4 import and design tokens

- [ ] **Step 1: Write failing test for `getSiteUrl`**

```ts
// lib/seo/site-url.test.ts
import { getSiteUrl } from "./site-url";

test("prefers SITE_URL", () => {
  process.env.SITE_URL = "https://example.com";
  expect(getSiteUrl()).toBe("https://example.com");
});

test("falls back to VERCEL_PROJECT_PRODUCTION_URL", () => {
  delete process.env.SITE_URL;
  process.env.VERCEL_PROJECT_PRODUCTION_URL = "https://proj.vercel.app";
  expect(getSiteUrl()).toBe("https://proj.vercel.app");
});

test("falls back to VERCEL_URL", () => {
  delete process.env.SITE_URL;
  delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
  process.env.VERCEL_URL = "https://branch.vercel.app";
  expect(getSiteUrl()).toBe("https://branch.vercel.app");
});

test("falls back to localhost in development", () => {
  delete process.env.SITE_URL;
  delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
  delete process.env.VERCEL_URL;
  process.env.NODE_ENV = "development";
  expect(getSiteUrl()).toBe("http://localhost:3000");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test lib/seo/site-url.test.ts -v`
Expected: FAIL (module not found)

- [ ] **Step 3: Implement `getSiteUrl` in `lib/seo/site-url.ts`**

```ts
// lib/seo/site-url.ts
export function getSiteUrl(): string {
  const env = process.env;
  if (env.SITE_URL) return env.SITE_URL.replace(/\/+$/, "");
  if (env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (env.VERCEL_URL) return `https://${env.VERCEL_URL}`;
  if (env.NODE_ENV === "development") return "http://localhost:3000";
  // Production without SITE_URL: warn and use Vercel project URL if detectable
  console.warn("[SEO] SITE_URL not set; using fallback. Configure SITE_URL in production.");
  return "https://qrmesacardapio.vercel.app"; // placeholder, never used if SITE_URL set
}
```

- [ ] **Step 4: Implement Supabase server client in `lib/supabase/server.ts`**

```ts
// lib/supabase/server.ts
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import type { Database } from "@/types/supabase"; // generated or manual

export function createServerClient(): ReturnType<typeof createServerClient<Database>> {
  const cookieStore = await cookies();
  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // Server Component can't set cookies; ignore
          }
        },
      },
    },
  );
}
```

- [ ] **Step 5: Create `next.config.ts` with CSP headers (nonce-free, SRI later) and image domains**

```ts
// next.config.ts
import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

const cspHeader = `
  default-src 'self';
  script-src 'self'${isDev ? " 'unsafe-eval'" : ""};
  style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
  font-src 'self' data: https://fonts.gstatic.com;
  img-src 'self' data: blob: https:;
  connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.mercadopago.com https://*.mercadopago.com.br;
  frame-src 'self' https://*.mercadopago.com https://*.mercadopago.com.br;
  frame-ancestors 'self';
  base-uri 'self';
  form-action 'self';
  object-src 'none';
  upgrade-insecure-requests;
`.replace(/\s{2,}/g, " ").trim();

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), microphone=()" },
          { key: "Content-Security-Policy", value: cspHeader },
        ],
      },
    ];
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "*.supabase.co" },
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
    ],
  },
};

export default nextConfig;
```

- [ ] **Step 6: Create `app/layout.tsx` with providers, fonts, and skip link**

```tsx
// app/layout.tsx
import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/Toaster";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: {
    default: "QR Mesa Cardápio - Cardápio digital por QR Code para restaurantes",
    template: "%s | QR Mesa Cardápio",
  },
  description: "Crie um cardápio digital por QR Code, receba pedidos da mesa na cozinha e controle comanda, caixa e equipe em tempo real. Teste 7 dias grátis.",
  robots: "index, follow",
  openGraph: {
    type: "website",
    locale: "pt_BR",
    siteName: "QR Mesa Cardápio",
    title: "QR Mesa Cardápio - Cardápio digital por QR Code para restaurantes",
    description: "Crie um cardápio digital por QR Code, receba pedidos da mesa na cozinha e controle comanda, caixa e equipe em tempo real. Teste 7 dias grátis.",
    images: ["/images/og-cardapio.png"],
  },
  twitter: {
    card: "summary_large_image",
    title: "QR Mesa Cardápio",
    description: "Crie um cardápio digital por QR Code, receba pedidos da mesa na cozinha e controle comanda, caixa e equipe em tempo real. Teste 7 dias grátis.",
    images: ["/images/og-cardapio.png"],
  },
  icons: {
    icon: "/favicon.ico",
  },
};

export const viewport: Viewport = {
  themeColor: "#1e4433",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${inter.variable} antialiased`}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      </head>
      <body className="min-h-screen bg-[#f8f8f5] text-[#202a27]">
        <a href="#conteudo" className="skip-link">
          Pular para o conteúdo
        </a>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
```

- [ ] **Step 7: Create `app/globals.css` with Tailwind v4 import and design tokens**

```css
/* app/globals.css */
@import "tailwindcss";
@import url("https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700;800&family=Manrope:wght@400;500;600;700;800&display=swap");

:root {
  font-family: "DM Sans", sans-serif;
  color: #202a27;
  background: #f8f8f5;
  font-synthesis: none;
}

button, input, textarea, select { font: inherit; }
button { cursor: pointer; }
button:disabled { cursor: not-allowed; opacity: 0.5; }
button:focus-visible, a:focus-visible, input:focus-visible, textarea:focus-visible, select:focus-visible {
  outline: 2px solid #6eaa69; outline-offset: 3px;
}

.skip-link {
  position: absolute; top: 0; left: -9999px; z-index: 100;
  border-radius: 0 0 11px 0; background: #204a34;
  padding: 12px 18px; color: white; font-size: 13px; font-weight: 700;
}
.skip-link:focus { left: 0; }

[tabindex="-1"]:focus { outline: none; }

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}

.page-title, .section-title { font-family: "Manrope", sans-serif; }
.page-title {
  font-size: clamp(25px, 3vw, 31px); font-weight: 800; letter-spacing: -0.052em;
  line-height: 1.2; color: #22362a;
}
.section-title {
  font-size: 18px; font-weight: 800; letter-spacing: -0.04em; color: #25382c;
}
.eyebrow {
  font-size: 10px; font-weight: 800; letter-spacing: 0.15em; color: #55715a;
}
.btn-primary {
  display: inline-flex; align-items: center; gap: 9px; min-height: 44px;
  border-radius: 11px; background: #204a34; padding: 0 18px;
  color: white; font-size: 12px; font-weight: 700;
  transition: background 0.18s, transform 0.18s;
}
.btn-primary:hover:not(:disabled) { background: #346749; transform: translateY(-1px); }
.btn-primary:active:not(:disabled) { transform: translateY(0); background: #163c29; }
```

- [ ] **Step 8: Create `middleware.ts` for Supabase session refresh**

```ts
// middleware.ts
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function middleware(request: NextRequest) {
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() { return request.cookies.getAll(); },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            request.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  await supabase.auth.getUser();
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.png$).*)"],
};
```

- [ ] **Step 9: Run tests and verify pass**

Run: `pnpm test lib/seo/site-url.test.ts -v`
Expected: PASS

- [ ] **Step 10: Typecheck and format**

Run: `pnpm typecheck && pnpm format`
Expected: PASS

- [ ] **Step 11: Commit**

```bash
git add package.json next.config.ts tsconfig.json app/layout.tsx app/globals.css lib/supabase/server.ts lib/seo/site-url.ts lib/seo/site-url.test.ts middleware.ts .gitignore
git commit -m "feat(next): foundation, Tailwind v4, Supabase SSR, domain resolver"
```

---

### Task 2: Shared metadata helpers and per-route metadata exports

**Files:**
- Create: `lib/seo/metadata.ts`
- Create: `lib/seo/metadata.test.ts`
- Create: `lib/seo/robots.ts`
- Create: `lib/seo/robots.test.ts`

**Interfaces:**
- Consumes: `getSiteUrl()` from Task 1
- Produces:
  - `buildMetadata(input: { title: string; description?: string; path: string; ogImage?: string; noindex?: boolean; }): Metadata`
  - `buildRobots(): string` (used by `app/robots.ts`)

- [ ] **Step 1: Write failing tests for `buildMetadata`**

```ts
// lib/seo/metadata.test.ts
import { buildMetadata } from "./metadata";
import { getSiteUrl } from "./site-url";

beforeEach(() => {
  process.env.SITE_URL = "https://example.com";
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test lib/seo/metadata.test.ts -v`
Expected: FAIL

- [ ] **Step 3: Implement `buildMetadata` in `lib/seo/metadata.ts`**

```ts
// lib/seo/metadata.ts
import { Metadata } from "next";
import { getSiteUrl } from "./site-url";

export interface BuildMetadataInput {
  title: string;
  description?: string;
  path: string;
  ogImage?: string;
  noindex?: boolean;
}

export function buildMetadata({ title, description, path, ogImage, noindex }: BuildMetadataInput): Metadata {
  const siteUrl = getSiteUrl();
  const cleanPath = path.split("?")[0] ?? "/";
  const canonical = `${siteUrl}${cleanPath}`;
  const ogImageUrl = ogImage ? `${siteUrl}${ogImage}` : `${siteUrl}/images/og-cardapio.png`;

  return {
    title,
    description,
    robots: noindex ? "noindex, follow" : "index, follow",
    alternates: { canonical },
    openGraph: {
      title,
      description,
      url: canonical,
      siteName: "QR Mesa Cardápio",
      type: "website",
      locale: "pt_BR",
      images: [{ url: ogImageUrl, width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImageUrl],
    },
    other: { "og:type": "website" },
  };
}
```

- [ ] **Step 4: Write failing tests for `buildRobots`**

```ts
// lib/seo/robots.test.ts
import { buildRobots } from "./robots";
import { getSiteUrl } from "./site-url";

beforeEach(() => {
  process.env.SITE_URL = "https://example.com";
});

test("allows root and disallows private paths, includes sitemap", () => {
  const robots = buildRobots();
  expect(robots).toContain("User-agent: *");
  expect(robots).toContain("Allow: /");
  expect(robots).toContain("Disallow: /app/");
  expect(robots).toContain("Disallow: /super-admin/");
  expect(robots).toContain("Disallow: /mesa/");
  expect(robots).toContain("Sitemap: https://example.com/sitemap.xml");
});
```

- [ ] **Step 5: Run test to verify it fails**

Run: `pnpm test lib/seo/robots.test.ts -v`
Expected: FAIL

- [ ] **Step 6: Implement `buildRobots` in `lib/seo/robots.ts`**

```ts
// lib/seo/robots.ts
import { getSiteUrl } from "./site-url";

export function buildRobots(): string {
  const siteUrl = getSiteUrl();
  return `User-agent: *
Allow: /
Disallow: /app/
Disallow: /super-admin/
Disallow: /mesa/
Disallow: /login
Disallow: /cadastro
Disallow: /esqueci-senha
Disallow: /redefinir-senha
Disallow: /api/
Sitemap: ${siteUrl}/sitemap.xml
`;
}
```

- [ ] **Step 7: Run tests, typecheck, format, commit**

Run: `pnpm test lib/seo/metadata.test.ts lib/seo/robots.test.ts -v && pnpm typecheck && pnpm format`
Expected: PASS

```bash
git add lib/seo/metadata.ts lib/seo/metadata.test.ts lib/seo/robots.ts lib/seo/robots.test.ts
git commit -m "feat(seo): metadata and robots helpers"
```

---

### Task 3: JSON-LD builders for Organization, SoftwareApplication, Restaurant, Product, BreadcrumbList

**Files:**
- Create: `lib/seo/jsonld.ts`
- Create: `lib/seo/jsonld.test.ts`
- Create: `lib/seo/types.ts` (shared SEO types)

**Interfaces:**
- Consumes: `getSiteUrl()`, SEO types
- Produces:
  - `buildOrganizationJsonLd(): object`
  - `buildSoftwareApplicationJsonLd(plans: PlanOffer[]): object`
  - `buildRestaurantJsonLd(input: RestaurantSeoInput): object`
  - `buildProductJsonLd(input: ProductSeoInput): object`
  - `buildBreadcrumbListJsonLd(items: { name: string; url: string }[]): object`
  - Helper: `availabilityForProduct(stockQty: number | null, isOpen: boolean): string`

- [ ] **Step 1: Define SEO types in `lib/seo/types.ts`**

```ts
// lib/seo/types.ts
export interface PlanOffer {
  id: "basico" | "profissional";
  name: string;
  price: number; // cents or decimal, e.g. 49.90
  priceCurrency: "BRL";
  description: string;
}

export interface RestaurantSeoInput {
  id: string;
  name: string;
  slug: string;
  city?: string | null;
  logoUrl?: string;
  bannerUrl?: string;
  description?: string;
  hours?: string;
  address?: string;
  phone?: string;
}

export interface ProductSeoInput {
  id: string;
  name: string;
  description: string;
  price: number; // decimal BRL
  category: string;
  image: string;
  stockQty: number | null;
  available: boolean;
  windows: import("@/data").ProductWindow[]; // for isOpenNow
}

export type JsonLdGraph = object | object[];
```

- [ ] **Step 2: Write failing tests for JSON-LD builders**

```ts
// lib/seo/jsonld.test.ts
import {
  buildOrganizationJsonLd,
  buildSoftwareApplicationJsonLd,
  buildRestaurantJsonLd,
  buildProductJsonLd,
  buildBreadcrumbListJsonLd,
  availabilityForProduct,
} from "./jsonld";
import { getSiteUrl } from "./site-url";

beforeAll(() => {
  process.env.SITE_URL = "https://example.com";
});

test("Organization has required fields", () => {
  const json = buildOrganizationJsonLd();
  expect(json["@context"]).toBe("https://schema.org");
  expect(json["@type"]).toBe("Organization");
  expect(json["name"]).toBe("QR Mesa Cardápio");
  expect(json["url"]).toBe("https://example.com");
  expect(json["logo"]).toBe("https://example.com/images/logo.webp");
  expect(json["sameAs"]).toBeInstanceOf(Array);
});

test("SoftwareApplication with two offers", () => {
  const json = buildSoftwareApplicationJsonLd([
    { id: "basico", name: "Básico", price: 49.90, priceCurrency: "BRL", description: "Até 15 mesas" },
    { id: "profissional", name: "Profissional", price: 89.90, priceCurrency: "BRL", description: "Mesas ilimitadas" },
  ]);
  expect(json["@type"]).toBe("SoftwareApplication");
  expect(json["offers"]).toHaveLength(2);
  expect(json["offers"][0]["price"]).toBe("49.90");
  expect(json["offers"][0]["priceCurrency"]).toBe("BRL");
  expect(json["offers"][0]["availability"]).toBe("https://schema.org/InStock");
});

test("Restaurant includes address when city exists", () => {
  const json = buildRestaurantJsonLd({
    id: "r1", name: "Casa do Pátio", slug: "casa-do-patio",
    city: "São Paulo", logoUrl: "/logo.webp", bannerUrl: "/banner.jpg",
    description: "Melhor cardápio", hours: "11h–23h", address: "Rua A, 123", phone: "(11) 99999-9999",
  });
  expect(json["@type"]).toBe("Restaurant");
  expect(json["address"]["@type"]).toBe("PostalAddress");
  expect(json["address"]["addressLocality"]).toBe("São Paulo");
  expect(json["address"]["addressCountry"]).toBe("BR");
  expect(json["telephone"]).toBe("+55 11 99999-9999");
  expect(json["areaServed"]).toEqual({ "@type": "City", name: "São Paulo" });
  expect(json["openingHours"]).toBeUndefined(); // hours text not structured
});

test("Product availability maps stockQty=0 to OutOfStock", () => {
  const json = buildProductJsonLd({
    id: "p1", name: "Burger", description: "Delicious", price: 29.90, category: "Lanches",
    image: "/burger.jpg", stockQty: 0, available: true, windows: [],
  });
  const product = Array.isArray(json) ? json[0] : json;
  expect(product["offers"]["availability"]).toBe("https://schema.org/OutOfStock");
});

test("Product availability maps stockQty>0 to InStock", () => {
  const json = buildProductJsonLd({
    id: "p1", name: "Burger", description: "Delicious", price: 29.90, category: "Lanches",
    image: "/burger.jpg", stockQty: 10, available: true, windows: [],
  });
  const product = Array.isArray(json) ? json[0] : json;
  expect(product["offers"]["availability"]).toBe("https://schema.org/InStock");
});

test("BreadcrumbList builds correct hierarchy", () => {
  const json = buildBreadcrumbListJsonLd([
    { name: "Início", url: "https://example.com/" },
    { name: "Planos", url: "https://example.com/planos" },
  ]);
  expect(json["@type"]).toBe("BreadcrumbList");
  expect(json["itemListElement"]).toHaveLength(2);
  expect(json["itemListElement"][0]["item"]["@id"]).toBe("https://example.com/");
});
```

- [ ] **Step 3: Run tests to verify they fail**

Run: `pnpm test lib/seo/jsonld.test.ts -v`
Expected: FAIL

- [ ] **Step 4: Implement builders in `lib/seo/jsonld.ts`**

```ts
// lib/seo/jsonld.ts
import { getSiteUrl } from "./site-url";
import { isOpenNow } from "@/lib/schedule";
import type { PlanOffer, RestaurantSeoInput, ProductSeoInput } from "./types";

export function buildOrganizationJsonLd(): object {
  const siteUrl = getSiteUrl();
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "QR Mesa Cardápio",
    url: siteUrl,
    logo: `${siteUrl}/images/logo.webp`,
    sameAs: [],
  };
}

export function buildSoftwareApplicationJsonLd(plans: PlanOffer[]): object {
  const siteUrl = getSiteUrl();
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "QR Mesa Cardápio",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    url: `${siteUrl}/`,
    offers: plans.map((plan) => ({
      "@type": "Offer",
      name: plan.name,
      price: plan.price.toFixed(2),
      priceCurrency: plan.priceCurrency,
      availability: "https://schema.org/InStock",
      url: `${siteUrl}/planos#${plan.id}`,
      description: plan.description,
    })),
  };
}

export function buildRestaurantJsonLd(input: RestaurantSeoInput): object {
  const siteUrl = getSiteUrl();
  const restaurantUrl = `${siteUrl}/${input.slug}`;
  const graph: object[] = [
    {
      "@context": "https://schema.org",
      "@type": "Restaurant",
      "@id": `${restaurantUrl}#restaurant`,
      name: input.name,
      url: restaurantUrl,
      description: input.description,
      image: input.bannerUrl ? `${siteUrl}${input.bannerUrl}` : `${siteUrl}/images/og-cardapio.png`,
      logo: input.logoUrl ? `${siteUrl}${input.logoUrl}` : undefined,
      telephone: input.phone ? formatPhone(input.phone) : undefined,
      address: input.address || input.city ? {
        "@type": "PostalAddress",
        streetAddress: input.address,
        addressLocality: input.city,
        addressCountry: "BR",
      } : undefined,
      areaServed: input.city ? { "@type": "City", name: input.city } : undefined,
      openingHours: input.hours || undefined,
    },
  ];
  return graph.length === 1 ? graph[0] : graph;
}

export function buildProductJsonLd(input: ProductSeoInput): object {
  const siteUrl = getSiteUrl();
  const productUrl = `${siteUrl}/${input.id}`; // will be overridden by page with correct slug
  const isOpen = isOpenNow(input.windows);
  const availability = availabilityForProduct(input.stockQty, isOpen);
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `${productUrl}#product`,
    name: input.name,
    description: input.description,
    category: input.category,
    image: `${siteUrl}${input.image}`,
    url: productUrl,
    offers: {
      "@type": "Offer",
      price: input.price.toFixed(2),
      priceCurrency: "BRL",
      availability,
      url: productUrl,
      seller: { "@type": "Organization", name: "QR Mesa Cardápio" },
    },
  };
}

export function buildBreadcrumbListJsonLd(items: { name: string; url: string }[]): object {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: { "@id": item.url },
    })),
  };
}

export function availabilityForProduct(stockQty: number | null, isOpen: boolean): string {
  if (!isOpen) return "https://schema.org/OutOfStock";
  if (stockQty === 0) return "https://schema.org/OutOfStock";
  return "https://schema.org/InStock";
}

function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length === 11) return `+55 ${digits.slice(0, 2)} ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `+55 ${digits.slice(0, 2)} ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return phone;
}
```

- [ ] **Step 5: Run tests, typecheck, format, commit**

Run: `pnpm test lib/seo/jsonld.test.ts -v && pnpm typecheck && pnpm format`
Expected: PASS

```bash
git add lib/seo/types.ts lib/seo/jsonld.ts lib/seo/jsonld.test.ts
git commit -m "feat(seo): JSON-LD builders for Organization, SoftwareApplication, Restaurant, Product, BreadcrumbList"
```

---

### Task 4: Database migration for `updated_at`, public SEO views, and pgTAP tests

**Files:**
- Create: `supabase/24_seo_vitrine.sql`
- Create: `supabase/tests/14_seo.sql`
- Modify: `scripts/db-test.mjs` (if needed to include new test)

**Interfaces:**
- Consumes: existing `restaurants`, `products`, `categories` tables
- Produces:
  - `updated_at` columns with triggers on `restaurants` and `products`
  - `public.seo_restaurants` view (published, with `updated_at`)
  - `public.seo_products` view (public products with `updated_at`, `restaurant_slug`, `restaurant_id`)
  - Grants `SELECT` on views to `anon`

- [ ] **Step 1: Write migration `supabase/24_seo_vitrine.sql`**

```sql
-- supabase/24_seo_vitrine.sql
-- 1. Add updated_at to restaurants
alter table public.restaurants
  add column if not exists updated_at timestamptz not null default now();

-- 2. Add updated_at to products
alter table public.products
  add column if not exists updated_at timestamptz not null default now();

-- 3. Trigger function (idempotent)
create or replace function private.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- 4. Triggers
drop trigger if exists trigger_restaurants_updated_at on public.restaurants;
create trigger trigger_restaurants_updated_at
  before update on public.restaurants
  for each row execute function private.set_updated_at();

drop trigger if exists trigger_products_updated_at on public.products;
create trigger trigger_products_updated_at
  before update on public.products
  for each row execute function private.set_updated_at();

-- 5. Backfill existing rows
update public.restaurants set updated_at = coalesce(updated_at, created_at, now()) where updated_at is null;
update public.products set updated_at = coalesce(updated_at, created_at, now()) where updated_at is null;

-- 6. Public SEO view for restaurants (published only)
create or replace view public.seo_restaurants with (security_invoker = true) as
select
  id, name, slug, city, logo_url, banner_url, theme_color,
  description, hours, address, phone, updated_at
from public.restaurants
where published = true;

-- 7. Public SEO view for products (available, with restaurant join)
create or replace view public.seo_products with (security_invoker = true) as
select
  p.id, p.name, p.description, p.price, p.image, p.category,
  p.stock_qty, p.available, p.schedule, p.updated_at,
  r.slug as restaurant_slug, r.id as restaurant_id
from public.products p
join public.restaurants r on r.id = p.restaurant_id
where p.available = true
  and r.published = true;

-- 8. Grants
grant select on public.seo_restaurants to anon;
grant select on public.seo_products to anon;
```

- [ ] **Step 2: Write pgTAP test `supabase/tests/14_seo.sql`**

```sql
-- supabase/tests/14_seo.sql
begin;

select plan(6);

-- updated_at exists and trigger works
select has_column('public.restaurants', 'updated_at', 'restaurants has updated_at');
select has_column('public.products', 'updated_at', 'products has updated_at');

-- Trigger updates updated_at on restaurant update
do $$
declare
  v_id uuid;
  v_before timestamptz;
  v_after timestamptz;
begin
  insert into public.restaurants (owner_id, name, slug, city, plan, status, monthly_price)
  values (gen_random_uuid(), 'Test Rest', 'test-rest', 'City', 'basico', 'ativo', 49.90)
  returning id, updated_at into v_id, v_before;
  perform pg_sleep(0.01);
  update public.restaurants set name = 'Test Rest 2' where id = v_id;
  select updated_at into v_after from public.restaurants where id = v_id;
  select isnt(v_before, v_after, 'restaurant updated_at changes on update');
end $$;

-- Trigger updates updated_at on product update
do $$
declare
  v_rest_id uuid;
  v_prod_id uuid;
  v_before timestamptz;
  v_after timestamptz;
begin
  insert into public.restaurants (owner_id, name, slug, city, plan, status, monthly_price)
  values (gen_random_uuid(), 'Test Rest 2', 'test-rest-2', 'City', 'basico', 'ativo', 49.90)
  returning id into v_rest_id;
  insert into public.products (restaurant_id, name, description, price, category, image, available, stock_qty, schedule)
  values (v_rest_id, 'Test Prod', 'Desc', 10.00, 'Cat', '/img.jpg', true, 5, '[]'::jsonb)
  returning id, updated_at into v_prod_id, v_before;
  perform pg_sleep(0.01);
  update public.products set price = 12.00 where id = v_prod_id;
  select updated_at into v_after from public.products where id = v_prod_id;
  select isnt(v_before, v_after, 'product updated_at changes on update');
end $$;

-- Views expose only published/available
select results_eq(
  $$ select count(*) from public.seo_restaurants $$,
  $$ select count(*) from public.restaurants where published = true $$,
  'seo_restaurants matches published restaurants'
);

select results_eq(
  $$ select count(*) from public.seo_products $$,
  $$ select count(*) from public.products p join public.restaurants r on r.id = p.restaurant_id
       where p.available = true and r.published = true $$,
  'seo_products matches available products of published restaurants'
);

-- anon can select
select has_any_column_privilege('anon', 'public.seo_restaurants', 'select', 'anon can select seo_restaurants');
select has_any_column_privilege('anon', 'public.seo_products', 'select', 'anon can select seo_products');

select * from finish();
rollback;
```

- [ ] **Step 3: Run DB test suite**

Run: `pnpm test:db`
Expected: PASS (all 34+ existing tests + 6 new)

- [ ] **Step 4: Typecheck, format, commit**

Run: `pnpm typecheck && pnpm format`

```bash
git add supabase/24_seo_vitrine.sql supabase/tests/14_seo.sql
git commit -m "feat(db): updated_at triggers and public SEO views for sitemap/feed"
```

---

### Task 5: Server-side data layer for public menu, product, and SEO catalog

**Files:**
- Create: `lib/server/supabase-public.ts`
- Create: `lib/server/public-menu.ts`
- Create: `lib/server/seo-catalog.ts`
- Create: `lib/server/schedule.ts`
- Create: `lib/server/cache.ts`
- Create: `lib/server/public-menu.test.ts`
- Create: `lib/server/seo-catalog.test.ts`

**Interfaces:**
- Consumes: `createServerClient()` from Task 1, DB views from Task 4
- Produces:
  - `getPublicMenu(slug: string): Promise<PublicMenuData | null>`
  - `getPublicProduct(slug: string, productId: string): Promise<PublicProductData | null>`
  - `getSeoCatalog(): Promise<SeoCatalog>`
  - `isProductOpen(product: SeoProduct, now?: Date): boolean` (server version of `isOpenNow`)

```ts
// Types (lib/server/types.ts or inline)
export interface PublicMenuData {
  restaurant: {
    id: string; name: string; slug: string; city: string | null;
    logoUrl: string; bannerUrl: string; themeColor: string;
    description: string; hours: string; address: string; phone: string;
    updatedAt: string;
  };
  products: SeoProduct[];
  categories: string[];
}

export interface PublicProductData {
  restaurant: { id: string; slug: string; name: string };
  product: SeoProduct;
}

export interface SeoProduct {
  id: string; name: string; description: string; price: number;
  category: string; image: string; stockQty: number | null;
  available: boolean; windows: import("@/data").ProductWindow[];
  updatedAt: string;
  restaurantSlug: string;
}

export interface SeoCatalog {
  restaurants: { slug: string; updatedAt: string }[];
  products: { id: string; restaurantSlug: string; updatedAt: string }[];
}
```

- [ ] **Step 1: Write failing tests for `getPublicMenu` and `getSeoCatalog`**

```ts
// lib/server/public-menu.test.ts
import { getPublicMenu, getPublicProduct } from "./public-menu";
import { createServerClient } from "@/lib/supabase/server";

jest.mock("@/lib/supabase/server");

test("getPublicMenu returns null for unknown slug", async () => {
  const mockClient = { from: jest.fn().mockReturnThis(), select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }) };
  (createServerClient as jest.Mock).mockReturnValue(mockClient);

  const result = await getPublicMenu("nao-existe");
  expect(result).toBeNull();
});

test("getPublicMenu returns restaurant and products", async () => {
  const restaurant = { id: "r1", name: "Casa", slug: "casa", city: "SP", logo_url: "/l.webp", banner_url: "/b.jpg", theme_color: "#123", description: "Desc", hours: "11-23", address: "Rua A", phone: "11999999999", updated_at: new Date().toISOString() };
  const products = [{ id: "p1", name: "Burger", description: "D", price: 20, image: "/i.jpg", category: "Lanches", stock_qty: 5, available: true, schedule: [], updated_at: new Date().toISOString(), restaurant_id: "r1" }];
  const mockClient = {
    from: jest.fn((table) => {
      if (table === "seo_restaurants") return { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), maybeSingle: jest.fn().mockResolvedValue({ data: restaurant, error: null }) };
      if (table === "products") return { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), order: jest.fn().mockResolvedValue({ data: products, error: null }) };
      if (table === "categories") return { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), order: jest.fn().mockResolvedValue({ data: [{ name: "Lanches" }], error: null }) };
      return { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(), maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }) };
    }),
  };
  (createServerClient as jest.Mock).mockReturnValue(mockClient);

  const result = await getPublicMenu("casa");
  expect(result).not.toBeNull();
  expect(result!.restaurant.name).toBe("Casa");
  expect(result!.products).toHaveLength(1);
});
```

```ts
// lib/server/seo-catalog.test.ts
import { getSeoCatalog } from "./seo-catalog";
import { createServerClient } from "@/lib/supabase/server";

jest.mock("@/lib/supabase/server");

test("getSeoCatalog returns restaurants and products with updatedAt", async () => {
  const restaurants = [{ slug: "casa", updated_at: "2024-01-01T00:00:00Z" }];
  const products = [{ id: "p1", restaurant_slug: "casa", updated_at: "2024-01-02T00:00:00Z" }];
  const mockClient = {
    from: jest.fn((table) => {
      if (table === "seo_restaurants") return { select: jest.fn().mockResolvedValue({ data: restaurants, error: null }) };
      if (table === "seo_products") return { select: jest.fn().mockResolvedValue({ data: products, error: null }) };
      return { select: jest.fn().mockResolvedValue({ data: [], error: null }) };
    }),
  };
  (createServerClient as jest.Mock).mockReturnValue(mockClient);

  const catalog = await getSeoCatalog();
  expect(catalog.restaurants).toHaveLength(1);
  expect(catalog.products).toHaveLength(1);
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm test lib/server/public-menu.test.ts lib/server/seo-catalog.test.ts -v`
Expected: FAIL

- [ ] **Step 3: Implement `lib/server/schedule.ts` (server copy of `isOpenNow` with timezone)**

```ts
// lib/server/schedule.ts
import type { ProductWindow } from "@/data";

export function isProductOpen(product: { windows: ProductWindow[]; available: boolean }, now = new Date()): boolean {
  if (!product.available) return false;
  if (!Array.isArray(product.windows) || product.windows.length === 0) return true;
  // Use UTC offset for America/Sao_Paulo; in production consider `Intl.DateTimeFormat`
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes() - 180; // UTC-3
  const today = (now.getUTCDay() + 6) % 7; // adjust for UTC-3 day boundary approx
  const yesterday = (today + 6) % 7;
  for (const w of product.windows) {
    if (!Array.isArray(w.days)) continue;
    const from = parseTime(w.from);
    const to = parseTime(w.to);
    if (from === null || to === null) continue;
    if (w.days.includes(today) && minutes >= from && minutes <= to) return true;
    if (to < from) {
      if (w.days.includes(yesterday) && minutes <= to) return true;
      if (w.days.includes(today) && minutes >= from) return true;
    }
  }
  return false;
}

function parseTime(value: string): number | null {
  const m = value.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!m) return null;
  return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
}
```

- [ ] **Step 4: Implement `lib/server/supabase-public.ts` (low-level queries)**

```ts
// lib/server/supabase-public.ts
import { createServerClient } from "@/lib/supabase/server";

export async function fetchRestaurantBySlug(slug: string) {
  const supabase = createServerClient();
  const { data, error } = await supabase
    .from("seo_restaurants")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw new Error(`SEO restaurant query failed: ${error.message}`);
  return data;
}

export async function fetchProductsByRestaurant(restaurantId: string) {
  const supabase = createServerClient();
  const { data, error } = await supabase
    .from("products")
    .select("id, name, description, price, image, category, stock_qty, available, schedule, updated_at, restaurant_id")
    .eq("restaurant_id", restaurantId)
    .eq("available", true)
    .order("position");
  if (error) throw new Error(`Products query failed: ${error.message}`);
  return data ?? [];
}

export async function fetchCategoriesByRestaurant(restaurantId: string) {
  const supabase = createServerClient();
  const { data, error } = await supabase
    .from("categories")
    .select("name")
    .eq("restaurant_id", restaurantId)
    .order("position");
  if (error) throw new Error(`Categories query failed: ${error.message}`);
  return (data ?? []).map((c) => c.name);
}

export async function fetchProductByIdAndRestaurant(productId: string, restaurantId: string) {
  const supabase = createServerClient();
  const { data, error } = await supabase
    .from("products")
    .select("id, name, description, price, image, category, stock_qty, available, schedule, updated_at, restaurant_id")
    .eq("id", productId)
    .eq("restaurant_id", restaurantId)
    .eq("available", true)
    .maybeSingle();
  if (error) throw new Error(`Product query failed: ${error.message}`);
  return data;
}

export async function fetchSeoCatalog() {
  const supabase = createServerClient();
  const [{ data: restaurants, error: re }, { data: products, error: pe }] = await Promise.all([
    supabase.from("seo_restaurants").select("slug, updated_at"),
    supabase.from("seo_products").select("id, restaurant_slug, updated_at"),
  ]);
  if (re) throw new Error(`SEO restaurants query failed: ${re.message}`);
  if (pe) throw new Error(`SEO products query failed: ${pe.message}`);
  return { restaurants: restaurants ?? [], products: products ?? [] };
}
```

- [ ] **Step 5: Implement `lib/server/public-menu.ts` with caching**

```ts
// lib/server/public-menu.ts
import "server-only";
import { unstable_cache } from "next/cache";
import { fetchRestaurantBySlug, fetchProductsByRestaurant, fetchCategoriesByRestaurant, fetchProductByIdAndRestaurant } from "./supabase-public";
import { isProductOpen } from "./schedule";
import type { PublicMenuData, PublicProductData, SeoProduct } from "./types";

async function getPublicMenuUncached(slug: string): Promise<PublicMenuData | null> {
  const restaurant = await fetchRestaurantBySlug(slug);
  if (!restaurant) return null;
  const [products, categories] = await Promise.all([
    fetchProductsByRestaurant(restaurant.id),
    fetchCategoriesByRestaurant(restaurant.id),
  ]);
  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      slug: restaurant.slug,
      city: restaurant.city,
      logoUrl: restaurant.logo_url,
      bannerUrl: restaurant.banner_url,
      themeColor: restaurant.theme_color,
      description: restaurant.description,
      hours: restaurant.hours,
      address: restaurant.address,
      phone: restaurant.phone,
      updatedAt: restaurant.updated_at,
    },
    products: products.map((p): SeoProduct => ({
      id: p.id,
      name: p.name,
      description: p.description,
      price: p.price,
      category: p.category,
      image: p.image,
      stockQty: p.stock_qty ?? null,
      available: p.available,
      windows: p.schedule ?? [],
      updatedAt: p.updated_at,
      restaurantSlug: restaurant.slug,
    })),
    categories,
  };
}

export const getPublicMenu = unstable_cache(
  getPublicMenuUncached,
  ["public-menu"],
  { revalidate: 60, tags: ["public-menu"] },
);

async function getPublicProductUncached(slug: string, productId: string): Promise<PublicProductData | null> {
  const restaurant = await fetchRestaurantBySlug(slug);
  if (!restaurant) return null;
  const product = await fetchProductByIdAndRestaurant(productId, restaurant.id);
  if (!product) return null;
  return {
    restaurant: { id: restaurant.id, slug: restaurant.slug, name: restaurant.name },
    product: {
      id: product.id,
      name: product.name,
      description: product.description,
      price: product.price,
      category: product.category,
      image: product.image,
      stockQty: product.stock_qty ?? null,
      available: product.available,
      windows: product.schedule ?? [],
      updatedAt: product.updated_at,
      restaurantSlug: restaurant.slug,
    },
  };
}

export const getPublicProduct = unstable_cache(
  getPublicProductUncached,
  ["public-product"],
  { revalidate: 60, tags: ["public-product"] },
);
```

- [ ] **Step 6: Implement `lib/server/seo-catalog.ts` with caching**

```ts
// lib/server/seo-catalog.ts
import "server-only";
import { unstable_cache } from "next/cache";
import { fetchSeoCatalog } from "./supabase-public";
import type { SeoCatalog } from "./types";

async function getSeoCatalogUncached(): Promise<SeoCatalog> {
  const { restaurants, products } = await fetchSeoCatalog();
  return {
    restaurants: restaurants.map((r) => ({ slug: r.slug, updatedAt: r.updated_at })),
    products: products.map((p) => ({ id: p.id, restaurantSlug: p.restaurant_slug, updatedAt: p.updated_at })),
  };
}

export const getSeoCatalog = unstable_cache(
  getSeoCatalogUncached,
  ["seo-catalog"],
  { revalidate: 300, tags: ["seo-catalog"] },
);
```

- [ ] **Step 7: Run tests, typecheck, format, commit**

Run: `pnpm test lib/server/public-menu.test.ts lib/server/seo-catalog.test.ts -v && pnpm typecheck && pnpm format`
Expected: PASS

```bash
git add lib/server/schedule.ts lib/server/supabase-public.ts lib/server/public-menu.ts lib/server/seo-catalog.ts lib/server/public-menu.test.ts lib/server/seo-catalog.test.ts
git commit -m "feat(server): public menu, product, and SEO catalog data layer"
```

---

### Task 6: Marketing pages - landing, planos, auth, legal

**Files:**
- Create: `app/page.tsx`
- Create: `app/planos/page.tsx`
- Create: `app/cadastro/page.tsx`
- Create: `app/login/page.tsx`
- Create: `app/esqueci-senha/page.tsx`
- Create: `app/redefinir-senha/page.tsx`
- Create: `app/termos/page.tsx`
- Create: `app/privacidade/page.tsx`
- Create: `components/marketing/LandingHero.tsx`
- Create: `components/marketing/FeatureSteps.tsx`
- Create: `components/marketing/PlansSection.tsx`
- Create: `components/marketing/Footer.tsx`
- Create: `components/auth/AuthForm.tsx`
- Create: `components/auth/AuthForm.test.tsx`
- Create: `components/ui/Toaster.tsx` (port from legacy)
- Create: `lib/auth/server-actions.ts` (server actions for signUp, signIn, password reset)
- Test: `components/marketing/marketing.test.tsx`

**Interfaces:**
- Consumes: `buildMetadata`, `buildSoftwareApplicationJsonLd`, `buildBreadcrumbListJsonLd`, `getSiteUrl`, server actions
- Produces: Rendered pages with metadata, JSON-LD scripts, accessible forms

- [ ] **Step 1: Write failing test for landing page structure**

```tsx
// components/marketing/marketing.test.tsx
import { render, screen } from "@testing-library/react";
import LandingHero from "./LandingHero";
import PlansSection from "./PlansSection";

test("LandingHero has single h1 with product name", () => {
  render(<LandingHero onCtaClick={jest.fn()} />);
  const h1 = screen.getByRole("heading", { level: 1 });
  expect(h1).toHaveTextContent(/QR Mesa Cardápio/i);
  expect(screen.queryAllByRole("heading", { level: 1 })).toHaveLength(1);
});

test("PlansSection shows both plans with correct prices", () => {
  render(<PlansSection onSubscribe={jest.fn()} />);
  expect(screen.getByText(/Básico/i)).toBeInTheDocument();
  expect(screen.getByText(/Profissional/i)).toBeInTheDocument();
  expect(screen.getByText(/R\$ 49,90/)).toBeInTheDocument();
  expect(screen.getByText(/R\$ 89,90/)).toBeInTheDocument();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test components/marketing/marketing.test.tsx -v`
Expected: FAIL

- [ ] **Step 3: Implement server actions in `lib/auth/server-actions.ts`**

```ts
// lib/auth/server-actions.ts
"use server";
import { createServerClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { LEGAL_TERMS_VERSION } from "@/lib/auth";

export async function signUpAction(formData: FormData) {
  const supabase = createServerClient();
  const email = formData.get("email") as string;
  const password = formData.get("password") as string;
  const name = formData.get("name") as string;
  const restaurantName = formData.get("restaurantName") as string;
  const plan = formData.get("plan") as "basico" | "profissional";
  const termsAccepted = formData.get("termsAccepted") === "on";

  if (!termsAccepted) return { error: "Aceite os termos para continuar." };

  const { data, error } = await supabase.auth.signUp({
    email, password,
    options: {
      data: { name, restaurant_name: restaurantName, plan, terms_accepted_at: new Date().toISOString(), terms_version: LEGAL_TERMS_VERSION },
    },
  });
  if (error) return { error: error.message };
  if (data.session) redirect("/app/customer");
  redirect("/login?message=Confirme seu e-mail");
}

export async function signInAction(formData: FormData) {
  const supabase = createServerClient();
  const email = formData.get("email") as string;
  const password = formData.get("password") as string;
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: "E-mail ou senha inválidos." };
  redirect("/app/customer");
}

export async function requestPasswordResetAction(formData: FormData) {
  const supabase = createServerClient();
  const email = formData.get("email") as string;
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${process.env.SITE_URL}/redefinir-senha` });
  if (error) return { error: error.message };
  return { success: "Se o e-mail existir, enviaremos link de recuperação." };
}

export async function resetPasswordAction(formData: FormData) {
  const supabase = createServerClient();
  const password = formData.get("password") as string;
  const confirm = formData.get("confirm") as string;
  if (password !== confirm) return { error: "As senhas não coincidem." };
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: error.message };
  redirect("/login?message=Senha alterada com sucesso");
}
```

- [ ] **Step 4: Implement landing page `app/page.tsx` with metadata and JSON-LD**

```tsx
// app/page.tsx
import { Metadata } from "next";
import { buildMetadata } from "@/lib/seo/metadata";
import { buildOrganizationJsonLd, buildSoftwareApplicationJsonLd } from "@/lib/seo/jsonld";
import { getSiteUrl } from "@/lib/seo/site-url";
import LandingHero from "@/components/marketing/LandingHero";
import FeatureSteps from "@/components/marketing/FeatureSteps";
import PlansSection from "@/components/marketing/PlansSection";
import Footer from "@/components/marketing/Footer";
import { PLANS } from "@/lib/constants/plans";

export const metadata: Metadata = buildMetadata({
  title: "QR Mesa Cardápio - Cardápio digital por QR Code para restaurantes",
  description: "Crie um cardápio digital por QR Code, receba pedidos da mesa na cozinha e controle comanda, caixa e equipe em tempo real. Teste 7 dias grátis.",
  path: "/",
});

export default function HomePage() {
  const orgJsonLd = buildOrganizationJsonLd();
  const appJsonLd = buildSoftwareApplicationJsonLd(PLANS);
  const siteUrl = getSiteUrl();

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(appJsonLd) }} />
      <main id="conteudo">
        <LandingHero onCtaClick={() => window.location.href = "/cadastro"} />
        <FeatureSteps />
        <PlansSection onSubscribe={(plan) => window.location.href = `/cadastro?plano=${plan}`} />
      </main>
      <Footer />
    </>
  );
}
```

- [ ] **Step 5: Implement planos page `app/planos/page.tsx`**

```tsx
// app/planos/page.tsx
import { Metadata } from "next";
import { buildMetadata } from "@/lib/seo/metadata";
import { buildSoftwareApplicationJsonLd, buildBreadcrumbListJsonLd } from "@/lib/seo/jsonld";
import { getSiteUrl } from "@/lib/seo/site-url";
import PlansSection from "@/components/marketing/PlansSection";
import Footer from "@/components/marketing/Footer";
import { PLANS } from "@/lib/constants/plans";

export const metadata: Metadata = buildMetadata({
  title: "Planos e preços | QR Mesa Cardápio",
  description: "Compare os planos Básico e Profissional a partir de R$ 49,90/mês. 7 dias grátis, sem cartão de crédito.",
  path: "/planos",
});

export default function PlanosPage() {
  const appJsonLd = buildSoftwareApplicationJsonLd(PLANS);
  const breadcrumbJsonLd = buildBreadcrumbListJsonLd([
    { name: "Início", url: `${getSiteUrl()}/` },
    { name: "Planos", url: `${getSiteUrl()}/planos` },
  ]);
  const siteUrl = getSiteUrl();

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(appJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }} />
      <main id="conteudo">
        <section className="py-20 bg-[#f8f8f5]">
          <div className="mx-auto px-5 md:px-8">
            <div className="mb-10 text-center">
              <span className="eyebrow">SIMPLES E TRANSPARENTE</span>
              <h1 className="page-title mt-3">Um plano para cada momento.</h1>
              <p className="mx-auto mt-3 max-w-[520px] text-[14px] leading-6 text-[#617460]">
                Sem comissão sobre seus pedidos. Você cresce, a gente cresce junto.
              </p>
            </div>
            <PlansSection onSubscribe={(plan) => window.location.href = `/cadastro?plano=${plan}`} />
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
```

- [ ] **Step 6: Implement auth pages (cadastro, login, esqueci-senha, redefinir-senha) with `noindex: true` for login/reset**

```tsx
// app/login/page.tsx
import { Metadata } from "next";
import { buildMetadata } from "@/lib/seo/metadata";
import AuthForm from "@/components/auth/AuthForm";

export const metadata: Metadata = buildMetadata({
  title: "Entrar | QR Mesa Cardápio",
  path: "/login",
  noindex: true,
});

export default function LoginPage() {
  return (
    <main id="conteudo" className="min-h-screen flex items-center justify-center px-5 py-20">
      <AuthForm mode="login" />
    </main>
  );
}
```

```tsx
// app/cadastro/page.tsx
import { Metadata } from "next";
import { buildMetadata } from "@/lib/seo/metadata";
import AuthForm from "@/components/auth/AuthForm";

export const metadata: Metadata = buildMetadata({
  title: "Criar conta grátis | QR Mesa Cardápio",
  description: "Crie a conta do seu restaurante em minutos: cardápio digital por QR Code com 7 dias de teste grátis, sem cartão de crédito.",
  path: "/cadastro",
});

export default function CadastroPage() {
  return (
    <main id="conteudo" className="min-h-screen flex items-center justify-center px-5 py-20">
      <AuthForm mode="signup" />
    </main>
  );
}
```

- [ ] **Step 7: Implement legal pages (termos, privacidade)**

```tsx
// app/termos/page.tsx
import { Metadata } from "next";
import { buildMetadata } from "@/lib/seo/metadata";
import { LEGAL_TERMS_CONTENT } from "@/lib/constants/legal";

export const metadata: Metadata = buildMetadata({
  title: "Termos de uso | QR Mesa Cardápio",
  description: "Termos de uso do QR Mesa Cardápio.",
  path: "/termos",
});

export default function TermosPage() {
  return (
    <main id="conteudo" className="mx-auto max-w-3xl px-5 py-20">
      <h1 className="page-title">Termos de uso</h1>
      <div className="mt-8 prose text-[#617460]">{LEGAL_TERMS_CONTENT}</div>
    </main>
  );
}
```

- [ ] **Step 8: Run tests, typecheck, format, commit**

Run: `pnpm test components/marketing/marketing.test.tsx components/auth/AuthForm.test.tsx -v && pnpm typecheck && pnpm format`
Expected: PASS

```bash
git add app/page.tsx app/planos/page.tsx app/cadastro/page.tsx app/login/page.tsx app/esqueci-senha/page.tsx app/redefinir-senha/page.tsx app/termos/page.tsx app/privacidade/page.tsx components/marketing/ components/auth/ lib/auth/server-actions.ts lib/constants/
git commit -m "feat(pages): landing, planos, auth, legal with metadata and JSON-LD"
```

---

### Task 7: Restaurant menu page `/[slug]` with Restaurant + Product JSON-LD

**Files:**
- Create: `app/[slug]/page.tsx`
- Create: `app/[slug]/layout.tsx` (optional, for shared metadata)
- Create: `components/restaurant/RestaurantView.tsx`
- Create: `components/restaurant/ProductCard.tsx`
- Create: `components/restaurant/RestaurantHeader.tsx`
- Create: `lib/restaurant/menu-model.ts` (pure function `visibleProducts`)
- Create: `lib/restaurant/menu-model.test.ts`
- Test: `components/restaurant/restaurant.test.tsx`

**Interfaces:**
- Consumes: `getPublicMenu`, `buildMetadata`, `buildRestaurantJsonLd`, `buildProductJsonLd`, `buildBreadcrumbListJsonLd`, `visibleProducts`, `isProductOpen`
- Produces: SSR page with metadata, Restaurant JSON-LD, Product JSON-LD array, breadcrumb, accessible menu

- [ ] **Step 1: Write failing test for `visibleProducts`**

```ts
// lib/restaurant/menu-model.test.ts
import { visibleProducts } from "./menu-model";
import { isProductOpen } from "@/lib/server/schedule";

const baseProduct = (overrides = {}) => ({
  id: "p1", name: "Burger", description: "D", price: 20, category: "Lanches",
  image: "/i.jpg", stockQty: 5, available: true, windows: [],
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
  // Sunday (0) not in days [1]
  const sunday = new Date("2024-01-07T13:00:00Z");
  expect(visibleProducts(products, sunday)).toHaveLength(0);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test lib/restaurant/menu-model.test.ts -v`
Expected: FAIL

- [ ] **Step 3: Implement `visibleProducts` in `lib/restaurant/menu-model.ts`**

```ts
// lib/restaurant/menu-model.ts
import type { SeoProduct } from "@/lib/server/types";
import { isProductOpen } from "@/lib/server/schedule";

export function visibleProducts(products: SeoProduct[], now = new Date()): SeoProduct[] {
  return products.filter((p) => p.available && isProductOpen(p, now));
}
```

- [ ] **Step 4: Implement restaurant page `app/[slug]/page.tsx`**

```tsx
// app/[slug]/page.tsx
import { Metadata } from "next";
import { notFound } from "next/navigation";
import { buildMetadata } from "@/lib/seo/metadata";
import { buildRestaurantJsonLd, buildProductJsonLd, buildBreadcrumbListJsonLd } from "@/lib/seo/jsonld";
import { getSiteUrl } from "@/lib/seo/site-url";
import { getPublicMenu } from "@/lib/server/public-menu";
import { visibleProducts } from "@/lib/restaurant/menu-model";
import RestaurantView from "@/components/restaurant/RestaurantView";

interface Props { params: Promise<{ slug: string }>; }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const menu = await getPublicMenu(slug);
  if (!menu) return buildMetadata({ title: "Cardápio não encontrado", path: `/${slug}`, noindex: true });
  const { restaurant } = menu;
  const title = `${restaurant.name} - Cardápio digital${restaurant.city ? ` em ${restaurant.city}` : ""} | QR Mesa Cardápio`;
  const description = `${restaurant.city ? `${restaurant.city} - ` : ""}Veja o cardápio de ${restaurant.name} e faça seu pedido direto da mesa.`;
  const ogImage = restaurant.bannerUrl || restaurant.logoUrl || "/images/og-cardapio.png";
  return buildMetadata({ title, description, path: `/${slug}`, ogImage });
}

export default async function RestaurantPage({ params }: Props) {
  const { slug } = await params;
  const menu = await getPublicMenu(slug);
  if (!menu) notFound();

  const { restaurant, products } = menu;
  const visible = visibleProducts(products);
  const siteUrl = getSiteUrl();
  const restaurantUrl = `${siteUrl}/${slug}`;

  const restaurantJsonLd = buildRestaurantJsonLd(restaurant);
  const productJsonLds = visible.map((p) => buildProductJsonLd({ ...p, url: `${restaurantUrl}/produto/${p.id}` }));
  const breadcrumbJsonLd = buildBreadcrumbListJsonLd([
    { name: "Início", url: siteUrl },
    { name: restaurant.name, url: restaurantUrl },
  ]);

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(restaurantJsonLd) }} />
      {productJsonLds.map((json, i) => (
        <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(json) }} />
      ))}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }} />
      <RestaurantView restaurant={restaurant} products={visible} />
    </>
  );
}
```

- [ ] **Step 5: Implement `components/restaurant/RestaurantView.tsx` with single h1, hero, product grid**

```tsx
// components/restaurant/RestaurantView.tsx
import RestaurantHeader from "./RestaurantHeader";
import ProductCard from "./ProductCard";
import { scrollToMenu } from "./utils";

export default function RestaurantView({ restaurant, products }: { restaurant: any; products: any[] }) {
  const accent = restaurant.themeColor || "#1e4433";

  return (
    <div style={{ "--accent": accent }} className="min-h-screen">
      <RestaurantHeader restaurant={restaurant} accent={accent} onMenu={scrollToMenu} />
      <main id="conteudo">
        <section style={{ background: accent }} className="relative overflow-hidden">
          <img src={restaurant.bannerUrl || "/images/restaurant.jpg"} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover opacity-45" />
          <div className="relative mx-auto flex min-h-[400px] flex-col justify-center px-5 py-16 md:px-8">
            {restaurant.logoUrl && <img src={restaurant.logoUrl} alt="" aria-hidden="true" className="mb-5 h-16 w-16 rounded-2xl bg-white object-contain p-1.5" />}
            <h1 className="page-title text-white">{restaurant.name}</h1>
            <p className="mt-4 max-w-[540px] text-[14px] leading-7 text-white/75">
              Escolha sua mesa, monte o pedido e a cozinha recebe na hora. Tudo pelo celular, sem baixar aplicativo.
            </p>
          </div>
        </section>
        <section id="cardapio" className="mx-auto px-5 py-14 md:px-8">
          <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="eyebrow">ESCOLHA SEU FAVORITO</span>
              <h2 className="section-title mt-2">Nosso cardápio</h2>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {products.map((product) => <ProductCard key={product.id} product={product} />)}
            {products.length === 0 && <div className="col-span-full text-center text-[#87958a] py-12">Nenhum item disponível no momento.</div>}
          </div>
        </section>
      </main>
    </div>
  );
}
```

- [ ] **Step 6: Run tests, typecheck, format, commit**

Run: `pnpm test lib/restaurant/menu-model.test.ts components/restaurant/restaurant.test.tsx -v && pnpm typecheck && pnpm format`
Expected: PASS

```bash
git add app/[slug]/page.tsx components/restaurant/ lib/restaurant/
git commit -m "feat(pages): restaurant menu page with Restaurant and Product JSON-LD"
```

---

### Task 8: Product detail page `/[slug]/produto/[productId]`

**Files:**
- Create: `app/[slug]/produto/[productId]/page.tsx`
- Create: `components/product/ProductDetail.tsx`
- Test: `components/product/product.test.tsx`

**Interfaces:**
- Consumes: `getPublicProduct`, `buildMetadata`, `buildRestaurantJsonLd`, `buildProductJsonLd`, `buildBreadcrumbListJsonLd`, `isProductOpen`
- Produces: SSR page with Product + Offer, Restaurant context, breadcrumb, price and availability in HTML

- [ ] **Step 1: Write failing test for product page JSON-LD price parity**

```tsx
// components/product/product.test.tsx
import { render, screen } from "@testing-library/react";
import ProductDetail from "./ProductDetail";

const mockProduct = {
  id: "p1", name: "X-Burger", description: "Hambúrguer artesanal", price: 29.90,
  category: "Lanches", image: "/burger.jpg", stockQty: 3, available: true,
  windows: [], updatedAt: new Date().toISOString(), restaurantSlug: "casa",
};
const mockRestaurant = { id: "r1", slug: "casa", name: "Casa do Pátio" };

test("renders price and availability matching JSON-LD", () => {
  render(<ProductDetail restaurant={mockRestaurant} product={mockProduct} />);
  expect(screen.getByText(/R\$ 29,90/)).toBeInTheDocument();
  expect(screen.getByText(/Disponível/i)).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("X-Burger");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test components/product/product.test.tsx -v`
Expected: FAIL

- [ ] **Step 3: Implement `app/[slug]/produto/[productId]/page.tsx`**

```tsx
// app/[slug]/produto/[productId]/page.tsx
import { Metadata } from "next";
import { notFound } from "next/navigation";
import { buildMetadata } from "@/lib/seo/metadata";
import { buildRestaurantJsonLd, buildProductJsonLd, buildBreadcrumbListJsonLd } from "@/lib/seo/jsonld";
import { getSiteUrl } from "@/lib/seo/site-url";
import { getPublicProduct } from "@/lib/server/public-menu";
import { isProductOpen } from "@/lib/server/schedule";
import ProductDetail from "@/components/product/ProductDetail";

interface Props { params: Promise<{ slug: string; productId: string }>; }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, productId } = await params;
  const data = await getPublicProduct(slug, productId);
  if (!data) return buildMetadata({ title: "Produto não encontrado", path: `/${slug}/produto/${productId}`, noindex: true });
  const { restaurant, product } = data;
  const isOpen = isProductOpen(product);
  const availabilityText = isOpen && (product.stockQty ?? 1) > 0 ? "Disponível" : "Indisponível";
  const title = `${product.name} - ${restaurant.name}${restaurant.city ? `, ${restaurant.city}` : ""} | QR Mesa Cardápio`;
  const description = `${product.description} - ${availabilityText} por R$ ${product.price.toFixed(2).replace(".", ",")}.`;
  const ogImage = product.image;
  return buildMetadata({ title, description, path: `/${slug}/produto/${productId}`, ogImage });
}

export default async function ProductPage({ params }: Props) {
  const { slug, productId } = await params;
  const data = await getPublicProduct(slug, productId);
  if (!data) notFound();

  const { restaurant, product } = data;
  const isOpen = isProductOpen(product);
  const siteUrl = getSiteUrl();
  const restaurantUrl = `${siteUrl}/${slug}`;
  const productUrl = `${restaurantUrl}/produto/${productId}`;

  const restaurantJsonLd = buildRestaurantJsonLd(restaurant);
  const productJsonLd = buildProductJsonLd({ ...product, url: productUrl });
  const breadcrumbJsonLd = buildBreadcrumbListJsonLd([
    { name: "Início", url: siteUrl },
    { name: restaurant.name, url: restaurantUrl },
    { name: product.name, url: productUrl },
  ]);

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(restaurantJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd) }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }} />
      <ProductDetail restaurant={restaurant} product={product} isOpen={isOpen} />
    </>
  );
}
```

- [ ] **Step 4: Implement `components/product/ProductDetail.tsx`**

```tsx
// components/product/ProductDetail.tsx
import { money } from "@/lib/utils/money";

export default function ProductDetail({ restaurant, product, isOpen }: { restaurant: any; product: any; isOpen: boolean }) {
  const accent = restaurant.themeColor || "#1e4433";
  const availabilityText = isOpen && (product.stockQty ?? 1) > 0 ? "Disponível" : "Indisponível";
  const availabilityClass = availabilityText === "Disponível" ? "text-[#2c6c42]" : "text-[#c4674c]";

  return (
    <div style={{ "--accent": accent }} className="min-h-screen bg-[#f8f8f5]">
      <header className="sticky top-0 z-40 border-b border-[#e9eee7] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 items-center justify-between px-5 md:px-8">
          <a href={`/${restaurant.slug}`} className="flex items-center gap-2 text-[#617460] hover:text-[#2c6c42]">
            ← Voltar ao cardápio
          </a>
        </div>
      </header>
      <main id="conteudo" className="mx-auto max-w-2xl px-5 py-12 md:px-8">
        <nav className="mb-6 text-sm text-[#87958a]" aria-label="Breadcrumb">
          <ol className="flex items-center gap-2">
            <li><a href="/" className="hover:underline">Início</a></li>
            <li>/</li>
            <li><a href={`/${restaurant.slug}`} className="hover:underline">{restaurant.name}</a></li>
            <li>/</li>
            <li aria-current="page" className="font-medium text-[#25382c]">{product.name}</li>
          </ol>
        </nav>
        <article>
          <img src={product.image} alt={product.name} className="w-full h-64 object-cover rounded-2xl mb-6" />
          <header className="mb-4">
            <h1 className="page-title">{product.name}</h1>
            <p className="mt-2 text-[#87958a]">{restaurant.name}{restaurant.city && `, ${restaurant.city}`}</p>
          </header>
          <div className="mb-6 flex items-baseline gap-4">
            <strong className="text-[32px] font-extrabold" style={{ color: accent }}>R$ {money(product.price)}</strong>
            <span className={availabilityClass}><span className="inline-block w-2 h-2 rounded-full bg-current mr-1" />{availabilityText}</span>
          </div>
          <p className="text-[14px] leading-6 text-[#617460]">{product.description}</p>
          <p className="mt-4 text-[12px] font-semibold text-[#87958a]">{product.category}</p>
        </article>
      </main>
    </div>
  );
}
```

- [ ] **Step 5: Run tests, typecheck, format, commit**

Run: `pnpm test components/product/product.test.tsx -v && pnpm typecheck && pnpm format`
Expected: PASS

```bash
git add app/[slug]/produto/[productId]/page.tsx components/product/
git commit -m "feat(pages): product detail page with Product/Offer JSON-LD"
```

---

### Task 9: Sitemap.xml and robots.txt route handlers

**Files:**
- Create: `app/sitemap.ts`
- Create: `app/robots.ts`
- Create: `lib/seo/sitemap.test.ts`
- Create: `lib/seo/robots.test.ts` (already in Task 2; extend)

**Interfaces:**
- Consumes: `getSeoCatalog`, `getSiteUrl`, `buildRobots`
- Produces: Dynamic `sitemap.xml` and `robots.txt` with absolute URLs, correct `lastmod`, and proper disallows

- [ ] **Step 1: Write failing test for sitemap structure**

```ts
// lib/seo/sitemap.test.ts
import { generateSitemap } from "./sitemap";
import { getSiteUrl } from "./site-url";

beforeAll(() => { process.env.SITE_URL = "https://example.com"; });

test("generates valid sitemap with platform routes and restaurants", () => {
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
  expect(xml).toContain('<lastmod>2024-01-15T10:00:00.000Z</lastmod>');
  expect(xml).toContain('<loc>https://example.com/casa/produto/p1</loc>');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test lib/seo/sitemap.test.ts -v`
Expected: FAIL

- [ ] **Step 3: Implement `generateSitemap` in `lib/seo/sitemap.ts`**

```ts
// lib/seo/sitemap.ts
import type { SeoCatalog } from "@/lib/server/types";

export function generateSitemap(catalog: SeoCatalog): string {
  const siteUrl = getSiteUrl();
  const platformRoutes = [
    { url: "/", changefreq: "weekly", priority: 1.0 },
    { url: "/planos", changefreq: "weekly", priority: 0.8 },
    { url: "/cadastro", changefreq: "monthly", priority: 0.6 },
    { url: "/termos", changefreq: "yearly", priority: 0.3 },
    { url: "/privacidade", changefreq: "yearly", priority: 0.3 },
  ];

  const urls = [
    ...platformRoutes.map((r) => ({
      loc: `${siteUrl}${r.url}`,
      lastmod: new Date().toISOString(),
      changefreq: r.changefreq,
      priority: r.priority,
    })),
    ...catalog.restaurants.map((r) => ({
      loc: `${siteUrl}/${r.slug}`,
      lastmod: r.updatedAt,
      changefreq: "daily",
      priority: 0.9,
    })),
    ...catalog.products.map((p) => ({
      loc: `${siteUrl}/${p.restaurantSlug}/produto/${p.id}`,
      lastmod: p.updatedAt,
      changefreq: "weekly",
      priority: 0.7,
    })),
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${u.lastmod}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`).join("\n")}
</urlset>`;
  return xml;
}

function getSiteUrl(): string {
  const env = process.env;
  if (env.SITE_URL) return env.SITE_URL.replace(/\/+$/, "");
  if (env.VERCEL_PROJECT_PRODUCTION_URL) return `https://env.VERCEL_PROJECT_PRODUCTION_URL`;
  if (env.VERCEL_URL) return `https://${env.VERCEL_URL}`;
  return "http://localhost:3000";
}
```

- [ ] **Step 4: Implement `app/sitemap.ts`**

```ts
// app/sitemap.ts
import { getSeoCatalog } from "@/lib/server/seo-catalog";
import { generateSitemap } from "@/lib/seo/sitemap";

export default async function sitemap() {
  const catalog = await getSeoCatalog();
  const xml = generateSitemap(catalog);
  return [
    {
      url: "https://example.com/", // placeholder; actual XML returned via route
      lastModified: new Date(),
      changeFrequency: "weekly",
      priority: 1,
    },
  ];
}

// Note: Next.js App Router expects sitemap.ts to return array of entries.
// For dynamic XML, use route.ts instead. Here we use the standard approach.
// Actually, for full XML control, create app/sitemap.xml/route.ts:
```

```ts
// app/sitemap.xml/route.ts
import { getSeoCatalog } from "@/lib/server/seo-catalog";
import { generateSitemap } from "@/lib/seo/sitemap";
import { NextResponse } from "next/server";

export async function GET() {
  const catalog = await getSeoCatalog();
  const xml = generateSitemap(catalog);
  return new NextResponse(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" },
  });
}
```

- [ ] **Step 5: Implement `app/robots.ts`**

```ts
// app/robots.ts
import { buildRobots } from "@/lib/seo/robots";
import { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/app/", "/super-admin/", "/mesa/", "/login", "/cadastro", "/esqueci-senha", "/redefinir-senha", "/api/"],
    },
    sitemap: `${getSiteUrl()}/sitemap.xml`,
  };
}
```

- [ ] **Step 6: Run tests, typecheck, format, commit**

Run: `pnpm test lib/seo/sitemap.test.ts lib/seo/robots.test.ts -v && pnpm typecheck && pnpm format`
Expected: PASS

```bash
git add app/sitemap.xml/route.ts app/robots.ts lib/seo/sitemap.ts lib/seo/sitemap.test.ts
git commit -m "feat(seo): sitemap.xml and robots.txt route handlers"
```

---

### Task 10: Google Merchant Center feed endpoint

**Files:**
- Create: `app/merchant/products.xml/route.ts`
- Create: `lib/seo/merchant-feed.ts`
- Create: `lib/seo/merchant-feed.test.ts`

**Interfaces:**
- Consumes: `getSeoCatalog`, `getPublicMenu` (or direct product query), `getSiteUrl`
- Produces: XML feed at `/merchant/products.xml` with required attributes, limited to 100k items

- [ ] **Step 1: Write failing test for feed XML**

```ts
// lib/seo/merchant-feed.test.ts
import { generateMerchantFeed } from "./merchant-feed";
import { getSiteUrl } from "./site-url";

beforeAll(() => { process.env.SITE_URL = "https://example.com"; });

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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test lib/seo/merchant-feed.test.ts -v`
Expected: FAIL

- [ ] **Step 3: Implement `lib/seo/merchant-feed.ts`**

```ts
// lib/seo/merchant-feed.ts
import { getSiteUrl } from "./site-url";
import { availabilityForProduct } from "./jsonld";
import { isProductOpen } from "@/lib/server/schedule";

export interface MerchantProduct {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image: string;
  stockQty: number | null;
  available: boolean;
  windows: import("@/data").ProductWindow[];
  updatedAt: string;
  restaurantSlug: string;
  restaurantName: string;
}

export function generateMerchantFeed(products: MerchantProduct[]): string {
  const siteUrl = getSiteUrl();
  const items = products
    .filter((p) => p.available && isProductOpen(p))
    .map((p) => {
      const availability = availabilityForProduct(p.stockQty, isProductOpen(p));
      const gAvailability = availability === "https://schema.org/InStock" ? "in stock" : "out of stock";
      return `
    <item>
      <g:id>${p.id}</g:id>
      <g:title>${escapeXml(p.name)}</g:title>
      <g:description>${escapeXml(p.description)}</g:description>
      <g:link>${siteUrl}/${p.restaurantSlug}/produto/${p.id}</g:link>
      <g:image_link>${siteUrl}${p.image}</g:image_link>
      <g:brand>${escapeXml(p.restaurantName)}</g:brand>
      <g:condition>new</g:condition>
      <g:availability>${gAvailability}</g:availability>
      <g:price>${p.price.toFixed(2)} BRL</g:price>
      <g:item_group_id>${p.restaurantSlug}</g:item_group_id>
    </item>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
  <channel>
    <title>QR Mesa Cardápio - Produtos</title>
    <link>${siteUrl}</link>
    <description>Produtos dos restaurantes no QR Mesa Cardápio</description>
    ${items}
  </channel>
</rss>`;
}

function escapeXml(str: string): string {
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
```

- [ ] **Step 4: Implement `app/merchant/products.xml/route.ts`**

```ts
// app/merchant/products.xml/route.ts
import { createServerClient } from "@/lib/supabase/server";
import { generateMerchantFeed, MerchantProduct } from "@/lib/seo/merchant-feed";
import { NextResponse } from "next/server";

async function fetchMerchantProducts(): Promise<MerchantProduct[]> {
  const supabase = createServerClient();
  const { data: restaurants, error: re } = await supabase
    .from("seo_restaurants")
    .select("id, slug, name");
  if (re) throw new Error(re.message);

  const allProducts: MerchantProduct[] = [];
  for (const r of restaurants ?? []) {
    const { data: products, error: pe } = await supabase
      .from("products")
      .select("id, name, description, price, image, category, stock_qty, available, schedule, updated_at")
      .eq("restaurant_id", r.id)
      .eq("available", true);
    if (pe) throw new Error(pe.message);
    for (const p of products ?? []) {
      allProducts.push({
        id: p.id,
        name: p.name,
        description: p.description,
        price: p.price,
        category: p.category,
        image: p.image,
        stockQty: p.stock_qty ?? null,
        available: p.available,
        windows: p.schedule ?? [],
        updatedAt: p.updated_at,
        restaurantSlug: r.slug,
        restaurantName: r.name,
      });
    }
  }
  return allProducts;
}

export async function GET() {
  try {
    const products = await fetchMerchantProducts();
    const xml = generateMerchantFeed(products);
    return new NextResponse(xml, {
      headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" },
    });
  } catch (e) {
    console.error("[Merchant Feed] Error:", e);
    return new NextResponse("Feed generation failed", { status: 500 });
  }
}
```

- [ ] **Step 5: Run tests, typecheck, format, commit**

Run: `pnpm test lib/seo/merchant-feed.test.ts -v && pnpm typecheck && pnpm format`
Expected: PASS

```bash
git add app/merchant/products.xml/route.ts lib/seo/merchant-feed.ts lib/seo/merchant-feed.test.ts
git commit -m "feat(seo): Google Merchant Center feed endpoint"
```

---

### Task 11: Legacy SEO cleanup, CI updates, documentation, and final validation

**Files:**
- Modify: `src/lib/seo.ts` (fix NOINDEX_RE and robots persistence)
- Modify: `vite.config.ts` (remove SEO plugin; Next.js handles it)
- Modify: `.github/workflows/ci.yml` (add Next.js build step)
- Create: `docs/SEO_VITRINE_DEPLOY.md` (deployment checklist)
- Test: `src/lib/seo.test.ts` (extend with new noindex cases)

**Interfaces:**
- Consumes: existing `src/lib/seo.ts` functions
- Produces: Corrected legacy SPA behavior until removal; CI passing for Next.js

- [ ] **Step 1: Write failing test for legacy noindex regex**

```ts
// src/lib/seo.test.ts (add)
import { pageMeta } from "./seo";

test("legacy /mesa/4 is noindex", () => {
  expect(pageMeta("/mesa/4")?.robots).toBe("noindex, nofollow");
});

test("real slug /casa/mesa/4 is noindex", () => {
  expect(pageMeta("/casa/mesa/4")?.robots).toBe("noindex, nofollow");
});

test("/app/cardapio is noindex", () => {
  expect(pageMeta("/app/cardapio")?.robots).toBe("noindex, nofollow");
});

test("/super-admin is noindex", () => {
  expect(pageMeta("/super-admin")?.robots).toBe("noindex, nofollow");
});

test("/login is noindex", () => {
  expect(pageMeta("/login")?.robots).toBe("noindex, follow");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm test src/lib/seo.test.ts -v`
Expected: FAIL

- [ ] **Step 3: Fix `src/lib/seo.ts`**

```ts
// src/lib/seo.ts
const NOINDEX_RE = /^\/(mesa\/\d+|app|super-admin|login|cadastro|esqueci-senha|redefinir-senha)(\/|$)/;
```

Also update `applyPageMeta` to write `robots: "index, follow"` when not noindex:

```ts
// in applyPageMeta
upsertMeta("name", "robots", meta.robots ?? "index, follow");
```

- [ ] **Step 4: Update CI to build Next.js**

```yaml
# .github/workflows/ci.yml (add to build job)
- name: Next.js Build
  run: pnpm build --filter=nextjs # or adjust if monorepo; here just pnpm build runs next build
  env:
    NEXT_PUBLIC_SUPABASE_URL: ${{ secrets.NEXT_PUBLIC_SUPABASE_URL }}
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: ${{ secrets.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY }}
    SITE_URL: ${{ secrets.SITE_URL }}
```

- [ ] **Step 5: Create deployment checklist `docs/SEO_VITRINE_DEPLOY.md`**

```markdown
# SEO Vitrine - Checklist de Deploy

## Pré-requisitos
- [ ] Domínio configurado na Vercel
- [ ] `SITE_URL=https://<dominio>` nas envs da Vercel
- [ ] `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` nas envs
- [ ] Migração `24_seo_vitrine.sql` aplicada no Supabase produção
- [ ] Edge functions S8/S9/S10 re-deployed se necessário

## Pós-deploy (Vercel production URL)
- [ ] `https://<dominio>/` retorna 200 com title "QR Mesa Cardápio"
- [ ] `https://<dominio>/robots.txt` contém `Allow: /` + `Disallow: /app/` + `Sitemap: https://<dominio>/sitemap.xml`
- [ ] `https://<dominio>/sitemap.xml` lista `/`, `/planos`, `/cadastro`, `/termos`, `/privacidade` e cardápios publicados
- [ ] Google Search Console: adicionar propriedade, enviar sitemap, inspecionar `/` e `/planos`
- [ ] Rich Results Test: validar `/casa-do-patio` (Restaurant + Product), `/planos` (SoftwareApplication)
- [ ] Merchant Center: cadastrar feed `https://<dominio>/merchant/products.xml`, verificar erros
- [ ] QR Codes impressos: testar `/casa-do-patio/mesa/4` abre (SPA legada ou Next.js conforme fase)
- [ ] Login/cadastro funcionam via Next.js
- [ ] Painel `/app` ainda servido pela SPA legada (Fase 2)

## Rollback
- Reverter deploy Vercel para versão anterior
- Nenhuma migração SQL destrutiva (apenas additive)
```

- [ ] **Step 6: Run all tests, typecheck, format, final build**

Run: `pnpm test && pnpm typecheck && pnpm format && pnpm build`
Expected: All PASS

```bash
git add src/lib/seo.ts src/lib/seo.test.ts vite.config.ts .github/workflows/ci.yml docs/SEO_VITRINE_DEPLOY.md
git commit -m "chore(seo): legacy cleanup, CI, docs, and final validation"
```

---

## Summary of Deliverables

| Task | Key Files | Primary Test Command |
|------|-----------|----------------------|
| 1. Foundation | `next.config.ts`, `app/layout.tsx`, `lib/supabase/server.ts`, `lib/seo/site-url.ts` | `pnpm test lib/seo/site-url.test.ts` |
| 2. Metadata helpers | `lib/seo/metadata.ts`, `lib/seo/robots.ts` | `pnpm test lib/seo/metadata.test.ts lib/seo/robots.test.ts` |
| 3. JSON-LD builders | `lib/seo/jsonld.ts`, `lib/seo/types.ts` | `pnpm test lib/seo/jsonld.test.ts` |
| 4. DB migration | `supabase/24_seo_vitrine.sql`, `supabase/tests/14_seo.sql` | `pnpm test:db` |
| 5. Server data layer | `lib/server/*.ts` | `pnpm test lib/server/public-menu.test.ts lib/server/seo-catalog.test.ts` |
| 6. Marketing pages | `app/page.tsx`, `app/planos/page.tsx`, `app/*/page.tsx` | `pnpm test components/marketing/ components/auth/` |
| 7. Restaurant page | `app/[slug]/page.tsx`, `components/restaurant/`, `lib/restaurant/menu-model.ts` | `pnpm test lib/restaurant/menu-model.test.ts components/restaurant/` |
| 8. Product page | `app/[slug]/produto/[productId]/page.tsx`, `components/product/` | `pnpm test components/product/` |
| 9. Sitemap/robots | `app/sitemap.xml/route.ts`, `app/robots.ts`, `lib/seo/sitemap.ts` | `pnpm test lib/seo/sitemap.test.ts lib/seo/robots.test.ts` |
| 10. Merchant feed | `app/merchant/products.xml/route.ts`, `lib/seo/merchant-feed.ts` | `pnpm test lib/seo/merchant-feed.test.ts` |
| 11. Cleanup & docs | `src/lib/seo.ts`, `vite.config.ts`, CI, docs | `pnpm test && pnpm typecheck && pnpm build` |

All tasks are independently testable and commitable. The plan follows TDD, DRY, and YAGNI principles.