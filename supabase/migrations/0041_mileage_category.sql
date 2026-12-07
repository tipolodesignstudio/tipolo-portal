-- 0041: the category a new mileage expense starts in, picked in Settings > Mileage
alter table public.app_settings
  add column if not exists mileage_category_id uuid references public.expense_categories(id) on delete set null;
-- start it on Transportation (6-4050)
update public.app_settings set mileage_category_id = (
  select id from public.expense_categories where code = '6-4050' and name = 'Transportation' limit 1)
 where id = 1 and mileage_category_id is null;
