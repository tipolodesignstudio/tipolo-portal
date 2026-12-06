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
