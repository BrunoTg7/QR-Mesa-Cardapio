import { Metadata } from "next";
import { buildMetadata } from "@/lib/seo/metadata";
import AuthForm from "@/components/auth/AuthForm";

export const metadata: Metadata = buildMetadata({
  title: "Criar conta grátis | QR Mesa Cardápio",
  description:
    "Crie a conta do seu restaurante em minutos: cardápio digital por QR Code com 7 dias de teste grátis, sem cartão de crédito.",
  path: "/cadastro",
});

export default function CadastroPage() {
  return (
    <main id="conteudo" className="min-h-screen flex items-center justify-center px-5 py-20">
      <AuthForm mode="signup" />
    </main>
  );
}
