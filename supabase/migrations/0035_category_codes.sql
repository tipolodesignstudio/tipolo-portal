-- 0035_category_codes.sql
-- Client categories get a code (the name's first two letters). Expense category codes
-- follow the list's order (01, 02, …) as it's dragged, except a code typed by hand,
-- which stays put (code_locked). "Other" keeps 99.

alter table public.client_categories add column if not exists code text;
update public.client_categories set code = upper(left(regexp_replace(name, '[^A-Za-z0-9]', '', 'g'), 2))
 where code is null;

alter table public.expense_categories add column if not exists code_locked boolean not null default false;
update public.expense_categories set code_locked = true where code = '99';
