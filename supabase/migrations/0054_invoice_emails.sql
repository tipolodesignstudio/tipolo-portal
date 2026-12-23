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
