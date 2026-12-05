import { Metadata } from "next";
import { buildMetadata } from "@/lib/seo/metadata";
import { buildSoftwareApplicationJsonLd, buildBreadcrumbListJsonLd } from "@/lib/seo/jsonld";
import { getSiteUrl } from "@/lib/seo/site-url";
import PlansSection from "@/components/marketing/PlansSection";
import Footer from "@/components/marketing/Footer";
import { PLANS } from "@/lib/constants/plans";

export const metadata: Metadata = buildMetadata({
  title: "Planos e preços | QR Mesa Cardápio",
  description:
    "Compare os planos Básico e Profissional a partir de R$ 49,90/mês. 7 dias grátis, sem cartão de crédito.",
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
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(appJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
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
            <PlansSection
              onSubscribe={(plan) => (window.location.href = `/cadastro?plano=${plan}`)}
            />
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
