// Feed social de produtos (estilo Instagram / Reels) - compartilhado entre
// página pública (/slug), mesa (/slug/mesa/:n) e delivery (/slug/delivery).
//
// Recursos:
//  - Carrossel de múltiplas fotos e vídeos (setas, bolinhas e swipe no celular);
//  - Play/Pause e Mute nos vídeos;
//  - Curtida (Heart) otimista + persistência via RPC `toggle_product_like`;
//  - Métricas por prato: curtidas, visualizações, tempo médio e preparo;
//  - Rastreamento automático de tempo de visualização (`useProductViewTimer`).
import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock3,
  Eye,
  Heart,
  MessageCirclePlus,
  Play,
  Plus,
  Share2,
  Sparkles,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { Product, ProductMediaItem, ProductSocialMetrics } from "./data";
import Price from "./Price";
import { copyText } from "./lib/clipboard";
import {
  buildProductGallery,
  fetchProductMediaMap,
  fetchProductMetricsMap,
  formatMetricCount,
  loadLocalLikes,
  recordProductViewRemote,
  recordSiteViewRemote,
  saveLocalLikes,
  toggleProductLikeRemote,
} from "./lib/social";

/** Hook que carrega mídias extras, métricas, curtidas e registra acesso ao site (janela 30m). */
export function useSocialMenuData(restaurantId: string | null | undefined) {
  const [mediaMap, setMediaMap] = useState<Record<string, ProductMediaItem[]>>({});
  const [metricsMap, setMetricsMap] = useState<Record<string, ProductSocialMetrics>>({});
  const [likedIds, setLikedIds] = useState<Set<string>>(() => loadLocalLikes());

  useEffect(() => {
    if (!restaurantId) {
      setMediaMap({});
      setMetricsMap({});
      return;
    }
    let cancelled = false;
    void recordSiteViewRemote(restaurantId);
    void Promise.all([
      fetchProductMediaMap(restaurantId),
      fetchProductMetricsMap(restaurantId),
    ]).then(([media, metrics]) => {
      if (cancelled) return;
      setMediaMap(media);
      setMetricsMap(metrics);
    });
    return () => {
      cancelled = true;
    };
  }, [restaurantId]);

  const toggleLike = async (productId: string) => {
    const currentlyLiked = likedIds.has(productId);
    const nextLiked = new Set(likedIds);
    if (currentlyLiked) nextLiked.delete(productId);
    else nextLiked.add(productId);
    setLikedIds(nextLiked);
    saveLocalLikes(nextLiked);

    setMetricsMap((prev) => {
      const current = prev[productId] ?? {
        productId,
        likesCount: 0,
        viewsCount: 0,
        avgViewSeconds: 0,
      };
      return {
        ...prev,
        [productId]: {
          ...current,
          likesCount: Math.max(0, current.likesCount + (currentlyLiked ? -1 : 1)),
        },
      };
    });

    const remote = await toggleProductLikeRemote(productId);
    if (!remote) return;
    setMetricsMap((prev) => {
      const current = prev[productId] ?? {
        productId,
        likesCount: remote.likesCount,
        viewsCount: 0,
        avgViewSeconds: 0,
      };
      return {
        ...prev,
        [productId]: { ...current, likesCount: remote.likesCount },
      };
    });
  };

  const trackView = (productId: string, durationMs: number) => {
    if (!productId || durationMs < 500) return;
    void recordProductViewRemote(productId, durationMs).then(({ counted }) => {
      setMetricsMap((prev) => {
        const current = prev[productId] ?? {
          productId,
          likesCount: 0,
          viewsCount: 0,
          avgViewSeconds: 0,
        };
        const inc = counted ? 1 : 0;
        const newViews = current.viewsCount + inc;
        const prevTotalSec = current.avgViewSeconds * current.viewsCount;
        const newTotalSec = prevTotalSec + durationMs / 1000;
        return {
          ...prev,
          [productId]: {
            ...current,
            viewsCount: newViews,
            avgViewSeconds: newViews > 0 ? newTotalSec / newViews : 0,
          },
        };
      });
    });
  };

  return { mediaMap, metricsMap, likedIds, toggleLike, trackView };
}

/** Mede quanto tempo o usuário ficou com um prato aberto e envia ao fechar. */
export function useProductViewTimer(
  productId: string | null,
  onCommit?: (productId: string, durationMs: number) => void,
) {
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  useEffect(() => {
    if (!productId) return;
    const startedAt = Date.now();
    return () => {
      const elapsed = Date.now() - startedAt;
      if (elapsed >= 500) {
        onCommitRef.current?.(productId, elapsed);
      }
    };
  }, [productId]);
}

/** Carrossel reutilizável de fotos e vídeos (usado no card e no modal). */
export function ProductMediaCarousel({
  product,
  extraMedia,
  aspectClass = "aspect-[4/3]",
  showControls = true,
  soldOut = false,
  isActive = true,
  preloadVideo = true,
  onMediaClick,
}: {
  product: Product;
  extraMedia?: ProductMediaItem[];
  aspectClass?: string;
  showControls?: boolean;
  soldOut?: boolean;
  /** Quando false, o vídeo pausa automaticamente (usado nos slides inativos do Reels). */
  isActive?: boolean;
  /** Quando false, não monta o <video> ainda para economizar 4G/memória no celular. */
  preloadVideo?: boolean;
  onMediaClick?: () => void;
}) {
  const gallery = buildProductGallery(product, extraMedia);
  const [index, setIndex] = useState(0);
  const [muted, setMuted] = useState(true);
  const [playing, setPlaying] = useState(isActive);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const didDragRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  // Sincroniza play/pause com a visibilidade do slide no Reels.
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (isActive) {
      void el.play().catch(() => {});
      setPlaying(true);
    } else {
      el.pause();
      setPlaying(false);
    }
  }, [isActive, index]);

  const safeIndex = gallery.length > 0 ? Math.min(index, gallery.length - 1) : 0;
  const active = gallery[safeIndex];
  const hasMultiple = gallery.length > 1;

  const prev = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setIndex((i) => (i - 1 + gallery.length) % gallery.length);
  };
  const next = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setIndex((i) => (i + 1) % gallery.length);
  };

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {});
      setPlaying(true);
    } else {
      el.pause();
      setPlaying(false);
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (!hasMultiple) return;
    // Ignora clique em botões internos (setas, som, bolinhas)
    if ((e.target as HTMLElement).closest("button")) return;
    didDragRef.current = false;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!hasMultiple || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    dragStartRef.current = null;
    // Só troca de foto quando o arraste for claramente horizontal
    if (Math.abs(dx) > 35 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      didDragRef.current = true;
      if (dx > 0) prev();
      else next();
    }
  };

  return (
    <div
      className={`relative w-full select-none overflow-hidden bg-[#1a1f1c] ${aspectClass}`}
      style={{ touchAction: hasMultiple ? "pan-y" : "auto" }}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        dragStartRef.current = null;
      }}
    >
      {active ? (
        active.kind === "video" ? (
          preloadVideo ? (
            <div className="relative h-full w-full" onClick={togglePlay}>
              <video
                ref={videoRef}
                src={active.url}
                muted={muted}
                autoPlay={isActive}
                preload={isActive ? "auto" : "metadata"}
                loop
                playsInline
                draggable={false}
                className={`h-full w-full object-cover ${soldOut ? "opacity-65 saturate-50" : ""}`}
              />
              <button
                type="button"
                aria-label={muted ? "Ativar som" : "Silenciar vídeo"}
                onClick={(e) => {
                  e.stopPropagation();
                  setMuted((m) => !m);
                }}
                className="absolute bottom-3 right-3 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-sm transition hover:bg-black/80"
              >
                {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
              </button>
              {!playing && (
                <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/90 text-[#1c2820] shadow-lg">
                    <Play size={20} fill="currentColor" className="ml-0.5" />
                  </span>
                </span>
              )}
            </div>
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-[#141a17] text-white/70">
              <Play size={34} fill="currentColor" />
            </div>
          )
        ) : (
          <img
            src={active.url}
            alt={product.name}
            draggable={false}
            onClick={() => {
              if (didDragRef.current) {
                didDragRef.current = false;
                return;
              }
              onMediaClick?.();
            }}
            className={`h-full w-full object-cover transition-transform duration-500 group-hover:scale-105 ${
              onMediaClick ? "cursor-pointer" : ""
            } ${soldOut ? "opacity-70 saturate-50" : ""}`}
          />
        )
      ) : (
        <div
          onClick={onMediaClick}
          className="flex h-full w-full items-center justify-center bg-[#f1f3ef] text-[#8a968b]"
        >
          <UtensilsCrossed size={32} />
        </div>
      )}

      {showControls && hasMultiple && (
        <>
          <button
            type="button"
            aria-label="Foto anterior"
            onClick={prev}
            className="absolute left-2.5 top-1/2 z-20 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white shadow-md backdrop-blur-sm transition hover:scale-105 hover:bg-black/85 active:scale-95"
          >
            <ChevronLeft size={18} strokeWidth={2.5} />
          </button>
          <button
            type="button"
            aria-label="Próxima foto"
            onClick={next}
            className="absolute right-2.5 top-1/2 z-20 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-black/60 text-white shadow-md backdrop-blur-sm transition hover:scale-105 hover:bg-black/85 active:scale-95"
          >
            <ChevronRight size={18} strokeWidth={2.5} />
          </button>
          <div className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/50 px-2.5 py-1.5 backdrop-blur-sm">
            {gallery.map((m, i) => (
              <button
                key={m.id}
                type="button"
                aria-label={`Ver mídia ${i + 1} de ${gallery.length}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setIndex(i);
                }}
                className={`h-1.5 rounded-full transition-all ${
                  i === safeIndex ? "w-4 bg-white" : "w-1.5 bg-white/55 hover:bg-white/80"
                }`}
              />
            ))}
          </div>
          <span className="pointer-events-none absolute left-3 top-3 z-20 rounded-full bg-black/55 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur-sm">
            {safeIndex + 1}/{gallery.length}
          </span>
        </>
      )}
    </div>
  );
}

/** Card estilo rede social (Instagram/Reels) - responsivo para PC, tablet e celular. */
export function SocialProductCard({
  product,
  extraMedia,
  metrics,
  liked,
  accent,
  inCart = 0,
  actionLabel = "Pedir",
  onOpen,
  onToggleLike,
  soldOut = false,
  lowStock,
}: {
  product: Product;
  extraMedia?: ProductMediaItem[];
  metrics?: ProductSocialMetrics;
  liked?: boolean;
  accent: string;
  inCart?: number;
  actionLabel?: string;
  onOpen: () => void;
  onToggleLike?: () => void;
  soldOut?: boolean;
  lowStock?: boolean;
}) {
  const [shared, setShared] = useState(false);
  const gallery = buildProductGallery(product, extraMedia);
  const hasVideo = gallery.some((m) => m.kind === "video");
  const likesCount = metrics?.likesCount ?? 0;
  const viewsCount = metrics?.viewsCount ?? 0;
  const prepMin = product.prepTimeMin ?? null;

  const handleShare = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const ok = await copyText(`${product.name} - ${window.location.href}`);
    if (!ok) return;
    setShared(true);
    window.setTimeout(() => setShared(false), 1800);
  };

  return (
    <article className="group flex w-full max-w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-[#e5e8e2] bg-white shadow-[0_6px_24px_rgba(16,24,20,0.06)] transition-shadow hover:shadow-[0_14px_34px_rgba(16,24,20,0.1)] sm:rounded-3xl">
      {/* Palco visual (carrossel de fotos e vídeos) */}
      <div className="relative">
        <ProductMediaCarousel
          product={product}
          extraMedia={extraMedia}
          aspectClass="aspect-[4/3] sm:aspect-[5/4]"
          soldOut={soldOut}
          onMediaClick={onOpen}
        />
        <div className="pointer-events-none absolute right-3 top-3 z-10 flex flex-col items-end gap-1.5">
          {product.popular && (
            <span className="inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-extrabold text-[#1c2820] shadow-sm backdrop-blur-sm">
              <Sparkles size={11} style={{ color: accent }} /> Mais pedido
            </span>
          )}
          {hasVideo && (
            <span className="inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur-sm">
              <Play size={10} fill="currentColor" /> Vídeo
            </span>
          )}
          {soldOut && (
            <span className="rounded-full bg-[#fdecea] px-2.5 py-1 text-[10px] font-extrabold text-[#b84a39] shadow-sm">
              Esgotado
            </span>
          )}
          {!soldOut && lowStock && product.stockQty !== null && (
            <span className="rounded-full bg-[#fff8e8] px-2.5 py-1 text-[10px] font-extrabold text-[#8a6a20] shadow-sm">
              Restam {product.stockQty}
            </span>
          )}
          {inCart > 0 && (
            <span className="rounded-full bg-emerald-600 px-2.5 py-1 text-[10px] font-extrabold text-white shadow-sm">
              {inCart} na sacola
            </span>
          )}
        </div>
      </div>

      {/* Barra social (curtir, visualizações, tempo médio, compartilhar) */}
      <div className="flex items-center justify-between gap-2 border-b border-[#f1f3ef] px-4 py-2.5">
        <div className="flex items-center gap-3.5 text-[12px] font-bold text-[#4a5a4e]">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleLike?.();
            }}
            aria-label={liked ? `Remover curtida de ${product.name}` : `Curtir ${product.name}`}
            aria-pressed={Boolean(liked)}
            className="inline-flex items-center gap-1.5 transition-transform active:scale-125"
          >
            <Heart
              size={18}
              className={liked ? "text-[#e11d48]" : "text-[#4a5a4e] hover:text-[#e11d48]"}
              fill={liked ? "#e11d48" : "none"}
            />
            <span className="tabular-nums">{formatMetricCount(likesCount)}</span>
          </button>

          <span
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#55715a]"
            title="Visualizações do prato"
          >
            <Eye size={14} />
            <span className="tabular-nums">{formatMetricCount(viewsCount)}</span>
          </span>
        </div>

        <button
          type="button"
          onClick={handleShare}
          aria-label={`Compartilhar ${product.name}`}
          className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold text-[#55715a] transition hover:bg-[#f2f5f0]"
        >
          <Share2 size={14} />
          {shared && <span className="text-[10px]">Copiado!</span>}
        </button>
      </div>

      {/* Conteúdo textual + preço + CTA */}
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-['Manrope'] text-[16px] font-extrabold leading-snug tracking-[-0.02em] text-[#1c2820]">
              {product.name}
            </h3>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[#55715a]">
              <span>{product.category}</span>
              {prepMin && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#f1f4ef] px-2 py-0.5 text-[10px] font-bold text-[#3f5445]">
                  <Clock3 size={10} /> ~{prepMin} min
                </span>
              )}
            </div>
          </div>
          <Price
            price={product.price}
            compareAtPrice={product.compareAtPrice}
            className="shrink-0 text-[15px] font-extrabold tabular-nums"
            style={{ color: accent }}
          />
        </div>

        {product.description && (
          <p className="mt-2 line-clamp-2 flex-1 text-[12px] leading-relaxed text-[#55715a]">
            {product.description}
          </p>
        )}

        <div className="mt-4">
          <button
            type="button"
            onClick={onOpen}
            disabled={soldOut}
            aria-label={`Ver opções de ${product.name}`}
            className="flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-[13px] font-extrabold text-white shadow-sm transition-transform hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50"
            style={{ background: soldOut ? "#9aa59a" : accent }}
          >
            {soldOut ? (
              "Esgotado"
            ) : (
              <>
                <Plus size={15} strokeWidth={2.5} /> {actionLabel}
              </>
            )}
          </button>
        </div>
      </div>
    </article>
  );
}

/**
 * Feed vertical estilo Instagram / Reels:
 * - Arraste/role para cima para passar de um prato para o próximo (scroll invisível);
 * - Barra lateral direita com Curtir, Visualizações, Botão de Adicionais/Obs (estilo comentário) e Compartilhar;
 * - Ao tocar no botão de pedido/adicionais, desliza um bottom-sheet sobre o prato.
 */
export function ReelsFeedModal({
  products,
  initialProductId,
  restaurantName,
  mediaMap,
  metricsMap,
  likedIds,
  accent,
  actionLabel = "Pedir",
  onClose,
  onToggleLike,
  onActiveChange,
  onTrackView,
  renderSheet,
}: {
  products: Product[];
  initialProductId: string;
  restaurantName?: string;
  mediaMap: Record<string, ProductMediaItem[]>;
  metricsMap: Record<string, ProductSocialMetrics>;
  likedIds: Set<string>;
  accent: string;
  actionLabel?: string;
  onClose: () => void;
  onToggleLike: (productId: string) => void;
  onActiveChange?: (product: Product) => void;
  onTrackView?: (productId: string, durationMs: number) => void;
  renderSheet: (product: Product, closeSheet: () => void) => React.ReactNode;
}) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const didInitScrollRef = useRef(false);
  const productsRef = useRef(products);
  productsRef.current = products;
  const [activeId, setActiveId] = useState<string>(initialProductId);
  const [sheetProductId, setSheetProductId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const activeStartRef = useRef<{ id: string; at: number }>({
    id: initialProductId,
    at: Date.now(),
  });
  const onTrackViewRef = useRef(onTrackView);
  onTrackViewRef.current = onTrackView;
  const onActiveChangeRef = useRef(onActiveChange);
  onActiveChangeRef.current = onActiveChange;

  const activeIndex = Math.max(
    0,
    products.findIndex((p) => p.id === activeId),
  );

  const commitActive = () => {
    const prev = activeStartRef.current;
    const elapsed = Date.now() - prev.at;
    if (prev.id && elapsed >= 500) {
      onTrackViewRef.current?.(prev.id, elapsed);
    }
  };

  const goToIndex = (nextIdx: number, behavior: ScrollBehavior = "smooth") => {
    const clamped = Math.max(0, Math.min(products.length - 1, nextIdx));
    const el = scrollerRef.current;
    const targetProduct = products[clamped];
    if (!el || !targetProduct) return;
    if (targetProduct.id !== activeStartRef.current.id) {
      commitActive();
      activeStartRef.current = { id: targetProduct.id, at: Date.now() };
      setActiveId(targetProduct.id);
      onActiveChangeRef.current?.(targetProduct);
    }
    const slideHeight = el.clientHeight;
    if (typeof el.scrollTo === "function" && slideHeight > 0) {
      el.scrollTo({ top: clamped * slideHeight, behavior });
    } else {
      const target = el.children.item(clamped) as HTMLElement | null;
      if (target && typeof target.scrollIntoView === "function") {
        target.scrollIntoView({ behavior, block: "start" });
      }
    }
  };

  // Trava o scroll da página por trás enquanto o feed estiver aberto.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  // Posiciona no prato clicado UMA ÚNICA VEZ ao abrir o modal.
  // Sem esse guard, atualizar `selected`/`liked`/`products` durante a rolagem
  // disparava `el.scrollTop = ...` de novo e fazia o feed pular sozinho.
  useEffect(() => {
    if (didInitScrollRef.current) return;
    didInitScrollRef.current = true;
    const idx = Math.max(
      0,
      productsRef.current.findIndex((p) => p.id === initialProductId),
    );
    const el = scrollerRef.current;
    if (!el) return;
    const slideHeight = el.clientHeight;
    if (slideHeight > 0) {
      el.scrollTop = idx * slideHeight;
    } else {
      const target = el.children.item(idx) as HTMLElement | null;
      if (target && typeof target.scrollIntoView === "function") {
        target.scrollIntoView({ behavior: "auto", block: "start" });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Esc fecha a gaveta ou o feed; ArrowUp/ArrowDown navegam entre os pratos no PC.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (sheetProductId) setSheetProductId(null);
        else onClose();
        return;
      }
      if (sheetProductId) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        goToIndex(activeIndex + 1);
      } else if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        goToIndex(activeIndex - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetProductId, onClose, activeIndex, products]);

  // Observa qual slide está visível para registrar o tempo de tela por prato.
  // Depende só de `products.length` para não recriar o observer a cada render.
  useEffect(() => {
    const root = scrollerRef.current;
    if (!root || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || entry.intersectionRatio < 0.65) continue;
          const id = (entry.target as HTMLElement).dataset.productId;
          if (!id || id === activeStartRef.current.id) continue;
          commitActive();
          activeStartRef.current = { id, at: Date.now() };
          setActiveId(id);
          const found = productsRef.current.find((p) => p.id === id);
          if (found) onActiveChangeRef.current?.(found);
        }
      },
      { root, threshold: [0.65] },
    );
    Array.from(root.children).forEach((child) => observer.observe(child));
    return () => {
      observer.disconnect();
    };
  }, [products.length]);

  // Garante envio do tempo ao fechar o modal.
  useEffect(() => {
    return () => {
      commitActive();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sheetProduct = sheetProductId
    ? products.find((p) => p.id === sheetProductId) ?? null
    : null;

  const handleShare = async (product: Product) => {
    const ok = await copyText(`${product.name} - ${window.location.href}`);
    if (!ok) return;
    setCopiedId(product.id);
    window.setTimeout(() => setCopiedId((prev) => (prev === product.id ? null : prev)), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm sm:gap-4 sm:p-5 lg:p-8"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          if (sheetProductId) setSheetProductId(null);
          else onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Feed de pratos"
        className="relative flex h-[100dvh] w-full flex-col overflow-hidden bg-[#101412] sm:h-[90dvh] sm:max-w-[680px] sm:rounded-[28px] sm:shadow-[0_24px_80px_rgba(0,0,0,0.6)] lg:h-[88dvh] lg:max-w-[980px] lg:rounded-[30px]"
      >
        {/* Barra superior */}
        <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between px-4 py-4 lg:px-5">
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-black/50 px-3 py-1.5 text-[11px] font-extrabold text-white backdrop-blur-md">
              {restaurantName || "Cardápio"}
            </span>
            {products.length > 1 && (
              <span className="rounded-full bg-black/45 px-2.5 py-1.5 text-[10px] font-bold text-white/90 tabular-nums backdrop-blur-md">
                {activeIndex + 1} / {products.length}
              </span>
            )}
          </div>
          <button
            type="button"
            aria-label="Fechar"
            onClick={onClose}
            className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-md transition hover:bg-black/80"
          >
            <X size={20} />
          </button>
        </header>

        {/* Scroll vertical nativo sem brigar com scroll-smooth (barra invisível) */}
        <div
          ref={scrollerRef}
          className="no-scrollbar h-full w-full snap-y snap-mandatory overflow-y-auto overscroll-contain"
        >
          {products.map((product, idx) => {
            const metrics = metricsMap[product.id];
            const liked = likedIds.has(product.id);
            const soldOut = product.stockQty === 0;
            const likesCount = metrics?.likesCount ?? 0;
            const viewsCount = metrics?.viewsCount ?? 0;
            const hasNext = idx < products.length - 1;
            return (
              <section
                key={product.id}
                data-product-id={product.id}
                className="relative flex h-full w-full shrink-0 snap-start snap-always flex-col overflow-hidden bg-[#101412] lg:flex-row"
              >
                {/* Mídia: tela cheia no celular/tablet; 58% à esquerda no PC */}
                <div className="relative h-full w-full flex-1 bg-[#101412] lg:w-[58%] lg:flex-none">
                  <ProductMediaCarousel
                    product={product}
                    extraMedia={mediaMap[product.id]}
                    aspectClass="h-full w-full"
                    soldOut={soldOut}
                    isActive={idx === activeIndex && !sheetProductId}
                    preloadVideo={Math.abs(idx - activeIndex) <= 1}
                  />
                  {/* Degradê inferior (apenas mobile/tablet) */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[55%] bg-gradient-to-t from-black/90 via-black/45 to-transparent lg:hidden"
                  />
                </div>

                {/* Rail lateral direito (apenas mobile/tablet) */}
                <div className="absolute bottom-28 right-3 z-20 flex flex-col items-center gap-4 text-white lg:hidden">
                  <button
                    type="button"
                    onClick={() => onToggleLike(product.id)}
                    aria-label={liked ? `Remover curtida de ${product.name}` : `Curtir ${product.name}`}
                    className="flex flex-col items-center gap-1 transition-transform active:scale-125"
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 backdrop-blur-md">
                      <Heart
                        size={23}
                        className={liked ? "text-[#ff3040]" : "text-white"}
                        fill={liked ? "#ff3040" : "none"}
                      />
                    </span>
                    <span className="text-[11px] font-bold tabular-nums drop-shadow">
                      {formatMetricCount(likesCount)}
                    </span>
                  </button>

                  <div className="flex flex-col items-center gap-1" title="Visualizações">
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 backdrop-blur-md">
                      <Eye size={21} />
                    </span>
                    <span className="text-[11px] font-bold tabular-nums drop-shadow">
                      {formatMetricCount(viewsCount)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onActiveChangeRef.current?.(product);
                      setSheetProductId(product.id);
                    }}
                    aria-label={`Abrir adicionais e observações de ${product.name}`}
                    className="flex flex-col items-center gap-1 transition-transform active:scale-110"
                  >
                    <span
                      className="flex h-11 w-11 items-center justify-center rounded-full shadow-lg"
                      style={{ background: accent }}
                    >
                      <MessageCirclePlus size={22} />
                    </span>
                    <span className="text-[10px] font-extrabold drop-shadow">Pedir</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleShare(product)}
                    aria-label={`Compartilhar ${product.name}`}
                    className="flex flex-col items-center gap-1 transition-transform active:scale-110"
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/45 backdrop-blur-md">
                      <Share2 size={19} />
                    </span>
                    <span className="text-[10px] font-bold drop-shadow">
                      {copiedId === product.id ? "Copiado!" : "Enviar"}
                    </span>
                  </button>
                </div>

                {/* Informações do prato: overlay na base no mobile/tablet; coluna branca elegante no PC */}
                <div className="absolute inset-x-0 bottom-0 z-10 p-5 pr-20 text-white lg:static lg:flex lg:h-full lg:w-[42%] lg:flex-col lg:justify-between lg:bg-white lg:p-8 lg:pr-8 lg:pt-16 lg:text-[#1c2820]">
                  <div className="lg:space-y-4">
                    <div className="mb-2 flex flex-wrap items-center gap-1.5 lg:mb-0">
                      <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-[10px] font-bold backdrop-blur-md lg:bg-[#eef2ec] lg:text-[#2b4532]">
                        {product.category}
                      </span>
                      {product.prepTimeMin && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-black/45 px-2.5 py-0.5 text-[10px] font-bold backdrop-blur-md lg:bg-[#f4f6f2] lg:text-[#3f5445]">
                          <Clock3 size={10} /> ~{product.prepTimeMin} min
                        </span>
                      )}
                      {soldOut && (
                        <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-[10px] font-extrabold text-white">
                          Esgotado
                        </span>
                      )}
                    </div>
                    <h3 className="font-['Manrope'] text-[22px] font-extrabold leading-tight drop-shadow lg:text-[28px] lg:drop-shadow-none">
                      {product.name}
                    </h3>
                    <p className="mt-1 text-[17px] font-extrabold text-[#c8f179] tabular-nums lg:text-[22px] lg:text-[#1e4433]">
                      {product.compareAtPrice && product.compareAtPrice > product.price && (
                        <span className="mr-2 text-[12px] font-medium text-white/60 line-through lg:text-[14px] lg:text-[#8a968b]">
                          R$ {product.compareAtPrice.toFixed(2).replace(".", ",")}
                        </span>
                      )}
                      <span style={{ color: undefined }}>
                        R$ {product.price.toFixed(2).replace(".", ",")}
                      </span>
                    </p>
                    {product.description && (
                      <p className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-white/85 lg:line-clamp-none lg:text-[14px] lg:leading-7 lg:text-[#4c5e51]">
                        {product.description}
                      </p>
                    )}

                    {/* Barra social no PC (clean, estilo Instagram Web) */}
                    <div className="hidden items-center gap-3 border-y border-[#eef0ec] py-3.5 lg:flex">
                      <button
                        type="button"
                        onClick={() => onToggleLike(product.id)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#e3e7e0] px-3.5 py-2 text-[12px] font-bold text-[#1c2820] transition hover:bg-[#fff1f2]"
                      >
                        <Heart
                          size={16}
                          className={liked ? "text-[#e11d48]" : "text-[#4a5a4e]"}
                          fill={liked ? "#e11d48" : "none"}
                        />
                        <span className="tabular-nums">{formatMetricCount(likesCount)}</span>
                      </button>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#f4f6f2] px-3.5 py-2 text-[12px] font-bold text-[#4a5a4e]">
                        <Eye size={15} />
                        <span className="tabular-nums">{formatMetricCount(viewsCount)}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleShare(product)}
                        className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-[#e3e7e0] px-3 py-2 text-[12px] font-bold text-[#4a5a4e] transition hover:bg-[#f2f5f0]"
                      >
                        <Share2 size={15} />
                        {copiedId === product.id ? "Copiado!" : "Enviar"}
                      </button>
                    </div>
                  </div>

                  <div>
                    <button
                      type="button"
                      disabled={soldOut}
                      onClick={() => {
                        onActiveChangeRef.current?.(product);
                        setSheetProductId(product.id);
                      }}
                      className="mt-3.5 inline-flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-[13px] font-extrabold text-white shadow-lg transition-transform active:scale-[0.98] disabled:opacity-50 lg:py-4 lg:text-[14px]"
                      style={{ background: soldOut ? "#6b7280" : accent }}
                    >
                      {soldOut ? "Esgotado" : `${actionLabel} · Adicionais e obs`}
                    </button>
                    {hasNext && activeId === product.id && (
                      <div className="pointer-events-none mt-2 flex items-center justify-center gap-1 text-[10px] font-semibold text-white/65 lg:text-[#6b7a6f]">
                        <ChevronDown size={13} className="animate-bounce" />
                        Role ou use as setas para o próximo prato
                      </div>
                    )}
                  </div>
                </div>
              </section>
            );
          })}
        </div>

        {/* Bottom sheet (igual comentários do Instagram) para adicionais / obs / pedido */}
        {sheetProduct && (
          <div
            className="absolute inset-0 z-30 flex flex-col justify-end bg-black/45 lg:items-end"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setSheetProductId(null);
            }}
          >
            <div className="no-scrollbar max-h-[80dvh] w-full overflow-y-auto rounded-t-3xl bg-white shadow-2xl lg:h-full lg:max-h-none lg:w-[42%] lg:rounded-none lg:rounded-l-3xl">
              <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#eef0ec] bg-white px-5 py-3.5">
                <div className="flex items-center gap-2">
                  <span className="h-1 w-8 rounded-full bg-[#d4d9d1] sm:hidden" />
                  <h4 className="font-['Manrope'] text-[15px] font-extrabold text-[#1c2820]">
                    {sheetProduct.name}
                  </h4>
                </div>
                <button
                  type="button"
                  aria-label="Fechar opções"
                  onClick={() => setSheetProductId(null)}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-[#f2f4f0] text-[#1c2820]"
                >
                  <X size={16} />
                </button>
              </div>
              <div className="p-5">{renderSheet(sheetProduct, () => setSheetProductId(null))}</div>
            </div>
          </div>
        )}
      </div>

      {/* Botões de navegação Anterior / Próximo ao lado do feed no PC/tablet */}
      {products.length > 1 && (
        <div className="hidden flex-col gap-3 sm:flex">
          <button
            type="button"
            aria-label="Prato anterior"
            disabled={activeIndex <= 0}
            onClick={() => goToIndex(activeIndex - 1)}
            className="flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md transition hover:bg-white/30 disabled:opacity-25"
          >
            <ChevronUp size={24} />
          </button>
          <button
            type="button"
            aria-label="Próximo prato"
            disabled={activeIndex >= products.length - 1}
            onClick={() => goToIndex(activeIndex + 1)}
            className="flex h-12 w-12 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-md transition hover:bg-white/30 disabled:opacity-25"
          >
            <ChevronDown size={24} />
          </button>
        </div>
      )}
    </div>
  );
}
