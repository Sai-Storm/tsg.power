-- ============================================================================
-- Short names in every document number, simple leave / overtime records,
-- leave and overtime on the team schedule
-- ============================================================================
-- 1. Every account has a short name, entered by the administrator when the
--    account is created (set_account_short_name). Accounts made before keep
--    the initials of their name.
-- 2. Document numbers: PREFIX-SHORT-Mon-NNN (TSG-NP-Nov-001, INV-NP-Nov-001,
--    ADV-NP-Nov-001...). SHORT is the staff member the document belongs to
--    (advance, claim, loan, leave, overtime: that staff member; expense: the
--    employee when given) or else the person who creates it. One sequence per
--    document type, staff member and month; counters only go up, so numbers
--    never repeat and are never reused after a delete. Prefixes come from
--    Settings.
-- 3. Leave and overtime have no request / approval: staff tell the
--    administrator, who records them (record_leave, record_overtime). A record
--    counts as soon as it is saved; removing it keeps it in the history
--    (status Removed) and it stops counting.
-- 4. team_schedule() also returns leave (the person is away) and overtime.
--
-- Idempotent: safe to run more than once.

------------------------------------------------------------------------------
-- 1. Short names for accounts
------------------------------------------------------------------------------
insert into public.settings (key, label, value) values
  ('claim_prefix', 'Expense claim prefix', 'CLM'),
  ('service_report_prefix', 'Service report prefix', 'SR'),
  ('material_request_prefix', 'Material request prefix', 'MR')
on conflict (key) do nothing;

-- Short name of a signed-in account: its staff record, else the initials of
-- the account name.
create or replace function public.account_short_name(p_profile uuid)
returns text
language sql stable security definer set search_path = public
as $$
  select coalesce(
    (select s.short_name from public.staff s where s.profile_id = p_profile and s.deleted_at is null and s.short_name is not null limit 1),
    (select public.staff_initials(p.name) from public.profiles p where p.id = p_profile),
    'GEN');
$$;

create or replace function public.short_name_available(p_short text, p_staff uuid default null)
returns boolean
language sql stable security definer set search_path = public
as $$
  select nullif(upper(regexp_replace(coalesce(p_short, ''), '[^A-Za-z0-9]', '', 'g')), '') is not null
     and not exists (select 1 from public.staff
                     where upper(short_name) = upper(regexp_replace(p_short, '[^A-Za-z0-9]', '', 'g'))
                       and id is distinct from p_staff);
$$;

-- Administrator: give an account its short name (creates the staff record
-- for the account when it has none yet, e.g. a new administrator).
create or replace function public.set_account_short_name(p_profile uuid, p_short text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles;
  v_staff uuid;
  v_short text := nullif(upper(regexp_replace(coalesce(p_short, ''), '[^A-Za-z0-9]', '', 'g')), '');
begin
  if not public.is_admin() then
    raise exception 'Only the administrator can set short names' using errcode = '42501';
  end if;
  if v_short is null or length(v_short) > 6 then
    raise exception 'Enter a short name of 1 to 6 letters, e.g. NP';
  end if;
  select * into v_profile from public.profiles where id = p_profile;
  if v_profile.id is null then
    raise exception 'Account not found';
  end if;
  select id into v_staff from public.staff where profile_id = p_profile and deleted_at is null limit 1;
  if v_staff is null then
    insert into public.staff (name, email, phone, designation, status, profile_id, short_name)
    values (v_profile.name, v_profile.email, v_profile.phone, v_profile.role, 'Active', p_profile, v_short)
    returning id into v_staff;
  else
    update public.staff set short_name = v_short where id = v_staff;
  end if;
  return v_short;
end;
$$;
revoke all on function public.set_account_short_name(uuid, text), public.short_name_available(text, uuid), public.account_short_name(uuid) from public, anon;
grant execute on function public.set_account_short_name(uuid, text), public.short_name_available(text, uuid), public.account_short_name(uuid) to authenticated;

------------------------------------------------------------------------------
-- 2. PREFIX-SHORT-Mon-NNN for every staff document
------------------------------------------------------------------------------
-- tg_argv: document type, default prefix, number column (default "number").
create or replace function public.set_staff_document_number()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text := tg_argv[0];
  v_default text := tg_argv[1];
  v_column text := coalesce(nullif(tg_argv[2], ''), 'number');
  v_row jsonb := to_jsonb(new);
  v_staff uuid;
  v_short text;
  v_prefix text;
  v_local timestamp := now() at time zone 'Asia/Yangon';
  v_number text;
  v_taken boolean;
begin
  if coalesce(v_row->>v_column, '') <> '' then
    return new;
  end if;
  -- Claims are advances of kind Claim, with their own prefix.
  if tg_table_name = 'advances' and v_row->>'kind' = 'Claim' then
    v_type := 'claim';
    v_default := 'CLM';
  end if;
  -- Whose document is it?
  v_staff := nullif(coalesce(
    case tg_table_name
      when 'advances' then v_row->>'staff_id'
      when 'leave_requests' then v_row->>'staff_id'
      when 'overtime_entries' then v_row->>'staff_id'
      when 'staff_loans' then v_row->>'staff_id'
      when 'expenses' then v_row->>'employee_id'
      when 'material_requests' then v_row->>'requester_id'
    end, ''), '')::uuid;
  if v_staff is not null then
    select short_name into v_short from public.staff where id = v_staff;
  end if;
  if v_short is null and coalesce(nullif(v_row->>'created_by', '')::uuid, auth.uid()) is not null then
    v_short := public.account_short_name(coalesce(nullif(v_row->>'created_by', '')::uuid, auth.uid()));
  end if;
  if v_short is null and tg_table_name = 'jobs' then
    select short_name into v_short from public.staff
    where id = coalesce(nullif(v_row->>'team_leader', ''), nullif(v_row->>'assigned_to', ''))::uuid;
  end if;
  v_short := coalesce(v_short, 'GEN');

  v_prefix := regexp_replace(public.document_prefix(v_type, v_default), '-+$', '');
  loop
    v_number := public.next_document_number(
      v_type || '_' || v_short || '_' || to_char(v_local, 'YYYY-MM'),
      v_prefix || '-' || v_short || '-' || to_char(v_local, 'Mon') || '-', 3);
    execute format('select exists (select 1 from %I.%I where %I = $1)', tg_table_schema, tg_table_name, v_column)
      into v_taken using v_number;
    exit when not v_taken;
  end loop;
  return jsonb_populate_record(new, jsonb_build_object(v_column, v_number));
end;
$$;

-- Document prefix keys: job -> job_order_prefix, cash_entry -> cash_prefix,
-- everything else -> <type>_prefix.
drop trigger if exists trg_jobs_number on public.jobs;
create trigger trg_jobs_number before insert on public.jobs
  for each row execute function public.set_staff_document_number('job', 'TSG');
drop trigger if exists trg_quotations_number on public.quotations;
create trigger trg_quotations_number before insert on public.quotations
  for each row execute function public.set_staff_document_number('quotation', 'QT');
drop trigger if exists trg_invoices_number on public.invoices;
create trigger trg_invoices_number before insert on public.invoices
  for each row execute function public.set_staff_document_number('invoice', 'INV');
drop trigger if exists trg_service_reports_number on public.service_reports;
create trigger trg_service_reports_number before insert on public.service_reports
  for each row execute function public.set_staff_document_number('service_report', 'SR');
drop trigger if exists trg_material_requests_number on public.material_requests;
create trigger trg_material_requests_number before insert on public.material_requests
  for each row execute function public.set_staff_document_number('material_request', 'MR');
drop trigger if exists trg_advances_claim_number on public.advances;
drop trigger if exists trg_advances_number on public.advances;
create trigger trg_advances_number before insert on public.advances
  for each row execute function public.set_staff_document_number('advance', 'ADV');
drop trigger if exists trg_expenses_number on public.expenses;
create trigger trg_expenses_number before insert on public.expenses
  for each row execute function public.set_staff_document_number('expense', 'EV');
drop trigger if exists trg_cash_entries_number on public.cash_entries;
create trigger trg_cash_entries_number before insert on public.cash_entries
  for each row execute function public.set_staff_document_number('cash_entry', 'CASH');
drop trigger if exists trg_invoice_payments_receipt_no on public.invoice_payments;
create trigger trg_invoice_payments_receipt_no before insert on public.invoice_payments
  for each row execute function public.set_staff_document_number('receipt', 'OR', 'receipt_no');
drop trigger if exists trg_staff_loans_number on public.staff_loans;
create trigger trg_staff_loans_number before insert on public.staff_loans
  for each row execute function public.set_staff_document_number('loan', 'LN');
drop trigger if exists trg_leave_requests_number on public.leave_requests;
create trigger trg_leave_requests_number before insert on public.leave_requests
  for each row execute function public.set_staff_document_number('leave', 'LV');
drop trigger if exists trg_overtime_entries_number on public.overtime_entries;
create trigger trg_overtime_entries_number before insert on public.overtime_entries
  for each row execute function public.set_staff_document_number('overtime', 'OT');

------------------------------------------------------------------------------
-- 3. Leave and overtime: recorded by the administrator, no approval
------------------------------------------------------------------------------
alter table public.leave_requests drop constraint if exists leave_requests_status_check;
alter table public.overtime_entries drop constraint if exists overtime_entries_status_check;
-- Anything recorded or approved before counts; pending ones are kept as recorded.
update public.leave_requests set status = 'Recorded' where status in ('Pending', 'Approved');
update public.overtime_entries set status = 'Recorded' where status in ('Pending', 'Approved');
update public.leave_requests set status = 'Removed' where status in ('Rejected', 'Cancelled');
update public.overtime_entries set status = 'Removed' where status in ('Rejected', 'Cancelled');
alter table public.leave_requests alter column status set default 'Recorded';
alter table public.overtime_entries alter column status set default 'Recorded';
alter table public.leave_requests add constraint leave_requests_status_check check (status in ('Recorded', 'Removed'));
alter table public.overtime_entries add constraint overtime_entries_status_check check (status in ('Recorded', 'Removed'));
alter table public.leave_requests add column if not exists removed_reason text;
alter table public.overtime_entries add column if not exists removed_reason text;

drop function if exists public.submit_leave_request(jsonb);
drop function if exists public.submit_overtime(jsonb);
drop function if exists public.decide_hr_request(text, uuid, text, text);
drop function if exists public.hr_target_staff(uuid);

create or replace function public.record_leave(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff uuid := nullif(p_payload->>'staff_id', '')::uuid;
  v_start date := nullif(p_payload->>'start_date', '')::date;
  v_end date := coalesce(nullif(p_payload->>'end_date', '')::date, nullif(p_payload->>'start_date', '')::date);
  v_type text := nullif(trim(coalesce(p_payload->>'leave_type', '')), '');
  v_days numeric := nullif(p_payload->>'days', '')::numeric;
  v_row public.leave_requests;
  v_profile uuid;
begin
  if not public.is_admin() then
    raise exception 'Only the administrator records leave' using errcode = '42501';
  end if;
  if v_staff is null or v_start is null or v_type is null then
    raise exception 'Staff member, leave type and start date are required';
  end if;
  if v_end < v_start then
    raise exception 'The end date is before the start date';
  end if;
  if not (v_type = any(public.setting_lines('leave_types'))) then
    raise exception 'Unknown leave type %', v_type;
  end if;
  v_days := coalesce(v_days, (v_end - v_start) + 1);
  if v_days <= 0 or v_days > (v_end - v_start) + 1 then
    raise exception 'Number of days must be between 0.5 and %', (v_end - v_start) + 1;
  end if;
  if exists (select 1 from public.leave_requests
             where staff_id = v_staff and status = 'Recorded'
               and daterange(start_date, end_date, '[]') && daterange(v_start, v_end, '[]')) then
    raise exception 'Leave is already recorded for these dates' using errcode = '23505';
  end if;
  insert into public.leave_requests (staff_id, leave_type, start_date, end_date, days, reason, status, created_by)
  values (v_staff, v_type, v_start, v_end, v_days, nullif(p_payload->>'reason', ''), 'Recorded', auth.uid())
  returning * into v_row;
  select profile_id into v_profile from public.staff where id = v_staff;
  if v_profile is not null and v_profile is distinct from auth.uid() then
    insert into public.notifications (user_id, title, details, related_to)
    values (v_profile, 'Leave recorded · ' || v_row.number,
            v_type || ', ' || v_days || ' day(s) from ' || to_char(v_start, 'DD Mon YYYY'), 'Leave & overtime');
  end if;
  return to_jsonb(v_row);
end;
$$;

create or replace function public.record_overtime(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff uuid := nullif(p_payload->>'staff_id', '')::uuid;
  v_date date := nullif(p_payload->>'ot_date', '')::date;
  v_start time := nullif(p_payload->>'start_time', '')::time;
  v_end time := nullif(p_payload->>'end_time', '')::time;
  v_hours numeric;
  v_row public.overtime_entries;
  v_profile uuid;
begin
  if not public.is_admin() then
    raise exception 'Only the administrator records overtime' using errcode = '42501';
  end if;
  if v_staff is null or v_date is null or v_start is null or v_end is null then
    raise exception 'Staff member, OT date, start time and end time are required';
  end if;
  if v_date > current_date + 1 then
    raise exception 'Overtime cannot be recorded for a future date';
  end if;
  -- An end time before the start time means the work ran past midnight.
  v_hours := round((extract(epoch from (v_end - v_start)) / 3600.0
             + case when v_end <= v_start then 24 else 0 end)::numeric, 2);
  if exists (select 1 from public.overtime_entries
             where staff_id = v_staff and status = 'Recorded' and ot_date between v_date - 1 and v_date + 1
               and tsrange(ot_date + start_time, ot_date + start_time + make_interval(secs => hours * 3600))
                && tsrange(v_date + v_start, v_date + v_start + make_interval(secs => v_hours * 3600))) then
    raise exception 'Overtime is already recorded for this time' using errcode = '23505';
  end if;
  insert into public.overtime_entries (staff_id, ot_date, start_time, end_time, hours, job_id, reason, status, created_by)
  values (v_staff, v_date, v_start, v_end, v_hours, nullif(p_payload->>'job_id', '')::uuid, nullif(p_payload->>'reason', ''), 'Recorded', auth.uid())
  returning * into v_row;
  select profile_id into v_profile from public.staff where id = v_staff;
  if v_profile is not null and v_profile is distinct from auth.uid() then
    insert into public.notifications (user_id, title, details, related_to)
    values (v_profile, 'Overtime recorded · ' || v_row.number,
            v_hours || ' h on ' || to_char(v_date, 'DD Mon YYYY'), 'Leave & overtime');
  end if;
  return to_jsonb(v_row);
end;
$$;

-- Remove a mistaken record: kept in the history, no longer counted.
create or replace function public.remove_hr_record(p_kind text, p_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_found boolean;
begin
  if not public.is_admin() then
    raise exception 'Only the administrator can remove leave or overtime' using errcode = '42501';
  end if;
  if p_kind = 'overtime' and exists (
    select 1 from public.overtime_entries o join public.salaries s
      on s.staff_id = o.staff_id and s.salary_month = to_char(o.ot_date, 'YYYY-MM')
    where o.id = p_id and s.deleted_at is null and lower(s.status) = 'paid' and s.ot_bonus > 0) then
    raise exception 'The salary with this overtime is already paid';
  end if;
  if p_kind = 'leave' then
    update public.leave_requests set status = 'Removed', removed_reason = nullif(trim(coalesce(p_reason, '')), ''), decided_by = auth.uid(), decided_at = now()
    where id = p_id and status = 'Recorded' returning true into v_found;
  elsif p_kind = 'overtime' then
    update public.overtime_entries set status = 'Removed', removed_reason = nullif(trim(coalesce(p_reason, '')), ''), decided_by = auth.uid(), decided_at = now()
    where id = p_id and status = 'Recorded' returning true into v_found;
  else
    raise exception 'Unknown record type';
  end if;
  if not coalesce(v_found, false) then
    raise exception 'Record not found';
  end if;
end;
$$;

revoke all on function public.record_leave(jsonb), public.record_overtime(jsonb), public.remove_hr_record(text, uuid, text) from public, anon;
grant execute on function public.record_leave(jsonb), public.record_overtime(jsonb), public.remove_hr_record(text, uuid, text) to authenticated;

-- Bonus: every recorded overtime and leave counts.
do $$
declare
  v_def text;
  v_new text;
begin
  v_def := pg_get_functiondef('public.bonus_preview(text)'::regprocedure);
  v_new := replace(v_def, $r$filter (where status = 'Approved')$r$, $r$filter (where status = 'Recorded')$r$);
  v_new := replace(v_new, $r$filter (where status = 'Pending')$r$, $r$filter (where false)$r$);
  v_new := replace(v_new, $r$l.status = 'Approved'$r$, $r$l.status = 'Recorded'$r$);
  if v_new = v_def and v_def not like '%''Recorded''%' then
    raise exception 'bonus_preview patch did not apply';
  end if;
  execute v_new;
end $$;

------------------------------------------------------------------------------
-- 4. Team schedule: leave and overtime
------------------------------------------------------------------------------
do $$
declare
  v_def text;
  v_new text;
begin
  v_def := pg_get_functiondef('public.team_schedule(date, date)'::regprocedure);
  if v_def like '%''leave''%' then
    return;
  end if;
  v_new := replace(v_def, $r$    'me', coalesce((
      select jsonb_agg(t.id) from public.my_staff_ids() as t(id)
    ), '[]'::jsonb),$r$, $r$    'me', coalesce((
      select jsonb_agg(t.id) from public.my_staff_ids() as t(id)
    ), '[]'::jsonb),

    'leave', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'number', l.number, 'staff_id', l.staff_id, 'leave_type', l.leave_type,
        'start_date', l.start_date, 'end_date', l.end_date, 'days', l.days
      ) order by l.start_date)
      from public.leave_requests l
      where l.status = 'Recorded' and l.start_date <= p_to and l.end_date >= p_from
    ), '[]'::jsonb),

    'overtime', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'number', o.number, 'staff_id', o.staff_id, 'date', o.ot_date,
        'start_time', to_char(o.start_time, 'HH24:MI'), 'end_time', to_char(o.end_time, 'HH24:MI'), 'hours', o.hours
      ) order by o.ot_date)
      from public.overtime_entries o
      where o.status = 'Recorded' and o.ot_date between p_from and p_to
    ), '[]'::jsonb),$r$);
  if v_new = v_def then
    raise exception 'team_schedule patch did not apply';
  end if;
  execute v_new;
end $$;

------------------------------------------------------------------------------
create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261220000000'::text $$;
grant execute on function public.schema_version() to anon, authenticated;
