# Health 360 — Session Handover

Last updated: 2026-12-27 (Targets on Stats, home-screen icon, December plan)

Personal single-user health dashboard: aggregates Withings (weight), Strava (exercise), and
Apple Health (steps) into Supabase, computes a daily 0–100 Health 360 score, serves a React
dashboard, and includes an AI running coach powered by Claude.

**Status: fully built, deployed, and live.** All three data sources auto-sync; a year of history
is backfilled; the dashboard is deployed on Render.

---

## Key coordinates

| Thing | Value |
|---|---|
| Code | `/Users/jorgebonifasi/Python/health-360` |
| GitHub | `github.com/jorgerbonifasi/health-360` (private, branch `main`) |
| Supabase project ref | `dsdxvlmkftlqzqadvhsa` (org JRB LLC, region eu-central-1 / Frankfurt) |
| Supabase URL | `https://dsdxvlmkftlqzqadvhsa.supabase.co` |
| Frontend host | Render static site, auto-deploys on push to `main` |
| Local dev | `cd web && npm run dev` → http://localhost:5173 |

**Render config:** Root Directory `web`, Build `npm install && npm run build`, Publish `dist`,
env vars `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY`.

---

## Architecture

```
Withings scale ──notify──▶ withings-webhook ─┐
Strava activity ─webhook─▶ strava-webhook ───┤
Health Auto Export ─POST─▶ apple-health ─────┼──▶ Supabase Postgres ──▶ React dashboard (anon read)
                                             │              ▲
nightly pg_cron ─▶ reconcile ────────────────┘              │
nightly pg_cron ─▶ compute-scores ──────────────────────────┘
dashboard button ─▶ run-plan ──▶ Claude API (AI coach) ──▶ run_plans
dashboard button ─▶ run-review ─▶ Claude API (grades a plan vs. what you ran) ──▶ run_plans
Plan tab button ───▶ plan-week ──▶ Claude API (the week's plan) ──▶ run_plans
nightly pg_cron ─▶ run-review (04:00) · check-sources (04:10) ──▶ ntfy push to your phone
dashboard ⚙️ ─────▶ update-goals
```

**Security model:** anon key is read-only via RLS (`SELECT` on data tables only). `oauth_tokens`
has **no** anon policy — service-role only. All writes go through Edge Functions using the
auto-injected service role. The Anthropic API key lives only in function secrets.

> ⚠️ **"Automatically expose new tables" is OFF** on this project, so the schema grants
> privileges **explicitly** (`anon` SELECT on data tables/views; `service_role` full DML).
> **If you add a new table, you must add its grants** or the functions get
> `permission denied` — this bit us once already.

---

## Database (12 Edge Functions, 8 tables)

Tables: `weight_logs`, `daily_steps`, `activities`, `goals`, `daily_scores`, `oauth_tokens`,
`run_plans`, `measurements`.
All ingestion is idempotent via unique constraints:
`activities(strava_id)`, `weight_logs(source, external_id)`, `daily_steps(source, date)`,
`daily_scores(date)`.

| Function | Purpose | Auth |
|---|---|---|
| `strava-webhook` | GET handshake + POST activity → upsert | `verify_jwt=false` (Strava verify token) |
| `withings-webhook` | notify → `getmeas` → upsert weight | `verify_jwt=false` |
| `apple-health` | Health Auto Export JSON → `daily_steps` | `verify_jwt=false` + `?token=` shared secret |
| `oauth-callback` | One-time OAuth for both providers | `verify_jwt=false` |
| `reconcile` | Backfill from Strava+Withings; `?days=N` (max 365) | anon JWT |
| `compute-scores` | Compute daily scores; `?days=N` (max 400) | anon JWT |
| `update-goals` | Settings panel writes (allow-listed metrics) | anon JWT |
| `run-plan` | AI running coach → Claude; stores the plan in `run_plans` | anon JWT |
| `run-review` | Grades a stored plan against that day's activities | anon JWT |
| `plan-week` | Lays out the days ahead toward the weekly km goal → `run_plans` (one row/day) | anon JWT |
| `add-measurement` | Manual entries for the 2027 targets; PIN-gated write to `measurements` (see Targets) | anon JWT + `ENTRY_PIN` |
| `check-sources` | Nightly watchdog: ntfy push when a source goes stale / Strava app rejected | anon JWT |

**Cron** (pg_cron + pg_net, anon-key bearer): `health360-reconcile` 03:10 UTC, `health360-compute-scores` 03:20,
`health360-run-review` 04:00 (grades the latest unreviewed past plan), `health360-check-sources` 04:10
(migrations 0002, 0004). `plan-week` is button-driven, not scheduled.

### The Health 360 score
Three pillars: **Movement 40%** (steps ÷ daily goal), **Exercise 40%** (rolling 7-day active
hours ÷ weekly goal), **Weight 20%** (7-day rolling-avg trend vs goal direction: toward 100 /
flat 70 / away 40). Capped at 120%. **Missing pillars are dropped and remaining weights
renormalized — never scored as zero.** All goals *and* pillar weights live in the `goals` table
(editable from the ⚙️ settings panel — no redeploy).

---

## Integrations — all live

- **Strava** — OAuth done, webhook subscription id **360934**. Client ID `209564`.
  Gotcha: the *Authorization Callback Domain* in the Strava app settings must be
  `dsdxvlmkftlqzqadvhsa.supabase.co` (domain only). Wrong value = `redirect_uri invalid`.
- **Withings** — OAuth done; notification auto-subscribed by the callback. Registered URLs
  include both the oauth-callback and the withings-webhook.
- **Apple Health** — Health Auto Export iOS app posts steps daily to
  `…/functions/v1/apple-health?token=<APPLE_HEALTH_TOKEN>` (metric `step_count`, JSON, daily
  aggregation). **Push-only — cannot be pulled server-side.**
  The endpoint keeps `max(stored, incoming)` per day, so a partial push can never lower a day's
  count (a late-night push once left 8 and 44 steps on two days). To correct a figure DOWNWARD,
  delete the row first. The dashboard shows a banner if steps are 2+ days old.

**Backfilled data:** ~86 activities + ~31 weigh-ins (full year, via `reconcile?days=365`),
~1,217 days of steps (Nov 2022→) imported from a native Apple Health `export.zip`, deduped by
source priority **Apple Watch > Connect/Garmin > iPhone** with interval-level gap filling
(naive summing over-counted by 46%), and 365 days of computed scores.

---

## Dashboard (React/Vite/Tailwind, mobile-first, dark + lime)

The UX is borrowed from openGym (layout and patterns only, no code or assets copied; its repo is
AGPL-style, so don't lift code). Five tabs in a bottom bar; the tab lives in the URL hash (`#/plan`, `#/map`).

| Tab | Contents |
|---|---|
| **Home** | Stale-source banner, Mo-Su week strip (km toward goal), Today card, insight card, monthly challenges, Body weight card, streak card, compact Health 360 tile, last-synced footer |
| **Plan** | Weekly plan (7 day-cards, week pager, "Plan my week"), sun & heat bar + per-day peak UV / warmest hour, plan history with adherence chips |
| **Coach** | Daily plan + "How did yesterday / today's run go?" review (`RunPlanCard`) |
| **Map** | Dark MapLibre heatmap of every run by city (lime, brighter = run more often), city chips, All time / 12 months / This year. See "Map" below |
| **Stats** | Targets (2027 targets, see below), Overview (Runs / This month / Weight 30d strip, run total, week streak + freezes + badges, 12-month heatmap, recent runs), Runs, Body (weight 1M/3M/1Y/All), Health (score gauge, steps, sport mix) |

Code map: `web/src/pages/*` (one per tab), `components/` (WeekStrip, TodayCard, WeekPlan, StreakCard,
ActivityHeatmap, BodyWeightCard, StatsStrip, RunTotalCard, RecentRuns, ScoreTile, TabBar, StaleBanner),
`lib/stats.ts` (all derived running stats: streak, heatmap, weight trend), `lib/metrics.ts` (older
period/bucket helpers). Theme tokens (`canvas`, `surface`, `raised`, `accent`) are in `tailwind.config.js`.

**Streak rule:** a week (Mon-Sun, local) counts with `MIN_RUNS_PER_WEEK` = 1+ run; a freeze is earned every 4
qualifying weeks (max 2) and spent automatically on a missed week. Constants at the top of `lib/stats.ts`.
Computed in the browser from `activities`; data window is ~13 months, so totals mean "since data starts".

### Insight cards and monthly challenges
`lib/insights.ts` (rule-based, no AI): streak at risk Fri-Sun, new longest run, easy runs too hot (from graded
reviews), 5+ day gap, close to weekly goal. `lib/challenges.ts`: runs = best prior month +1, km = best*1.2 rounded
to 5 clamped to [20, weekly goal x 4], long run = longest in the 90 days before the month +1 clamped 6-21.
The baseline deliberately excludes the current month (the first version made every challenge instantly done).

### Map (`#/map`)
`pages/MapPage.tsx` (lazy-loaded; MapLibre GL v6 is large), `lib/geo.ts`, `hooks/useRoutes.ts`. Routes are Strava
encoded polylines (`activities.raw->map->>summary_polyline`) decoded in the browser. Basemap is CARTO dark-matter
(no key). Runs are grouped into cities by the nearest `CITIES` entry in `geo.ts` within its radius; anything else is
**auto-clustered** (30 km) and labelled by coordinates, so a new city appears as its own chip; add it to `CITIES`
to give it a name (Houston was added 2026-12-25; its optional `areas` split it into Central and West chips).
The heat source needs `tolerance: 0`, otherwise its ~25 m segments vanish when zoomed out. Heat = distinct runs per ~50 m cell, densified every 25 m.
Gotchas: `import * as maplibregl` (no default export in v6); Vite breaks the worker path, so `setWorkerUrl` is
given `maplibre-gl-worker.mjs?url`. Routes are simplified, so they do not snap to streets. **By the user's choice the
routes are readable with the public anon key (no lock-down, no clipping around home).** A fog-of-war "Explored"
mode was prototyped (16 km2 = 3.4% of London) and reverted by choice; not in the code.

### Targets (Stats tab, 2027 second-half health targets)
Migration `0005_measurements.sql` (applied): table `measurements (measured_on, metric, value, source, note)`,
metrics `body_fat | grip_left | grip_right | hs_crp | strength_session`, source `neko | other | manual`. Anon can
SELECT only; baselines seeded for 2026-08-18 (body fat 22.5% Neko, grip 35/37 kg, hs-CRP 3.2; grip/hs-CRP date
assumed). `lib/targets.ts` holds targets, retest schedules and progress: body fat <= 19%, weight <= 166 lb
(from Withings, lb at display), grip >= 40 L / 42 R kg, hs-CRP < 3.0, strength 2/week and >= 45 in Jul-Dec 2027.
Body fat is split by source (Neko / Withings scale / Other), never merged. `components/TargetsSection.tsx` has
the cards and the entry form. **The app has no login, so writes go through `add-measurement`, which checks a PIN
against the `ENTRY_PIN` secret** (refused if unset); the PIN is kept in localStorage `h360.entryPin`. Deployed
and PIN set; the entry flow has not yet been tested with a real saved reading. The first PIN was an example
shown in chat, so rotate it (`npx supabase secrets set ENTRY_PIN=...`). Strava has no strength sessions synced
(only Tennis/Run/Hike/Walk), so those are logged by hand.

### Home-screen icon
Lime running shoe on a dark tile (`#0b0d10`), paired with Habit Tracker (three lime lanes on the same tile).
`web/scripts/icons.mjs` generates `public/` icons (needs `sharp`, not a dependency: `npm i --no-save sharp`).
`index.html` links favicon, apple-touch-icon, `manifest.webmanifest` and the iOS app title. iPhone caches the
icon: delete and re-add the shortcut to see a change. No service worker or offline support.

### Sun & heat on the Plan tab
Display only; it is **not** fed to the planner (user's choice). `lib/sun.ts` calls Open-Meteo (free, no key,
16-day hourly `temperature_2m` + `uv_index`, `timezone=auto`) and returns, per date, the peak-UV hour and the
warmest daytime hour (06-21). `hooks/useSun.ts` stores the place in localStorage (`h360.place`), asks the browser
for location only on tap, rounds coordinates to ~1 km; `components/SunBar.tsx` is the picker (Use my location, or
a city chip from `CITIES`). `WeekPlan` shows a line on today and future day-cards. Not tested with real phone
geolocation.

**Conventions worth knowing:**
- Weight is stored canonically in **kg**; `WEIGHT_UNIT` in `web/src/lib/metrics.ts` converts to
  lb at display time only. Flip that one constant to switch back.
- The score headline shows the **last complete day** (today is partial → Movement would read low).
- Delta comparisons use a **rolling** window (last 7/30d vs prior), not the calendar bucket, so a
  partial current period doesn't make every delta negative. Charts use calendar buckets.
- All time bucketing is **client-side** in `metrics.ts` (the old weekly SQL views were retired).
- Demo mode: `VITE_USE_MOCK=1` in `web/.env.local` renders 13 months of fake data, no backend.

---

## AI running coach (`run-plan`)

Summarizes the last 14 days (runs with distance/pace, avg+max HR, cross-training, rest days,
weekly km goal, days since last run) and asks **Claude Opus 4.8** (`claude-opus-4-8`, adaptive
thinking, official `npm:@anthropic-ai/sdk`) for **one** run today. Returns:
`Workout / Distance / Target pace / Target HR / Why / Reminder`.

Frontend: `RunPlanCard` with an optional "how do you feel today?" box. Cost ≈ 2–5¢ per click.

**Plan history + review (added 2026-11-01).** `run-plan` returns structured JSON
(`output_config.format`), renders the six-line text from it, and upserts one row per day into
`run_plans` (so plans survive a reload). `run-review` (Sonnet 5.5) compares a stored plan with
that day's activities; actual distance/pace/HR are computed in code, the model supplies only the
prose and an `adherence` enum (also a DB check constraint). The card shows "How did yesterday
go?" for any past, unreviewed plan; today's can be reviewed by passing `{"date":"YYYY-MM-DD"}`.
Regenerating a day's plan clears its review. **Not yet exercised live:** the review happy path.

**Optional secrets that improve it:**
- `RACE_GOAL` — free text (e.g. `half-marathon, Sept 20, sub-1:45`) → enables periodization
  (build vs. taper). Not set yet.
- `MAX_HR` — known max heart rate → switches Target HR from *inferred* to proper zone-based
  (easy 65–75%, tempo 80–88%, intervals 90–95%). Not set yet.

---

## Weekly plan (`plan-week`, phase 3)

**What it does.** The Plan tab's "Plan my week" calls `plan-week`, which asks Claude (Opus 4.8, adaptive
thinking, structured JSON via `output_config.format`) for one entry per date and upserts one `run_plans`
row per day. A day's plan, its review and the week view are therefore the same row as the daily coach.

**Window rules.** Plans today onward; from *tomorrow* if you've already run today (so it never rewrites a day
you've done); and through *next* Sunday when under two days of this week remain. The UI jumps to next week
when the response says `window: "next_week"`. Days already **reviewed are never overwritten**; today's `feel`
note is preserved.

**Prompt design decisions (don't undo without reason).**
- The weekly km goal (`weekly_running_km_goal`, 40) is a **target, not an obligation**: the coach ramps from the
  recent 3-week average (~11 km on 22 Nov) and is capped at ~15% above it. Real output: 13 km for next week.
- It's told which week it is planning and how many km were already run *inside that window*, because the first
  version counted this week's 10 km toward next week and quoted a total that disagreed with the plan.
- The summary is forbidden from quoting km totals; the UI computes Planned / Done / Goal itself.
- Racket sports count as load; at most one hard session; graded history (last 5 reviews) feeds the prompt.
- Rest days are forced to null distance/pace/HR in code, not trusted to the model.
- `RACE_GOAL` / `MAX_HR` are read if set but **deliberately unset** (no race; no max HR) - the user chose this.

**UI.** `components/WeekPlan.tsx`: ‹ › week pager (-8..+1), Planned / Done / Goal + progress bar, day-cards with
type chip, km, pace, HR, status (Ran X km / Rest / Planned / No run); tap a day for "why", cue and review.
Past days with no plan and no run collapse to a slim line. The model's `summary` is shown only for the session
it was generated in (not persisted - a known gap).

**Known limits / next steps.**
- **Slow:** ~60 s per call (Opus + thinking). Sonnet 5.5 at low effort would likely be a few seconds; the
  daily review already runs on Sonnet. Not yet tried.
- Summary not stored; there's no per-day "move this run" editing; no insight cards or monthly challenges yet.
- Plan dates are UTC; run dots use the local date. Fine in the UK except for a run after ~midnight BST.
- Regenerating *today's* plan after you've run it produces a misleading "rest" row (it sees the run) and
  clears that day's review. This bit us on 22 Nov (an accidental `run-plan` call); the row was restored by hand.
  A guard (skip or label plans generated after that day's activity) is not built.
- **Testing the coach functions writes real rows** and spends money; there is no dry-run flag on `run-plan`
  or `plan-week`. Use `check-sources?dry=1` only for the watchdog.

---

## Secrets

Set as **Supabase Edge Function secrets** (mirrored in gitignored `health-360/.env`):
`STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET`, `STRAVA_VERIFY_TOKEN`, `STRAVA_REDIRECT_URI`,
`WITHINGS_CLIENT_ID`, `WITHINGS_CLIENT_SECRET`, `WITHINGS_REDIRECT_URI`, `APPLE_HEALTH_TOKEN`,
`ANTHROPIC_API_KEY`, `ENTRY_PIN` (the Targets entry PIN), `NTFY_TOPIC`.

`SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` are **auto-injected** by Supabase — do not set them.

Frontend: `web/.env.local` holds `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` (anon key is
public by design; RLS restricts it).

---

## How to deploy / operate

```bash
# Deploy a function (CLI is a local dev-dependency; no Docker needed)
cd health-360
export SUPABASE_ACCESS_TOKEN=<supabase PAT>
npx supabase functions deploy <name> --project-ref dsdxvlmkftlqzqadvhsa

# Run DDL / queries without the DB password (Management API)
curl -X POST "https://api.supabase.com/v1/projects/dsdxvlmkftlqzqadvhsa/database/query" \
  -H "Authorization: Bearer <supabase PAT>" -H "Content-Type: application/json" \
  -d '{"query":"select 1;"}'

# Backfill
curl -X POST ".../functions/v1/reconcile?days=365"      -H "Authorization: Bearer <ANON_KEY>"
curl -X POST ".../functions/v1/compute-scores?days=365" -H "Authorization: Bearer <ANON_KEY>"

# Frontend: push to main → Render auto-deploys
git push origin main
```

**Git push:** plain `git push origin main:main` works (the old keychain/other-account problem
is gone). **Deploy:** run `npx supabase login` once, then
`npx supabase functions deploy <name> --project-ref dsdxvlmkftlqzqadvhsa` (Docker warning is
harmless). Run DDL in the dashboard SQL editor, or via the Management API with a PAT.
**New tables need explicit grants** (`anon` SELECT, `service_role` DML) - see `0003_run_plans.sql`.

---

## Open items / next steps

**December challenge plan (27-31 Dec 2026):** saved by hand into `run_plans` (model `manual`) to finish the
December challenges (9 runs, 65 km, one 13 km+ run): Sun 27 easy 6, Mon 28 rest, Tue 29 easy 6, Wed 30 recovery 4,
Thu 31 long 14. Pressing Plan week / Replan overwrites these days; avoid that until after the 31st.

**Next candidates (not started):** speed up `plan-week` (Sonnet / lower effort); insight cards ("no easy run in 9
days", "easy-run HR drifting") and monthly challenges on Home; persist the weekly summary; guard against
regenerating a plan after the run; watchdog gaps (weight silent past its thresholds, no alert if
`compute-scores` fails); lock down access (the dashboard + anon key are public and the two coach functions
spend money on anonymous calls); weight has had no weigh-in since 27 Aug (cause unchecked - Withings or just
no weigh-ins).

**Housekeeping:** the setup tokens are still active by choice (so work can continue) — a GitHub
classic PAT + 2 fine-grained PATs, and a Supabase PAT. Revoke at github.com/settings/tokens and
supabase.com/dashboard/account/tokens when done. Nothing running depends on them (cron uses the
anon key; Render has its own GitHub connection).

**Ideas not yet built:**
- **Body-fat %** — the sync already requests it (`fat_ratio`), but **all 47 stored weigh-ins have none**: the scale
  is a Withings Body+ (it can measure fat) yet every stored measure group contains weight only. Check the Withings
  app (barefoot, body composition on) before building anything. The 2027 targets tracking is built (see Targets
  above); the baselines still need the user's confirmation.
- **Resting HR / sleep ingestion** — the Apple Health `export.zip` contains both; would be the
  biggest upgrade to what "Health 360" actually measures (possible 4th pillar).
- **Half-marathon training view** — weekly mileage ramp toward a race date, long-run tracking.
- **Stale-source alerts** — *partly built:* a dashboard banner covers steps (2+ days) and weight
  (14+ days). Not covered: Strava, and anything pushing a notification instead of waiting for
  you to open the page.
- **Coach learns from history** — DONE (run-plan sees its last 5 graded plans).
- **PWA install** — icon + manifest are in; still no service worker or offline mode (user chose to stay a web app).
- **Map extras:** tap a route to see that run; full-resolution London routes. **Other:** PRs and race predictions, easy-pace-at-fixed-HR trend, Sunday weekly-review ntfy, shoe mileage, ramp-up (>10%/week) warning.

**Incident log (read before debugging "no data"):**
- *Strava, 28-31 Jul 2026:* the Strava API app went Inactive (403 `Application ... Inactive` on every
  call, even with just client id + secret). Reactivate at strava.com/settings/api; the webhook
  subscription survives. Then `reconcile?days=10` and `compute-scores?days=14`.
- *Steps, 14 Sep - 22 Nov 2026 (68 days):* the Health Auto Export automation had an EMPTY URL, and
  the app had lost its Health read permission. The server was fine (`apple-health` answers 200 to a
  valid-token no-op POST, 401 to a bad one) - check the phone first. Automation is now REST API,
  JSON v2, Summarize Data on, every 5 min, with the Home Screen Automation widget.
- *Backfilling steps:* the automation has no custom date range. Use Export -> Manual (custom dates,
  Step Count only, Summarize Data ON, Time Grouping Days), AirDrop the JSON to the Mac, then POST it
  to `apple-health` with the token. Start after the last carefully-deduped import, or re-sent
  totals may exceed the correct ones and the keep-the-higher rule would keep them.

**Strava API base URL (email 2026-12-23):** Strava will move to `https://v3.api.strava.com` in early 2027 (date TBC;
the announced `api-v3.strava.com` will NOT work). The code uses `https://www.strava.com/api/v3` in
`_shared/strava.ts` and `check-sources/index.ts`; leave it until Strava confirms the date.

**Known behaviors (not bugs):**
- Weight: no weigh-in since 27 Aug 2026 (the user hasn't weighed in; Withings is fine). The watchdog only alerts at fixed day counts, so it is silent now.
- The Weight pillar shows "no data" whenever there's been no weigh-in in the trailing 7 days;
  it reactivates on the next weigh-in.
- In Day view early in the morning, stats can read 0 / ▼100% until the day's data syncs.
