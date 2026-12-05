"use client";

import { money } from "@/lib/utils/money";

interface ProductDetailProps {
  restaurant: {
    name: string;
    slug: string;
    city?: string | null;
    themeColor?: string;
  };
  product: {
    id: string;
    name: string;
    description: string;
    price: number;
    category: string;
    image: string;
    stockQty: number | null;
    available: boolean;
    windows: import("@/lib/seo/types").ProductWindow[];
  };
  isOpen: boolean;
}

export default function ProductDetail({ restaurant, product, isOpen }: ProductDetailProps) {
  const accent = restaurant.themeColor || "#1e4433";
  const availabilityText = isOpen && (product.stockQty ?? 1) > 0 ? "Disponível" : "Indisponível";
  const availabilityClass = availabilityText === "Disponível" ? "text-[#2c6c42]" : "text-[#c4674c]";

  return (
    <div style={{ "--accent": accent } as React.CSSProperties} className="min-h-screen bg-[#f8f8f5]">
      <header className="sticky top-0 z-40 border-b border-[#e9eee7] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 items-center justify-between px-5 md:px-8">
          <a href={`/${restaurant.slug}`} className="flex items-center gap-2 text-[#617460] hover:text-[#2c6c42]">
            ← Voltar ao cardápio
          </a>
        </div>
      </header>
      <main id="conteudo" className="mx-auto max-w-2xl px-5 py-12 md:px-8">
        <nav className="mb-6 text-sm text-[#87958a]" aria-label="Breadcrumb">
          <ol className="flex items-center gap-2">
            <li><a href="/" className="hover:underline">Início</a></li>
            <li>/</li>
            <li><a href={`/${restaurant.slug}`} className="hover:underline">{restaurant.name}</a></li>
            <li>/</li>
            <li aria-current="page" className="font-medium text-[#25382c]">{product.name}</li>
          </ol>
        </nav>
        <article>
          <img src={product.image} alt={product.name} className="w-full h-64 object-cover rounded-2xl mb-6" />
          <header className="mb-4">
            <h1 className="page-title">{product.name}</h1>
            <p className="mt-2 text-[#87958a]">{restaurant.name}{restaurant.city && `, ${restaurant.city}`}</p>
          </header>
          <div className="mb-6 flex items-baseline gap-4">
            <strong className="text-[32px] font-extrabold" style={{ color: accent }}>R$ {money(product.price)}</strong>
            <span className={availabilityClass}><span className="inline-block w-2 h-2 rounded-full bg-current mr-1" />{availabilityText}</span>
          </div>
          <p className="text-[14px] leading-6 text-[#617460]">{product.description}</p>
          <p className="mt-4 text-[12px] font-semibold text-[#87958a]">{product.category}</p>
        </article>
      </main>
    </div>
  );
}