"use client";

import { ArrowRight } from "lucide-react";

interface RestaurantHeaderProps {
  restaurant: {
    name: string;
    logoUrl?: string;
    themeColor?: string;
  };
  accent: string;
  onMenu: () => void;
}

export default function RestaurantHeader({ restaurant, accent, onMenu }: RestaurantHeaderProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-[#e9eee7] bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex h-[76px] items-center justify-between gap-4 px-5 md:px-8">
        <span className="flex min-w-0 items-center gap-3">
          {restaurant.logoUrl && (
            <img
              src={restaurant.logoUrl}
              alt=""
              aria-hidden="true"
              className="h-11 w-11 shrink-0 rounded-xl border border-[#e3e6df] bg-white object-contain p-1"
            />
          )}
          <span className="min-w-0">
            <span className="block truncate text-[17px] font-extrabold leading-tight tracking-[-0.04em] text-[#253b2d]">
              {restaurant.name}
            </span>
            <span className="block text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: accent }}>
              Cardápio digital
            </span>
          </span>
        </span>
        <button onClick={onMenu} style={{ background: accent }} className="btn-primary shrink-0">
          Ver cardápio <ArrowRight size={15} />
        </button>
      </div>
    </header>
  );
}