import { Card } from "./Card.tsx";
import { formatDuration, round1 } from "../lib/metrics.ts";
import { GROUP_COLORS, type Activity } from "../lib/types.ts";

function totals(rides: Activity[]) {
  return {
    trips: rides.length,
    km: round1(rides.reduce((s, a) => s + a.distance_m, 0) / 1000),
    seconds: rides.reduce((s, a) => s + a.moving_time_s, 0),
  };
}

// E-bike commuting: this month against last, plus trips per month. Hidden until a ride exists.
export function CommuteCard({ activities }: { activities: Activity[] }) {
  const rides = activities.filter((a) => a.type_group === "E-Bike");
  if (rides.length === 0) return null;

  const now = new Date();
  const months = [5, 4, 3, 2, 1, 0].map((back) => {
    const start = new Date(now.getFullYear(), now.getMonth() - back, 1);
    const end = new Date(now.getFullYear(), now.getMonth() - back + 1, 1);
    const inMonth = rides.filter((a) => {
      const t = new Date(a.started_at);
      return t >= start && t < end;
    });
    return { label: start.toLocaleDateString("en-GB", { month: "short" }), ...totals(inMonth) };
  });
  const current = months[5];
  const previous = months[4];
  const most = Math.max(1, ...months.map((m) => m.trips));

  return (
    <Card title="Commute" subtitle="E-bike, this month">
      <dl className="grid grid-cols-3 gap-2 text-center">
        {[
          ["Trips", String(current.trips)],
          ["Distance", `${current.km} km`],
          ["Riding time", formatDuration(current.seconds)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl bg-raised px-2 py-3">
            <dd className="text-lg font-semibold tabular-nums text-slate-100">{value}</dd>
            <dt className="text-xs text-slate-400">{label}</dt>
          </div>
        ))}
      </dl>
      <div className="mt-4 flex h-24 items-end gap-2" aria-label="Trips per month">
        {months.map((m, i) => (
          <div key={m.label} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
            <span className="text-[11px] tabular-nums text-slate-400">{m.trips || ""}</span>
            <div
              className="w-full rounded-t"
              style={{ height: `${(m.trips / most) * 60}%`, background: GROUP_COLORS["E-Bike"], opacity: i === 5 ? 1 : 0.4 }}
            />
            <span className="text-[11px] text-slate-500">{m.label}</span>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Last month: {previous.trips} trips, {previous.km} km
      </p>
    </Card>
  );
}
