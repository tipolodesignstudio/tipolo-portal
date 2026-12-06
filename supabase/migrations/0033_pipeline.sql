-- 0033_pipeline.sql
-- The Pipeline board: a project can be cancelled, and a project records the day it
-- closed (completed or cancelled), so closed work drops off the board after a year.

alter table public.projects add column if not exists closed_at date;

create or replace function public.project_closed_at()
returns trigger language plpgsql as $$
begin
  if new.status in ('complete', 'cancelled') then
    if tg_op = 'INSERT' or old.status is distinct from new.status then
      new.closed_at := coalesce(case when tg_op = 'UPDATE' and old.status in ('complete', 'cancelled') then old.closed_at end, (now() at time zone 'America/Vancouver')::date);
    end if;
  else
    new.closed_at := null;
  end if;
  return new;
end $$;

drop trigger if exists projects_closed_at on public.projects;
create trigger projects_closed_at before insert or update of status on public.projects
  for each row execute function public.project_closed_at();

-- Projects already complete count as closed on the day they were last changed.
update public.projects set closed_at = (updated_at at time zone 'America/Vancouver')::date
 where status in ('complete', 'cancelled') and closed_at is null;
