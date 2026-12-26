import { useState } from "react";
import { supabase } from "../lib/supabase.ts";
import type { HealthData } from "../hooks/useHealthData.ts";
import type { MeasurementMetric } from "../lib/types.ts";
import { useStored } from "../lib/useStored.ts";
import {
  STRENGTH_HALF_YEAR_TARGET,
  STRENGTH_PER_WEEK,
  TARGETS,
  bodyFatBySource,
  dueState,
  met,
  progress,
  readingsFor,
  strengthSessions,
  strengthSummary,
  type TargetDef,
} from "../lib/targets.ts";

const fmtDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const fmtMonth = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: "short", year: "numeric" });
const num = (v: number, d: number) => v.toFixed(d);

// The 2027 second-half targets: where each stands against its baseline, when the next retest is
// due, the strength-session count, and a PIN-protected form for readings no device syncs.
export function TargetsSection({ data, onChanged }: { data: HealthData; onChanged: () => void | Promise<void> }) {
  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">Targets for Dec 2027. Baseline: Neko scan, 18 Aug 2026.</p>
      {TARGETS.map((t) => (
        <TargetCard key={t.id} t={t} data={data} />
      ))}
      <StrengthCard data={data} />
      <EntryForm data={data} onChanged={onChanged} />
    </div>
  );
}

function TargetCard({ t, data }: { t: TargetDef; data: HealthData }) {
  const readings = readingsFor(t.id, data.measurements, data.weights);
  // Body fat's headline reading is the Neko one; the Withings scale is shown alongside, never merged.
  const headline = t.id === "body_fat" ? readings.find((r) => r.source === "neko") ?? null : readings[0] ?? null;
  const latest = headline?.value ?? null;
  const done = met(t, latest);
  const due = dueState(t, readings);
  const pct = Math.round(progress(t, latest) * 100);
  const dirWord = t.dir === "down" ? (t.strict ? "below" : "≤") : "≥";

  return (
    <section className="rounded-2xl bg-surface p-4 ring-1 ring-white/5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium text-slate-300">{t.label}</h3>
          <p className="mt-1 text-3xl font-bold text-slate-100">
            {latest != null ? num(latest, t.decimals) : "—"} <span className="text-base font-medium text-slate-500">{t.unit}</span>
          </p>
          <p className="text-xs text-slate-500">
            {headline ? `${fmtDate(headline.on)}${t.id === "body_fat" ? " · Neko" : ""}` : "No reading yet"}
          </p>
        </div>
        <div className="text-right text-xs text-slate-400">
          <p>
            Target <span className="font-semibold text-slate-200">{dirWord} {t.target} {t.unit}</span>
          </p>
          <p>Baseline {t.baseline} {t.unit}</p>
          {done && <span className="mt-1 inline-block rounded-full bg-accent/20 px-2 py-0.5 font-medium text-accent">Target met</span>}
        </div>
      </div>

      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-raised">
        <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-slate-500">
        <span>{pct}% of the way</span>
        <span>
          {t.schedule}
          {due.next && (
            <span className={due.overdue ? " text-amber-300" : ""}>
              {" · "}
              {due.overdue ? "due now" : `next ${fmtMonth(due.next)}`}
            </span>
          )}
        </span>
      </div>

      {t.id === "body_fat" && (
        <ul className="mt-3 space-y-1 border-t border-white/5 pt-2 text-xs text-slate-400">
          {bodyFatBySource(data.measurements, data.weights).map((s) => (
            <li key={s.label} className="flex justify-between">
              <span>{s.label}</span>
              <span className="text-slate-300">
                {s.reading ? `${num(s.reading.value, 1)}% · ${fmtDate(s.reading.on)}` : s.label === "Withings scale" ? "no body-fat readings from the scale yet" : "none"}
              </span>
            </li>
          ))}
          <li className="pt-1 text-[11px] text-slate-600">Different methods read differently, so they are kept apart. The target follows the Neko scan.</li>
        </ul>
      )}
    </section>
  );
}

function StrengthCard({ data }: { data: HealthData }) {
  const sessions = strengthSessions(data.activities, data.measurements);
  const s = strengthSummary(sessions);
  const nStrava = sessions.filter((x) => x.source === "strava").length;

  return (
    <section className="rounded-2xl bg-surface p-4 ring-1 ring-white/5">
      <h3 className="text-sm font-medium text-slate-300">Strength sessions</h3>
      <div className="mt-2 grid grid-cols-2 gap-3 text-center">
        <div className="rounded-xl bg-raised p-3">
          <p className="text-2xl font-bold text-slate-100">
            {s.thisWeek}<span className="text-base font-medium text-slate-500"> / {STRENGTH_PER_WEEK}</span>
          </p>
          <p className="text-xs text-slate-500">this week</p>
        </div>
        <div className="rounded-xl bg-raised p-3">
          <p className="text-2xl font-bold text-slate-100">
            {s.windowStarted ? s.inWindow : "—"}
            <span className="text-base font-medium text-slate-500"> / {STRENGTH_HALF_YEAR_TARGET}</span>
          </p>
          <p className="text-xs text-slate-500">{s.windowStarted ? "Jul–Dec 2027" : "counts from 1 Jul 2027"}</p>
        </div>
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Last 4 weeks: {s.weeks.map((w) => w.n).reverse().join(" · ")} ({s.hitWeeks} of 4 hit {STRENGTH_PER_WEEK}).
      </p>
      {nStrava === 0 && (
        <p className="mt-1 text-xs text-slate-600">
          No gym sessions from Strava yet (it only syncs what you record there). Log them below, or record them in Strava.
        </p>
      )}
    </section>
  );
}

const METRIC_OPTIONS: { id: string; label: string; metric: MeasurementMetric; source: string; unit: string; hint: string }[] = [
  { id: "neko", label: "Body fat (Neko)", metric: "body_fat", source: "neko", unit: "%", hint: "e.g. 21.8" },
  { id: "bf_other", label: "Body fat (other method)", metric: "body_fat", source: "other", unit: "%", hint: "e.g. 21.8" },
  { id: "grip_left", label: "Grip, left", metric: "grip_left", source: "manual", unit: "kg", hint: "e.g. 36" },
  { id: "grip_right", label: "Grip, right", metric: "grip_right", source: "manual", unit: "kg", hint: "e.g. 38" },
  { id: "hs_crp", label: "hs-CRP", metric: "hs_crp", source: "manual", unit: "mg/L", hint: "e.g. 2.8" },
  { id: "strength", label: "Strength session", metric: "strength_session", source: "manual", unit: "min", hint: "minutes, e.g. 45" },
];

async function callError(error: { message: string; context?: Response }): Promise<string> {
  try {
    const body = await error.context?.json?.();
    if (body?.error) return String(body.error);
  } catch (_) { /* generic message */ }
  return error.message;
}

function EntryForm({ data, onChanged }: { data: HealthData; onChanged: () => void | Promise<void> }) {
  const [pin, setPin] = useStored<string>("h360.entryPin", "");
  const [opt, setOpt] = useState(METRIC_OPTIONS[0].id);
  const [value, setValue] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const cur = METRIC_OPTIONS.find((o) => o.id === opt)!;

  const send = async (body: Record<string, unknown>, okText: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await supabase.functions.invoke("add-measurement", { body: { pin, ...body } });
      if (res.error) throw new Error(await callError(res.error as { message: string; context?: Response }));
      const d = res.data as { error?: string };
      if (d?.error) throw new Error(d.error);
      setMsg({ ok: true, text: okText });
      await onChanged();
      return true;
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't save" });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    const v = Number(value);
    if (!pin) return setMsg({ ok: false, text: "Enter your entry PIN first." });
    if (!value || !Number.isFinite(v)) return setMsg({ ok: false, text: "Enter a number." });
    const ok = await send({ metric: cur.metric, value: v, measured_on: date, source: cur.source }, "Saved.");
    if (ok) setValue("");
  };

  const recent = data.measurements.filter((m) => m.note !== "baseline").slice(0, 8);
  const label = (m: (typeof recent)[number]) =>
    METRIC_OPTIONS.find((o) => o.metric === m.metric && (m.metric !== "body_fat" || o.source === m.source))?.label ?? m.metric;
  const unit = (m: (typeof recent)[number]) => METRIC_OPTIONS.find((o) => o.metric === m.metric)?.unit ?? "";

  const field = "w-full rounded-lg bg-raised px-3 py-2 text-sm text-slate-100 ring-1 ring-white/10 focus:outline-none focus:ring-accent";

  return (
    <section className="rounded-2xl bg-surface p-4 ring-1 ring-white/5">
      <h3 className="text-sm font-medium text-slate-300">Add a reading</h3>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <select value={opt} onChange={(e) => setOpt(e.target.value)} aria-label="Measurement" className={`${field} col-span-2`}>
          {METRIC_OPTIONS.map((o) => (
            <option key={o.id} value={o.id}>{o.label}</option>
          ))}
        </select>
        <input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" placeholder={`${cur.unit} · ${cur.hint}`} aria-label="Value" className={field} />
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date" className={field} />
        <input type="password" value={pin} onChange={(e) => setPin(e.target.value)} placeholder="Entry PIN" aria-label="Entry PIN" autoComplete="off" className={`${field} col-span-2`} />
      </div>
      <button
        type="button"
        onClick={submit}
        disabled={busy}
        className="mt-3 w-full rounded-xl bg-accent py-2.5 text-sm font-semibold text-black transition hover:brightness-110 disabled:opacity-60"
      >
        {busy ? "Saving…" : "Save reading"}
      </button>
      {msg && <p className={`mt-2 text-xs ${msg.ok ? "text-accent" : "text-rose-400"}`}>{msg.text}</p>}

      {recent.length > 0 && (
        <ul className="mt-4 divide-y divide-white/5 border-t border-white/5 text-sm">
          {recent.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-2 py-2">
              <span className="text-slate-300">
                {label(m)} <span className="text-slate-500">· {fmtDate(m.measured_on)}</span>
              </span>
              <span className="flex items-center gap-3">
                <span className="font-medium text-slate-100">{m.value} {unit(m)}</span>
                <button
                  type="button"
                  aria-label="Delete reading"
                  disabled={busy}
                  onClick={() => window.confirm("Delete this reading?") && send({ action: "delete", id: m.id }, "Deleted.")}
                  className="text-slate-600 hover:text-rose-400"
                >
                  ✕
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-[11px] text-slate-600">
        The app has no login, so saving is protected by a PIN stored on your phone and checked on the server.
      </p>
    </section>
  );
}
