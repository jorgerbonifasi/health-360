import { useState } from "react";
import { CITIES } from "../lib/geo.ts";
import type { Place } from "../lib/sun.ts";

// "Where am I" for the forecast: your live location, or a city if you'd rather not share it.
export function SunBar({
  place,
  onPick,
  onLocate,
  locating,
  error,
}: {
  place: Place | null;
  onPick: (p: Place) => void;
  onLocate: () => void;
  locating: boolean;
  error: string | null;
}) {
  const [open, setOpen] = useState(false);
  const picking = open || !place;

  return (
    <div className="rounded-2xl bg-surface p-3 ring-1 ring-white/5">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="text-slate-300">
          {place ? <>Sun & heat for <span className="font-medium text-slate-100">{place.label}</span></> : "Where do you run?"}
        </span>
        {place && (
          <button type="button" onClick={() => setOpen(!open)} className="text-xs text-slate-500 hover:text-slate-300">
            {open ? "Done" : "Change"}
          </button>
        )}
      </div>
      {picking && (
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onLocate}
            disabled={locating}
            className="rounded-full bg-accent px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-60"
          >
            {locating ? "Locating…" : "Use my location"}
          </button>
          {CITIES.map((c) => (
            <button
              key={c.name}
              type="button"
              onClick={() => {
                onPick({ lat: c.center[1], lon: c.center[0], label: c.name });
                setOpen(false);
              }}
              className={`rounded-full px-3 py-1.5 text-xs font-medium ring-1 ring-white/10 ${
                place?.label === c.name ? "bg-raised text-slate-100" : "bg-canvas text-slate-300 hover:text-white"
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>
      )}
      {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}
    </div>
  );
}
