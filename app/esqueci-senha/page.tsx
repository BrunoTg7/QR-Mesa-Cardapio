import { Metadata } from "next";
import { buildMetadata } from "@/lib/seo/metadata";
import AuthForm from "@/components/auth/AuthForm";

export const metadata: Metadata = buildMetadata({
  title: "Recuperar senha | QR Mesa Cardápio",
  path: "/esqueci-senha",
  noindex: true,
});

export default function EsqueciSenhaPage() {
  return (
    <main id="conteudo" className="min-h-screen flex items-center justify-center px-5 py-20">
      <AuthForm mode="forgot" />
    </main>
  );
}
