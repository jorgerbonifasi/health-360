import { useState } from "react";
import { ICON_PATH } from "./ActivityLog.tsx";
import { GROUP_COLORS, type Activity, type ActivityGroup } from "../lib/types.ts";
import { formatDuration, localDateKey, round1 } from "../lib/metrics.ts";
import { countsForStreak, mondayOf } from "../lib/stats.ts";

// Which sport wins the day's circle when there are several.
const PRIORITY: ActivityGroup[] = ["Run", "Racket sports", "Hike/Walk", "Ride", "E-Bike", "Other"];

function Icon({ group, className, color }: { group: ActivityGroup; className: string; color?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke={color ?? "currentColor"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICON_PATH[group]} />
    </svg>
  );
}

// Month grid with a sport icon on each active day and a tick on each week that kept the streak.
export function StreakCalendar({ activities }: { activities: Activity[] }) {
  const [back, setBack] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);

  const byDay = new Map<string, Activity[]>();
  for (const a of activities) {
    const k = localDateKey(new Date(a.started_at));
    byDay.set(k, [...(byDay.get(k) ?? []), a]);
  }

  const now = new Date();
  const month = new Date(now.getFullYear(), now.getMonth() - back, 1);
  const end = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const weeks: Date[][] = [];
  for (let d = mondayOf(month); d <= end; ) {
    const week: Date[] = [];
    for (let i = 0; i < 7; i++) {
      week.push(d);
      d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    }
    weeks.push(week);
  }

  const activeDays = weeks
    .flat()
    .filter((d) => d.getMonth() === month.getMonth() && (byDay.get(localDateKey(d)) ?? []).some(countsForStreak)).length;
  const oldest = Math.min(Date.now(), ...activities.map((a) => new Date(a.started_at).getTime()));
  const nav = "flex h-8 w-8 items-center justify-center rounded-md bg-raised text-slate-300 disabled:opacity-40";
  const detail = selected ? byDay.get(selected) : undefined;

  return (
    <div className="mt-4">
      <div className="flex items-center justify-between">
        <button type="button" aria-label="Previous month" className={nav} disabled={month.getTime() <= oldest} onClick={() => setBack(back + 1)}>‹</button>
        <p className="text-sm font-medium text-slate-100">
          {month.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}
          <span className="text-slate-500"> · {activeDays} active {activeDays === 1 ? "day" : "days"}</span>
        </p>
        <button type="button" aria-label="Next month" className={nav} disabled={back === 0} onClick={() => setBack(back - 1)}>›</button>
      </div>

      <div className="mt-3 grid grid-cols-8 justify-items-center gap-y-2 text-xs">
        {["M", "T", "W", "T", "F", "S", "S", ""].map((d, i) => (
          <span key={i} className="text-slate-500">{d}</span>
        ))}
        {weeks.map((week) => {
          const kept = week.some((d) => (byDay.get(localDateKey(d)) ?? []).some(countsForStreak));
          return [
            ...week.map((d) => {
              const key = localDateKey(d);
              if (d.getMonth() !== month.getMonth()) {
                return <span key={key} className="flex h-9 w-9 items-center justify-center text-slate-700">{d.getDate()}</span>;
              }
              const groups = PRIORITY.filter((g) => (byDay.get(key) ?? []).some((a) => a.type_group === g));
              const main = groups[0];
              return (
                <button
                  key={key}
                  type="button"
                  disabled={!main}
                  onClick={() => setSelected(selected === key ? null : key)}
                  aria-label={main ? `${d.getDate()}: ${groups.join(", ")}` : String(d.getDate())}
                  className={`relative flex h-9 w-9 items-center justify-center rounded-full ${main ? "" : "bg-raised text-slate-400"} ${selected === key ? "ring-2 ring-white" : ""}`}
                  style={main ? { background: GROUP_COLORS[main] } : undefined}
                >
                  {main ? <Icon group={main} className="h-5 w-5" color="#0b0d10" /> : d.getDate()}
                  {groups[1] && (
                    <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full ring-2 ring-surface" style={{ background: GROUP_COLORS[groups[1]] }} />
                  )}
                </button>
              );
            }),
            <span
              key={`w${localDateKey(week[0])}`}
              aria-label={kept ? "Week kept" : "Week not kept"}
              className={`mt-1.5 flex h-6 w-6 items-center justify-center rounded-full ${kept ? "bg-orange-500 text-white" : "bg-raised text-transparent"}`}
            >
              ✓
            </span>,
          ];
        })}
      </div>

      {detail && (
        <ul className="mt-3 space-y-1 text-sm text-slate-300">
          {detail.map((a) => (
            <li key={a.strava_id} className="flex items-center gap-2">
              <span style={{ color: GROUP_COLORS[a.type_group] }}><Icon group={a.type_group} className="h-4 w-4" /></span>
              <span className="min-w-0 flex-1 truncate">{a.name ?? a.type}</span>
              <span className="tabular-nums text-slate-400">
                {a.distance_m > 0 ? `${round1(a.distance_m / 1000)} km · ` : ""}
                {formatDuration(a.moving_time_s)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
