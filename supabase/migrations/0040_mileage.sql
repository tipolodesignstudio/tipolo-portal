-- 0040: mileage. The rate per km is set in Settings; each mileage expense keeps the km
-- and the rate it was logged at, so changing the rate later leaves past years alone.
alter table public.app_settings add column if not exists mileage_rate numeric(10,4);
alter table public.expenses
  add column if not exists km numeric(10,1),
  add column if not exists km_rate numeric(10,4);
