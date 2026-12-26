// The 2027 second-half targets (by Dec 2027). Baselines are the Neko scan of 18 Aug 2026.
import type { Activity, Measurement, MeasurementMetric, WeightLog } from "./types.ts";
import { toDisplayWeight } from "./metrics.ts";

export type Dir = "down" | "up";

export interface TargetDef {
  id: "body_fat" | "weight" | "grip_left" | "grip_right" | "hs_crp";
  label: string;
  unit: string;
  baseline: number;
  target: number;
  dir: Dir; // which way is better
  strict?: boolean; // target must be beaten, not just met (hs-CRP below 3.0)
  schedule: string; // when it is re-measured, in words
  due: string[]; // retest dates (YYYY-MM-DD); empty for weight (monthly)
  decimals: number;
}

export const TARGETS: TargetDef[] = [
  { id: "body_fat", label: "Body fat", unit: "%", baseline: 22.5, target: 19, dir: "down", schedule: "Late June and early December", due: ["2027-06-30", "2027-12-05"], decimals: 1 },
  { id: "weight", label: "Weight", unit: "lb", baseline: 177, target: 166, dir: "down", schedule: "Monthly", due: [], decimals: 1 },
  { id: "grip_left", label: "Grip, left", unit: "kg", baseline: 35, target: 40, dir: "up", schedule: "June, September, December", due: ["2027-06-30", "2027-09-30", "2027-12-15"], decimals: 1 },
  { id: "grip_right", label: "Grip, right", unit: "kg", baseline: 37, target: 42, dir: "up", schedule: "June, September, December", due: ["2027-06-30", "2027-09-30", "2027-12-15"], decimals: 1 },
  { id: "hs_crp", label: "hs-CRP", unit: "mg/L", baseline: 3.2, target: 3.0, dir: "down", strict: true, schedule: "Early 2027, June, December", due: ["2027-02-15", "2027-06-30", "2027-12-15"], decimals: 1 },
];

export interface Reading {
  on: string; // YYYY-MM-DD
  value: number;
  source: string;
  id?: number;
}

const day = (d: Date) => d.toISOString().slice(0, 10);
const DAY_MS = 86400000;

// All readings for a target, newest first. Weight comes from the Withings log (kg -> display unit).
export function readingsFor(id: TargetDef["id"], measurements: Measurement[], weights: WeightLog[]): Reading[] {
  if (id === "weight") {
    return [...weights]
      .map((w) => ({ on: w.measured_at.slice(0, 10), value: toDisplayWeight(w.weight_kg), source: "withings" }))
      .sort((a, b) => (a.on < b.on ? 1 : -1));
  }
  return measurements
    .filter((m) => m.metric === id)
    .map((m) => ({ on: m.measured_on, value: Number(m.value), source: m.source, id: m.id }))
    .sort((a, b) => (a.on < b.on ? 1 : -1));
}

// Body fat is shown per source: a Neko scan and a Withings scale measure it differently, so they
// are never merged into one series.
export function bodyFatBySource(measurements: Measurement[], weights: WeightLog[]): { label: string; reading: Reading | null }[] {
  const neko = readingsFor("body_fat", measurements, weights).filter((r) => r.source === "neko")[0] ?? null;
  const other = readingsFor("body_fat", measurements, weights).filter((r) => r.source !== "neko")[0] ?? null;
  const w = [...weights].filter((x) => x.fat_ratio != null).sort((a, b) => (a.measured_at < b.measured_at ? 1 : -1))[0];
  return [
    { label: "Neko", reading: neko },
    { label: "Withings scale", reading: w ? { on: w.measured_at.slice(0, 10), value: Number(w.fat_ratio), source: "withings" } : null },
    ...(other ? [{ label: "Other", reading: other }] : []),
  ];
}

// 0..1 progress from baseline toward target (clamped); 1 = target met.
export function progress(t: TargetDef, latest: number | null): number {
  if (latest == null) return 0;
  const span = t.target - t.baseline;
  if (span === 0) return 1;
  return Math.max(0, Math.min(1, (latest - t.baseline) / span));
}

export function met(t: TargetDef, latest: number | null): boolean {
  if (latest == null) return false;
  if (t.dir === "down") return t.strict ? latest < t.target : latest <= t.target;
  return latest >= t.target;
}

export interface Due {
  next: string | null; // next retest that has no reading near it yet
  overdue: boolean;
}

// A retest counts as done if there is a reading within 45 days either side of its date.
export function dueState(t: TargetDef, readings: Reading[], today = new Date()): Due {
  const now = today.getTime();
  if (t.id === "weight") {
    const last = readings[0];
    const overdue = !last || now - new Date(last.on).getTime() > 35 * DAY_MS;
    return { next: overdue ? day(today) : null, overdue };
  }
  for (const d of t.due) {
    const dt = new Date(d).getTime();
    const done = readings.some((r) => Math.abs(new Date(r.on).getTime() - dt) <= 45 * DAY_MS);
    if (!done) return { next: d, overdue: dt < now };
  }
  return { next: null, overdue: false };
}

// ---- Strength sessions ----------------------------------------------------------------------

const STRENGTH_TYPES = new Set(["WeightTraining", "Workout", "Crossfit", "HighIntensityIntervalTraining"]);
export const STRENGTH_PER_WEEK = 2;
export const STRENGTH_HALF_YEAR_TARGET = 45; // 1 Jul - 31 Dec 2027
export const STRENGTH_WINDOW = { from: "2027-07-01", to: "2027-12-31" };

export interface StrengthSession {
  on: string;
  source: "strava" | "manual";
  id?: number;
}

export function strengthSessions(activities: Activity[], measurements: Measurement[]): StrengthSession[] {
  const out: StrengthSession[] = [];
  for (const a of activities) {
    if (STRENGTH_TYPES.has(a.type)) out.push({ on: a.started_at.slice(0, 10), source: "strava" });
  }
  for (const m of measurements as Array<Measurement & { metric: MeasurementMetric }>) {
    if (m.metric === "strength_session") out.push({ on: m.measured_on, source: "manual", id: m.id });
  }
  return out;
}

export function mondayKey(d: Date): string {
  const c = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  c.setDate(c.getDate() - ((c.getDay() + 6) % 7));
  return `${c.getFullYear()}-${String(c.getMonth() + 1).padStart(2, "0")}-${String(c.getDate()).padStart(2, "0")}`;
}

export function strengthSummary(sessions: StrengthSession[], now = new Date()) {
  const byWeek = new Map<string, number>();
  for (const s of sessions) {
    const k = mondayKey(new Date(`${s.on}T12:00:00`));
    byWeek.set(k, (byWeek.get(k) ?? 0) + 1);
  }
  const thisWeek = byWeek.get(mondayKey(now)) ?? 0;
  // Last four completed weeks, newest first.
  const weeks: { key: string; n: number }[] = [];
  const m = new Date(`${mondayKey(now)}T12:00:00`);
  for (let i = 1; i <= 4; i++) {
    const w = new Date(m);
    w.setDate(m.getDate() - 7 * i);
    const k = mondayKey(w);
    weeks.push({ key: k, n: byWeek.get(k) ?? 0 });
  }
  const inWindow = sessions.filter((s) => s.on >= STRENGTH_WINDOW.from && s.on <= STRENGTH_WINDOW.to).length;
  return {
    thisWeek,
    weeks,
    hitWeeks: weeks.filter((w) => w.n >= STRENGTH_PER_WEEK).length,
    inWindow,
    windowStarted: day(now) >= STRENGTH_WINDOW.from,
  };
}
