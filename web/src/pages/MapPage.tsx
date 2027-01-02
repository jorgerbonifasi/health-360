import { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// Vite rewrites the library's worker path and breaks it, so hand MapLibre the worker file explicitly.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useRoutes } from "../hooks/useRoutes.ts";
import { boundsOf, heatSegments } from "../lib/geo.ts";

maplibregl.setWorkerUrl(workerUrl);

// Free dark vector basemap (OpenStreetMap data via CARTO), no API key needed.
const STYLE = "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";
const LONDON: [number, number] = [-0.1276, 51.5072];

type Range = "all" | "12m" | "year";
const RANGES: { id: Range; label: string }[] = [
  { id: "all", label: "All time" },
  { id: "12m", label: "12 months" },
  { id: "year", label: "This year" },
];

// Lime, getting brighter and whiter the more times you have run a stretch.
const HEAT_COLOR = [
  "interpolate", ["linear"], ["get", "n"],
  1, "#3f6212",
  2, "#4d7c0f",
  4, "#84cc16",
  7, "#a3e635",
  12, "#ecfccb",
  19, "#ffffff",
] as unknown as maplibregl.ExpressionSpecification;

export default function MapPage() {
  const { routes, loading, error } = useRoutes();
  const [range, setRange] = useState<Range>("all");
  const [city, setCity] = useState<string | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);

  // Cities, most-run first; London wins the default if you've run there.
  const cities = useMemo(() => {
    const count = new Map<string, number>();
    for (const r of routes) count.set(r.city, (count.get(r.city) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, n }));
  }, [routes]);
  const activeCity = city ?? (cities.find((c) => c.name === "London") ?? cities[0])?.name ?? null;

  const visible = useMemo(() => {
    const now = new Date();
    return routes.filter((r) => {
      if (r.city !== activeCity) return false;
      const d = new Date(r.startedAt);
      if (range === "12m") return now.getTime() - d.getTime() <= 365 * 86400000;
      if (range === "year") return d.getFullYear() === now.getFullYear();
      return true;
    });
  }, [routes, activeCity, range]);

  const { collection, maxN } = useMemo(() => heatSegments(visible), [visible]);
  const totalKm = visible.reduce((s, r) => s + r.km, 0);

  // Create the map once.
  useEffect(() => {
    if (!container.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: container.current,
      style: STYLE,
      center: LONDON,
      zoom: 10,
      attributionControl: { compact: true },
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.on("load", () => {
      // tolerance 0: the heat segments are ~25 m long, and the default simplification drops lines that
      // small on screen, which blanks the map when zoomed out.
      map.addSource("heat", { type: "geojson", data: { type: "FeatureCollection", features: [] }, tolerance: 0 });
      // Soft glow underneath, then the crisp line; busier stretches draw on top.
      map.addLayer({
        id: "heat-glow",
        type: "line",
        source: "heat",
        layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "n"] },
        paint: {
          "line-color": HEAT_COLOR,
          "line-opacity": 0.28,
          "line-blur": 4,
          "line-width": ["interpolate", ["linear"], ["zoom"], 9, 4, 14, 9, 17, 16],
        },
      });
      map.addLayer({
        id: "heat-core",
        type: "line",
        source: "heat",
        layout: { "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "n"] },
        paint: {
          "line-color": HEAT_COLOR,
          "line-opacity": 0.95,
          "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1, 14, 2.5, 17, 5],
        },
      });
      setReady(true);
    });
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      setReady(false);
    };
  }, []);

  // Push the data and frame the city whenever the selection changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource("heat") as maplibregl.GeoJSONSource | undefined)?.setData(collection as never);
    const b = boundsOf(visible);
    if (b) map.fitBounds(b, { padding: 40, duration: 800, maxZoom: 15 });
  }, [collection, visible, ready]);

  return (
    <div className="space-y-3">
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {cities.map((c) => (
          <button
            key={c.name}
            type="button"
            onClick={() => setCity(c.name)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium transition ${
              c.name === activeCity ? "bg-accent text-black" : "bg-surface text-slate-300 ring-1 ring-white/10 hover:text-white"
            }`}
          >
            {c.name} <span className="opacity-60">{c.n}</span>
          </button>
        ))}
      </div>

      <div className="flex rounded-xl bg-surface p-1 ring-1 ring-white/5" role="tablist">
        {RANGES.map((r) => (
          <button
            key={r.id}
            type="button"
            role="tab"
            aria-selected={range === r.id}
            onClick={() => setRange(r.id)}
            className={`flex-1 rounded-lg py-1.5 text-sm font-medium transition ${
              range === r.id ? "bg-raised text-slate-100" : "text-slate-500 hover:text-slate-300"
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>

      <div className="relative overflow-hidden rounded-2xl ring-1 ring-white/10" style={{ height: "min(62dvh, 560px)" }}>
        <div ref={container} className="h-full w-full" />
        {(loading || error || (!loading && routes.length === 0)) && (
          <div className="absolute inset-0 flex items-center justify-center bg-canvas/80 p-6 text-center text-sm text-slate-400">
            {loading ? "Loading your routes…" : error ? `Couldn't load routes: ${error}` : "No routes with GPS data yet."}
          </div>
        )}
        {!loading && visible.length > 0 && (
          <div className="pointer-events-none absolute left-2 top-2 rounded-xl bg-canvas/85 px-3 py-2 text-xs text-slate-300 ring-1 ring-white/10 backdrop-blur">
            <span className="font-semibold text-slate-100">{visible.length}</span> runs ·{" "}
            <span className="font-semibold text-slate-100">{Math.round(totalKm)}</span> km
            {maxN > 1 && <> · most-run stretch <span className="font-semibold text-accent">{maxN}×</span></>}
          </div>
        )}
      </div>

      <div className="flex items-center justify-center gap-2 text-[11px] text-slate-500">
        <span>Once</span>
        <span className="h-1.5 w-28 rounded-full" style={{ background: "linear-gradient(90deg,#3f6212,#84cc16,#a3e635,#ecfccb,#fff)" }} />
        <span>Most run</span>
      </div>
    </div>
  );
}
