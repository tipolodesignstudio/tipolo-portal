-- Project types (Landscape, Multimedia, Others) are gone from the portal. This deletes
-- them, and the type saved on each project and proposal. Publish the portal without
-- project types first: older code reads these columns.

-- the year's internal project is made without a type
create or replace function public.ensure_internal_project()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  num text := to_char(now(), 'YY') || '001';
  pid uuid;
  cid uuid;
  biz text;
begin
  select id into pid from public.projects where number = num;
  if pid is not null then return pid; end if;

  select coalesce(nullif(btrim(business_name), ''), 'Tipolo Design Studio')
    into biz from public.app_settings where id = 1;

  select id into cid from public.clients where is_internal order by created_at limit 1;
  if cid is null then
    insert into public.clients (name, is_internal, status)
         values (coalesce(biz, 'Tipolo Design Studio'), true, 'active')
      returning id into cid;
  end if;

  insert into public.projects (number, client_id, title, status, start_date)
       values (num, cid, 'Studio Internal ' || to_char(now(), 'YYYY'), 'active',
               date_trunc('year', now())::date)
    returning id into pid;
  return pid;
end;
$$;
grant execute on function public.ensure_internal_project() to authenticated;

alter table public.projects  drop column if exists scope;
alter table public.proposals drop column if exists project_scope;
update public.proposal_versions set snapshot = snapshot - 'project_scope' where snapshot ? 'project_scope';
drop table if exists public.project_types;
