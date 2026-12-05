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
  title: "QR Mesa Cardápio — Cardápio digital por QR Code para restaurantes",
  description:
    "Crie um cardápio digital por QR Code, receba pedidos da mesa na cozinha e controle comanda, caixa e equipe em tempo real. Teste 7 dias grátis.",
  path: "/",
});

export default function HomePage() {
  const orgJsonLd = buildOrganizationJsonLd();
  const appJsonLd = buildSoftwareApplicationJsonLd(PLANS);
  const siteUrl = getSiteUrl();

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(appJsonLd) }}
      />
      <main id="conteudo">
        <LandingHero onCtaClick={() => (window.location.href = "/cadastro")} />
        <FeatureSteps />
        <PlansSection onSubscribe={(plan) => (window.location.href = `/cadastro?plano=${plan}`)} />
      </main>
      <Footer />
    </>
  );
}
