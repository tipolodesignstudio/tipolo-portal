-- 0046_client_status_drafts.sql
-- A proposal being drafted makes the client a Lead too, not only one that's been sent.

create or replace function public.client_status_for(cid uuid, archived boolean)
returns text language sql stable as $$
  select case
    when exists (select 1 from public.projects p where p.client_id = cid and p.status in ('active', 'on_hold'))
      or exists (select 1 from public.proposals r where r.client_id = cid and r.status = 'accepted' and r.converted_project_id is null)
      then 'Active'
    when exists (select 1 from public.proposals r where r.client_id = cid and r.status in ('draft', 'sent'))
      or exists (select 1 from public.projects p where p.client_id = cid and p.status in ('lead', 'proposal'))
      then 'Lead'
    when archived
      or exists (select 1 from public.projects p where p.client_id = cid and p.status in ('complete', 'cancelled', 'archived'))
      or exists (select 1 from public.proposals r where r.client_id = cid and r.status = 'declined')
      then 'Inactive'
    else 'Prospect'
  end
$$;

update public.clients c set client_status = public.client_status_for(c.id, c.status = 'archived');
