-- 0056 — the car's business share keeps itself up to date in Expenses
--
-- Any change to a trip, an odometer reading or a car payment brings the linked expenses in
-- line, wherever the change was made. The arithmetic is the page's (app/src/lib/vehicle.ts
-- and lib/data/shared.ts): change one and the other has to follow.
--
-- Left alone: a payment whose expense was changed, deleted or added by hand (it no longer
-- matches posted_share), one already on an invoice, and every payment in a locked year.

alter table public.shared_costs add column if not exists posted_share numeric(12,2);   -- what the sync last put in Expenses; null if nothing
alter table public.app_settings add column if not exists locked_car_years int[] not null default '{}';

/* Business and total km for a year, from the last reading before it (or its first) to its
   last. No row while there aren't two readings to measure between. */
create or replace function public.car_kilometres(y int) returns table (business numeric, driven numeric)
language sql stable set search_path = public as $$
  with b as (select read_on, km from vehicle_readings where read_on < make_date(y, 1, 1) order by read_on desc limit 1),
  f as (select read_on, km from vehicle_readings where extract(year from read_on) = y order by read_on limit 1),
  l as (select read_on, km from vehicle_readings where extract(year from read_on) = y order by read_on desc limit 1),
  span as (
    select coalesce(b.read_on + 1, f.read_on) as start, l.read_on as finish, l.km - coalesce(b.km, f.km) as driven
      from l cross join f left join b on true)
  select least(coalesce((select round(sum(t.km), 1) from trips t where t.trip_date between s.start and s.finish), 0), s.driven), s.driven
    from span s where s.driven > 0
$$;

create or replace function public.sync_car_share() returns void
language plpgsql security definer set search_path = public as $$
declare
  c record; k record; target numeric; total numeric; lines int; invoiced boolean; last_id uuid; last_amount numeric; note text;
  auto_note constant text := '^[0-9.]+% of \$[0-9,.]+ paid to .* Full payment is in Shared costs\.$';
begin
  perform pg_advisory_xact_lock(hashtext('sync_car_share'));      -- one at a time, so no expense is added twice
  for c in
    select s.*, left(coalesce(s.due, s.charged_date::text), 4)::int as y from shared_costs s
     where (s.share_rule = 'vehicle' and s.confirmed) or s.posted_share is not null
  loop
    continue when c.y = any (select unnest(locked_car_years) from app_settings where id = 1);
    select coalesce(sum(amount), 0), count(*), coalesce(bool_or(invoice_id is not null), false)
      into total, lines, invoiced from expenses where shared_cost_id = c.id;
    continue when invoiced;
    continue when c.posted_share is null and lines > 0;
    continue when c.posted_share is not null and (lines = 0 or total <> c.posted_share);

    -- no longer a confirmed car payment: its share comes back out
    if c.share_rule <> 'vehicle' or not c.confirmed then
      delete from expenses where shared_cost_id = c.id;
      update shared_costs set posted_share = null where id = c.id;
      continue;
    end if;

    select * into k from car_kilometres(c.y);
    continue when not found;                                      -- share unknown: leave what's there
    target := round(c.base_amount * k.business / k.driven, 2) + round(c.fee * k.business / k.driven, 2);
    note := trim_scale(round(100 * k.business / k.driven, 2)) || '% of $' || to_char(c.base_amount + c.fee, 'FM999,999,990.00')
      || ' paid to ' || c.payee || '. Full payment is in Shared costs.';

    if lines = 0 then
      continue when target = 0;
      insert into expenses (description, amount, expense_date, category_id, payment_method, shared_cost_id, notes)
      values (c.cost || ': business share', target, case when length(c.due) = 10 then c.due::date else c.charged_date end,
              (select id from expense_categories where vehicle order by code, name limit 1), c.source, c.id, note);
    else
      select id, amount into last_id, last_amount from expenses where shared_cost_id = c.id order by created_at desc, id desc limit 1;
      continue when last_amount + target - total < 0;
      update expenses set amount = last_amount + target - total,
             notes = case when notes is null or notes ~ auto_note then note else notes end
       where id = last_id and (target <> total or (notes ~ auto_note and notes <> note));
    end if;
    update shared_costs set posted_share = target where id = c.id and posted_share is distinct from target;
  end loop;
end $$;

/* Puts a payment changed by hand back on the automatic share. */
create or replace function public.use_car_share(p_cost uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update shared_costs set posted_share = (select sum(amount) from expenses where shared_cost_id = p_cost) where id = p_cost;
  perform sync_car_share();
end $$;

/* A locked year keeps its figures whatever changes, such as after its tax return is filed. */
create or replace function public.lock_car_year(p_year int, p_locked boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  update app_settings set locked_car_years = array_remove(locked_car_years, p_year)
    || case when p_locked then array[p_year] else '{}'::int[] end where id = 1;
  perform sync_car_share();
end $$;

create or replace function public.car_share_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform sync_car_share();
  return null;
end $$;

revoke execute on function public.sync_car_share(), public.use_car_share(uuid), public.lock_car_year(int, boolean),
  public.car_share_changed(), public.car_kilometres(int) from public, anon;
revoke execute on function public.sync_car_share(), public.car_share_changed(), public.car_kilometres(int) from authenticated;
grant execute on function public.use_car_share(uuid), public.lock_car_year(int, boolean) to authenticated;

drop trigger if exists trips_car_share on public.trips;
create trigger trips_car_share after insert or delete or update of trip_date, km on public.trips
  for each statement execute function public.car_share_changed();
drop trigger if exists vehicle_readings_car_share on public.vehicle_readings;
create trigger vehicle_readings_car_share after insert or delete or update of read_on, km on public.vehicle_readings
  for each statement execute function public.car_share_changed();
-- not on posted_share, which the sync itself writes
drop trigger if exists shared_costs_car_share on public.shared_costs;
create trigger shared_costs_car_share
  after insert or update of charged_date, due, base_amount, fee, confirmed, share_rule, payee on public.shared_costs
  for each statement execute function public.car_share_changed();

-- Shares added with the old button are the automatic ones: their amount is still the
-- percentage in their note. Anything else counts as changed by hand and stays as it is.
update public.shared_costs c set posted_share = e.amount
  from public.expenses e
 where e.shared_cost_id = c.id and c.share_rule = 'vehicle' and c.confirmed and c.posted_share is null
   and (select count(*) from public.expenses o where o.shared_cost_id = c.id) = 1
   and e.notes ~ '^[0-9.]+% of \$[0-9,.]+ paid to .* Full payment is in Shared costs\.$'
   and abs(e.amount - (c.base_amount + c.fee) * split_part(e.notes, '%', 1)::numeric / 100) <= 0.02;
select public.sync_car_share();
