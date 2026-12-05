"use client";

import { money } from "@/lib/utils/money";

interface ProductCardProps {
  product: {
    id: string;
    name: string;
    description: string;
    price: number;
    category: string;
    image: string;
    popular?: boolean;
    stockQty: number | null;
  };
}

export default function ProductCard({ product }: ProductCardProps) {
  const stock = product.stockQty;
  const soldOut = stock === 0;
  const lastUnits = stock !== null && stock > 0 && stock <= 5;

  return (
    <article className="overflow-hidden rounded-2xl border border-[#e3e6df] bg-white">
      <div className="relative h-[220px]">
        <img
          src={product.image}
          alt={product.name}
          className={`h-full w-full object-cover ${soldOut ? "opacity-70 saturate-50" : ""}`}
        />
        {product.popular && (
          <span className="absolute left-4 top-4 rounded-full bg-[#f0f4f0] px-3 py-1.5 text-[10px] font-bold text-[#334b39]">
            Mais pedido
          </span>
        )}
        {(soldOut || lastUnits) && (
          <div className="absolute right-4 top-4 flex flex-col items-end gap-2">
            {soldOut && (
              <span className="rounded-full bg-[#fdecea] px-3 py-1.5 text-[10px] font-bold text-[#c4674c]">
                Esgotado
              </span>
            )}
            {lastUnits && (
              <span className="rounded-full bg-[#fff8e8] px-3 py-1.5 text-[10px] font-bold text-[#8a6a20]">
                Últimas {stock}
              </span>
            )}
          </div>
        )}
      </div>
      <div className="p-5">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-[16px] font-bold text-[#253b2d]">{product.name}</h3>
          <strong className="whitespace-nowrap text-[14px] text-[#2c6c42]">
            {money(product.price)}
          </strong>
        </div>
        <p className="mt-2 min-h-[44px] text-[12px] leading-5 text-[#8d9a8e]">
          {product.description}
        </p>
        <p className="mt-4 border-t border-[#e3e6df] pt-4 text-[11px] font-semibold text-[#8d9a8e]">
          {product.category}
        </p>
      </div>
    </article>
  );
}