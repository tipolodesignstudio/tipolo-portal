-- 0042: where a mileage trip went, kept with the expense (a mileage log needs it)
alter table public.expenses
  add column if not exists trip_from text,
  add column if not exists trip_to text,
  add column if not exists round_trip boolean not null default false;
