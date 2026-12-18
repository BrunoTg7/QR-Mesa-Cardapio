import { Metadata } from "next";
import { notFound } from "next/navigation";
import { buildMetadata } from "@/lib/seo/metadata";
import {
  buildRestaurantJsonLd,
  buildProductJsonLd,
  buildBreadcrumbListJsonLd,
} from "@/lib/seo/jsonld";
import { getSiteUrl } from "@/lib/seo/site-url";
import { getPublicProduct } from "@/lib/server/public-menu";
import { isProductOpen } from "@/lib/server/schedule";
import ProductDetail from "@/components/product/ProductDetail";

interface Props {
  params: Promise<{ slug: string; productId: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, productId } = await params;
  const data = await getPublicProduct(slug, productId);
  if (!data)
    return buildMetadata({
      title: "Produto não encontrado",
      path: `/${slug}/produto/${productId}`,
      noindex: true,
    });
  const { restaurant, product } = data;
  const isOpen = isProductOpen(product);
  const availabilityText = isOpen && (product.stockQty ?? 1) > 0 ? "Disponível" : "Indisponível";
  const title = `${product.name} — ${restaurant.name}${restaurant.city ? `, ${restaurant.city}` : ""} | QR Mesa Cardápio`;
  const description = `${product.description} — ${availabilityText} por R$ ${product.price.toFixed(2).replace(".", ",")}.`;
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
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(restaurantJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <ProductDetail restaurant={restaurant} product={product} isOpen={isOpen} />
    </>
  );
}
