-- 0052 — employees, their timesheets, and payroll
--
-- Pay is private, so these tables don't follow the portal's usual "any signed-in user" rule:
--   · a payroll admin sees and manages everything;
--   · an employee sees their own profile, timesheets and finished wage statements, and can
--     change a timesheet entry only until it's approved.
-- Admins are listed in payroll_admins, which can't be changed from the app. Pay runs are
-- written only by the two functions below, so a run, its amounts and the hours it paid are
-- always saved (or undone) together.
--
-- SINs and bank details are deliberately not stored.

create table if not exists public.payroll_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create or replace function public.is_payroll_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.payroll_admins where user_id = (select auth.uid()));
$$;

create table if not exists public.employees (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid unique references auth.users(id) on delete set null,   -- their portal sign-in
  full_name     text not null,
  job_title     text,
  address       text,
  start_date    date not null,
  end_date      date,
  hourly_rate   numeric(8,2) not null check (hourly_rate > 0),
  vacation_pct  numeric(4,2) not null default 4 check (vacation_pct between 0 and 100),
  td1_federal   numeric(10,2) check (td1_federal >= 0),     -- total claim amount; null: the basic amount
  td1_bc        numeric(10,2) check (td1_bc >= 0),
  extra_tax     numeric(8,2) not null default 0 check (extra_tax >= 0),   -- extra tax a payday, asked for on the TD1
  ei_insurable  boolean not null default false,
  notes         text,                                       -- the employee can read this too
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (end_date >= start_date)
);

create table if not exists public.pay_runs (
  id           uuid primary key default gen_random_uuid(),
  period_start date not null unique,
  period_end   date not null,
  pay_date     date not null,
  created_by   uuid references auth.users(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  check (period_end >= period_start and pay_date >= period_end)
);

create table if not exists public.pay_items (
  id             uuid primary key default gen_random_uuid(),
  run_id         uuid not null references public.pay_runs(id) on delete cascade,
  employee_id    uuid not null references public.employees(id) on delete restrict,
  hours          numeric(6,2) not null check (hours >= 0),
  rate           numeric(8,2) not null,
  regular        numeric(10,2) not null check (regular >= 0),
  other          numeric(10,2) not null default 0 check (other >= 0),
  other_note     text,
  vacation       numeric(10,2) not null check (vacation >= 0),
  gross          numeric(10,2) not null,
  federal_tax    numeric(10,2) not null check (federal_tax >= 0),
  bc_tax         numeric(10,2) not null check (bc_tax >= 0),
  extra_tax      numeric(10,2) not null default 0 check (extra_tax >= 0),
  cpp            numeric(10,2) not null check (cpp >= 0),
  cpp2           numeric(10,2) not null check (cpp2 >= 0),
  ei             numeric(10,2) not null check (ei >= 0),
  net            numeric(10,2) not null check (net >= 0),
  cpp_employer   numeric(10,2) not null check (cpp_employer >= 0),
  cpp2_employer  numeric(10,2) not null check (cpp2_employer >= 0),
  ei_employer    numeric(10,2) not null check (ei_employer >= 0),
  pensionable    numeric(10,2) not null,
  insurable      numeric(10,2) not null,
  ei_insurable   boolean not null,
  unique (run_id, employee_id),
  check (gross = regular + other + vacation),
  check (net = gross - federal_tax - bc_tax - extra_tax - cpp - cpp2 - ei),
  check (other = 0 or other_note is not null)
);
create index if not exists pay_items_employee_idx on public.pay_items (employee_id);

create table if not exists public.employee_timesheets (
  id           uuid primary key default gen_random_uuid(),
  employee_id  uuid not null references public.employees(id) on delete cascade,
  work_date    date not null,
  hours        numeric(4,2) not null check (hours > 0 and hours <= 24),
  tasks        text not null check (btrim(tasks) <> ''),
  status       text not null default 'submitted' check (status in ('submitted', 'approved', 'returned')),
  review_note  text,                                        -- why it was returned
  reviewed_by  uuid references auth.users(id) on delete set null,
  reviewed_at  timestamptz,
  pay_item_id  uuid references public.pay_items(id) on delete set null,   -- the pay these hours are in
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (pay_item_id is null or status = 'approved')
);
create index if not exists employee_timesheets_employee_idx on public.employee_timesheets (employee_id, work_date);
create index if not exists employee_timesheets_pay_item_idx on public.employee_timesheets (pay_item_id);

-- what was sent to the CRA for a month's paydays
create table if not exists public.payroll_remittances (
  month        text primary key check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  amount       numeric(10,2) not null check (amount >= 0),
  paid_date    date not null,
  confirmation text,
  created_at   timestamptz not null default now()
);

-- tax, CPP and EI figures; each row applies to paydays from its date to the end of that year,
-- or until the next row. Only published figures are stored; the maximums and tax constants
-- that follow from them are worked out in the app (lib/payroll.ts).
create table if not exists public.payroll_rates (
  effective_from date primary key,
  rates          jsonb not null,
  source         text,
  updated_at     timestamptz not null default now()
);

drop trigger if exists employees_set_updated_at on public.employees;
create trigger employees_set_updated_at before update on public.employees for each row execute function public.set_updated_at();
drop trigger if exists employee_timesheets_set_updated_at on public.employee_timesheets;
create trigger employee_timesheets_set_updated_at before update on public.employee_timesheets for each row execute function public.set_updated_at();
drop trigger if exists payroll_rates_set_updated_at on public.payroll_rates;
create trigger payroll_rates_set_updated_at before update on public.payroll_rates for each row execute function public.set_updated_at();

-- hours that have been paid can't change, whoever asks
create or replace function public.paid_timesheet_lock()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.pay_item_id is not null and (tg_op = 'DELETE'
     or (new.employee_id, new.work_date, new.hours, new.tasks, new.status) is distinct from (old.employee_id, old.work_date, old.hours, old.tasks, old.status)) then
    raise exception 'These hours have been paid. Undo the pay run to change them.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
drop trigger if exists employee_timesheets_paid_lock on public.employee_timesheets;
create trigger employee_timesheets_paid_lock before update or delete on public.employee_timesheets
  for each row execute function public.paid_timesheet_lock();

/* ---- who can see and do what ---- */
alter table public.payroll_admins      enable row level security;
alter table public.employees           enable row level security;
alter table public.pay_runs            enable row level security;
alter table public.pay_items           enable row level security;
alter table public.employee_timesheets enable row level security;
alter table public.payroll_remittances enable row level security;
alter table public.payroll_rates       enable row level security;

drop policy if exists payroll_admins_self on public.payroll_admins;
create policy payroll_admins_self on public.payroll_admins for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists employees_admin on public.employees;
create policy employees_admin on public.employees for all to authenticated
  using ((select public.is_payroll_admin())) with check ((select public.is_payroll_admin()));
drop policy if exists employees_self on public.employees;
create policy employees_self on public.employees for select to authenticated using (user_id = (select auth.uid()));

-- pay runs and their amounts are read here and written only by the functions below
drop policy if exists pay_items_read on public.pay_items;
create policy pay_items_read on public.pay_items for select to authenticated
  using ((select public.is_payroll_admin()) or employee_id in (select id from public.employees where user_id = (select auth.uid())));
drop policy if exists pay_runs_read on public.pay_runs;
create policy pay_runs_read on public.pay_runs for select to authenticated
  using ((select public.is_payroll_admin()) or id in (select run_id from public.pay_items));   -- pay_items is already limited to their own

-- the pay link is set only by the functions below, so neither side can write it
drop policy if exists timesheets_admin_read on public.employee_timesheets;
create policy timesheets_admin_read on public.employee_timesheets for select to authenticated using ((select public.is_payroll_admin()));
drop policy if exists timesheets_admin_insert on public.employee_timesheets;
create policy timesheets_admin_insert on public.employee_timesheets for insert to authenticated
  with check ((select public.is_payroll_admin()) and pay_item_id is null);
drop policy if exists timesheets_admin_update on public.employee_timesheets;
create policy timesheets_admin_update on public.employee_timesheets for update to authenticated
  using ((select public.is_payroll_admin()) and pay_item_id is null) with check ((select public.is_payroll_admin()) and pay_item_id is null);
drop policy if exists timesheets_admin_delete on public.employee_timesheets;
create policy timesheets_admin_delete on public.employee_timesheets for delete to authenticated
  using ((select public.is_payroll_admin()) and pay_item_id is null);

drop policy if exists timesheets_self_read on public.employee_timesheets;
create policy timesheets_self_read on public.employee_timesheets for select to authenticated
  using (employee_id in (select id from public.employees where user_id = (select auth.uid())));
drop policy if exists timesheets_self_insert on public.employee_timesheets;
create policy timesheets_self_insert on public.employee_timesheets for insert to authenticated
  with check (employee_id in (select id from public.employees where user_id = (select auth.uid()))
    and status = 'submitted' and pay_item_id is null and reviewed_by is null and reviewed_at is null and review_note is null);
drop policy if exists timesheets_self_update on public.employee_timesheets;
create policy timesheets_self_update on public.employee_timesheets for update to authenticated
  using (employee_id in (select id from public.employees where user_id = (select auth.uid())) and status <> 'approved')
  with check (employee_id in (select id from public.employees where user_id = (select auth.uid()))
    and status = 'submitted' and pay_item_id is null and reviewed_by is null and reviewed_at is null and review_note is null);
drop policy if exists timesheets_self_delete on public.employee_timesheets;
create policy timesheets_self_delete on public.employee_timesheets for delete to authenticated
  using (employee_id in (select id from public.employees where user_id = (select auth.uid())) and status <> 'approved');

drop policy if exists payroll_remittances_admin on public.payroll_remittances;
create policy payroll_remittances_admin on public.payroll_remittances for all to authenticated
  using ((select public.is_payroll_admin())) with check ((select public.is_payroll_admin()));
drop policy if exists payroll_rates_admin on public.payroll_rates;
create policy payroll_rates_admin on public.payroll_rates for all to authenticated
  using ((select public.is_payroll_admin())) with check ((select public.is_payroll_admin()));

/* ---- pay runs ---- */
-- p_items: [{employee_id, timesheet_ids: [...], hours, rate, regular, …}], one per employee paid
create or replace function public.record_pay_run(p_start date, p_end date, p_pay_date date, p_items jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_run uuid; v_item uuid; v_row jsonb; v_ids uuid[]; v_n int; v_hours numeric;
begin
  if not public.is_payroll_admin() then raise exception 'Only a payroll admin can record a pay run.'; end if;
  if jsonb_array_length(p_items) = 0 then raise exception 'There is nobody to pay.'; end if;
  lock table public.pay_runs in share row exclusive mode;      -- one at a time
  if exists (select 1 from public.pay_runs where period_start >= p_start or pay_date > p_pay_date) then
    raise exception 'That period or a later one is already recorded. Pay runs go in order, because each builds on the year so far.';
  end if;
  if exists (select 1 from public.payroll_remittances where month = to_char(p_pay_date, 'YYYY-MM')) then
    raise exception 'The CRA remittance for that month is marked paid. Unmark it first.';
  end if;

  insert into public.pay_runs (period_start, period_end, pay_date) values (p_start, p_end, p_pay_date) returning id into v_run;
  for v_row in select * from jsonb_array_elements(p_items) loop
    select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(v_row -> 'timesheet_ids') x;
    insert into public.pay_items (run_id, employee_id, hours, rate, regular, other, other_note, vacation, gross, federal_tax, bc_tax, extra_tax,
        cpp, cpp2, ei, net, cpp_employer, cpp2_employer, ei_employer, pensionable, insurable, ei_insurable)
      select v_run, r.employee_id, r.hours, r.rate, r.regular, r.other, r.other_note, r.vacation, r.gross, r.federal_tax, r.bc_tax, r.extra_tax,
        r.cpp, r.cpp2, r.ei, r.net, r.cpp_employer, r.cpp2_employer, r.ei_employer, r.pensionable, r.insurable, r.ei_insurable
      from jsonb_populate_record(null::public.pay_items, v_row) r
      returning id, hours into v_item, v_hours;
    update public.employee_timesheets set pay_item_id = v_item
      where id = any (v_ids) and employee_id = (v_row ->> 'employee_id')::uuid and status = 'approved' and pay_item_id is null and work_date <= p_end;
    get diagnostics v_n = row_count;
    if v_n <> cardinality(v_ids)
       or v_hours <> coalesce((select sum(hours) from public.employee_timesheets where pay_item_id = v_item), 0) then
      raise exception 'The timesheets have changed since this page loaded. Refresh and check the pay run again.';
    end if;
  end loop;
  return v_run;
end;
$$;

-- only the latest run, since later ones are worked out from it; its hours go back to approved
create or replace function public.undo_pay_run(p_run uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.pay_runs;
begin
  if not public.is_payroll_admin() then raise exception 'Only a payroll admin can undo a pay run.'; end if;
  lock table public.pay_runs in share row exclusive mode;
  select * into v from public.pay_runs where id = p_run;
  if not found then raise exception 'That pay run is already gone.'; end if;
  if exists (select 1 from public.pay_runs where period_start > v.period_start) then raise exception 'Undo the later pay runs first.'; end if;
  if exists (select 1 from public.payroll_remittances where month = to_char(v.pay_date, 'YYYY-MM')) then
    raise exception 'The CRA remittance for that month is marked paid. Unmark it first.';
  end if;
  delete from public.pay_runs where id = p_run;
end;
$$;

revoke all on function public.is_payroll_admin(), public.record_pay_run(date, date, date, jsonb), public.undo_pay_run(uuid) from public, anon;
grant execute on function public.is_payroll_admin(), public.record_pay_run(date, date, date, jsonb), public.undo_pay_run(uuid) to authenticated;

/* ---- 2027 rates ---- */
insert into public.payroll_rates (effective_from, source, rates) values ('2027-01-01', 'CRA T4127, 124th edition, effective January 1, 2027', '{
  "cpp": {"rate": 0.0575, "baseRate": 0.0475, "exemption": 3500, "ympe": 76700},
  "cpp2": {"rate": 0.04, "yampe": 87400},
  "ei": {"rate": 0.0164, "employer": 1.4, "maxInsurable": 70800},
  "federal": {
    "brackets": [{"from": 0, "rate": 0.14}, {"from": 60044, "rate": 0.205}, {"from": 120088, "rate": 0.26}, {"from": 186157, "rate": 0.29}, {"from": 265203, "rate": 0.33}],
    "basic": 16879, "basicMin": 15214, "employment": 1540
  },
  "bc": {
    "brackets": [{"from": 0, "rate": 0.056}, {"from": 50363, "rate": 0.077}, {"from": 100728, "rate": 0.105}, {"from": 115648, "rate": 0.1229}, {"from": 140430, "rate": 0.147}, {"from": 190405, "rate": 0.168}, {"from": 265545, "rate": 0.205}],
    "basic": 13216, "reduction": 690, "reductionFrom": 25570, "reductionRate": 0.0356
  }
}') on conflict (effective_from) do nothing;
