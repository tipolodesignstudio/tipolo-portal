-- 0050 — capital cost allowance (CCA) for furniture, fixtures & equipment
--
-- FF&E isn't deducted when it's bought; it's written off over the years through its CCA
-- class. The Income & Expenses → FF&E tab lists every expense in a category marked
-- `capital`, plus things already owned that were brought into the business. These tables
-- hold what the calculation needs to know; the sums are done in the app (lib/cca.ts).

alter table public.expense_categories add column if not exists capital boolean not null default false;
update public.expense_categories set capital = true where code = '6-3510';

-- the first day of business: CCA in a first, short year is prorated by days
alter table public.app_settings add column if not exists business_start date;

create table if not exists public.cca_items (
  id            uuid primary key default gen_random_uuid(),
  expense_id    uuid unique references public.expenses(id) on delete cascade,  -- null: owned before, not bought through the books
  name          text,
  acquired_date date,
  cost          numeric(12,2),                         -- null: the expense's total
  cca_class     text not null default '8' check (cca_class in ('8', '12', '46', '50', 'none')),  -- none: not claimed through CCA
  business_pct  numeric(5,2) not null default 100 check (business_pct between 0 and 100),
  in_use_date   date,                                  -- null: the day it was bought
  owned_before  boolean not null default false,        -- brought in by the owner: half-year rule, no accelerated rate
  sold_date     date,
  proceeds      numeric(12,2),
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (expense_id is not null or (name is not null and acquired_date is not null and cost is not null))
);
drop trigger if exists cca_items_set_updated_at on public.cca_items;
create trigger cca_items_set_updated_at before update on public.cca_items
  for each row execute function public.set_updated_at();

-- a row only where less than the maximum was claimed for a class that year
create table if not exists public.cca_claims (
  year      int not null,
  cca_class text not null,
  claimed   numeric(12,2) not null check (claimed >= 0),
  primary key (year, cca_class)
);

alter table public.cca_items  enable row level security;
alter table public.cca_claims enable row level security;
drop policy if exists cca_items_all on public.cca_items;
create policy cca_items_all on public.cca_items for all to authenticated using (true) with check (true);
drop policy if exists cca_claims_all on public.cca_claims;
create policy cca_claims_all on public.cca_claims for all to authenticated using (true) with check (true);
