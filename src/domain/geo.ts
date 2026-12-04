import type { Ubicacion } from './types';

// Main cities of the Los Lagos region (approximate centers). Phase 2 moves
// this to config/comunas.json together with communes and localities.
const CITIES: { name: string; lat: number; lng: number }[] = [
  { name: 'Osorno', lat: -40.5739, lng: -73.1336 },
  { name: 'Puerto Montt', lat: -41.4693, lng: -72.9424 },
  { name: 'Puerto Varas', lat: -41.3195, lng: -72.9854 },
  { name: 'Frutillar', lat: -41.1258, lng: -73.0604 },
  { name: 'Calbuco', lat: -41.7733, lng: -73.13 },
  { name: 'Ancud', lat: -41.8697, lng: -73.8203 },
  { name: 'Castro', lat: -42.4721, lng: -73.7732 },
  { name: 'Quellón', lat: -43.1167, lng: -73.6167 },
  { name: 'Chaitén', lat: -42.9167, lng: -72.7167 },
  { name: 'Futaleufú', lat: -43.1847, lng: -71.8667 },
];

const EARTH_KM = 6371;
const rad = (d: number): number => (d * Math.PI) / 180;

export function haversineKm(a: Ubicacion, b: Ubicacion): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.sqrt(h));
}

export interface Nearest {
  city: string;
  km: number;
}

export function nearestCity(point: Ubicacion): Nearest {
  let best: Nearest = { city: '', km: Infinity };
  for (const c of CITIES) {
    const km = haversineKm(point, c);
    if (km < best.km) best = { city: c.name, km };
  }
  return best;
}

export function distanceLabel(n: Nearest): string {
  return n.km < 1 ? `En ${n.city}` : `A ${Math.round(n.km)} km de ${n.city}`;
}
