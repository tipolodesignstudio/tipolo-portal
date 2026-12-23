-- 0053 — the vehicle log: dated odometer readings, and weeks with no business driving
--
-- Readings replace the one start and one end figure a year in odometer_readings, which is no
-- longer used. A week counts as answered when it has a trip, or a row in driving_weeks.
create table if not exists public.vehicle_readings (
  read_on    date primary key,
  km         numeric(10,1) not null check (km >= 0),
  note       text,                                   -- where it came from, such as a service order
  created_at timestamptz not null default now()
);

create table if not exists public.driving_weeks (
  week_start date primary key check (extract(dow from week_start) = 0),    -- a Sunday, like the timesheets
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

alter table public.vehicle_readings enable row level security;
alter table public.driving_weeks    enable row level security;
drop policy if exists vehicle_readings_all on public.vehicle_readings;
create policy vehicle_readings_all on public.vehicle_readings for all to authenticated using (true) with check (true);
drop policy if exists driving_weeks_all on public.driving_weeks;
create policy driving_weeks_all on public.driving_weeks for all to authenticated using (true) with check (true);
