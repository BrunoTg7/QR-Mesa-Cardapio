// S8 — segurança anti-fraude. A régua de raio e a de valor alto decidem se o
// pedido do QR vai direto pra cozinha ou entra na fila de confirmação do caixa:
// errar aqui é liberar pedido de fora do restaurante ou travar o salão.
import { describe, expect, it } from "vitest";
import { assessOrderRisk, checkGps, generatePin, haversineMeters } from "./security";
import type { SecuritySettings } from "../data";

type Coords = { latitude: number; longitude: number };

const SP: Coords = { latitude: -23.5505, longitude: -46.6333 };

const CENTER: SecuritySettings = {
  requireGps: true,
  latitude: SP.latitude,
  longitude: SP.longitude,
  maxDistanceMeters: 100,
  highValueThreshold: 150,
};

// ~0.0009° de latitude ≈ 100 m.
const offsetLat = (meters: number) => SP.latitude + meters / 111_320;

describe("haversineMeters", () => {
  it("mesmo ponto é zero", () => {
    expect(haversineMeters(SP, SP)).toBe(0);
  });

  it("100 m ao norte dá ~100 m", () => {
    const distance = haversineMeters(SP, { latitude: offsetLat(100), longitude: SP.longitude });
    expect(distance).toBeGreaterThan(95);
    expect(distance).toBeLessThan(105);
  });

  it("mede em metros, não em graus (uma distância longa fica nos km)", () => {
    const spToRj = haversineMeters(SP, { latitude: -22.9068, longitude: -43.1729 });
    expect(spToRj).toBeGreaterThan(350_000);
    expect(spToRj).toBeLessThan(430_000);
  });
});

describe("checkGps", () => {
  it("régua desligada é sempre inside (o chip nem aparece)", () => {
    expect(checkGps({ ...CENTER, requireGps: false }, null)).toBe("inside");
    expect(checkGps({ ...CENTER, requireGps: false }, { latitude: 0, longitude: 0 })).toBe(
      "inside",
    );
  });

  it("sem coordenada (permissão negada/timeout) é unverified", () => {
    expect(checkGps(CENTER, null)).toBe("unverified");
  });

  it("régua ligada mas sem centro configurado é unverified, nunca inside", () => {
    expect(checkGps({ ...CENTER, latitude: null, longitude: null }, SP)).toBe("unverified");
  });

  it("dentro do raio é inside, fora é outside", () => {
    expect(checkGps(CENTER, { latitude: offsetLat(50), longitude: -46.6333 })).toBe("inside");
    expect(checkGps(CENTER, { latitude: offsetLat(500), longitude: -46.6333 })).toBe("outside");
  });
});

describe("generatePin", () => {
  it("sempre 4 dígitos", () => {
    for (let i = 0; i < 20; i++) expect(generatePin()).toMatch(/^\d{4}$/);
  });

  it("não trava nem repete o mesmo valor toda vez", () => {
    const pins = new Set(Array.from({ length: 50 }, generatePin));
    expect(pins.size).toBeGreaterThan(1);
  });
});

describe("assessOrderRisk", () => {
  const ok = { total: 40, recentTotal: 0, gpsUnverified: false, settings: CENTER };

  it("pedido barato, com GPS e sem histórico passa reto", () => {
    expect(assessOrderRisk(ok)).toEqual({ requiresConfirmation: false, reasons: [] });
  });

  it("valor acima do limiar exige confirmação", () => {
    expect(assessOrderRisk({ ...ok, total: 200 }).reasons).toEqual(["value"]);
  });

  it("acúmulo recente também exige (mesmo pedido barato)", () => {
    expect(assessOrderRisk({ ...ok, recentTotal: 180 }).reasons).toEqual(["accumulated"]);
  });

  it("GPS não verificado exige", () => {
    expect(assessOrderRisk({ ...ok, gpsUnverified: true }).reasons).toEqual(["gps"]);
  });

  it("acumula os motivos quando são vários", () => {
    const risk = assessOrderRisk({
      total: 200,
      recentTotal: 300,
      gpsUnverified: true,
      settings: CENTER,
    });
    expect(risk.requiresConfirmation).toBe(true);
    expect(risk.reasons).toEqual(["value", "accumulated", "gps"]);
  });

  it("limiar <= 0 desliga só a régua de valor; GPS continua valendo (D17)", () => {
    const noValueRule = { ...CENTER, highValueThreshold: 0 };
    expect(assessOrderRisk({ ...ok, total: 999, settings: noValueRule }).reasons).toEqual([]);
    expect(assessOrderRisk({ ...ok, gpsUnverified: true, settings: noValueRule }).reasons).toEqual([
      "gps",
    ]);
  });
});
