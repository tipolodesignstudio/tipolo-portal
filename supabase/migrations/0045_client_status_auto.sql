-- 0045_client_status_auto.sql
-- Client status follows the work, in this order:
--   Active    an active (or on-hold) project, or an accepted proposal not yet a project
--   Lead      a proposal sent and waiting on an answer
--   Inactive  only finished work: a completed/closed project or a declined proposal,
--             or the client is archived
--   Prospect  nothing yet (a new client)

alter table public.clients drop constraint if exists clients_client_status_check;
alter table public.clients add constraint clients_client_status_check
  check (client_status in ('Prospect', 'Lead', 'Active', 'Inactive'));
alter table public.clients alter column client_status set default 'Prospect';

create or replace function public.client_status_for(cid uuid, archived boolean)
returns text language sql stable as $$
  select case
    when exists (select 1 from public.projects p where p.client_id = cid and p.status in ('active', 'on_hold'))
      or exists (select 1 from public.proposals r where r.client_id = cid and r.status = 'accepted' and r.converted_project_id is null)
      then 'Active'
    when exists (select 1 from public.proposals r where r.client_id = cid and r.status = 'sent')
      or exists (select 1 from public.projects p where p.client_id = cid and p.status in ('lead', 'proposal'))
      then 'Lead'
    when archived
      or exists (select 1 from public.projects p where p.client_id = cid and p.status in ('complete', 'cancelled', 'archived'))
      or exists (select 1 from public.proposals r where r.client_id = cid and r.status = 'declined')
      then 'Inactive'
    else 'Prospect'
  end
$$;

-- the client row works its own status out whenever it's saved
create or replace function public.clients_status_auto() returns trigger language plpgsql as $$
begin
  new.client_status := public.client_status_for(new.id, new.status = 'archived');
  return new;
end $$;
drop trigger if exists clients_status_auto on public.clients;
create trigger clients_status_auto before insert or update on public.clients
  for each row execute function public.clients_status_auto();

-- and a change to a proposal or project re-works the client's
create or replace function public.client_status_touch() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'INSERT' and old.client_id is not null then
    update public.clients c set client_status = public.client_status_for(c.id, c.status = 'archived')
     where c.id = old.client_id and c.client_status is distinct from public.client_status_for(c.id, c.status = 'archived');
  end if;
  if tg_op <> 'DELETE' and new.client_id is not null then
    update public.clients c set client_status = public.client_status_for(c.id, c.status = 'archived')
     where c.id = new.client_id and c.client_status is distinct from public.client_status_for(c.id, c.status = 'archived');
  end if;
  return null;
end $$;
drop trigger if exists proposals_client_status on public.proposals;
create trigger proposals_client_status after insert or delete or update of status, client_id, converted_project_id on public.proposals
  for each row execute function public.client_status_touch();
drop trigger if exists projects_client_status on public.projects;
create trigger projects_client_status after insert or delete or update of status, client_id on public.projects
  for each row execute function public.client_status_touch();

-- bring every client up to date
update public.clients c set client_status = public.client_status_for(c.id, c.status = 'archived');
