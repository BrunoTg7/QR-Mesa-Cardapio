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