import { Metadata } from "next";
import { notFound } from "next/navigation";
import { buildMetadata } from "@/lib/seo/metadata";
import {
  buildRestaurantJsonLd,
  buildProductJsonLd,
  buildBreadcrumbListJsonLd,
} from "@/lib/seo/jsonld";
import { getSiteUrl } from "@/lib/seo/site-url";
import { getPublicMenu } from "@/lib/server/public-menu";
import { visibleProducts } from "@/lib/restaurant/menu-model";
import RestaurantView from "@/components/restaurant/RestaurantView";

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const menu = await getPublicMenu(slug);
  if (!menu)
    return buildMetadata({ title: "Cardápio não encontrado", path: `/${slug}`, noindex: true });
  const { restaurant } = menu;
  const title = `${restaurant.name} — Cardápio digital${restaurant.city ? ` em ${restaurant.city}` : ""} | QR Mesa Cardápio`;
  const description = `${restaurant.city ? `${restaurant.city} — ` : ""}Veja o cardápio de ${restaurant.name} e faça seu pedido direto da mesa.`;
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
  const productJsonLds = visible.map((p) =>
    buildProductJsonLd({ ...p, url: `${restaurantUrl}/produto/${p.id}` }),
  );
  const breadcrumbJsonLd = buildBreadcrumbListJsonLd([
    { name: "Início", url: siteUrl },
    { name: restaurant.name, url: restaurantUrl },
  ]);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(restaurantJsonLd) }}
      />
      {productJsonLds.map((json, i) => (
        <script
          key={i}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(json) }}
        />
      ))}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <RestaurantView restaurant={restaurant} products={visible} />
    </>
  );
}
