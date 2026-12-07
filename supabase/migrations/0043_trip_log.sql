-- 0043_trip_log.sql
-- Vehicle costs are claimed at actual cost (gas, insurance, lease go in as expenses).
-- Trips are logged on their own to work out the business-use share:
-- business km (the trip log) ÷ total km driven (odometer at the start and end of the year).

create table if not exists public.trips (
  id          uuid primary key default gen_random_uuid(),
  trip_date   date not null default current_date,
  description text,
  project_id  uuid references public.projects(id) on delete set null,
  trip_from   text,
  trip_to     text,
  round_trip  boolean not null default false,
  km          numeric(10,1) not null check (km >= 0),
  created_by  uuid references auth.users(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists trips_date_idx on public.trips (trip_date);
create index if not exists trips_project_idx on public.trips (project_id);

drop trigger if exists trips_set_updated_at on public.trips;
create trigger trips_set_updated_at before update on public.trips
  for each row execute function public.set_updated_at();

alter table public.trips enable row level security;
drop policy if exists trips_all on public.trips;
create policy trips_all on public.trips for all to authenticated using (true) with check (true);

-- odometer at the start and end of each year
create table if not exists public.odometer_readings (
  year       int primary key,
  start_km   numeric(10,1),
  end_km     numeric(10,1),
  updated_at timestamptz not null default now()
);
drop trigger if exists odometer_readings_set_updated_at on public.odometer_readings;
create trigger odometer_readings_set_updated_at before update on public.odometer_readings
  for each row execute function public.set_updated_at();

alter table public.odometer_readings enable row level security;
drop policy if exists odometer_readings_all on public.odometer_readings;
create policy odometer_readings_all on public.odometer_readings for all to authenticated using (true) with check (true);

-- the expense categories that hold vehicle costs, which the business share applies to
alter table public.expense_categories add column if not exists vehicle boolean not null default false;
