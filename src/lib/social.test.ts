import { afterEach, describe, expect, it, vi } from "vitest";
import type { Product } from "../data";
import {
  VIEW_DEDUP_WINDOW_MS,
  buildProductGallery,
  formatDwellTime,
  formatMetricCount,
  recordProductViewRemote,
} from "./social";

const sampleProduct = (over: Partial<Product> = {}): Product => ({
  id: "p1",
  name: "X-Burger",
  description: "Blend artesanal",
  price: 30,
  category: "Lanches",
  image: "https://cdn.example.com/cover.jpg",
  available: true,
  stockQty: null,
  windows: [],
  ...over,
});

describe("social helpers", () => {
  afterEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it("formatMetricCount formata contadores curtos e milhares", () => {
    expect(formatMetricCount(0)).toBe("0");
    expect(formatMetricCount(-5)).toBe("0");
    expect(formatMetricCount(42)).toBe("42");
    expect(formatMetricCount(1000)).toBe("1,0 mil");
    expect(formatMetricCount(1550)).toBe("1,6 mil");
  });

  it("formatDwellTime formata segundos e minutos", () => {
    expect(formatDwellTime(0)).toBe("—");
    expect(formatDwellTime(18.4)).toBe("18s");
    expect(formatDwellTime(60)).toBe("1m");
    expect(formatDwellTime(75)).toBe("1m 15s");
  });

  it("buildProductGallery combina capa e galeria extra sem duplicar URLs", () => {
    const gallery = buildProductGallery(sampleProduct(), [
      { id: "m1", productId: "p1", kind: "image", url: "https://cdn.example.com/cover.jpg", position: 0 },
      { id: "m2", productId: "p1", kind: "video", url: "https://cdn.example.com/video.mp4", position: 1 },
      { id: "m3", productId: "p1", kind: "image", url: "https://cdn.example.com/extra.jpg", position: 2 },
    ]);
    expect(gallery).toHaveLength(3);
    expect(gallery.map((g) => g.kind)).toEqual(["image", "video", "image"]);
  });

  it("recordProductViewRemote deduplica visualização por 30 minutos e reconta após a janela", async () => {
    const baseTime = 1_700_000_000_000;
    const nowSpy = vi.spyOn(Date, "now").mockReturnValue(baseTime);

    const first = await recordProductViewRemote("prod-30", 5000);
    expect(first.counted).toBe(true);

    // 10 minutos depois: mesma janela → não conta nova view
    nowSpy.mockReturnValue(baseTime + 10 * 60 * 1000);
    const second = await recordProductViewRemote("prod-30", 4000);
    expect(second.counted).toBe(false);

    // 31 minutos depois: nova janela → volta a contar
    nowSpy.mockReturnValue(baseTime + VIEW_DEDUP_WINDOW_MS + 60_000);
    const third = await recordProductViewRemote("prod-30", 3000);
    expect(third.counted).toBe(true);
  });

  it("recordProductViewRemote ignora visualizações muito curtas (< 500ms)", async () => {
    const result = await recordProductViewRemote("prod-curto", 300);
    expect(result.counted).toBe(false);
  });
});
