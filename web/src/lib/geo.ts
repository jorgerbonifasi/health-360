// Geometry helpers for the run heatmap: decode Strava's encoded polylines, group runs into
// cities, and turn many routes into short coloured segments by how many runs cross each stretch.

export type LngLat = [number, number]; // GeoJSON / MapLibre order

// Google "encoded polyline" (precision 5), which is what Strava's map.summary_polyline uses.
export function decodePolyline(encoded: string): LngLat[] {
  const out: LngLat[] = [];
  let i = 0;
  let lat = 0;
  let lng = 0;
  while (i < encoded.length) {
    for (const axis of [0, 1] as const) {
      let shift = 0;
      let result = 0;
      let byte: number;
      do {
        byte = encoded.charCodeAt(i++) - 63;
        result |= (byte & 0x1f) << shift;
        shift += 5;
      } while (byte >= 0x20 && i <= encoded.length);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 0) lat += delta;
      else lng += delta;
    }
    out.push([lng / 1e5, lat / 1e5]);
  }
  return out;
}

export interface City {
  name: string;
  center: LngLat;
  radiusKm: number;
  // Splits the city's map chip when its runs are too far apart to frame together.
  areas?: { name: string; center: LngLat }[];
}

// Cities your runs can be grouped into; a run belongs to the nearest one within its radius.
// Anything else falls into "Elsewhere". Add a line here to name a new city.
export const CITIES: City[] = [
  { name: "London", center: [-0.1276, 51.5072], radiusKm: 40 },
  { name: "Barcelona", center: [2.1734, 41.3851], radiusKm: 35 },
  { name: "Mexico City", center: [-99.1332, 19.4326], radiusKm: 40 },
  { name: "Madrid", center: [-3.7038, 40.4168], radiusKm: 35 },
  { name: "Como", center: [9.0852, 45.8081], radiusKm: 25 },
  { name: "Milan", center: [9.19, 45.4642], radiusKm: 30 },
  { name: "Tokyo", center: [139.6917, 35.6895], radiusKm: 45 },
  { name: "Kyoto", center: [135.7681, 35.0116], radiusKm: 30 },
  { name: "Paris", center: [2.3522, 48.8566], radiusKm: 35 },
  { name: "New York", center: [-74.006, 40.7128], radiusKm: 45 },
  {
    name: "Houston",
    center: [-95.3698, 29.7604],
    radiusKm: 50,
    areas: [
      { name: "Houston Central", center: [-95.3915, 29.714] },
      { name: "Houston West", center: [-95.58, 29.766] },
    ],
  },
];

export function haversineKm(a: LngLat, b: LngLat): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export function cityOf(point: LngLat): string {
  let best: { city: City; d: number } | null = null;
  for (const c of CITIES) {
    const d = haversineKm(point, c.center);
    if (d <= c.radiusKm && (!best || d < best.d)) best = { city: c, d };
  }
  if (!best) return "Elsewhere";
  const nearest = best.city.areas?.reduce((a, b) => (haversineKm(point, b.center) < haversineKm(point, a.center) ? b : a));
  return nearest?.name ?? best.city.name;
}

const CLUSTER_KM = 30;
const fmtCoord = (v: number, pos: string, neg: string) => `${Math.abs(v).toFixed(1)}°${v >= 0 ? pos : neg}`;

// Runs outside every listed city are grouped by proximity (within CLUSTER_KM of a group's first
// run) and labelled by coordinates, so a new city appears as its own chip with no code change.
// Add the city to CITIES to give it a proper name.
export function clusterUnlisted<T extends { city: string; coords: LngLat[] }>(routes: T[]): void {
  const groups: { center: LngLat; label: string }[] = [];
  for (const r of routes) {
    if (r.city !== "Elsewhere" || !r.coords.length) continue;
    const start = r.coords[0];
    let g = groups.find((x) => haversineKm(start, x.center) <= CLUSTER_KM);
    if (!g) {
      g = { center: start, label: `${fmtCoord(start[1], "N", "S")} ${fmtCoord(start[0], "E", "W")}` };
      groups.push(g);
    }
    r.city = g.label;
  }
}

export interface Route {
  id: number;
  startedAt: string;
  km: number;
  name: string | null;
  city: string;
  coords: LngLat[];
}

// ~50 m cells. Strava's simplified routes for the same street rarely coincide exactly, so the
// cell has to be coarser than the simplification error or repeat runs would never "overlap".
const CELL_DEG = 0.00045;
const STEP_M = 25; // sample a point at least this often along every route
const key = (p: LngLat) => `${Math.round(p[1] / CELL_DEG)}:${Math.round(p[0] / CELL_DEG)}`;

// Densify a route so that long straight simplified legs still touch every cell they cross.
function densify(coords: LngLat[]): LngLat[] {
  const out: LngLat[] = [];
  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i];
    const b = coords[i + 1];
    const steps = Math.max(1, Math.ceil((haversineKm(a, b) * 1000) / STEP_M));
    for (let s = 0; s < steps; s++) out.push([a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps]);
  }
  if (coords.length) out.push(coords[coords.length - 1]);
  return out;
}

export interface HeatCollection {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    properties: { n: number };
    geometry: { type: "LineString"; coordinates: LngLat[] };
  }>;
}

// Each short segment is tagged with n = how many different runs went through its cell, so the map
// can colour a street you've run ten times differently from one you've run once.
export function heatSegments(routes: Route[]): { collection: HeatCollection; maxN: number } {
  const dense = routes.map((r) => densify(r.coords));

  const runsPerCell = new Map<string, Set<number>>();
  dense.forEach((pts, idx) => {
    for (const p of pts) {
      const k = key(p);
      let set = runsPerCell.get(k);
      if (!set) runsPerCell.set(k, (set = new Set()));
      set.add(idx);
    }
  });

  const features: HeatCollection["features"] = [];
  let maxN = 1;
  for (const pts of dense) {
    for (let i = 0; i < pts.length - 1; i++) {
      const n = runsPerCell.get(key(pts[i]))?.size ?? 1;
      if (n > maxN) maxN = n;
      features.push({
        type: "Feature",
        properties: { n },
        geometry: { type: "LineString", coordinates: [pts[i], pts[i + 1]] },
      });
    }
  }
  return { collection: { type: "FeatureCollection", features }, maxN };
}

export function boundsOf(routes: Route[]): [LngLat, LngLat] | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const r of routes) {
    for (const [x, y] of r.coords) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return Number.isFinite(minX) ? [[minX, minY], [maxX, maxY]] : null;
}
