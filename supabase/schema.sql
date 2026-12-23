-- ===== 0000_extensions.sql =====
-- 0000_extensions.sql
-- Run first. Enables the extensions the schema relies on.
-- Supabase projects already have most of these, but `create extension if not exists`
-- is safe to run repeatedly.

create extension if not exists pgcrypto;   -- gen_random_uuid()
create extension if not exists citext;     -- case-insensitive text (emails)

-- ===== 0001_core_schema.sql =====
-- 0001_core_schema.sql
-- Core tables for Phase 0 (settings + profiles) and Phase 1 (clients + projects).
-- Later phases add time_entries / invoices / proposals in their own migration files.

-- ---------------------------------------------------------------------------
-- shared trigger: keep updated_at current
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles  (one row per auth user, populated by trigger in 0002)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  email      text not null,
  full_name  text,
  role       text not null default 'member',   -- 'admin' | 'member' (unused in v1)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- app_settings  (single row, id = 1)
-- ---------------------------------------------------------------------------
create table if not exists public.app_settings (
  id                  int primary key default 1,
  business_name       text,
  address             text,
  email               text,
  phone               text,
  gst_number          text,
  pst_number          text,
  logo_url            text,
  tax_lines           jsonb not null default
                        '[{"label":"GST","rate":5,"enabled":true},
                          {"label":"PST","rate":7,"enabled":true}]'::jsonb,
  currency            text not null default 'CAD',
  default_hourly_rate numeric(10,2),
  job_seq_year        smallint not null default extract(year from now())::smallint,
  job_seq_next        int not null default 1,
  payment_terms       text,
  proposal_terms      text,
  updated_at          timestamptz not null default now(),
  constraint app_settings_singleton check (id = 1)
);

drop trigger if exists app_settings_set_updated_at on public.app_settings;
create trigger app_settings_set_updated_at
  before update on public.app_settings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- clients
-- ---------------------------------------------------------------------------
create table if not exists public.clients (
  id             uuid primary key default gen_random_uuid(),
  name           text not null,                   -- client / business name (primary identity)
  is_individual  boolean not null default false,  -- true => single contact = the person
  category_id    uuid,                            -- -> client_categories (FK added in 0012/0013)
  email          text,
  phone          text,
  street         text,
  city           text,
  province       text,
  postal_code    text,
  latest_note    text,                            -- denormalised newest client_notes entry
  latest_note_at timestamptz,
  default_rate   numeric(10,2),
  tags           text[] not null default '{}',
  status         text not null default 'active',  -- 'active' | 'archived'
  created_by     uuid references auth.users(id) default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists clients_status_idx on public.clients (status);

drop trigger if exists clients_set_updated_at on public.clients;
create trigger clients_set_updated_at
  before update on public.clients
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- projects
-- ---------------------------------------------------------------------------
create table if not exists public.projects (
  id           uuid primary key default gen_random_uuid(),
  number       text unique,                     -- job number YYNNN (trigger-assigned)
  next_invoice_seq int not null default 1,      -- per-project invoice counter
  client_id    uuid not null references public.clients(id) on delete restrict,
  title        text not null,
  description  text,
  scope        text not null default 'other',    -- 'landscape' | 'multimedia' | 'other'
  status       text not null default 'lead',
                 -- 'lead' | 'proposal' | 'active' | 'on_hold' | 'complete' | 'archived'
  start_date   date,
  due_date     date,
  budget       numeric(12,2),
  hourly_rate  numeric(10,2),                    -- null => inherit client / default
  deliverables jsonb not null default '[]'::jsonb,   -- [{label, done}]
  created_by   uuid references auth.users(id) default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists projects_client_id_idx on public.projects (client_id);
create index if not exists projects_status_idx    on public.projects (status);

drop trigger if exists projects_set_updated_at on public.projects;
create trigger projects_set_updated_at
  before update on public.projects
  for each row execute function public.set_updated_at();

-- ===== 0002_auth_domain_restriction.sql =====
-- 0002_auth_domain_restriction.sql
-- Enforce that only @tipolo.ca email addresses can create accounts, and mirror every
-- new auth user into public.profiles.
--
-- Client-side signup also checks the domain for a friendly message; this trigger is
-- the real gate (defense in depth) and cannot be bypassed.

-- ---------------------------------------------------------------------------
-- domain gate
-- ---------------------------------------------------------------------------
create or replace function public.enforce_email_domain()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if lower(coalesce(new.email, '')) not like '%@tipolo.ca' then
    raise exception 'TIPOLO_DOMAIN_ONLY: only @tipolo.ca email addresses may sign up'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_email_domain on auth.users;
create trigger enforce_email_domain
  before insert on auth.users
  for each row execute function public.enforce_email_domain();

-- ---------------------------------------------------------------------------
-- mirror auth.users -> public.profiles
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ===== 0003_rls_policies.sql =====
-- 0003_rls_policies.sql
-- Row-level security. v1 policy: any confirmed, logged-in user has full access to
-- business data. Structured as one policy per table so tightening to roles later is
-- a localized change.
--
-- profiles is slightly stricter: everyone can read, but a user can only update their
-- own row.

alter table public.profiles     enable row level security;
alter table public.app_settings enable row level security;
alter table public.clients      enable row level security;
alter table public.projects     enable row level security;

-- ---- profiles -------------------------------------------------------------
drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles
  for select to authenticated using (true);

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- ---- app_settings -------------------------------------------------------------
drop policy if exists app_settings_all on public.app_settings;
create policy app_settings_all on public.app_settings
  for all to authenticated using (true) with check (true);

-- ---- clients -------------------------------------------------------------
drop policy if exists clients_all on public.clients;
create policy clients_all on public.clients
  for all to authenticated using (true) with check (true);

-- ---- projects -------------------------------------------------------------
drop policy if exists projects_all on public.projects;
create policy projects_all on public.projects
  for all to authenticated using (true) with check (true);

-- ===== 0004_functions.sql =====
-- 0004_functions.sql
-- (Numbering functions moved to 0009_numbering.sql — job number YYNNN and
--  invoice number YYNNN-XX. This file is intentionally a no-op now; kept so the
--  migration sequence stays stable.)

select 1;

-- ===== 0005_seed_settings.sql =====
-- 0005_seed_settings.sql
-- Creates the single app_settings row. Tax lines pre-seeded for British Columbia
-- (5% GST + 7% PST). Business fields are left blank for Jim to fill in Settings.

insert into public.app_settings (id, currency, tax_lines, payment_terms, proposal_terms)
values (
  1,
  'CAD',
  '[{"label":"GST","rate":5,"enabled":true},
    {"label":"PST","rate":7,"enabled":true}]'::jsonb,
  'Payment due within 30 days of the invoice date. Please make cheques payable to '
    || 'Tipolo Design Studio or e-transfer to accounts@tipolo.ca.',
  'This proposal is valid for 30 days from the date above. A 50% deposit is required '
    || 'to reserve project time; the balance is invoiced on completion.'
)
on conflict (id) do nothing;

-- ===== 0006_time_entries.sql =====
-- 0006_time_entries.sql  (Phase 2)
-- Timesheet entries. Additive — safe to run on an existing database.

create table if not exists public.time_entries (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  entry_date  date not null default current_date,
  description text,
  minutes     int not null default 0 check (minutes >= 0),
  billable    boolean not null default true,
  rate        numeric(10,2),            -- snapshot of the effective rate when logged
  invoice_id  uuid,                     -- set when billed (FK added in Phase 3)
  created_by  uuid references auth.users(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists time_entries_project_idx  on public.time_entries (project_id);
create index if not exists time_entries_date_idx     on public.time_entries (entry_date);
create index if not exists time_entries_invoice_idx  on public.time_entries (invoice_id);
create index if not exists time_entries_created_by_idx on public.time_entries (created_by);

drop trigger if exists time_entries_set_updated_at on public.time_entries;
create trigger time_entries_set_updated_at
  before update on public.time_entries
  for each row execute function public.set_updated_at();

alter table public.time_entries enable row level security;

drop policy if exists time_entries_all on public.time_entries;
create policy time_entries_all on public.time_entries
  for all to authenticated using (true) with check (true);

-- ===== 0007_clients_contact.sql =====
-- 0007_clients_contact.sql  (Phase 1 revision)
-- Clients are primarily businesses. `name` now holds the CLIENT / business name
-- (what projects link to and what lists show). `contact_name` is the individual to
-- deal with. For an individual client with no business, the UI keeps name = contact_name
-- and sets is_individual = true.
--
-- Safe to run on a fresh database (where 0001 already created the new shape and the
-- old `company` column never existed) or on the earlier schema.

alter table public.clients add column if not exists contact_name text;
alter table public.clients add column if not exists is_individual boolean not null default false;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'clients' and column_name = 'company'
  ) then
    -- old shape: name = person, company = business -> flip
    update public.clients
       set contact_name = name,
           name         = company
     where company is not null and btrim(company) <> '';

    update public.clients
       set is_individual = true,
           contact_name  = coalesce(contact_name, name)
     where company is null or btrim(company) = '';

    alter table public.clients drop column company;
  end if;
end $$;

-- ===== 0008_client_address.sql =====
-- 0008_client_address.sql  (Phase 1 revision)
-- Structured address on clients: street / city / province / postal_code, replacing the
-- old single-line `address` text. Safe to run on a fresh DB or the earlier schema.

alter table public.clients add column if not exists street       text;
alter table public.clients add column if not exists city         text;
alter table public.clients add column if not exists province     text;
alter table public.clients add column if not exists postal_code  text;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'clients' and column_name = 'address'
  ) then
    update public.clients
       set street = address
     where address is not null and btrim(address) <> '' and street is null;
    alter table public.clients drop column address;
  end if;
end $$;

-- ===== 0009_numbering.sql =====
-- 0009_numbering.sql  (Phase 3 — job / invoice numbering)
--
-- Job number   YYNNN     e.g. 25001  (2-digit year + 3-digit sequence, resets each year)
--   - assigned to a project on creation, or to a proposal on creation (Phase 4)
--   - a proposal that converts to a project hands its number to the project
-- Invoice number  YYNNN-XX   e.g. 25001-01  (parent project's number + 2-digit
--   per-project sequence, starting at 01)

-- ---- app_settings: swap the old prefix/seq columns for the job sequence ----
alter table public.app_settings add column if not exists job_seq_year smallint
  not null default extract(year from now())::smallint;
alter table public.app_settings add column if not exists job_seq_next int
  not null default 1;

alter table public.app_settings drop column if exists invoice_prefix;
alter table public.app_settings drop column if exists invoice_year_reset;
alter table public.app_settings drop column if exists invoice_next_seq;

-- ---- projects: job number + per-project invoice counter ----
alter table public.projects add column if not exists number text;
alter table public.projects add column if not exists next_invoice_seq int not null default 1;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'projects_number_key') then
    alter table public.projects add constraint projects_number_key unique (number);
  end if;
end $$;

-- ---- next_job_number(): YYNNN, resets when the calendar year rolls over ----
create or replace function public.next_job_number()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  s   public.app_settings%rowtype;
  yr  smallint := extract(year from now())::smallint;
  seq int;
begin
  select * into s from public.app_settings where id = 1 for update;
  if not found then raise exception 'app_settings row is missing'; end if;

  if s.job_seq_year <> yr then
    update public.app_settings set job_seq_year = yr, job_seq_next = 2 where id = 1;
    seq := 1;
  else
    seq := s.job_seq_next;
    update public.app_settings set job_seq_next = seq + 1 where id = 1;
  end if;

  return to_char(now(), 'YY') || lpad(seq::text, 3, '0');
end;
$$;
grant execute on function public.next_job_number() to authenticated;

-- ---- assign a job number to every project that lacks one ----
create or replace function public.projects_set_number()
returns trigger
language plpgsql
as $$
begin
  if new.number is null or btrim(new.number) = '' then
    new.number := public.next_job_number();
  end if;
  return new;
end;
$$;

drop trigger if exists projects_set_number on public.projects;
create trigger projects_set_number
  before insert on public.projects
  for each row execute function public.projects_set_number();

-- backfill existing rows (deterministic order by creation)
do $$
declare r record;
begin
  for r in select id from public.projects where number is null order by created_at loop
    update public.projects set number = public.next_job_number() where id = r.id;
  end loop;
end $$;

-- ---- next_invoice_number(project): YYNNN-XX ----
drop function if exists public.next_invoice_number();
create or replace function public.next_invoice_number(p_project_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  p   public.projects%rowtype;
  seq int;
begin
  select * into p from public.projects where id = p_project_id for update;
  if not found then raise exception 'project not found'; end if;
  if p.number is null then raise exception 'project has no job number'; end if;

  seq := p.next_invoice_seq;
  update public.projects set next_invoice_seq = seq + 1 where id = p_project_id;

  return p.number || '-' || lpad(seq::text, 2, '0');
end;
$$;
grant execute on function public.next_invoice_number(uuid) to authenticated;

-- ===== 0010_invoices.sql =====
-- 0010_invoices.sql  (Phase 3)
-- One invoice belongs to one project. Number YYNNN-XX assigned on finalize.

create table if not exists public.invoices (
  id             uuid primary key default gen_random_uuid(),
  number         text unique,                       -- null while draft
  project_id     uuid not null references public.projects(id) on delete restrict,
  issue_date     date not null default current_date,
  due_date       date,
  line_items     jsonb not null default '[]'::jsonb,
    -- [{ description, qty, unit_price, kind:'time'|'fixed', source_time_entry_ids:[uuid] }]
  tax_lines      jsonb not null default '[]'::jsonb, -- [{ label, rate, amount }] snapshot
  subtotal       numeric(12,2) not null default 0,
  tax_total      numeric(12,2) not null default 0,
  total          numeric(12,2) not null default 0,
  notes          text,
  status         text not null default 'draft',     -- 'draft' | 'sent' | 'paid'
  sent_date      date,
  paid_date      date,
  payment_method text,
  created_by     uuid references auth.users(id) default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists invoices_project_idx on public.invoices (project_id);
create index if not exists invoices_status_idx  on public.invoices (status);

drop trigger if exists invoices_set_updated_at on public.invoices;
create trigger invoices_set_updated_at
  before update on public.invoices
  for each row execute function public.set_updated_at();

alter table public.invoices enable row level security;
drop policy if exists invoices_all on public.invoices;
create policy invoices_all on public.invoices
  for all to authenticated using (true) with check (true);

-- deferred FK from 0006: releasing time entries when an invoice is deleted
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'time_entries_invoice_fk') then
    alter table public.time_entries
      add constraint time_entries_invoice_fk
      foreign key (invoice_id) references public.invoices(id) on delete set null;
  end if;
end $$;

-- ===== 0011_proposals.sql =====
-- 0011_proposals.sql  (Phase 4)
-- Proposals are the entry point for all work: a project only exists as a converted
-- proposal, and inherits the proposal's job number (YYNNN).

create table if not exists public.proposal_templates (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null,
  sections           jsonb not null default '[]'::jsonb,  -- [{heading, body}] with {{tokens}}
  default_line_items jsonb not null default '[]'::jsonb,   -- [{description, qty, unit_price}]
  created_by         uuid references auth.users(id) default auth.uid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

drop trigger if exists proposal_templates_set_updated_at on public.proposal_templates;
create trigger proposal_templates_set_updated_at
  before update on public.proposal_templates
  for each row execute function public.set_updated_at();

create table if not exists public.proposals (
  id                   uuid primary key default gen_random_uuid(),
  number               text unique,                       -- YYNNN (trigger-assigned)
  template_id          uuid references public.proposal_templates(id) on delete set null,
  client_id            uuid not null references public.clients(id) on delete restrict,
  title                text not null,
  project_scope        text not null default 'other',     -- landscape | multimedia | other
  sections             jsonb not null default '[]'::jsonb, -- resolved + editable [{heading, body}]
  line_items           jsonb not null default '[]'::jsonb, -- [{description, qty, unit_price}]
  subtotal             numeric(12,2) not null default 0,
  valid_until          date,
  status               text not null default 'draft',      -- draft | sent | accepted | declined
  sent_date            date,
  decided_date         date,
  converted_project_id uuid references public.projects(id) on delete set null,
  created_by           uuid references auth.users(id) default auth.uid(),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create index if not exists proposals_client_idx on public.proposals (client_id);
create index if not exists proposals_status_idx on public.proposals (status);

drop trigger if exists proposals_set_updated_at on public.proposals;
create trigger proposals_set_updated_at
  before update on public.proposals
  for each row execute function public.set_updated_at();

-- job number on insert (same rule as projects; a proposal reserves the number when created)
create or replace function public.proposals_set_number()
returns trigger
language plpgsql
as $$
begin
  if new.number is null or btrim(new.number) = '' then
    new.number := public.next_job_number();
  end if;
  return new;
end;
$$;

drop trigger if exists proposals_set_number on public.proposals;
create trigger proposals_set_number
  before insert on public.proposals
  for each row execute function public.proposals_set_number();

alter table public.proposal_templates enable row level security;
alter table public.proposals          enable row level security;

drop policy if exists proposal_templates_all on public.proposal_templates;
create policy proposal_templates_all on public.proposal_templates
  for all to authenticated using (true) with check (true);

drop policy if exists proposals_all on public.proposals;
create policy proposals_all on public.proposals
  for all to authenticated using (true) with check (true);

-- ===== 0012_contacts_categories.sql =====
-- 0012_contacts_categories.sql  (Phase 1 revision)
-- Multiple contacts per client; a managed list of client categories.

-- ---- client categories (managed list, edited in Settings) ----
create table if not exists public.client_categories (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

insert into public.client_categories (name, sort_order) values
  ('Contractor', 1), ('Real Estate', 2), ('Owner', 3),
  ('Architect', 4), ('Designer', 5), ('Municipality', 6), ('Other', 99)
on conflict (name) do nothing;

-- (single category_id lives on clients from 0001 / 0013; earlier revisions of this
--  migration added a category_ids[] array here — 0013 collapses it if present)

-- ---- client contacts ----
create table if not exists public.client_contacts (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.clients(id) on delete cascade,
  name       text not null,
  title      text,
  email      text,
  phone      text,
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists client_contacts_client_idx on public.client_contacts (client_id);

drop trigger if exists client_contacts_set_updated_at on public.client_contacts;
create trigger client_contacts_set_updated_at
  before update on public.client_contacts
  for each row execute function public.set_updated_at();

-- migrate the old single contact_name (and the person for individual clients) into a
-- primary contact row
do $$
declare c record;
begin
  for c in select id, name, contact_name, is_individual, email, phone
             from public.clients loop
    if not exists (select 1 from public.client_contacts where client_id = c.id) then
      if c.is_individual then
        insert into public.client_contacts (client_id, name, email, phone, is_primary)
        values (c.id, c.name, c.email, c.phone, true);
      elsif c.contact_name is not null and btrim(c.contact_name) <> '' then
        insert into public.client_contacts (client_id, name, email, phone, is_primary)
        values (c.id, c.contact_name, c.email, c.phone, true);
      end if;
    end if;
  end loop;
end $$;

alter table public.clients drop column if exists contact_name;

-- ---- project-level contact override ----
alter table public.projects
  add column if not exists contact_id uuid references public.client_contacts(id) on delete set null;

-- ---- RLS ----
alter table public.client_categories enable row level security;
alter table public.client_contacts   enable row level security;

drop policy if exists client_categories_all on public.client_categories;
create policy client_categories_all on public.client_categories
  for all to authenticated using (true) with check (true);

drop policy if exists client_contacts_all on public.client_contacts;
create policy client_contacts_all on public.client_contacts
  for all to authenticated using (true) with check (true);

-- ===== 0013_client_notes_category.sql =====
-- 0013_client_notes_category.sql  (Phase 1 revision — CRM)
-- One category per client (was a multi-value array). Notes become a dated timeline:
-- each edit is a new entry, older entries are the client's history/archive.

-- ---- single category ----
alter table public.clients add column if not exists category_id uuid;

-- ensure the FK exists (the column may have been created without it in 0001)
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'clients_category_id_fkey') then
    alter table public.clients
      add constraint clients_category_id_fkey
      foreign key (category_id) references public.client_categories(id) on delete set null;
  end if;
end $$;

do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema='public' and table_name='clients' and column_name='category_ids') then
    update public.clients
       set category_id = category_ids[1]
     where category_id is null and array_length(category_ids, 1) >= 1;
    alter table public.clients drop column category_ids;
  end if;
end $$;

-- ---- notes timeline ----
create table if not exists public.client_notes (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.clients(id) on delete cascade,
  body       text not null,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists client_notes_client_idx on public.client_notes (client_id, created_at desc);

alter table public.clients add column if not exists latest_note    text;
alter table public.clients add column if not exists latest_note_at timestamptz;

-- keep the denormalised "latest note" on clients current (fast list rendering)
create or replace function public.client_notes_touch()
returns trigger language plpgsql as $$
begin
  update public.clients
     set latest_note = new.body, latest_note_at = new.created_at
   where id = new.client_id;
  return new;
end;
$$;
drop trigger if exists client_notes_touch on public.client_notes;
create trigger client_notes_touch
  after insert on public.client_notes
  for each row execute function public.client_notes_touch();

-- migrate any existing free-text notes into the timeline
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema='public' and table_name='clients' and column_name='notes') then
    insert into public.client_notes (client_id, body, created_at)
    select id, notes, coalesce(updated_at, now())
      from public.clients
     where notes is not null and btrim(notes) <> '';
    alter table public.clients drop column notes;
  end if;
end $$;

alter table public.client_notes enable row level security;
drop policy if exists client_notes_all on public.client_notes;
create policy client_notes_all on public.client_notes
  for all to authenticated using (true) with check (true);

-- ===== 0014_expenses.sql =====
-- 0014_expenses.sql  (Phase 5)
-- Project and business expenses. Billable expenses can be pulled onto a project's
-- invoice (with optional markup), like unbilled time.

create table if not exists public.expense_categories (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

insert into public.expense_categories (name, sort_order) values
  ('Materials', 1), ('Subcontractor', 2), ('Travel / mileage', 3), ('Meals', 4),
  ('Software', 5), ('Equipment', 6), ('Permits & fees', 7), ('Printing', 8), ('Other', 99)
on conflict (name) do nothing;

create table if not exists public.expenses (
  id             uuid primary key default gen_random_uuid(),
  expense_date   date not null default current_date,
  vendor         text,
  category_id    uuid references public.expense_categories(id) on delete set null,
  amount         numeric(12,2) not null default 0,   -- total, tax included
  tax_amount     numeric(12,2) not null default 0,   -- tax portion (for ITC tracking)
  project_id     uuid references public.projects(id) on delete set null,
  billable       boolean not null default false,
  markup_pct     numeric(6,2) not null default 0,    -- applied when billed
  payment_method text,
  notes          text,
  receipt_url    text,
  invoice_id     uuid references public.invoices(id) on delete set null,  -- set when billed
  created_by     uuid references auth.users(id) default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists expenses_project_idx  on public.expenses (project_id);
create index if not exists expenses_date_idx     on public.expenses (expense_date);
create index if not exists expenses_category_idx on public.expenses (category_id);
create index if not exists expenses_invoice_idx  on public.expenses (invoice_id);

drop trigger if exists expenses_set_updated_at on public.expenses;
create trigger expenses_set_updated_at
  before update on public.expenses
  for each row execute function public.set_updated_at();

alter table public.expense_categories enable row level security;
alter table public.expenses           enable row level security;

drop policy if exists expense_categories_all on public.expense_categories;
create policy expense_categories_all on public.expense_categories
  for all to authenticated using (true) with check (true);

drop policy if exists expenses_all on public.expenses;
create policy expenses_all on public.expenses
  for all to authenticated using (true) with check (true);

-- ===== 0015_storage_policies.sql =====
-- 0015_storage_policies.sql  (Phase 5)
-- Storage access for the app's buckets. Uploads/edits/deletes are limited to
-- authenticated (@tipolo.ca) users. `receipts` should be a PRIVATE bucket — the app
-- serves each receipt through a short-lived signed URL, so reads are gated too.
-- `branding` (the logo) is a public bucket, so its reads stay open.

-- receipts: authenticated-only for everything
drop policy if exists "receipts read"   on storage.objects;
drop policy if exists "receipts insert" on storage.objects;
drop policy if exists "receipts update" on storage.objects;
drop policy if exists "receipts delete" on storage.objects;

create policy "receipts read"   on storage.objects for select to authenticated
  using (bucket_id = 'receipts');
create policy "receipts insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts');
create policy "receipts update" on storage.objects for update to authenticated
  using (bucket_id = 'receipts');
create policy "receipts delete" on storage.objects for delete to authenticated
  using (bucket_id = 'receipts');

-- branding: authenticated write, public read (bucket is public)
drop policy if exists "branding insert" on storage.objects;
drop policy if exists "branding update" on storage.objects;
drop policy if exists "branding delete" on storage.objects;

create policy "branding insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'branding');
create policy "branding update" on storage.objects for update to authenticated
  using (bucket_id = 'branding');
create policy "branding delete" on storage.objects for delete to authenticated
  using (bucket_id = 'branding');

-- ===== 0016_proposal_source.sql =====
-- 0016_proposal_source.sql  (PDF import)
-- Keeps the originating PDF alongside a proposal that was imported from one.
-- `source_pdf_path` stores the object PATH inside the private `proposal-sources`
-- bucket; the app opens it through a short-lived signed URL.

alter table public.proposals
  add column if not exists source_pdf_path text;

-- Private bucket for the uploaded originals (created here so there's no dashboard step).
insert into storage.buckets (id, name, public)
values ('proposal-sources', 'proposal-sources', false)
on conflict (id) do nothing;

drop policy if exists "proposal sources read"   on storage.objects;
drop policy if exists "proposal sources insert" on storage.objects;
drop policy if exists "proposal sources update" on storage.objects;
drop policy if exists "proposal sources delete" on storage.objects;

create policy "proposal sources read"   on storage.objects for select to authenticated
  using (bucket_id = 'proposal-sources');
create policy "proposal sources insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'proposal-sources');
create policy "proposal sources update" on storage.objects for update to authenticated
  using (bucket_id = 'proposal-sources');
create policy "proposal sources delete" on storage.objects for delete to authenticated
  using (bucket_id = 'proposal-sources');

-- ===== 0017_signature.sql =====
-- 0017: the signature image that sits between "Sincerely," and the name on a proposal's
-- cover letter. Stored in the same public `branding` bucket as the logo.
alter table public.app_settings add column if not exists signature_url text;

-- ===== 0018_branding_select.sql =====
-- 0018: let the app list and delete files in the `branding` bucket.
--
-- 0015 gave `branding` insert / update / delete policies but no select. Storage resolves
-- a row before it deletes or lists it, so without select both silently match nothing:
-- .remove() returns success with an empty array and the file stays. Public *reads* work
-- regardless (the bucket is public) — this policy is only for the signed-in app.
drop policy if exists "branding select" on storage.objects;

create policy "branding select" on storage.objects for select to authenticated
  using (bucket_id = 'branding');

-- ===== 0019_day_rate.sql =====
-- 0019: day rate for the proposal's "Hourly Rate" block.
-- Left null it is worked out as the hourly rate x 8; set it to override that.
alter table public.app_settings add column if not exists default_day_rate numeric(10,2);

-- ===== 0020_invoice_document.sql =====
-- 0020 — the invoice as a document
--
-- Invoices are progress bills against a project's budget: each line carries the budget
-- agreed in the proposal, what earlier invoices already drew against it, and what this
-- one draws. Only the current column is typed; the rest is arithmetic.
--
-- Also widens the invoice sequence to three digits — YYNNN-XXX, from 001 — and pads
-- the numbers already issued so old and new sort together.

alter table public.invoices
  add column if not exists progress_lines jsonb not null default '[]'::jsonb,
    -- [{ id, description, budget, amount, source_time_entry_ids[], source_expense_ids[] }]
    --   budget  agreed fee for the line, snapshotted when the invoice is drafted
    --   amount  this invoice's draw ("Current Invoice"); previous draws are summed
    --           from the project's earlier invoices at render time
  add column if not exists sections jsonb not null default '[]'::jsonb,
    -- the editable document blocks: Invoice Details heading, Payment Information, …
  add column if not exists prepared_by text,
  add column if not exists apply_taxes boolean not null default true;

-- ---- invoice numbers: YYNNN-XXX ----
create or replace function public.next_invoice_number(p_project_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  p   public.projects%rowtype;
  seq int;
begin
  select * into p from public.projects where id = p_project_id for update;
  if not found then raise exception 'project not found'; end if;
  if p.number is null then raise exception 'project has no job number'; end if;

  seq := p.next_invoice_seq;
  update public.projects set next_invoice_seq = seq + 1 where id = p_project_id;

  return p.number || '-' || lpad(seq::text, 3, '0');
end;
$$;
grant execute on function public.next_invoice_number(uuid) to authenticated;

-- Numbers issued under the two-digit scheme: 26102-01 -> 26102-001.
update public.invoices
   set number = regexp_replace(number, '-([0-9]{2})$', '-0\1')
 where number ~ '-[0-9]{2}$';

-- ===== 0021_tiers_and_numbering.sql =====
-- 0021 — staff rate tiers, day length, and the yearly numbering rule
--
-- Rates: one default hourly rate becomes a managed list of staff tiers, one of which is
-- the default. A day is a number of hours (8 unless changed), so the day rate is always
-- the hourly rate times that — there is no separate figure to keep in step.
--
-- Numbering: the sequence year follows the calendar and is no longer typed. On the
-- first job number drawn in a new year the count restarts at the client-work floor
-- (101), leaving YY001-YY100 for the studio's own work, and YY001 is created as the
-- year's internal project.

/* ---------------- staff rate tiers ---------------- */

create table if not exists public.staff_tiers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  hourly_rate numeric(10,2),
  is_default  boolean not null default false,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Exactly one tier can be the default; it is the rate a proposal quotes and the one a
-- project falls back to.
create unique index if not exists staff_tiers_one_default
  on public.staff_tiers (is_default) where is_default;

drop trigger if exists staff_tiers_set_updated_at on public.staff_tiers;
create trigger staff_tiers_set_updated_at
  before update on public.staff_tiers
  for each row execute function public.set_updated_at();

alter table public.staff_tiers enable row level security;
drop policy if exists staff_tiers_all on public.staff_tiers;
create policy staff_tiers_all on public.staff_tiers
  for all to authenticated using (true) with check (true);

-- Carry the single rate over as the first tier, so nothing changes on the page.
insert into public.staff_tiers (name, hourly_rate, is_default, sort_order)
select 'Principal Designer', s.default_hourly_rate, true, 0
  from public.app_settings s
 where s.id = 1
   and not exists (select 1 from public.staff_tiers);

/* ---------------- settings ---------------- */

alter table public.app_settings
  -- A day's length, so the day rate is the hourly rate times this.
  add column if not exists hours_per_day numeric(4,2) not null default 8,
  -- Where client numbering starts each year; below it is the studio's own work.
  add column if not exists job_seq_start int not null default 101;

-- Superseded: the rate lives on the tiers, the day rate is worked out from hours_per_day.
alter table public.app_settings drop column if exists default_hourly_rate;
alter table public.app_settings drop column if exists default_day_rate;

-- Never below the floor, whatever the counter was left at.
update public.app_settings
   set job_seq_next = greatest(job_seq_next, job_seq_start)
 where id = 1;

/* ---------------- the studio's own client ---------------- */

alter table public.clients
  add column if not exists is_internal boolean not null default false;

/* ---------------- numbering ---------------- */

-- YYNNN. The year follows the calendar; a rollover restarts the count at the client
-- floor, and YY001..YY100 stay with the studio.
create or replace function public.next_job_number()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  s   public.app_settings%rowtype;
  yr  smallint := extract(year from now())::smallint;
  seq int;
begin
  select * into s from public.app_settings where id = 1 for update;
  if not found then raise exception 'app_settings row is missing'; end if;

  if s.job_seq_year <> yr then
    update public.app_settings
       set job_seq_year = yr, job_seq_next = s.job_seq_start + 1
     where id = 1;
    seq := s.job_seq_start;
  else
    seq := greatest(s.job_seq_next, s.job_seq_start);
    update public.app_settings set job_seq_next = seq + 1 where id = 1;
  end if;

  return to_char(now(), 'YY') || lpad(seq::text, 3, '0');
end;
$$;
grant execute on function public.next_job_number() to authenticated;

-- The year's internal project, YY001. Idempotent: calling it twice in a year is a
-- no-op, so the app can call it on every sign-in and the rollover needs no scheduler.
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

  insert into public.projects (number, client_id, title, scope, status, start_date)
       values (num, cid, 'Studio Internal ' || to_char(now(), 'YYYY'), 'other', 'active',
               date_trunc('year', now())::date)
    returning id into pid;
  return pid;
end;
$$;
grant execute on function public.ensure_internal_project() to authenticated;

-- This year's, now.
select public.ensure_internal_project();

-- ===== 0022_project_source_pdf.sql =====
-- 0022 — the original PDF follows a proposal into its project
--
-- A proposal imported for its phases and fees only leaves its wording in the PDF, so
-- the PDF has to stay reachable once the proposal becomes a project.

alter table public.projects
  add column if not exists source_pdf_path text;

-- Projects already converted from an imported proposal: carry the PDF across.
update public.projects p
   set source_pdf_path = pr.source_pdf_path
  from public.proposals pr
 where pr.converted_project_id = p.id
   and pr.source_pdf_path is not null
   and p.source_pdf_path is null;

-- ===== 0023_proposal_revisions.sql =====
-- 0023 — a proposal's revision history
--
-- Hand-written entries, not automatic snapshots: a date and what changed, the way a
-- revision block on a drawing set reads. Editable and deletable, because a log nobody
-- can correct stops being kept.

create table if not exists public.proposal_revisions (
  id          uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals(id) on delete cascade,
  revised_on  date not null default current_date,
  note        text,
  created_by  uuid references auth.users(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists proposal_revisions_proposal
  on public.proposal_revisions (proposal_id, revised_on desc, created_at desc);

drop trigger if exists proposal_revisions_set_updated_at on public.proposal_revisions;
create trigger proposal_revisions_set_updated_at
  before update on public.proposal_revisions
  for each row execute function public.set_updated_at();

alter table public.proposal_revisions enable row level security;
drop policy if exists proposal_revisions_all on public.proposal_revisions;
create policy proposal_revisions_all on public.proposal_revisions
  for all to authenticated using (true) with check (true);

-- ===== 0024_proposal_doc_mode.sql =====
-- 0024 — a proposal is either built here or it is a PDF
--
-- A proposal imported from a finished PDF is not a document to rebuild: the PDF is the
-- document. The portal only wants the client and the fee schedule out of it, so those
-- can drive the project, its budget and its invoices.
--
--   'builder'  written in the proposal builder; sections are the document
--   'pdf'      the attached PDF is the document; sections are unused

alter table public.proposals
  add column if not exists doc_mode text not null default 'builder';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'proposals_doc_mode_check') then
    alter table public.proposals
      add constraint proposals_doc_mode_check check (doc_mode in ('builder', 'pdf'));
  end if;
end $$;

-- Proposals already imported from a PDF that were never written in the builder.
update public.proposals
   set doc_mode = 'pdf'
 where source_pdf_path is not null
   and doc_mode = 'builder'
   and coalesce(jsonb_array_length(sections), 0) = 0;

-- ===== 0025_books.sql =====
-- 0025_books.sql
-- The Income & Expense Tracker, in the portal. Expenses gain a description and a
-- receipt that lives in Google Drive; income is a new table that paid invoices fill in
-- on their own; fixed costs are a small yearly list. Every change stamps
-- app_settings.books_changed_at so the page can tell when the Excel copy in Drive is
-- behind.

/* ---- expense categories: the tracker's list ---- */
insert into public.expense_categories (name, sort_order) values
  ('Permits & Licenses', 1), ('Payroll', 2), ('Employee Benefit', 3),
  ('Equipment & Tools', 4), ('Software & Subscription', 5), ('Marketing', 6),
  ('Vehicle & Travel', 7), ('Office Supplies', 8), ('Client Entertainment', 9),
  ('Membership & Professional Fees', 10), ('Rent & Utilities', 11), ('Insurance', 12),
  ('Other', 99)
on conflict (name) do update set sort_order = excluded.sort_order;

-- the portal's original starter list goes, unless something already uses it
delete from public.expense_categories c
 where c.name in ('Materials', 'Subcontractor', 'Travel / mileage', 'Meals', 'Software',
                  'Equipment', 'Permits & fees', 'Printing')
   and not exists (select 1 from public.expenses e where e.category_id = c.id);

/* ---- expenses ---- */
alter table public.expenses
  add column if not exists description      text,
  add column if not exists receipt_drive_id  text,
  add column if not exists receipt_drive_url text,
  add column if not exists receipt_name      text;

update public.expenses set description = vendor
 where description is null and vendor is not null;

/* ---- income ---- */
create table if not exists public.income (
  id             uuid primary key default gen_random_uuid(),
  income_date    date not null default current_date,
  client_id      uuid references public.clients(id) on delete set null,
  project_id     uuid references public.projects(id) on delete set null,
  description    text,
  amount         numeric(12,2) not null default 0,
  payment_method text,
  invoice_id     uuid unique references public.invoices(id) on delete set null,
  created_by     uuid references auth.users(id) default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists income_date_idx on public.income (income_date);

drop trigger if exists income_set_updated_at on public.income;
create trigger income_set_updated_at
  before update on public.income
  for each row execute function public.set_updated_at();

alter table public.income enable row level security;
drop policy if exists income_all on public.income;
create policy income_all on public.income
  for all to authenticated using (true) with check (true);

/* ---- fixed costs ---- */
create table if not exists public.fixed_costs (
  id          uuid primary key default gen_random_uuid(),
  item        text not null default '',
  category_id uuid references public.expense_categories(id) on delete set null,
  annual_cost numeric(12,2) not null default 0,
  notes       text,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

drop trigger if exists fixed_costs_set_updated_at on public.fixed_costs;
create trigger fixed_costs_set_updated_at
  before update on public.fixed_costs
  for each row execute function public.set_updated_at();

alter table public.fixed_costs enable row level security;
drop policy if exists fixed_costs_all on public.fixed_costs;
create policy fixed_costs_all on public.fixed_costs
  for all to authenticated using (true) with check (true);

/* ---- settings: payment methods, Drive locations, sync stamps ---- */
alter table public.app_settings
  add column if not exists expense_payment_methods jsonb not null default
    '["Tipolo Credit Card","Personal Credit Card","Cash","E-transfer","Cheque"]'::jsonb,
  add column if not exists income_payment_methods jsonb not null default
    '["Business card","Personal card","Cash","E-transfer","Cheque"]'::jsonb,
  add column if not exists drive_folder_id          text,   -- Accounting
  add column if not exists drive_receipts_folder_id text,   -- Accounting/Receipts
  add column if not exists drive_tracker_file_id    text,   -- the .xlsx
  add column if not exists books_changed_at  timestamptz not null default now(),
  add column if not exists tracker_synced_at timestamptz;

/* ---- a paid invoice is income ----
   Marking an invoice paid adds its income row; taking it back to unpaid removes it.
   Only the transition writes, so a description edited on the Income tab stays edited. */
create or replace function public.invoice_income()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'paid' and (tg_op = 'INSERT' or old.status is distinct from 'paid') then
    insert into public.income (income_date, client_id, project_id, description, amount,
                               payment_method, invoice_id, created_by)
    select coalesce(new.paid_date, current_date), p.client_id, new.project_id,
           p.title, new.total, new.payment_method, new.id, auth.uid()
      from public.projects p where p.id = new.project_id
    on conflict (invoice_id) do nothing;
  elsif tg_op = 'UPDATE' and old.status = 'paid' and new.status is distinct from 'paid' then
    delete from public.income where invoice_id = new.id;
  end if;
  return new;
end $$;

drop trigger if exists invoices_income on public.invoices;
create trigger invoices_income
  after insert or update of status on public.invoices
  for each row execute function public.invoice_income();

-- invoices already paid before this migration
insert into public.income (income_date, client_id, project_id, description, amount,
                           payment_method, invoice_id, created_by)
select coalesce(i.paid_date, i.issue_date), p.client_id, i.project_id, p.title, i.total,
       i.payment_method, i.id, i.created_by
  from public.invoices i join public.projects p on p.id = i.project_id
 where i.status = 'paid'
on conflict (invoice_id) do nothing;

/* ---- anything in the books changed → the Excel copy is behind ---- */
create or replace function public.touch_books()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.app_settings set books_changed_at = now() where id = 1;
  return null;
end $$;

drop trigger if exists expenses_touch_books on public.expenses;
create trigger expenses_touch_books after insert or update or delete on public.expenses
  for each statement execute function public.touch_books();
drop trigger if exists income_touch_books on public.income;
create trigger income_touch_books after insert or update or delete on public.income
  for each statement execute function public.touch_books();
drop trigger if exists fixed_costs_touch_books on public.fixed_costs;
create trigger fixed_costs_touch_books after insert or update or delete on public.fixed_costs
  for each statement execute function public.touch_books();
drop trigger if exists expense_categories_touch_books on public.expense_categories;
create trigger expense_categories_touch_books after insert or update or delete on public.expense_categories
  for each statement execute function public.touch_books();

-- ===== 0026_drive_folders.sql =====
-- 0026_drive_folders.sql
-- Where the studio's own filing lives in Google Drive, so the portal can read
-- 05_Proposals and 06_Projects and offer to bring what's there into the portal.
-- Nothing is written to Drive by this: the importer only reads those folders.

alter table public.app_settings
  add column if not exists drive_proposals_folder_id text,   -- 05_Proposals
  add column if not exists drive_projects_folder_id  text;   -- 06_Projects

-- ===== 0027_invoice_pdf.sql =====
-- 0027_invoice_pdf.sql
-- Invoices already filed in Google Drive (06_Projects/<job>/00_Administrative/Invoice/…)
-- can be brought into the portal like proposals: an invoice can be one built here, or a
-- PDF that is the invoice. Either kind can point at its PDF in Drive. The file stays in
-- Drive; the portal keeps only its id and link, so nothing is stored twice.

alter table public.invoices
  add column if not exists doc_mode text not null default 'builder',
  add column if not exists source_drive_id  text,
  add column if not exists source_drive_url text,
  add column if not exists source_name      text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'invoices_doc_mode_check') then
    alter table public.invoices add constraint invoices_doc_mode_check check (doc_mode in ('builder', 'pdf'));
  end if;
end $$;

-- ===== 0028_post_time_to_invoices.sql =====
-- 0028_post_time_to_invoices.sql
-- Time is posted to the invoice that follows it. When an invoice goes out (finalized,
-- or brought in from Drive already sent or paid), every billable hour on its project
-- that isn't on an invoice yet and was logged on or before the invoice's date is
-- posted to it: billed as an hourly line, or settled by the fee it bills. Hours logged
-- after the date wait for the next invoice.

create or replace function public.post_time_to_invoice()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status <> 'draft' and new.issue_date is not null
     and (tg_op = 'INSERT' or old.status = 'draft' or old.issue_date is distinct from new.issue_date) then
    update public.time_entries
       set invoice_id = new.id
     where project_id = new.project_id
       and invoice_id is null
       and billable
       and entry_date <= new.issue_date;
  end if;
  return new;
end $$;

drop trigger if exists invoices_post_time on public.invoices;
create trigger invoices_post_time
  after insert or update of status, issue_date on public.invoices
  for each row execute function public.post_time_to_invoice();

-- Catch up: each unbilled hour goes to the first invoice issued on or after the day it
-- was logged. Hours after a project's latest invoice stay unbilled.
update public.time_entries t
   set invoice_id = (
     select i.id from public.invoices i
      where i.project_id = t.project_id and i.status <> 'draft' and i.issue_date >= t.entry_date
      order by i.issue_date, i.created_at
      limit 1)
 where t.invoice_id is null
   and t.billable
   and exists (
     select 1 from public.invoices i
      where i.project_id = t.project_id and i.status <> 'draft' and i.issue_date >= t.entry_date);

-- ===== 0029_staff_cost_rates.sql =====
-- 0029_staff_cost_rates.sql
-- Each person has an internal base rate: what an hour of their time costs the studio,
-- separate from the charge-out rate a client pays (which carries overhead and profit).
-- Every hour logged is a labour cost to the studio at that rate, billable or not.
--
-- The rate is copied onto each time entry when it's logged, so changing someone's rate
-- later doesn't rewrite the cost of work already done. Setting a rate for the first time
-- fills in the hours that person logged before it had one.

alter table public.profiles     add column if not exists cost_rate numeric(10,2);
alter table public.time_entries add column if not exists cost_rate numeric(10,2);

-- Staff rates are set from Settings for everyone, not only for yourself.
drop policy if exists profiles_update_team on public.profiles;
create policy profiles_update_team on public.profiles
  for update to authenticated using (true) with check (true);

create or replace function public.time_entry_cost_rate()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.cost_rate is null then
    select p.cost_rate into new.cost_rate
      from public.profiles p where p.id = coalesce(new.created_by, auth.uid());
  end if;
  return new;
end $$;

drop trigger if exists time_entries_cost_rate on public.time_entries;
create trigger time_entries_cost_rate
  before insert on public.time_entries
  for each row execute function public.time_entry_cost_rate();

create or replace function public.profile_cost_rate_backfill()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.cost_rate is not null then
    update public.time_entries set cost_rate = new.cost_rate
     where created_by = new.id and cost_rate is null;
  end if;
  return new;
end $$;

drop trigger if exists profiles_cost_rate_backfill on public.profiles;
create trigger profiles_cost_rate_backfill
  after update of cost_rate on public.profiles
  for each row execute function public.profile_cost_rate_backfill();

-- ===== 0030_invoice_paid_date.sql =====
-- 0030_invoice_paid_date.sql
-- A paid invoice's date and method can be corrected after the fact; its income entry
-- follows, so Income & Expenses shows the payment on the day it actually came in.
--
-- And no double counting: when an invoice is marked paid and the payment was already
-- entered by hand (or came in from the Excel tracker) — an income row on the same project
-- for the same amount that isn't tied to an invoice — that row is linked to the invoice
-- instead of a second one being added. The closest date wins if there are several.

create or replace function public.invoice_income()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'paid' and (tg_op = 'INSERT' or old.status is distinct from 'paid') then
    update public.income
       set invoice_id     = new.id,
           income_date    = coalesce(new.paid_date, income_date),
           payment_method = coalesce(new.payment_method, payment_method)
     where id = (
       select i.id from public.income i
        where i.project_id = new.project_id and i.invoice_id is null and i.amount = new.total
        order by abs(i.income_date - coalesce(new.paid_date, current_date)), i.created_at
        limit 1);
    if found then return new; end if;
    insert into public.income (income_date, client_id, project_id, description, amount,
                               payment_method, invoice_id, created_by)
    select coalesce(new.paid_date, current_date), p.client_id, new.project_id,
           p.title, new.total, new.payment_method, new.id, auth.uid()
      from public.projects p where p.id = new.project_id
    on conflict (invoice_id) do nothing;
  elsif tg_op = 'UPDATE' and old.status = 'paid' and new.status is distinct from 'paid' then
    delete from public.income where invoice_id = new.id;
  elsif tg_op = 'UPDATE' and new.status = 'paid'
        and (old.paid_date is distinct from new.paid_date or old.payment_method is distinct from new.payment_method) then
    update public.income
       set income_date    = coalesce(new.paid_date, income_date),
           payment_method = new.payment_method
     where invoice_id = new.id;
  end if;
  return new;
end $$;

drop trigger if exists invoices_income on public.invoices;
create trigger invoices_income
  after insert or update of status, paid_date, payment_method on public.invoices
  for each row execute function public.invoice_income();

-- ===== 0031_crm.sql =====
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

-- ===== 0032_address_lookup.sql =====
-- 0032_address_lookup.sql
-- The Geoapify key for address suggestions on client forms. It's a browser key (it
-- travels with each lookup), so it's kept with the studio's settings, not as a secret;
-- restrict it to portal.tipolo.ca in Geoapify's dashboard.

alter table public.app_settings add column if not exists geoapify_key text;

-- ===== 0033_pipeline.sql =====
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

-- ===== 0034_books_tax.sql =====
-- 0034_books_tax.sql
-- Income & Expenses split into base amount + GST, PST and HST. `amount` stays the total
-- (tax included) so totals, billing and the Excel copy are unchanged; tax_amount stays
-- the sum of the three. Expense categories get a number code. The payment-method lists
-- become the studio's actual cards and methods.

alter table public.expenses
  add column if not exists gst numeric(12,2) not null default 0,
  add column if not exists pst numeric(12,2) not null default 0,
  add column if not exists hst numeric(12,2) not null default 0;

alter table public.income
  add column if not exists gst numeric(12,2) not null default 0,
  add column if not exists pst numeric(12,2) not null default 0,
  add column if not exists hst numeric(12,2) not null default 0;

-- a tax portion entered before the split is taken as GST (editable per entry)
update public.expenses set gst = tax_amount
 where tax_amount <> 0 and gst = 0 and pst = 0 and hst = 0;

/* ---- category codes ---- */
alter table public.expense_categories add column if not exists code text;
update public.expense_categories set code = lpad(sort_order::text, 2, '0') where code is null;

/* ---- payment methods ---- */
update public.app_settings set
  expense_payment_methods = '["Wealthsimple VISA *8977","Scotiabank VISA *3629","Scotiabank VISA *6254","Scotiabank AMEX *4025","Cash","E-Transfer / Interac","Cheque"]'::jsonb,
  income_payment_methods  = '["Wealthsimple VISA *8977","Scotiabank VISA *3629","Scotiabank VISA *6254","Scotiabank AMEX *4025","Cash","E-Transfer / Interac","Cheque"]'::jsonb
 where id = 1;

/* ---- a paid invoice's taxes go onto its income entry ---- */
create or replace function public.tax_part(lines jsonb, tax text)
returns numeric language sql immutable as $$
  select coalesce(sum((x->>'amount')::numeric), 0)
    from jsonb_array_elements(coalesce(lines, '[]'::jsonb)) x
   where upper(x->>'label') like upper(tax) || '%'
$$;

create or replace function public.invoice_income()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'paid' and (tg_op = 'INSERT' or old.status is distinct from 'paid') then
    update public.income
       set invoice_id     = new.id,
           income_date    = coalesce(new.paid_date, income_date),
           payment_method = coalesce(new.payment_method, payment_method),
           gst = tax_part(new.tax_lines, 'GST'), pst = tax_part(new.tax_lines, 'PST'), hst = tax_part(new.tax_lines, 'HST')
     where id = (
       select i.id from public.income i
        where i.project_id = new.project_id and i.invoice_id is null and i.amount = new.total
        order by abs(i.income_date - coalesce(new.paid_date, current_date)), i.created_at
        limit 1);
    if found then return new; end if;
    insert into public.income (income_date, client_id, project_id, description, amount,
                               gst, pst, hst, payment_method, invoice_id, created_by)
    select coalesce(new.paid_date, current_date), p.client_id, new.project_id,
           p.title, new.total, tax_part(new.tax_lines, 'GST'), tax_part(new.tax_lines, 'PST'),
           tax_part(new.tax_lines, 'HST'), new.payment_method, new.id, auth.uid()
      from public.projects p where p.id = new.project_id
    on conflict (invoice_id) do nothing;
  elsif tg_op = 'UPDATE' and old.status = 'paid' and new.status is distinct from 'paid' then
    delete from public.income where invoice_id = new.id;
  elsif tg_op = 'UPDATE' and new.status = 'paid'
        and (old.paid_date is distinct from new.paid_date or old.payment_method is distinct from new.payment_method) then
    update public.income
       set income_date    = coalesce(new.paid_date, income_date),
           payment_method = new.payment_method
     where invoice_id = new.id;
  end if;
  return new;
end $$;

-- income already tied to a paid invoice
update public.income i
   set gst = tax_part(v.tax_lines, 'GST'), pst = tax_part(v.tax_lines, 'PST'), hst = tax_part(v.tax_lines, 'HST')
  from public.invoices v
 where v.id = i.invoice_id;

-- ===== 0035_category_codes.sql =====
-- 0035_category_codes.sql
-- Client categories get a code (the name's first two letters). Expense category codes
-- follow the list's order (01, 02, …) as it's dragged, except a code typed by hand,
-- which stays put (code_locked). "Other" keeps 99.

alter table public.client_categories add column if not exists code text;
update public.client_categories set code = upper(left(regexp_replace(name, '[^A-Za-z0-9]', '', 'g'), 2))
 where code is null;

alter table public.expense_categories add column if not exists code_locked boolean not null default false;
update public.expense_categories set code_locked = true where code = '99';

-- ===== 0036_time_start.sql =====
-- 0036_time_start.sql
-- A time entry can carry the time it started, so the timesheet can lay the week out as a
-- calendar. Entries without one (everything logged before this) sit above the timeline.

alter table public.time_entries add column if not exists start_time time;

-- ===== 0037_category_descriptions.sql =====
-- 0037: a short description on each expense category
alter table public.expense_categories add column if not exists description text;

-- ===== 0038_staff_colors.sql =====
-- 0038: a colour for each person, used wherever staff show up in the portal
alter table public.profiles add column if not exists color text;

-- ===== 0039_project_billing.sql =====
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

-- ===== 0040_mileage.sql =====
-- 0040: mileage. The rate per km is set in Settings; each mileage expense keeps the km
-- and the rate it was logged at, so changing the rate later leaves past years alone.
alter table public.app_settings add column if not exists mileage_rate numeric(10,4);
alter table public.expenses
  add column if not exists km numeric(10,1),
  add column if not exists km_rate numeric(10,4);

-- ===== 0041_mileage_category.sql =====
-- 0041: the category a new mileage expense starts in, picked in Settings > Mileage
alter table public.app_settings
  add column if not exists mileage_category_id uuid references public.expense_categories(id) on delete set null;
-- start it on Transportation (6-4050)
update public.app_settings set mileage_category_id = (
  select id from public.expense_categories where code = '6-4050' and name = 'Transportation' limit 1)
 where id = 1 and mileage_category_id is null;

-- ===== 0042_trip_places.sql =====
-- 0042: where a mileage trip went, kept with the expense (a mileage log needs it)
alter table public.expenses
  add column if not exists trip_from text,
  add column if not exists trip_to text,
  add column if not exists round_trip boolean not null default false;

-- ===== 0043_trip_log.sql =====
-- 0043_trip_log.sql
-- Vehicle costs are claimed at actual cost (gas, insurance, lease go in as expenses).
-- Trips are logged on their own to work out the business-use share:
-- business km (the trip log) ÷ total km driven (odometer at the start and end of the year).

create table if not exists public.trips (
  id          uuid primary key default gen_random_uuid(),
  trip_date   date not null default current_date,
  description text,
  project_id  uuid references public.projects(id) on delete set null,
  trip_from   text,
  trip_to     text,
  round_trip  boolean not null default false,
  km          numeric(10,1) not null check (km >= 0),
  created_by  uuid references auth.users(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists trips_date_idx on public.trips (trip_date);
create index if not exists trips_project_idx on public.trips (project_id);

drop trigger if exists trips_set_updated_at on public.trips;
create trigger trips_set_updated_at before update on public.trips
  for each row execute function public.set_updated_at();

alter table public.trips enable row level security;
drop policy if exists trips_all on public.trips;
create policy trips_all on public.trips for all to authenticated using (true) with check (true);

-- odometer at the start and end of each year
create table if not exists public.odometer_readings (
  year       int primary key,
  start_km   numeric(10,1),
  end_km     numeric(10,1),
  updated_at timestamptz not null default now()
);
drop trigger if exists odometer_readings_set_updated_at on public.odometer_readings;
create trigger odometer_readings_set_updated_at before update on public.odometer_readings
  for each row execute function public.set_updated_at();

alter table public.odometer_readings enable row level security;
drop policy if exists odometer_readings_all on public.odometer_readings;
create policy odometer_readings_all on public.odometer_readings for all to authenticated using (true) with check (true);

-- the expense categories that hold vehicle costs, which the business share applies to
alter table public.expense_categories add column if not exists vehicle boolean not null default false;

-- ===== 0044_client_status_active.sql =====
-- 0044_client_status_active.sql
-- Client status is Lead, Active or Inactive; "Customer" folds into Active.
update public.clients set client_status = 'Active' where client_status = 'Customer';
alter table public.clients drop constraint if exists clients_client_status_check;
alter table public.clients add constraint clients_client_status_check
  check (client_status in ('Lead', 'Active', 'Inactive'));

-- ===== 0045_client_status_auto.sql =====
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

-- ===== 0046_client_status_drafts.sql =====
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

-- ===== 0047_proposal_versions.sql =====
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

-- ===== 0048_project_types.sql =====
-- 0048 — project types, managed in Settings
--
-- What used to be a fixed list (landscape / multimedia / other) becomes a table, so new
-- types can be added later. Each has a letter and a colour for its icon. The key is what
-- projects.scope and proposals.project_scope hold; it never changes once made.

create table if not exists public.project_types (
  key        text primary key,
  name       text not null,
  letter     text not null check (char_length(letter) between 1 and 2),
  color      text not null default '#6B7280',
  position   int  not null default 0,
  archived   boolean not null default false,
  created_at timestamptz not null default now()
);

insert into public.project_types (key, name, letter, color, position) values
  ('landscape',  'Landscape',  'L', '#2F6F4E', 1),
  ('multimedia', 'Multimedia', 'M', '#B4532A', 2),
  ('other',      'Others',     'O', '#6B7280', 3)
on conflict (key) do nothing;

alter table public.project_types enable row level security;
drop policy if exists project_types_all on public.project_types;
create policy project_types_all on public.project_types for all to authenticated using (true) with check (true);

-- a type in use can't be deleted (archive it instead)
alter table public.projects drop constraint if exists projects_scope_fkey;
alter table public.projects add constraint projects_scope_fkey
  foreign key (scope) references public.project_types(key) on update cascade on delete restrict;
alter table public.proposals drop constraint if exists proposals_project_scope_fkey;
alter table public.proposals add constraint proposals_project_scope_fkey
  foreign key (project_scope) references public.project_types(key) on update cascade on delete restrict;

-- ===== 0049_time_entry_phase.sql =====
-- 0049 — time is logged against a phase
--
-- A project's phases are its deliverables (seeded from the proposal's fee schedule).
-- Each time entry can name the phase it belongs to, so the Projects list can show how
-- the current phase is doing against its share of the fee. Holds the deliverable's
-- label; renaming a deliverable in the portal renames it here too. Null = no phase
-- (counts toward the overall budget only).

alter table public.time_entries add column if not exists phase text;
create index if not exists time_entries_project_phase_idx on public.time_entries (project_id, phase);

-- ===== 0050_ffe_cca.sql =====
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

-- 0051 — shared costs: payments that are only partly the business's (rent, car, insurance)
--
-- The full payment is recorded here and never counts as an expense. Only the business share
-- goes in the books, as ordinary expenses that point back to the payment they came from.

create table if not exists public.shared_costs (
  id           uuid primary key default gen_random_uuid(),
  charged_date date,                                   -- null until a statement shows it
  payee        text not null,
  cost         text not null,
  due          text check (due ~ '^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$'),  -- the day it was due, or just the month it covers
  base_amount  numeric(12,2) not null check (base_amount >= 0),
  fee          numeric(12,2) not null default 0 check (fee >= 0),   -- what the card payment service added
  source       text,                                   -- the statement it was found on
  confirmed    boolean not null default false,         -- seen on a statement; expected payments aren't counted
  share_rule   text not null check (share_rule in ('home', 'vehicle', 'none')),
  share_pct    numeric(5,2) check (share_pct between 0 and 100),    -- home only; vehicle comes from the kilometres
  notes        text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (not confirmed or charged_date is not null),
  check (charged_date is not null or due is not null),
  check ((share_rule = 'home') = (share_pct is not null))
);
drop trigger if exists shared_costs_set_updated_at on public.shared_costs;
create trigger shared_costs_set_updated_at before update on public.shared_costs
  for each row execute function public.set_updated_at();

-- business km ÷ total km, both over the dates the year's car payments cover
create table if not exists public.shared_cost_km (
  year        int primary key,
  business_km numeric(10,1) check (business_km >= 0),
  total_km    numeric(10,1) check (total_km > 0),
  check (business_km <= total_km)
);

alter table public.expenses add column if not exists shared_cost_id uuid references public.shared_costs(id) on delete set null;
create index if not exists expenses_shared_cost_id_idx on public.expenses (shared_cost_id);

alter table public.shared_costs   enable row level security;
alter table public.shared_cost_km enable row level security;
drop policy if exists shared_costs_all on public.shared_costs;
create policy shared_costs_all on public.shared_costs for all to authenticated using (true) with check (true);
drop policy if exists shared_cost_km_all on public.shared_cost_km;
create policy shared_cost_km_all on public.shared_cost_km for all to authenticated using (true) with check (true);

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

-- 0053 — the vehicle log: dated odometer readings, and weeks with no business driving
--
-- Readings replace the one start and one end figure a year in odometer_readings, which is no
-- longer used. A week counts as answered when it has a trip, or a row in driving_weeks.
create table if not exists public.vehicle_readings (
  read_on    date primary key,
  km         numeric(10,1) not null check (km >= 0),
  note       text,                                   -- where it came from, such as a service order
  created_at timestamptz not null default now()
);

create table if not exists public.driving_weeks (
  week_start date primary key check (extract(dow from week_start) = 0),    -- a Sunday, like the timesheets
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

alter table public.vehicle_readings enable row level security;
alter table public.driving_weeks    enable row level security;
drop policy if exists vehicle_readings_all on public.vehicle_readings;
create policy vehicle_readings_all on public.vehicle_readings for all to authenticated using (true) with check (true);
drop policy if exists driving_weeks_all on public.driving_weeks;
create policy driving_weeks_all on public.driving_weeks for all to authenticated using (true) with check (true);

-- ===== 0054_invoice_emails.sql =====
-- 0054 — invoices mark themselves sent when they're emailed from Gmail
--
-- A script in the studio's own Google account (app/src/lib/gmail-script.ts) looks through
-- sent mail and reports the emails that look like invoices: who they went to, the subject,
-- the attachments' names and the time, never the message or the files. The matching is here.
--
-- An invoice is marked sent only when its number (or its filed PDF's name) is on an attached
-- PDF, or in the subject of a new email with a PDF, and the email went to that client.
-- Anything less certain is kept for someone to answer on the Invoices page. Marking it sent
-- posts the project's earlier billable hours to it, as finalizing does (0028).
create table if not exists public.invoice_emails (
  message_id text primary key,
  sent_at    timestamptz not null,
  recipients text[] not null default '{}',
  subject    text not null default '',
  files      text[] not null default '{}',
  state      text not null check (state in ('review', 'done', 'dismissed')),
  reason     text,                                   -- why it needs an answer
  numbers    text[] not null default '{}',           -- the invoice numbers it seems to be about
  created_at timestamptz not null default now()
);

alter table public.invoices add column if not exists sent_email_id text references public.invoice_emails(message_id) on delete set null;

-- one row while the check is on; the key itself is only ever in the script
create table if not exists public.gmail_check (
  only_row   boolean primary key default true check (only_row),
  key_hash   text not null,
  checked_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.invoice_emails enable row level security;
alter table public.gmail_check    enable row level security;
drop policy if exists invoice_emails_read on public.invoice_emails;
create policy invoice_emails_read on public.invoice_emails for select to authenticated using (true);
drop policy if exists gmail_check_read on public.gmail_check;
create policy gmail_check_read on public.gmail_check for select to authenticated using (true);

/* ---- matching ---- */
create or replace function public.invoice_numbers_in(p text)
returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct m[1]), '{}') from regexp_matches(p, '(?<!\d)(\d{5}-\d{2,3})(?!\d)', 'g') m;
$$;

-- one of the client's own addresses, or another at the same company
create or replace function public.is_client_address(p_client uuid, p_recipients text[])
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1
      from (select lower(email) as email from public.clients where id = p_client
            union select lower(email) from public.client_contacts where client_id = p_client) c,
           unnest(p_recipients) r
     where c.email = lower(r)
        or (split_part(c.email, '@', 2) = split_part(lower(r), '@', 2)
            and split_part(c.email, '@', 2) !~ '^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|mac|aol|proton|protonmail|shaw|telus)\.'));
$$;

create or replace function public.mark_invoice_emailed(p_invoice uuid, p_message text)
returns void language sql set search_path = '' as $$
  update public.invoices i
     set status = 'sent', sent_email_id = e.message_id,
         sent_date = (e.sent_at at time zone 'America/Vancouver')::date,
         due_date = coalesce(i.due_date, (e.sent_at at time zone 'America/Vancouver')::date + 30)
    from public.invoice_emails e
   where i.id = p_invoice and i.status = 'draft' and e.message_id = p_message;
$$;

-- Works out one email. Returns its state and reason, or no state if it isn't about an
-- invoice that's waiting to go out.
create or replace function public.match_invoice_email(
  p_recipients text[], p_subject text, p_files text[],
  out state text, out reason text, out numbers text[], out invoice_ids uuid[])
language plpgsql stable set search_path = '' as $$
declare
  v_pdfs text[]; v_subject text[]; v_named text[]; v_reply boolean;
begin
  numbers := '{}'; invoice_ids := '{}';
  -- a copy to ourselves isn't sending it
  if not exists (select 1 from unnest(p_recipients) r where lower(r) not like '%@tipolo.ca') then return; end if;

  select coalesce(array_agg(f), '{}') into v_pdfs from unnest(p_files) f where f ilike '%.pdf';
  v_subject := public.invoice_numbers_in(p_subject);
  v_reply := p_subject ~* '^\s*(re|fw|fwd)\s*:';
  select coalesce(array_agg(distinct n), '{}') into v_named from (
    select unnest(public.invoice_numbers_in(f)) as n from unnest(v_pdfs) f
    union select i.number from public.invoices i where i.source_name = any (v_pdfs) and i.number is not null) x;

  if v_named = '{}' and v_subject = '{}' then
    -- no number anywhere: worth asking only if this client has an invoice waiting
    if v_pdfs <> '{}' and (p_subject || ' ' || array_to_string(v_pdfs, ' ')) ilike '%invoice%' then
      select coalesce(array_agg(i.number order by i.number), '{}') into numbers
        from public.invoices i join public.projects p on p.id = i.project_id
       where i.status = 'draft' and i.number is not null and public.is_client_address(p.client_id, p_recipients);
      if numbers <> '{}' then state := 'review'; reason := 'no_number'; end if;
    end if;
    return;
  end if;

  numbers := case when v_named <> '{}' then v_named else v_subject end;
  if v_named = '{}' and (v_pdfs = '{}' or v_reply) then
    -- only the subject names it, and nothing shows the invoice was attached
    if exists (select 1 from public.invoices i where i.number = any (numbers) and i.status = 'draft') then
      state := 'review'; reason := 'not_attached';
    end if;
    return;
  end if;

  if v_named <> '{}' and not (v_subject <@ v_named) then
    numbers := (select array_agg(distinct n order by n) from unnest(v_named || v_subject) n);
    reason := 'numbers_differ';
  elsif exists (select 1 from unnest(numbers) n where not exists (select 1 from public.invoices i where i.number = n)) then
    reason := 'not_in_portal';
  elsif exists (select 1 from public.invoices i join public.projects p on p.id = i.project_id
                 where i.number = any (numbers) and i.status = 'draft' and not public.is_client_address(p.client_id, p_recipients)) then
    reason := 'recipient';
  end if;
  -- nothing left to mark, so nothing to ask
  if reason is not null and reason <> 'not_in_portal'
     and not exists (select 1 from public.invoices i where i.number = any (numbers) and i.status = 'draft') then
    reason := null;
  end if;
  state := case when reason is null then 'done' else 'review' end;
  if reason is null then
    select coalesce(array_agg(i.id), '{}') into invoice_ids from public.invoices i where i.number = any (numbers) and i.status = 'draft';
  end if;
end;
$$;

/* ---- what the script calls ---- */
-- p_emails: [{id, sent_at, to: [...], subject, files: [...]}]. Each email is acted on once, so
-- an invoice put back to draft by hand stays there. Unanswered ones are tried again each time,
-- in case the invoice has been added since.
create or replace function public.report_invoice_emails(p_key text, p_emails jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v record; m record; v_id uuid; v_marked int := 0;
begin
  update public.gmail_check set checked_at = now() where key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
  if not found then return jsonb_build_object('on', false); end if;
  if jsonb_array_length(p_emails) > 500 then raise exception 'Too many emails at once.'; end if;

  for v in
    select e.message_id, e.sent_at, e.recipients, e.subject, e.files from public.invoice_emails e where e.state = 'review'
    union all
    select * from (
      select distinct on (x ->> 'id') x ->> 'id', (x ->> 'sent_at')::timestamptz as sent_at,
             array(select jsonb_array_elements_text(x -> 'to')), coalesce(x ->> 'subject', ''),
             array(select jsonb_array_elements_text(x -> 'files'))
        from jsonb_array_elements(p_emails) x
       where not exists (select 1 from public.invoice_emails e where e.message_id = x ->> 'id')) n
    order by sent_at
  loop
    m := public.match_invoice_email(v.recipients, v.subject, v.files);
    if m.state is null then
      delete from public.invoice_emails where message_id = v.message_id;     -- was waiting, and has since been dealt with
      continue;
    end if;
    insert into public.invoice_emails (message_id, sent_at, recipients, subject, files, state, reason, numbers)
      values (v.message_id, v.sent_at, v.recipients, v.subject, v.files, m.state, m.reason, m.numbers)
      on conflict (message_id) do update set state = excluded.state, reason = excluded.reason, numbers = excluded.numbers;
    foreach v_id in array m.invoice_ids loop
      perform public.mark_invoice_emailed(v_id, v.message_id);
      v_marked := v_marked + 1;
    end loop;
  end loop;
  return jsonb_build_object('on', true, 'marked', v_marked);
end;
$$;

/* ---- what the portal calls ---- */
-- the answer to an unclear email: the invoice it carried, or null for none
create or replace function public.answer_invoice_email(p_message text, p_invoice uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.invoice_emails set state = case when p_invoice is null then 'dismissed' else 'done' end, reason = null
   where message_id = p_message and state = 'review';
  if not found then raise exception 'That email has already been answered.'; end if;
  if p_invoice is not null then perform public.mark_invoice_emailed(p_invoice, p_message); end if;
end;
$$;

-- turns the check on with a new key, shown once; an earlier script stops working
create or replace function public.start_gmail_check()
returns text language plpgsql security definer set search_path = '' as $$
declare v_key text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  insert into public.gmail_check (key_hash) values (encode(sha256(convert_to(v_key, 'UTF8')), 'hex'))
    on conflict (only_row) do update set key_hash = excluded.key_hash, checked_at = null, created_at = now();
  return v_key;
end;
$$;

create or replace function public.stop_gmail_check()
returns void language sql security definer set search_path = '' as $$
  delete from public.gmail_check where only_row;
$$;

revoke all on function public.invoice_numbers_in(text), public.is_client_address(uuid, text[]), public.mark_invoice_emailed(uuid, text),
  public.match_invoice_email(text[], text, text[]), public.report_invoice_emails(text, jsonb), public.answer_invoice_email(text, uuid),
  public.start_gmail_check(), public.stop_gmail_check() from public, anon, authenticated;
grant execute on function public.report_invoice_emails(text, jsonb) to anon;       -- useless without the key
grant execute on function public.answer_invoice_email(text, uuid), public.start_gmail_check(), public.stop_gmail_check() to authenticated;


-- ===== 0055_drop_project_types.sql =====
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

-- ===== 0056_car_share_sync.sql =====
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
