import type { GpsState, SecuritySettings } from "../data";

// S8 — funções puras da segurança anti-fraude. Sem Supabase aqui de propósito:
// é o mesmo código que roda no QR real e no demo (spec "src/lib/security.ts").

type Coords = { latitude: number; longitude: number };

// Distância em metros entre dois pontos (fórmula de haversine). É a régua do
// raio do restaurante — nada de biblioteca de mapa para somar dois senos.
export function haversineMeters(a: Coords, b: Coords): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const earthRadius = 6_371_000;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const latA = toRad(a.latitude);
  const latB = toRad(b.latitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(latA) * Math.cos(latB) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadius * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Resultado da checagem de localização (D8):
//   - régua desligada  → "inside" (não há o que marcar; o chip nem aparece)
//   - sem coordenada   → "unverified" (permissão negada, sem geolocation,
//                        timeout de 8s ou raio configurado sem lat/lng)
//   - dentro/fora      → distância até o centro do restaurante
export function checkGps(settings: SecuritySettings, coords: Coords | null): GpsState {
  if (!settings.requireGps) return "inside";
  if (!coords) return "unverified";
  if (settings.latitude === null || settings.longitude === null) return "unverified";
  const distance = haversineMeters(
    { latitude: settings.latitude, longitude: settings.longitude },
    coords,
  );
  return distance <= settings.maxDistanceMeters ? "inside" : "outside";
}

// PIN de 4 dígitos da mesa (D12: texto puro, enforcement no banco). Bytes
// aleatórios com rejeição — 10k combinações não viram segurança criptográfica
// (Riscos 2 do spec), mas não podem virar `Math.random` repetível.
export function generatePin(): string {
  const digits: number[] = [];
  const byte = new Uint8Array(1);
  while (digits.length < 4) {
    crypto.getRandomValues(byte);
    // 250 = maior múltiplo de 10 abaixo de 256: descarta o resto enviesado.
    if (byte[0] >= 250) continue;
    digits.push(byte[0] % 10);
  }
  return digits.join("");
}

// Régua anti-fraude (D9) em TypeScript: mesma conta que a RPC faz no banco,
// para o demo gravar `requiresConfirmation` sem Supabase. `highValueThreshold`
// <= 0 desliga só a régua de valor (D17); GPS continua valendo.
export function assessOrderRisk(input: {
  total: number;
  recentTotal: number;
  gpsUnverified: boolean;
  settings: SecuritySettings;
}): { requiresConfirmation: boolean; reasons: string[] } {
  const limit = input.settings.highValueThreshold;
  const reasons: string[] = [];
  if (limit > 0 && input.total >= limit) reasons.push("value");
  if (limit > 0 && input.recentTotal >= limit) reasons.push("accumulated");
  if (input.gpsUnverified) reasons.push("gps");
  return { requiresConfirmation: reasons.length > 0, reasons };
}
