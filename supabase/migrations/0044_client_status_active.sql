-- 0044_client_status_active.sql
-- Client status is Lead, Active or Inactive; "Customer" folds into Active.
update public.clients set client_status = 'Active' where client_status = 'Customer';
alter table public.clients drop constraint if exists clients_client_status_check;
alter table public.clients add constraint clients_client_status_check
  check (client_status in ('Lead', 'Active', 'Inactive'));
