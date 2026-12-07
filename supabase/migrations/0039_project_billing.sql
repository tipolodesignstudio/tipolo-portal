-- 0039: the project decides billing. A time entry's rate always follows its project
-- (the project's rate, else the client's, else the default staff tier), and a
-- non-billable project's time is never billable. On a billable project each entry can
-- still be switched off. Entries already on an invoice keep what they were billed at.

alter table public.projects add column if not exists billable boolean not null default true;
-- the studio's own work isn't billed
update public.projects p set billable = false
  from public.clients c where c.id = p.client_id and c.is_internal and p.billable;

create or replace function public.project_rate(pid uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(p.hourly_rate, c.default_rate,
    (select t.hourly_rate from public.staff_tiers t where t.is_default order by t.sort_order limit 1))
    from public.projects p left join public.clients c on c.id = p.client_id
   where p.id = pid
$$;

-- every entry, as it's saved: the project's rate, and off if the project isn't billable
create or replace function public.time_entry_follow_project()
returns trigger language plpgsql security definer set search_path = public as $$
declare b boolean;
begin
  if tg_op = 'UPDATE' and old.invoice_id is not null then return new; end if;
  new.rate := public.project_rate(new.project_id);
  select p.billable into b from public.projects p where p.id = new.project_id;
  if b is false then new.billable := false; end if;
  return new;
end $$;

drop trigger if exists time_entries_follow_project on public.time_entries;
create trigger time_entries_follow_project
  before insert or update on public.time_entries
  for each row execute function public.time_entry_follow_project();

-- a project's rate or billing changes: its unbilled time follows
create or replace function public.project_billing_cascade()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.time_entries te
     set rate = public.project_rate(new.id),
         billable = case when not new.billable then false
                         when old.billable is false and new.billable then true
                         else te.billable end
   where te.project_id = new.id and te.invoice_id is null;
  return new;
end $$;

drop trigger if exists projects_billing_cascade on public.projects;
create trigger projects_billing_cascade
  after update of hourly_rate, billable, client_id on public.projects
  for each row
  when (old.hourly_rate is distinct from new.hourly_rate or old.billable is distinct from new.billable or old.client_id is distinct from new.client_id)
  execute function public.project_billing_cascade();

-- a client's rate changes: unbilled time on its projects without their own rate follows
create or replace function public.client_rate_cascade()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.time_entries te set rate = public.project_rate(te.project_id)
    from public.projects p
   where p.id = te.project_id and p.client_id = new.id and p.hourly_rate is null and te.invoice_id is null;
  return new;
end $$;

drop trigger if exists clients_rate_cascade on public.clients;
create trigger clients_rate_cascade
  after update of default_rate on public.clients
  for each row when (old.default_rate is distinct from new.default_rate)
  execute function public.client_rate_cascade();

-- the default tier's rate changes: unbilled time that falls back to it follows
create or replace function public.tier_rate_cascade()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.time_entries te set rate = public.project_rate(te.project_id)
   where te.invoice_id is null and te.rate is distinct from public.project_rate(te.project_id);
  return null;
end $$;

drop trigger if exists staff_tiers_rate_cascade on public.staff_tiers;
create trigger staff_tiers_rate_cascade
  after insert or update or delete on public.staff_tiers
  for each statement execute function public.tier_rate_cascade();
