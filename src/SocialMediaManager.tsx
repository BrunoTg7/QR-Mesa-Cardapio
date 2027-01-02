// Gestão de métricas do site e dos pratos (aba "Métricas" de /app/manager)
// + componente compacto `ProductMediaFields` usado DENTRO do modal de
// editar/criar produto para adicionar fotos extras, vídeos e tempo de preparo.
import { useEffect, useState } from "react";
import { Clock3, Eye, Globe, Heart, ImagePlus, Trash2, Users } from "lucide-react";
import type { Product, ProductMediaItem, ProductSocialMetrics } from "./data";
import {
  deleteProductMedia,
  fetchProductMediaMap,
  fetchProductMetricsMap,
  fetchSiteMetrics,
  formatDwellTime,
  formatMetricCount,
  uploadProductMediaFile,
  type RestaurantSiteMetrics,
} from "./lib/social";

/** Campos de fotos extras e vídeos (dentro do modal de editar produto). */
export function ProductMediaFields({
  restaurantId,
  product,
  prepTime,
  onPrepTimeChange,
  disabled = false,
}: {
  restaurantId: string;
  product: Product | null;
  prepTime: string;
  onPrepTimeChange: (value: string) => void;
  disabled?: boolean;
}) {
  const [media, setMedia] = useState<ProductMediaItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setNotice(null);
    if (!product) {
      setMedia([]);
      return;
    }
    let cancelled = false;
    void fetchProductMediaMap(restaurantId).then((map) => {
      if (!cancelled) setMedia(map[product.id] ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [restaurantId, product?.id]);

  const prepField = (
    <div className="flex flex-wrap items-center gap-2 border-t border-[#e8ece5] pt-3">
      <label
        htmlFor="modal-product-prep-time"
        className="text-[11px] font-semibold text-[#304135]"
      >
        Tempo de preparo (min, opcional):
      </label>
      <input
        id="modal-product-prep-time"
        type="number"
        min={1}
        max={240}
        disabled={disabled}
        value={prepTime}
        onChange={(e) => onPrepTimeChange(e.target.value)}
        placeholder="Ex: 20"
        className="input-field !min-h-[34px] w-20 !py-1 text-center text-[12px]"
      />
      <span className="text-[10.5px] text-[#6b7a6f]">Salvo junto com o produto.</span>
    </div>
  );

  if (!product) {
    return (
      <div className="rounded-xl border border-dashed border-[#dce4d9] bg-[#fafbf8] p-4 space-y-3 text-[11px] leading-5 text-[#5f7163]">
        <div>
          <p className="font-semibold text-[#304135]">Mais fotos e vídeos</p>
          <p className="mt-1">
            Salve o produto primeiro para adicionar fotos extras (convertidas em WebP) e vídeos
            curtos (5–15s; MOV vira MP4/WebM automaticamente).
          </p>
        </div>
        {prepField}
      </div>
    );
  }

  const handleUpload = async (file: File | undefined) => {
    if (!file || disabled) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await uploadProductMediaFile({
        restaurantId,
        productId: product.id,
        file,
        position: media.length,
      });
      if ("error" in res) {
        setNotice(res.error);
        return;
      }
      setMedia((prev) => [...prev, res.item]);
      setNotice(
        res.notice || (res.item.kind === "video" ? "Vídeo adicionado!" : "Foto adicionada em WebP!"),
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (mediaId: string) => {
    if (disabled) return;
    setBusy(true);
    setNotice(null);
    try {
      const err = await deleteProductMedia(mediaId);
      if (err) {
        setNotice(err);
        return;
      }
      setMedia((prev) => prev.filter((m) => m.id !== mediaId));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-[#edf0ea] bg-[#fafbf8] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[12px] font-semibold text-[#304135]">
            Galeria do feed (mais fotos e vídeos)
          </p>
          <p className="text-[11px] text-[#6b7a6f]">
            Fotos viram WebP automaticamente; vídeos curtos de 5–15s (máx. 25 MB), MOV convertido
            para MP4/WebM.
          </p>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#1e4433] px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-[#2a5c45]">
          <ImagePlus size={13} />
          {busy ? "Otimizando..." : "Adicionar foto/vídeo"}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/avif,image/gif,video/mp4,video/webm,video/quicktime"
            disabled={disabled || busy}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              void handleUpload(file);
            }}
          />
        </label>
      </div>

      {media.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {media.map((item) => (
            <div
              key={item.id}
              className="relative h-16 w-16 overflow-hidden rounded-xl border border-[#dce4d9] bg-[#1a1f1c]"
            >
              {item.kind === "video" ? (
                <video
                  src={item.url}
                  muted
                  playsInline
                  preload="metadata"
                  className="h-full w-full object-cover"
                />
              ) : (
                <img src={item.url} alt="" className="h-full w-full object-cover" />
              )}
              <button
                type="button"
                aria-label="Remover mídia"
                disabled={disabled || busy}
                onClick={() => void handleDelete(item.id)}
                className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/75 text-white hover:bg-red-600"
              >
                <Trash2 size={11} />
              </button>
            </div>
          ))}
        </div>
      )}

      {prepField}

      {notice && (
        <p role="status" className="text-[11px] font-semibold text-[#2d5e35]">
          {notice}
        </p>
      )}
    </div>
  );
}

/** Aba "Métricas" de /app/manager - painel puro de desempenho do site e dos pratos. */
export default function SocialMediaManager({
  restaurantId,
  products,
}: {
  restaurantId: string;
  products: Product[];
  disabled?: boolean;
}) {
  const [metricsMap, setMetricsMap] = useState<Record<string, ProductSocialMetrics>>({});
  const [siteMetrics, setSiteMetrics] = useState<RestaurantSiteMetrics | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      fetchProductMetricsMap(restaurantId),
      fetchSiteMetrics(restaurantId),
    ]).then(([metrics, site]) => {
      if (cancelled) return;
      setMetricsMap(metrics);
      setSiteMetrics(site);
    });
    return () => {
      cancelled = true;
    };
  }, [restaurantId]);

  const totalLikes = Object.values(metricsMap).reduce((s, m) => s + m.likesCount, 0);
  const totalDishViews = Object.values(metricsMap).reduce((s, m) => s + m.viewsCount, 0);

  const ranked = [...products].sort((a, b) => {
    const ma = metricsMap[a.id];
    const mb = metricsMap[b.id];
    return (mb?.viewsCount ?? 0) - (ma?.viewsCount ?? 0) || (mb?.likesCount ?? 0) - (ma?.likesCount ?? 0);
  });

  return (
    <section className="rounded-2xl border border-[#e6ebe4] bg-white p-5 sm:p-6">
      <div className="mb-5">
        <span className="eyebrow">DESEMPENHO DO CARDÁPIO</span>
        <h3 className="mt-1 font-['Manrope'] text-[20px] font-extrabold tracking-[-0.03em] text-[#1f3b2a]">
          Métricas do site e dos pratos
        </h3>
        <p className="mt-1 text-[12px] text-[#55715a]">
          Visualizações contam uma única vez por pessoa a cada 30 minutos (o tempo de tela continua
          acumulando). Para adicionar mais fotos e vídeos, edite o prato na aba Produtos.
        </p>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-[#e6ebe4] bg-[#f7f9f5] p-4">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#55715a]">
            <Globe size={13} /> Acessos ao site
          </p>
          <p className="mt-1.5 font-['Manrope'] text-[24px] font-extrabold text-[#1c2820] tabular-nums">
            {formatMetricCount(siteMetrics?.viewsCount ?? 0)}
          </p>
        </div>
        <div className="rounded-2xl border border-[#e6ebe4] bg-[#f7f9f5] p-4">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#55715a]">
            <Users size={13} /> Visitantes únicos
          </p>
          <p className="mt-1.5 font-['Manrope'] text-[24px] font-extrabold text-[#1c2820] tabular-nums">
            {formatMetricCount(siteMetrics?.uniqueVisitors ?? 0)}
          </p>
        </div>
        <div className="rounded-2xl border border-[#e6ebe4] bg-[#fff5f6] p-4">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold text-rose-700">
            <Heart size={13} fill="currentColor" /> Curtidas totais
          </p>
          <p className="mt-1.5 font-['Manrope'] text-[24px] font-extrabold text-rose-900 tabular-nums">
            {formatMetricCount(totalLikes)}
          </p>
        </div>
        <div className="rounded-2xl border border-[#e6ebe4] bg-[#f2f7f3] p-4">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-800">
            <Eye size={13} /> Views de pratos
          </p>
          <p className="mt-1.5 font-['Manrope'] text-[24px] font-extrabold text-emerald-950 tabular-nums">
            {formatMetricCount(totalDishViews)}
          </p>
        </div>
      </div>

      {ranked.length === 0 ? (
        <p className="empty-state">Nenhum produto cadastrado ainda.</p>
      ) : (
        <div className="divide-y divide-[#edf0ea] overflow-hidden rounded-2xl border border-[#e6ebe4]">
          {ranked.map((product) => {
            const metrics = metricsMap[product.id];
            return (
              <div
                key={product.id}
                className="flex flex-wrap items-center justify-between gap-3 bg-white px-4 py-3.5"
              >
                <div className="flex items-center gap-3">
                  {product.image ? (
                    <img
                      src={product.image}
                      alt=""
                      className="h-11 w-11 rounded-xl object-cover"
                    />
                  ) : (
                    <div className="h-11 w-11 rounded-xl bg-[#e8ede5]" />
                  )}
                  <div>
                    <p className="text-[13px] font-extrabold text-[#1c2820]">{product.name}</p>
                    <p className="text-[11px] font-semibold text-[#55715a]">
                      {product.category}
                      {product.prepTimeMin ? ` · ~${product.prepTimeMin} min` : ""}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-rose-700">
                    <Heart size={12} fill="currentColor" />
                    {formatMetricCount(metrics?.likesCount ?? 0)}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-slate-700">
                    <Eye size={12} />
                    {formatMetricCount(metrics?.viewsCount ?? 0)} views
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-800">
                    <Clock3 size={12} />
                    {formatDwellTime(metrics?.avgViewSeconds ?? 0)} médio
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
