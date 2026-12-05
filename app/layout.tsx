import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/Toaster";
import { getSiteUrl } from "@/lib/seo/site-url";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: {
    default: "QR Mesa Cardápio — Cardápio digital por QR Code para restaurantes",
    template: "%s | QR Mesa Cardápio",
  },
  description:
    "Crie um cardápio digital por QR Code, receba pedidos da mesa na cozinha e controle comanda, caixa e equipe em tempo real. Teste 7 dias grátis.",
  robots: "index, follow",
  openGraph: {
    type: "website",
    locale: "pt_BR",
    siteName: "QR Mesa Cardápio",
    title: "QR Mesa Cardápio — Cardápio digital por QR Code para restaurantes",
    description:
      "Crie um cardápio digital por QR Code, receba pedidos da mesa na cozinha e controle comanda, caixa e equipe em tempo real. Teste 7 dias grátis.",
    images: ["/images/og-cardapio.png"],
  },
  twitter: {
    card: "summary_large_image",
    title: "QR Mesa Cardápio",
    description:
      "Crie um cardápio digital por QR Code, receba pedidos da mesa na cozinha e controle comanda, caixa e equipe em tempo real. Teste 7 dias grátis.",
    images: ["/images/og-cardapio.png"],
  },
  icons: {
    icon: "/favicon.ico",
  },
};

export const viewport: Viewport = {
  themeColor: "#1e4433",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${inter.variable} antialiased`}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
      </head>
      <body className="min-h-screen bg-[#f8f8f5] text-[#202a27]">
        <a href="#conteudo" className="skip-link">
          Pular para o conteúdo
        </a>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
