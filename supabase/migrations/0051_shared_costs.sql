-- 0051 — shared costs: payments that are only partly the business's (rent, car, insurance)
--
-- The full payment is recorded here and never counts as an expense. Only the business share
-- goes in the books, as ordinary expenses that point back to the payment they came from.

create table if not exists public.shared_costs (
  id           uuid primary key default gen_random_uuid(),
  charged_date date,                                   -- null until a statement shows it
  payee        text not null,
  cost         text not null,
  due          text check (due ~ '^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$'),  -- the day it was due, or just the month it covers
  base_amount  numeric(12,2) not null check (base_amount >= 0),
  fee          numeric(12,2) not null default 0 check (fee >= 0),   -- what the card payment service added
  source       text,                                   -- the statement it was found on
  confirmed    boolean not null default false,         -- seen on a statement; expected payments aren't counted
  share_rule   text not null check (share_rule in ('home', 'vehicle', 'none')),
  share_pct    numeric(5,2) check (share_pct between 0 and 100),    -- home only; vehicle comes from the kilometres
  notes        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (not confirmed or charged_date is not null),
  check (charged_date is not null or due is not null),
  check ((share_rule = 'home') = (share_pct is not null))
);
drop trigger if exists shared_costs_set_updated_at on public.shared_costs;
create trigger shared_costs_set_updated_at before update on public.shared_costs
  for each row execute function public.set_updated_at();

-- business km ÷ total km, both over the dates the year's car payments cover
create table if not exists public.shared_cost_km (
  year        int primary key,
  business_km numeric(10,1) check (business_km >= 0),
  total_km    numeric(10,1) check (total_km > 0),
  check (business_km <= total_km)
);

alter table public.expenses add column if not exists shared_cost_id uuid references public.shared_costs(id) on delete set null;
create index if not exists expenses_shared_cost_id_idx on public.expenses (shared_cost_id);

alter table public.shared_costs   enable row level security;
alter table public.shared_cost_km enable row level security;
drop policy if exists shared_costs_all on public.shared_costs;
create policy shared_costs_all on public.shared_costs for all to authenticated using (true) with check (true);
drop policy if exists shared_cost_km_all on public.shared_cost_km;
create policy shared_cost_km_all on public.shared_cost_km for all to authenticated using (true) with check (true);
