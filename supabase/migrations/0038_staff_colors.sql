-- 0038: a colour for each person, used wherever staff show up in the portal
alter table public.profiles add column if not exists color text;
