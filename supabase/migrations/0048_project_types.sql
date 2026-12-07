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
