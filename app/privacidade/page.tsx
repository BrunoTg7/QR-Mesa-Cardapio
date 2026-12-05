import { Metadata } from "next";
import { buildMetadata } from "@/lib/seo/metadata";
import { LEGAL_PRIVACY_CONTENT } from "@/lib/constants/legal";

export const metadata: Metadata = buildMetadata({
  title: "Política de privacidade | QR Mesa Cardápio",
  description: "Política de privacidade do QR Mesa Cardápio.",
  path: "/privacidade",
});

export default function PrivacidadePage() {
  return (
    <main id="conteudo" className="mx-auto max-w-3xl px-5 py-20">
      <h1 className="page-title">Política de privacidade</h1>
      <div
        className="mt-8 prose text-[#617460]"
        dangerouslySetInnerHTML={{ __html: LEGAL_PRIVACY_CONTENT }}
      />
    </main>
  );
}
