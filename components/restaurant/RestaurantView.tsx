"use client";

import RestaurantHeader from "./RestaurantHeader";
import ProductCard from "./ProductCard";

interface RestaurantViewProps {
  restaurant: {
    name: string;
    slug: string;
    city?: string | null;
    themeColor?: string;
    logoUrl?: string;
    bannerUrl?: string;
    description?: string;
    hours?: string;
    address?: string;
    phone?: string;
  };
  products: Array<{
    id: string;
    name: string;
    description: string;
    price: number;
    category: string;
    image: string;
    popular?: boolean;
    stockQty: number | null;
  }>;
}

const scrollToMenu = () => {
  document.getElementById("cardapio")?.scrollIntoView({ behavior: "smooth", block: "start" });
};

export default function RestaurantView({ restaurant, products }: RestaurantViewProps) {
  const accent = restaurant.themeColor || "#1e4433";

  return (
    <div style={{ "--accent": accent } as React.CSSProperties} className="min-h-screen">
      <RestaurantHeader restaurant={restaurant} accent={accent} onMenu={scrollToMenu} />
      <main id="conteudo">
        <section style={{ background: accent }} className="relative overflow-hidden">
          <img src={restaurant.bannerUrl || "/images/restaurant.jpg"} alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover opacity-45" />
          <div className="relative mx-auto flex min-h-[400px] flex-col justify-center px-5 py-16 md:px-8">
            {restaurant.logoUrl && <img src={restaurant.logoUrl} alt="" aria-hidden="true" className="mb-5 h-16 w-16 rounded-2xl bg-white object-contain p-1.5" />}
            <h1 className="page-title text-white">{restaurant.name}</h1>
            <p className="mt-4 max-w-[540px] text-[14px] leading-7 text-white/75">
              Escolha sua mesa, monte o pedido e a cozinha recebe na hora. Tudo pelo celular, sem baixar aplicativo.
            </p>
          </div>
        </section>
        <section id="cardapio" className="mx-auto px-5 py-14 md:px-8">
          <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
            <div>
              <span className="eyebrow">ESCOLHA SEU FAVORITO</span>
              <h2 className="section-title mt-2">Nosso cardápio</h2>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {products.map((product) => <ProductCard key={product.id} product={product} />)}
            {products.length === 0 && <div className="col-span-full text-center text-[#87958a] py-12">Nenhum item disponível no momento.</div>}
          </div>
        </section>
      </main>
    </div>
  );
}