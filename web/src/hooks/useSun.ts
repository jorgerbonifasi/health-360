import { useCallback, useEffect, useState } from "react";
import { fetchSun, round2, type DaySun, type Place } from "../lib/sun.ts";
import { useStored } from "../lib/useStored.ts";

// Where you are (asked once, remembered) and the sun/heat forecast for there.
export function useSun() {
  const [place, setPlace] = useStored<Place | null>("h360.place", null);
  const [sun, setSun] = useState<Map<string, DaySun> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    if (!place) {
      setSun(null);
      return;
    }
    const ctl = new AbortController();
    setError(null);
    fetchSun(place, ctl.signal)
      .then(setSun)
      .catch((e) => {
        if (!ctl.signal.aborted) setError(e instanceof Error ? e.message : "Forecast unavailable");
      });
    return () => ctl.abort();
  }, [place]);

  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) {
      setError("This browser can't share your location. Pick a city instead.");
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setPlace({ lat: round2(pos.coords.latitude), lon: round2(pos.coords.longitude), label: "My location" });
      },
      () => {
        setLocating(false);
        setError("Location was blocked. Pick a city instead.");
      },
      { maximumAge: 3600_000, timeout: 10_000 },
    );
  }, [setPlace]);

  return { place, setPlace, sun, error, locating, locate };
}
