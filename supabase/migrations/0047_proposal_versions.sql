-- 0047_proposal_versions.sql
-- Every version of a proposal the client saw is kept.
--   * When a proposal goes to the client ("In with client"), a frozen copy of it is saved
--     as its current version (v1, v2, …).
--   * Taking a sent or declined proposal back to draft to revise it starts the next version.
-- A proposal also has a deadline: the date it's due to the client.

alter table public.proposals
  add column if not exists version  int  not null default 1,
  add column if not exists deadline date;

create table if not exists public.proposal_versions (
  id          uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals(id) on delete cascade,
  version     int  not null,
  snapshot    jsonb not null,
  sent_on     date,
  note        text,
  created_by  uuid references auth.users(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (proposal_id, version)
);
alter table public.proposal_versions enable row level security;
drop policy if exists proposal_versions_all on public.proposal_versions;
create policy proposal_versions_all on public.proposal_versions for all to authenticated using (true) with check (true);

-- revising a version the client has seen starts the next one
create or replace function public.proposals_next_version() returns trigger language plpgsql as $$
begin
  if new.status = 'draft' and old.status in ('sent', 'declined', 'accepted')
     and exists (select 1 from public.proposal_versions v where v.proposal_id = new.id and v.version = old.version) then
    new.version := old.version + 1;
  end if;
  return new;
end $$;
drop trigger if exists proposals_next_version on public.proposals;
create trigger proposals_next_version before update of status on public.proposals
  for each row execute function public.proposals_next_version();

-- what goes to the client is frozen as that version
create or replace function public.proposals_freeze_version() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('sent', 'accepted', 'declined') and (tg_op = 'INSERT' or old.status = 'draft') then
    insert into public.proposal_versions (proposal_id, version, snapshot, sent_on)
    values (new.id, new.version, to_jsonb(new), coalesce(new.sent_date, current_date))
    on conflict (proposal_id, version) do update set snapshot = excluded.snapshot, sent_on = excluded.sent_on;
  end if;
  return null;
end $$;
drop trigger if exists proposals_freeze_version on public.proposals;
create trigger proposals_freeze_version after insert or update of status on public.proposals
  for each row execute function public.proposals_freeze_version();

-- proposals already with the client: what they have now is version 1
insert into public.proposal_versions (proposal_id, version, snapshot, sent_on)
select p.id, p.version, to_jsonb(p), coalesce(p.sent_date, p.created_at::date)
  from public.proposals p
 where p.status in ('sent', 'accepted', 'declined')
on conflict (proposal_id, version) do nothing;
