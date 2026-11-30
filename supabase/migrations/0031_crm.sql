-- 0031_crm.sql
-- The client database, rebuilt on the Top Ten Regalia CRM: companies (clients) and the
-- people at them, an activity log on both, tasks, and a deals pipeline that leads into
-- proposals. Existing clients, contacts and notes carry over; nothing is invented.

/* ---------------- companies: more about each client ---------------- */

alter table public.clients
  add column if not exists client_status  text not null default 'Active',
  add column if not exists website        text,
  add column if not exists founded        text,
  add column if not exists about          text,
  add column if not exists last_contacted date;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'clients_client_status_check') then
    alter table public.clients add constraint clients_client_status_check
      check (client_status in ('Lead', 'Active', 'Customer', 'Inactive'));
  end if;
end $$;

-- A client the studio has done a project for is a customer; an archived one is inactive.
update public.clients c set client_status = 'Customer'
 where client_status = 'Active' and exists (select 1 from public.projects p where p.client_id = c.id);
update public.clients set client_status = 'Inactive' where status = 'archived';

/* ---------------- people: more about each contact ---------------- */

alter table public.client_contacts
  add column if not exists linkedin       text,
  add column if not exists prefer         text,   -- best way to reach
  add column if not exists source         text,   -- how we met
  add column if not exists about          text,
  add column if not exists last_contacted date;

/* ---------------- deals ---------------- */

create table if not exists public.deals (
  id             uuid primary key default gen_random_uuid(),
  title          text not null,
  client_id      uuid references public.clients(id) on delete cascade,
  contact_id     uuid references public.client_contacts(id) on delete set null,
  stage          text not null default 'Lead'
                   check (stage in ('Lead', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost')),
  value          numeric(12,2),
  expected_close date,
  proposal_id    uuid references public.proposals(id) on delete set null,
  notes          text,
  closed_at      date,
  created_by     uuid references auth.users(id) default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists deals_client_idx   on public.deals (client_id);
create index if not exists deals_proposal_idx on public.deals (proposal_id);

drop trigger if exists deals_set_updated_at on public.deals;
create trigger deals_set_updated_at before update on public.deals
  for each row execute function public.set_updated_at();

/* ---------------- activity ---------------- */

create table if not exists public.activities (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null default 'Note'
                check (kind in ('Note', 'Call', 'Email', 'Meeting', 'Update')),
  body        text not null default '',
  occurred_at timestamptz not null default now(),
  client_id   uuid references public.clients(id) on delete cascade,
  contact_id  uuid references public.client_contacts(id) on delete cascade,
  deal_id     uuid references public.deals(id) on delete cascade,
  created_by  uuid references auth.users(id) default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists activities_client_idx  on public.activities (client_id, occurred_at desc);
create index if not exists activities_contact_idx on public.activities (contact_id, occurred_at desc);
create index if not exists activities_deal_idx    on public.activities (deal_id, occurred_at desc);

-- A call, email or meeting is contact: it moves "last contacted" on the company and the
-- person. A note becomes the company's latest note, as client notes did.
create or replace function public.activity_touch()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.kind in ('Call', 'Email', 'Meeting') then
    update public.clients set last_contacted = greatest(coalesce(last_contacted, new.occurred_at::date), new.occurred_at::date)
     where id = new.client_id;
    update public.client_contacts set last_contacted = greatest(coalesce(last_contacted, new.occurred_at::date), new.occurred_at::date)
     where id = new.contact_id;
  end if;
  if new.kind <> 'Update' and new.client_id is not null and new.body <> '' then
    update public.clients set latest_note = new.body, latest_note_at = new.occurred_at
     where id = new.client_id and (latest_note_at is null or latest_note_at <= new.occurred_at);
  end if;
  return new;
end $$;

drop trigger if exists activities_touch on public.activities;
create trigger activities_touch after insert on public.activities
  for each row execute function public.activity_touch();

-- Client notes carry over as Note activity (once, however often this runs).
insert into public.activities (kind, body, occurred_at, client_id, created_by, created_at)
select 'Note', n.body, n.created_at, n.client_id, n.created_by, n.created_at
  from public.client_notes n
 where not exists (select 1 from public.activities a
                    where a.client_id = n.client_id and a.kind = 'Note'
                      and a.body = n.body and a.occurred_at = n.created_at);

/* ---------------- tasks ---------------- */

create table if not exists public.tasks (
  id          uuid primary key default gen_random_uuid(),
  title       text not null,
  due_date    date,
  done        boolean not null default false,
  done_at     timestamptz,
  client_id   uuid references public.clients(id) on delete cascade,
  contact_id  uuid references public.client_contacts(id) on delete set null,
  deal_id     uuid references public.deals(id) on delete set null,
  project_id  uuid references public.projects(id) on delete set null,
  assigned_to uuid references public.profiles(id) on delete set null default auth.uid(),
  notes       text,
  created_by  uuid references auth.users(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists tasks_open_idx   on public.tasks (done, due_date);
create index if not exists tasks_client_idx on public.tasks (client_id);

drop trigger if exists tasks_set_updated_at on public.tasks;
create trigger tasks_set_updated_at before update on public.tasks
  for each row execute function public.set_updated_at();

/* ---------------- a deal follows its proposal ---------------- */
-- Sent: the deal is at Proposal (unless it's further along). Accepted: Won. Declined: Lost.

create or replace function public.proposal_deal_stage()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'sent' then
      update public.deals set stage = 'Proposal' where proposal_id = new.id and stage in ('Lead', 'Qualified');
    elsif new.status = 'accepted' then
      update public.deals set stage = 'Won', closed_at = current_date where proposal_id = new.id and stage <> 'Won';
    elsif new.status = 'declined' then
      update public.deals set stage = 'Lost', closed_at = current_date where proposal_id = new.id and stage <> 'Lost';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists proposals_deal_stage on public.proposals;
create trigger proposals_deal_stage after update of status on public.proposals
  for each row execute function public.proposal_deal_stage();

/* ---------------- access ---------------- */

alter table public.deals      enable row level security;
alter table public.activities enable row level security;
alter table public.tasks      enable row level security;

drop policy if exists deals_all on public.deals;
create policy deals_all on public.deals for all to authenticated using (true) with check (true);
drop policy if exists activities_all on public.activities;
create policy activities_all on public.activities for all to authenticated using (true) with check (true);
drop policy if exists tasks_all on public.tasks;
create policy tasks_all on public.tasks for all to authenticated using (true) with check (true);
