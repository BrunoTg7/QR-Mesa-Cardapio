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
      <div
        className="mt-8 prose text-[#617460]"
        dangerouslySetInnerHTML={{ __html: LEGAL_TERMS_CONTENT }}
      />
    </main>
  );
}
