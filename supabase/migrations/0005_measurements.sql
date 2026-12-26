-- Manual measurements for the 2027 targets: body fat (Neko etc.), grip strength, hs-CRP, and
-- strength sessions. Withings weight/fat stay in weight_logs; this table is for what no device syncs.
-- "Automatically expose new tables" is OFF on this project, so grants are explicit (see 0003).

create table if not exists public.measurements (
  id          bigint generated always as identity primary key,
  measured_on date not null,
  metric      text not null check (metric in ('body_fat', 'grip_left', 'grip_right', 'hs_crp', 'strength_session')),
  value       numeric not null,        -- %, kg, mg/L, or minutes for a strength session
  source      text not null default 'manual', -- body fat: 'neko' | 'other'; kept separate from Withings (methods differ)
  note        text,
  created_at  timestamptz not null default now()
);

create index if not exists measurements_metric_date_idx on public.measurements (metric, measured_on desc);

alter table public.measurements enable row level security;

drop policy if exists "read measurements" on public.measurements;
create policy "read measurements" on public.measurements for select to anon, authenticated using (true);

grant select on public.measurements to anon, authenticated;
grant select, insert, update, delete on public.measurements to service_role;

-- Baselines (Neko scan, 18 Aug 2026). Grip and hs-CRP baseline dates are assumed to match the scan.
insert into public.measurements (measured_on, metric, value, source, note)
select d, m, v, s, 'baseline'
from (values
  (date '2026-08-18', 'body_fat',   22.5, 'neko'),
  (date '2026-08-18', 'grip_left',  35,   'manual'),
  (date '2026-08-18', 'grip_right', 37,   'manual'),
  (date '2026-08-18', 'hs_crp',     3.2,  'manual')
) as t(d, m, v, s)
where not exists (select 1 from public.measurements x where x.metric = t.m and x.note = 'baseline');
