import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase.ts";
import { cityOf, clusterUnlisted, decodePolyline, type Route } from "../lib/geo.ts";

interface Row {
  strava_id: number;
  name: string | null;
  started_at: string;
  distance_m: number;
  polyline: string | null;
}

// Runs that have a stored GPS route. Loaded only when the Map tab opens (the route data is the
// heaviest thing the app fetches and nothing else needs it).
export function useRoutes(): { routes: Route[]; loading: boolean; error: string | null } {
  const [state, setState] = useState<{ routes: Route[]; loading: boolean; error: string | null }>({
    routes: [],
    loading: true,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (import.meta.env.VITE_USE_MOCK === "1") {
        if (!cancelled) setState({ routes: [], loading: false, error: null });
        return;
      }
      const { data, error } = await supabase
        .from("activities")
        .select("strava_id, name, started_at, distance_m, polyline:raw->map->>summary_polyline")
        .eq("type_group", "Run")
        .order("started_at", { ascending: false })
        .limit(2000);
      if (cancelled) return;
      if (error) {
        setState({ routes: [], loading: false, error: error.message });
        return;
      }
      const routes: Route[] = ((data ?? []) as unknown as Row[])
        .filter((r) => r.polyline)
        .map((r) => {
          const coords = decodePolyline(r.polyline!);
          return {
            id: r.strava_id,
            startedAt: r.started_at,
            km: r.distance_m / 1000,
            name: r.name,
            city: coords.length ? cityOf(coords[0]) : "Elsewhere",
            coords,
          };
        })
        .filter((r) => r.coords.length > 1);
      clusterUnlisted(routes);
      setState({ routes, loading: false, error: null });
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
