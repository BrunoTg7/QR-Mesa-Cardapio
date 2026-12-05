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