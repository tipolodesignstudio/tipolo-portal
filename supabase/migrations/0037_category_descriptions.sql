-- 0037: a short description on each expense category
alter table public.expense_categories add column if not exists description text;
