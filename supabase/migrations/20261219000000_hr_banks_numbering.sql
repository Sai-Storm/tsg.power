-- ============================================================================
-- Banks, document numbering, staff short names, due dates, receipt details,
-- salary components, staff loans, leave / overtime / bonus, master cash book
-- ============================================================================
-- 1. Settings: default due days, payment methods, expense categories, leave
--    types, OT rate, attendance bonus rules, extra document prefixes.
-- 2. Banks: admin keeps the list; everyone picks from the active ones.
-- 3. Staff short names: initials from the full name (Ngwe Phyo -> NP), unique,
--    editable by the administrator.
-- 4. Numbering: every prefix comes from Settings. Job orders are numbered
--    PREFIX-STAFF-Mon-NNN (TSG-NP-Nov-001), one sequence per staff member and
--    month. Counters only go up, so a number is never reused after a delete.
-- 5. Invoices without a due date get invoice date + default due days (14).
-- 6. Cash entries and customer receipts: bank, team leader, remarks; receipts
--    get an official receipt number. One reference can be used only once per
--    invoice (no duplicate receipts).
-- 7. Salary: OT bonus and loan deduction. Net = basic + OT bonus + other bonus
--    - loan deduction - other deductions. Staff loans are paid out from cash
--    and repaid through salary deductions. Staff see their own salary, read
--    only, through my_salary().
-- 8. Leave requests and overtime: staff submit, the administrator approves or
--    rejects. Only approved records count for the bonus.
-- 9. master_cash_book(): every cash movement with method, bank, team leader,
--    remarks, debit / credit and balance, for the Excel export.
--
-- Idempotent: safe to run more than once.

------------------------------------------------------------------------------
-- 0. Repair: the outbound_messages.batch column came from the removed Telegram
--    migration; email delivery still uses it. Live databases already have it;
--    new databases (tests, a fresh project) get it here.
------------------------------------------------------------------------------
alter table public.outbound_messages add column if not exists batch uuid;
create index if not exists idx_outbound_batch on public.outbound_messages(batch) where batch is not null;

------------------------------------------------------------------------------
-- 1. Settings
------------------------------------------------------------------------------
insert into public.settings (key, label, value) values
  ('default_due_days', 'Default payment due (days after invoice date)', '14'),
  ('payment_methods', 'Payment methods (one per line)', E'Cash\nBank Transfer\nMobile Banking\nOther'),
  ('expense_categories', 'Expense categories (one per line)', E'Travel\nFuel\nMeals\nAccommodation\nMaterials\nTip money\nJob\nOffice\nOther'),
  ('leave_types', 'Leave types (one per line)', E'Annual leave\nSick leave\nCasual leave\nUnpaid leave'),
  ('ot_rate_per_hour', 'Overtime rate per hour', '0'),
  ('attendance_bonus_amount', 'Monthly attendance bonus', '0'),
  ('attendance_bonus_max_leave_days', 'Attendance bonus: most leave days allowed in the month', '0'),
  ('bonus_counted_leave_types', 'Leave types that count against the attendance bonus (one per line)', E'Unpaid leave\nCasual leave'),
  ('advance_prefix', 'Advance prefix', 'ADV-'),
  ('receipt_prefix', 'Official receipt prefix', 'OR-'),
  ('cash_prefix', 'Cash / bank voucher prefix', 'CASH-'),
  ('loan_prefix', 'Staff loan prefix', 'LN-'),
  ('leave_prefix', 'Leave request prefix', 'LV-'),
  ('overtime_prefix', 'Overtime prefix', 'OT-')
on conflict (key) do nothing;

-- Reads a number setting; empty or bad values count as the default.
create or replace function public.setting_number(p_key text, p_default numeric default 0)
returns numeric
language sql stable security definer set search_path = public
as $$
  select coalesce((select nullif(regexp_replace(value, '[^0-9.]', '', 'g'), '')::numeric
                   from public.settings where key = p_key), p_default);
$$;

-- Reads a one-per-line list setting.
create or replace function public.setting_lines(p_key text)
returns text[]
language sql stable security definer set search_path = public
as $$
  select coalesce(array_agg(trim(line)) filter (where trim(line) <> ''), '{}')
  from public.settings s, regexp_split_to_table(coalesce(s.value, ''), E'\r?\n') as line
  where s.key = p_key;
$$;
grant execute on function public.setting_number(text, numeric), public.setting_lines(text) to authenticated;

------------------------------------------------------------------------------
-- 2. Banks
------------------------------------------------------------------------------
create table if not exists public.banks (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  account_number text,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists banks_name_uq on public.banks (lower(trim(name)));
alter table public.banks enable row level security;

drop policy if exists banks_read on public.banks;
create policy banks_read on public.banks for select to authenticated
  using (is_active or public.is_admin());
drop policy if exists banks_admin_write on public.banks;
create policy banks_admin_write on public.banks for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
revoke all on public.banks from anon;
grant select, insert, update on public.banks to authenticated;

drop trigger if exists trg_banks_updated on public.banks;
create trigger trg_banks_updated before update on public.banks
  for each row execute function public.set_updated_at();

------------------------------------------------------------------------------
-- 3. Staff short names
------------------------------------------------------------------------------
alter table public.staff add column if not exists short_name text;

-- "Ngwe Phyo" -> NP, "Aung Min Thu" -> AMT, "U Kyaw" -> UK.
create or replace function public.staff_initials(p_name text)
returns text
language sql immutable
as $$
  select coalesce(nullif(upper(string_agg(left(word, 1), '' order by n)), ''), 'ST')
  from regexp_split_to_table(regexp_replace(coalesce(p_name, ''), '[^A-Za-z ]', ' ', 'g'), '\s+') with ordinality as w(word, n)
  where word <> '';
$$;

create or replace function public.set_staff_short_name()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_base text;
  v_try text;
  v_n integer := 1;
begin
  new.short_name := nullif(upper(regexp_replace(coalesce(new.short_name, ''), '[^A-Za-z0-9]', '', 'g')), '');
  if new.short_name is not null then
    if exists (select 1 from public.staff where upper(short_name) = new.short_name and id <> new.id) then
      raise exception 'The short name % is already used by another staff member', new.short_name using errcode = '23505';
    end if;
    return new;
  end if;
  v_base := public.staff_initials(new.name);
  v_try := v_base;
  while exists (select 1 from public.staff where upper(short_name) = v_try and id <> new.id) loop
    v_n := v_n + 1;
    v_try := v_base || v_n;
  end loop;
  new.short_name := v_try;
  return new;
end;
$$;

drop trigger if exists trg_staff_short_name on public.staff;
create trigger trg_staff_short_name before insert or update of short_name, name on public.staff
  for each row execute function public.set_staff_short_name();

-- Fill in existing staff, oldest first, so they keep the plain initials.
do $$
declare r record;
begin
  for r in select id from public.staff where short_name is null order by created_at, id loop
    update public.staff set short_name = null where id = r.id;
  end loop;
end $$;
create unique index if not exists staff_short_name_uq on public.staff (upper(short_name));

-- Everyone may read the short name (it is part of job numbers).
grant select (short_name) on public.staff to authenticated;

create or replace view public.v_staff
with (security_invoker = false) as
select
  s.id, s.employee_id, s.name, s.phone, s.email, s.designation, s.join_date,
  case when public.is_admin() then s.salary end as salary,
  s.status, s.profile_id, s.created_at, s.updated_at, s.deleted_at, s.deleted_by,
  s.name as staff_member,
  (
    select count(*) from public.jobs j
    where j.deleted_at is null
      and (j.assigned_to = s.id or j.team_leader = s.id or coalesce(j.assigned_employees, '[]'::jsonb) ? (s.id::text))
      and lower(j.status) not in ('completed', 'cancelled', 'closed - paid', 'closed - pending payment')
  ) as active_jobs,
  s.short_name
from public.staff s
where s.deleted_at is null
  and (public.is_admin() or public.is_staff());

------------------------------------------------------------------------------
-- 4. Document numbering from Settings
------------------------------------------------------------------------------
-- Prefix for a document type: the Settings value when set, else the default.
create or replace function public.document_prefix(p_type text, p_default text)
returns text
language sql stable security definer set search_path = public
as $$
  select coalesce(nullif(trim((select value from public.settings where key = case p_type
    when 'job' then 'job_order_prefix'
    when 'cash_entry' then 'cash_prefix'
    else p_type || '_prefix' end)), ''), p_default);
$$;

-- Same arguments as before (key, default prefix, padding, 'year'), but the
-- prefix now comes from Settings, and a number that already exists (e.g. an
-- imported one) is skipped. The counter belongs to the document type, not the
-- prefix, so changing a prefix never restarts or reuses a sequence.
create or replace function public.set_document_number()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := tg_argv[0];
  v_prefix text := public.document_prefix(tg_argv[0], tg_argv[1]);
  v_pad integer := coalesce(nullif(tg_argv[2], ''), '4')::integer;
  v_yearly boolean := coalesce(nullif(tg_argv[3], ''), '') = 'year';
  v_number text;
  v_taken boolean;
begin
  if new.number is not null and new.number <> '' then
    return new;
  end if;
  if v_yearly then
    v_key := v_key || '_' || to_char(now(), 'YYYY');
    v_prefix := v_prefix || to_char(now(), 'YYYY') || '-';
  end if;
  loop
    v_number := public.next_document_number(v_key, v_prefix, v_pad);
    execute format('select exists (select 1 from %I.%I where number = $1)', tg_table_schema, tg_table_name)
      into v_taken using v_number;
    exit when not v_taken;
  end loop;
  new.number := v_number;
  return new;
end;
$$;

-- Job orders: PREFIX-STAFF-Mon-NNN, one sequence per staff member and month.
-- The staff member is the one who creates the job order (their own account);
-- when an administrator without a staff record creates it, the team leader,
-- then the assigned technician is used.
create or replace function public.set_job_number()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_short text;
  v_local timestamp := now() at time zone 'Asia/Yangon';
  v_prefix text := public.document_prefix('job', 'TSG');
  v_number text;
begin
  if new.number is not null and new.number <> '' then
    return new;
  end if;
  select s.short_name into v_short from public.staff s
  where s.deleted_at is null and s.profile_id = coalesce(new.created_by, auth.uid())
  limit 1;
  if v_short is null then
    select s.short_name into v_short from public.staff s where s.id = coalesce(new.team_leader, new.assigned_to);
  end if;
  v_short := coalesce(v_short, 'GEN');
  v_prefix := regexp_replace(v_prefix, '-+$', '');
  loop
    v_number := public.next_document_number(
      'job_' || v_short || '_' || to_char(v_local, 'YYYY-MM'),
      v_prefix || '-' || v_short || '-' || to_char(v_local, 'Mon') || '-', 3);
    exit when not exists (select 1 from public.jobs where number = v_number);
  end loop;
  new.number := v_number;
  return new;
end;
$$;

drop trigger if exists trg_jobs_number on public.jobs;
create trigger trg_jobs_number before insert on public.jobs
  for each row execute function public.set_job_number();

------------------------------------------------------------------------------
-- 5. Invoice due date: invoice date + default due days when left empty
------------------------------------------------------------------------------
create or replace function public.set_invoice_due_date()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.due_date is null then
    new.due_date := coalesce(new.date, current_date) + public.setting_number('default_due_days', 14)::integer;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_invoices_due_date on public.invoices;
create trigger trg_invoices_due_date before insert or update of date, due_date on public.invoices
  for each row execute function public.set_invoice_due_date();

------------------------------------------------------------------------------
-- 6. Cash entries and customer receipts: bank, team leader, remarks
------------------------------------------------------------------------------
alter table public.cash_entries
  add column if not exists bank_id uuid references public.banks(id) on delete set null,
  add column if not exists team_leader_id uuid references public.staff(id) on delete set null,
  add column if not exists remarks text;

alter table public.invoice_payments
  add column if not exists receipt_no text,
  add column if not exists reference text,
  add column if not exists bank_id uuid references public.banks(id) on delete set null,
  add column if not exists team_leader_id uuid references public.staff(id) on delete set null,
  add column if not exists remarks text;
create unique index if not exists invoice_payments_receipt_no_uq on public.invoice_payments (receipt_no);
-- The same bank / receipt reference cannot be recorded twice on one invoice.
create unique index if not exists invoice_payments_reference_uq
  on public.invoice_payments (invoice_id, lower(trim(reference))) where coalesce(trim(reference), '') <> '';

-- invoice_payments has no "number" column: give it its own numbering trigger.
create or replace function public.set_receipt_number()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_number text;
begin
  if coalesce(new.receipt_no, '') <> '' then
    return new;
  end if;
  loop
    v_number := public.next_document_number('receipt_' || to_char(now(), 'YYYY'),
      public.document_prefix('receipt', 'OR-') || to_char(now(), 'YYYY') || '-', 4);
    exit when not exists (select 1 from public.invoice_payments where receipt_no = v_number);
  end loop;
  new.receipt_no := v_number;
  return new;
end;
$$;
drop trigger if exists trg_invoice_payments_receipt_no on public.invoice_payments;
create trigger trg_invoice_payments_receipt_no before insert on public.invoice_payments
  for each row execute function public.set_receipt_number();

-- Existing receipts get a number too (in date order).
do $$
declare r record;
begin
  for r in select id from public.invoice_payments where receipt_no is null order by date, created_at loop
    update public.invoice_payments
    set receipt_no = public.next_document_number('receipt_legacy', 'OR-OLD-', 4)
    where id = r.id;
  end loop;
end $$;

-- A bank, when given, must be active.
create or replace function public.check_active_bank(p_bank uuid)
returns void
language plpgsql stable security definer set search_path = public
as $$
begin
  if p_bank is not null and not exists (select 1 from public.banks where id = p_bank and is_active) then
    raise exception 'Choose an active bank' using errcode = '23514';
  end if;
end;
$$;

create or replace function public.guard_cash_entry_bank()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.bank_id is distinct from (case when tg_op = 'UPDATE' then old.bank_id end) then
    perform public.check_active_bank(new.bank_id);
  end if;
  return new;
end;
$$;
drop trigger if exists trg_cash_entries_bank on public.cash_entries;
create trigger trg_cash_entries_bank before insert or update of bank_id on public.cash_entries
  for each row execute function public.guard_cash_entry_bank();

create or replace function public.record_invoice_payment(p_invoice uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_amount numeric := coalesce(nullif(p_payload->>'amount', '')::numeric, 0);
  v_bank uuid := nullif(p_payload->>'bank_id', '')::uuid;
  v_leader uuid := nullif(p_payload->>'team_leader_id', '')::uuid;
  v_reference text := nullif(trim(coalesce(p_payload->>'reference', '')), '');
  v_invoice public.invoices;
  v_due numeric;
begin
  if not (public.is_staff() or public.is_admin()) then
    raise exception 'Not authorized to record payments' using errcode = '42501';
  end if;
  if v_amount <= 0 then
    raise exception 'Payment amount must be greater than zero';
  end if;
  -- Lock the invoice so two people cannot record the same payment at once.
  select total - amount_received, job_id into v_due, v_invoice.job_id
  from public.invoices where id = p_invoice and deleted_at is null for update;
  if v_due is null then
    raise exception 'Invoice not found';
  end if;
  if v_amount > v_due then
    raise exception 'Payment is more than the outstanding balance (%)', v_due;
  end if;
  perform public.check_active_bank(v_bank);
  if v_reference is not null and exists (
    select 1 from public.invoice_payments
    where invoice_id = p_invoice and lower(trim(reference)) = lower(v_reference)
  ) then
    raise exception 'Reference % is already recorded on this invoice', v_reference using errcode = '23505';
  end if;
  if v_leader is null and v_invoice.job_id is not null then
    select team_leader into v_leader from public.jobs where id = v_invoice.job_id;
  end if;

  insert into public.invoice_payments (invoice_id, amount, date, method, notes, reference, bank_id, team_leader_id, remarks, receipt_no, created_by)
  values (
    p_invoice, v_amount,
    coalesce(nullif(p_payload->>'date', '')::date, current_date),
    coalesce(nullif(p_payload->>'method', ''), 'Cash'),
    p_payload->>'notes', v_reference, v_bank, v_leader,
    nullif(p_payload->>'remarks', ''), nullif(trim(coalesce(p_payload->>'receipt_no', '')), ''),
    auth.uid()
  );

  update public.invoices set amount_received = amount_received + v_amount
  where id = p_invoice
  returning * into v_invoice;
  return to_jsonb(v_invoice);
end;
$$;

------------------------------------------------------------------------------
-- 7. Salary components, staff loans, staff read-only salary
------------------------------------------------------------------------------
alter table public.salaries
  add column if not exists ot_bonus numeric(14,2) not null default 0,
  add column if not exists loan_deduction numeric(14,2) not null default 0,
  add column if not exists ot_hours numeric(8,2) not null default 0;

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'salaries' and column_name = 'net_pay'
      and generation_expression ilike '%loan_deduction%'
  ) then
    drop view if exists public.v_salaries;
    alter table public.salaries drop column if exists net_pay;
    alter table public.salaries drop column if exists gross_pay;
    alter table public.salaries
      add column gross_pay numeric(14,2) generated always as (basic_salary + allowances + ot_bonus) stored,
      add column net_pay numeric(14,2) generated always as (greatest(basic_salary + allowances + ot_bonus - deductions - loan_deduction, 0)) stored;
  end if;
end $$;

alter table public.salaries drop constraint if exists salaries_parts_not_negative;
alter table public.salaries add constraint salaries_parts_not_negative
  check (basic_salary >= 0 and allowances >= 0 and ot_bonus >= 0 and deductions >= 0 and loan_deduction >= 0);

create or replace view public.v_salaries
with (security_invoker = true) as
select s.id,
  s.voucher_no as voucher,
  st.name as staff_member,
  s.salary_month,
  public.money(s.net_pay) as net_pay,
  s.paid_on,
  s.status,
  s.staff_id,
  s.basic_salary,
  s.allowances,
  s.deductions,
  s.gross_pay,
  s.payment_method,
  s.notes,
  s.created_by,
  s.created_at,
  s.updated_at,
  s.ot_bonus,
  s.loan_deduction,
  s.ot_hours,
  s.net_pay as net_pay_value
from public.salaries s
left join public.staff st on st.id = s.staff_id
where s.deleted_at is null;
grant select on public.v_salaries to authenticated;

create table if not exists public.staff_loans (
  id uuid primary key default gen_random_uuid(),
  number text unique,
  staff_id uuid not null references public.staff(id) on delete cascade,
  date date not null default current_date,
  amount numeric(14,2) not null check (amount > 0),
  reason text,
  method text not null default 'Cash',
  bank_id uuid references public.banks(id) on delete set null,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid references public.profiles(id)
);
alter table public.staff_loans enable row level security;
drop policy if exists staff_loans_admin on public.staff_loans;
create policy staff_loans_admin on public.staff_loans for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
revoke all on public.staff_loans from anon;
grant select, insert, update on public.staff_loans to authenticated;
drop trigger if exists trg_staff_loans_number on public.staff_loans;
create trigger trg_staff_loans_number before insert on public.staff_loans
  for each row execute function public.set_document_number('loan', 'LN-', '4', 'year');
drop trigger if exists trg_staff_loans_updated on public.staff_loans;
create trigger trg_staff_loans_updated before update on public.staff_loans
  for each row execute function public.set_updated_at();

-- Loan still owed = loans given - loan deductions on salaries past draft
-- (approved or paid), so the same loan cannot be deducted twice.
create or replace function public.staff_loan_outstanding(p_staff uuid, p_except_salary uuid default null)
returns numeric
language sql stable security definer set search_path = public
as $$
  select coalesce((select sum(amount) from public.staff_loans where staff_id = p_staff and deleted_at is null), 0)
       - coalesce((select sum(loan_deduction) from public.salaries
                   where staff_id = p_staff and deleted_at is null
                     and (p_except_salary is null or id <> p_except_salary)
                     and lower(status) <> 'draft'), 0);
$$;

-- A salary cannot deduct more loan than the staff member still owes, and a
-- paid salary cannot be changed.
create or replace function public.guard_salary_parts()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and lower(coalesce(old.status, '')) = 'paid' and (
       new.basic_salary is distinct from old.basic_salary or new.allowances is distinct from old.allowances
    or new.ot_bonus is distinct from old.ot_bonus or new.deductions is distinct from old.deductions
    or new.loan_deduction is distinct from old.loan_deduction or new.staff_id is distinct from old.staff_id) then
    raise exception 'A paid salary cannot be changed' using errcode = '42501';
  end if;
  if coalesce(new.loan_deduction, 0) > 0
     and new.loan_deduction > public.staff_loan_outstanding(new.staff_id, new.id) then
    raise exception 'Loan deduction is more than the loan still owed (%)',
      public.staff_loan_outstanding(new.staff_id, new.id) using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_salaries_guard_parts on public.salaries;
create trigger trg_salaries_guard_parts before insert or update on public.salaries
  for each row execute function public.guard_salary_parts();

-- One salary per staff member and month.
-- (Added only when existing data has no duplicates, so the migration never fails.)
do $$
begin
  if not exists (select 1 from public.salaries where deleted_at is null
                 group by staff_id, salary_month having count(*) > 1) then
    create unique index if not exists salaries_staff_month_uq
      on public.salaries (staff_id, salary_month) where deleted_at is null;
  end if;
end $$;

-- Paying a salary posts the net amount to the cash book (new formula).
create or replace function public.trg_salary_paid()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_amount numeric := greatest(coalesce(new.basic_salary, 0) + coalesce(new.allowances, 0) + coalesce(new.ot_bonus, 0)
                              - coalesce(new.deductions, 0) - coalesce(new.loan_deduction, 0), 0);
begin
  if lower(coalesce(new.status, '')) = 'paid' and lower(coalesce(old.status, '')) <> 'paid' then
    select name into v_name from public.staff where id = new.staff_id;
    if new.paid_on is null then
      new.paid_on := current_date;
    end if;
    if v_amount > 0 then
      insert into public.cash_entries (type, date, account, reference_type, source_id, counterparty, amount, method, description, status, posted_at, created_by)
      values (
        'Payment', coalesce(new.paid_on, current_date), 'Bank', 'Salary', new.id::text,
        coalesce(v_name, 'Staff member'), v_amount, coalesce(new.payment_method, 'Bank transfer'),
        'Salary ' || new.salary_month, 'Posted', now(), auth.uid()
      );
    end if;
  end if;
  return new;
end;
$$;

-- Staff: own salary only, read only. Drafts stay hidden until prepared.
create or replace function public.my_salary()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_staff public.staff;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  select * into v_staff from public.staff
  where profile_id = auth.uid() and deleted_at is null limit 1;
  if v_staff.id is null then
    return jsonb_build_object('staff', null, 'salaries', '[]'::jsonb, 'loans', '[]'::jsonb, 'loan_outstanding', 0);
  end if;
  return jsonb_build_object(
    'staff', jsonb_build_object('name', v_staff.name, 'employee_id', v_staff.employee_id, 'designation', v_staff.designation),
    'salaries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'voucher', s.voucher_no, 'month', s.salary_month,
        'basic', s.basic_salary, 'ot_hours', s.ot_hours, 'ot_bonus', s.ot_bonus, 'other_bonus', s.allowances,
        'loan_deduction', s.loan_deduction, 'deductions', s.deductions,
        'gross', s.gross_pay, 'net', s.net_pay, 'status', s.status,
        'paid_on', s.paid_on, 'payment_method', s.payment_method
      ) order by s.salary_month desc)
      from public.salaries s
      where s.staff_id = v_staff.id and s.deleted_at is null and lower(s.status) <> 'draft'
    ), '[]'::jsonb),
    'loans', coalesce((
      select jsonb_agg(jsonb_build_object('number', l.number, 'date', l.date, 'amount', l.amount, 'reason', l.reason) order by l.date desc)
      from public.staff_loans l where l.staff_id = v_staff.id and l.deleted_at is null
    ), '[]'::jsonb),
    'loan_outstanding', public.staff_loan_outstanding(v_staff.id)
  );
end;
$$;
revoke all on function public.my_salary() from public, anon;
grant execute on function public.my_salary() to authenticated;
revoke all on function public.staff_loan_outstanding(uuid, uuid) from public, anon;
grant execute on function public.staff_loan_outstanding(uuid, uuid) to authenticated;

------------------------------------------------------------------------------
-- 8. Leave and overtime
------------------------------------------------------------------------------
create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  number text unique,
  staff_id uuid not null references public.staff(id) on delete cascade,
  leave_type text not null,
  start_date date not null,
  end_date date not null,
  days numeric(5,1) not null check (days > 0),
  reason text,
  status text not null default 'Pending' check (status in ('Pending', 'Approved', 'Rejected', 'Cancelled')),
  decision_note text,
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);

create table if not exists public.overtime_entries (
  id uuid primary key default gen_random_uuid(),
  number text unique,
  staff_id uuid not null references public.staff(id) on delete cascade,
  ot_date date not null,
  start_time time not null,
  end_time time not null,
  hours numeric(5,2) not null check (hours > 0 and hours <= 24),
  job_id uuid references public.jobs(id) on delete set null,
  reason text,
  status text not null default 'Pending' check (status in ('Pending', 'Approved', 'Rejected', 'Cancelled')),
  decision_note text,
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists leave_requests_staff_idx on public.leave_requests (staff_id, start_date);
create index if not exists overtime_entries_staff_idx on public.overtime_entries (staff_id, ot_date);

drop trigger if exists trg_leave_requests_number on public.leave_requests;
create trigger trg_leave_requests_number before insert on public.leave_requests
  for each row execute function public.set_document_number('leave', 'LV-', '4', 'year');
drop trigger if exists trg_overtime_entries_number on public.overtime_entries;
create trigger trg_overtime_entries_number before insert on public.overtime_entries
  for each row execute function public.set_document_number('overtime', 'OT-', '4', 'year');
drop trigger if exists trg_leave_requests_updated on public.leave_requests;
create trigger trg_leave_requests_updated before update on public.leave_requests
  for each row execute function public.set_updated_at();
drop trigger if exists trg_overtime_entries_updated on public.overtime_entries;
create trigger trg_overtime_entries_updated before update on public.overtime_entries
  for each row execute function public.set_updated_at();

-- Read: own records, or everything for the administrator. Writes go through
-- the functions below only.
alter table public.leave_requests enable row level security;
alter table public.overtime_entries enable row level security;
drop policy if exists leave_requests_read on public.leave_requests;
create policy leave_requests_read on public.leave_requests for select to authenticated
  using (public.is_admin() or staff_id in (select public.my_staff_ids()));
drop policy if exists overtime_entries_read on public.overtime_entries;
create policy overtime_entries_read on public.overtime_entries for select to authenticated
  using (public.is_admin() or staff_id in (select public.my_staff_ids()));
revoke all on public.leave_requests, public.overtime_entries from anon, authenticated;
grant select on public.leave_requests, public.overtime_entries to authenticated;

-- Staff member the request is for: an administrator may name anyone; everyone
-- else is always themselves.
create or replace function public.hr_target_staff(p_staff uuid)
returns uuid
language plpgsql stable security definer set search_path = public
as $$
declare
  v_staff uuid;
begin
  if public.is_admin() and p_staff is not null then
    return p_staff;
  end if;
  v_staff := public.current_staff_id();
  if v_staff is null then
    raise exception 'Your account is not linked to a staff record. Ask the administrator.' using errcode = '42501';
  end if;
  return v_staff;
end;
$$;

create or replace function public.notify_admins(p_title text, p_details text, p_related text)
returns void
language sql security definer set search_path = public
as $$
  insert into public.notifications (user_id, title, details, related_to)
  select p.id, p_title, p_details, p_related from public.profiles p
  where lower(p.role) = 'admin' and p.is_active and p.id is distinct from auth.uid();
$$;

create or replace function public.submit_leave_request(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff uuid := public.hr_target_staff(nullif(p_payload->>'staff_id', '')::uuid);
  v_start date := nullif(p_payload->>'start_date', '')::date;
  v_end date := coalesce(nullif(p_payload->>'end_date', '')::date, nullif(p_payload->>'start_date', '')::date);
  v_type text := nullif(trim(coalesce(p_payload->>'leave_type', '')), '');
  v_days numeric := nullif(p_payload->>'days', '')::numeric;
  v_row public.leave_requests;
  v_name text;
begin
  if v_start is null or v_type is null then
    raise exception 'Leave type and start date are required';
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
             where staff_id = v_staff and status in ('Pending', 'Approved')
               and daterange(start_date, end_date, '[]') && daterange(v_start, v_end, '[]')) then
    raise exception 'There is already a leave request for these dates' using errcode = '23505';
  end if;
  insert into public.leave_requests (staff_id, leave_type, start_date, end_date, days, reason, created_by)
  values (v_staff, v_type, v_start, v_end, v_days, nullif(p_payload->>'reason', ''), auth.uid())
  returning * into v_row;
  select name into v_name from public.staff where id = v_staff;
  perform public.notify_admins('Leave request ' || v_row.number,
    coalesce(v_name, 'Staff') || ': ' || v_type || ', ' || v_days || ' day(s) from ' || to_char(v_start, 'DD Mon YYYY'), 'Leave & overtime');
  return to_jsonb(v_row);
end;
$$;

create or replace function public.submit_overtime(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff uuid := public.hr_target_staff(nullif(p_payload->>'staff_id', '')::uuid);
  v_date date := nullif(p_payload->>'ot_date', '')::date;
  v_start time := nullif(p_payload->>'start_time', '')::time;
  v_end time := nullif(p_payload->>'end_time', '')::time;
  v_hours numeric;
  v_row public.overtime_entries;
  v_name text;
begin
  if v_date is null or v_start is null or v_end is null then
    raise exception 'OT date, start time and end time are required';
  end if;
  if v_date > current_date + 1 then
    raise exception 'Overtime cannot be recorded for a future date';
  end if;
  -- An end time before the start time means the work ran past midnight.
  v_hours := round((extract(epoch from (v_end - v_start)) / 3600.0
             + case when v_end <= v_start then 24 else 0 end)::numeric, 2);
  if exists (select 1 from public.overtime_entries
             where staff_id = v_staff and ot_date = v_date and status in ('Pending', 'Approved')
               and tsrange(ot_date + start_time, ot_date + start_time + make_interval(secs => hours * 3600))
                && tsrange(v_date + v_start, v_date + v_start + make_interval(secs => v_hours * 3600))) then
    raise exception 'There is already overtime recorded for this time' using errcode = '23505';
  end if;
  insert into public.overtime_entries (staff_id, ot_date, start_time, end_time, hours, job_id, reason, created_by)
  values (v_staff, v_date, v_start, v_end, v_hours, nullif(p_payload->>'job_id', '')::uuid, nullif(p_payload->>'reason', ''), auth.uid())
  returning * into v_row;
  select name into v_name from public.staff where id = v_staff;
  perform public.notify_admins('Overtime ' || v_row.number,
    coalesce(v_name, 'Staff') || ': ' || v_hours || ' h on ' || to_char(v_date, 'DD Mon YYYY'), 'Leave & overtime');
  return to_jsonb(v_row);
end;
$$;

-- Approve / reject (administrator) or cancel (own pending request).
create or replace function public.decide_hr_request(p_kind text, p_id uuid, p_decision text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_table text := case p_kind when 'leave' then 'leave_requests' when 'overtime' then 'overtime_entries' end;
  v_status text;
  v_staff uuid;
  v_new text := case lower(coalesce(p_decision, '')) when 'approve' then 'Approved' when 'reject' then 'Rejected' when 'cancel' then 'Cancelled' end;
  v_profile uuid;
  v_number text;
  v_result jsonb;
begin
  if v_table is null or v_new is null then
    raise exception 'Unknown request or decision';
  end if;
  execute format('select status, staff_id, number from public.%I where id = $1 for update', v_table)
    into v_status, v_staff, v_number using p_id;
  if v_status is null then
    raise exception 'Request not found';
  end if;
  if v_new = 'Cancelled' then
    if not (public.is_admin() or v_staff in (select public.my_staff_ids())) then
      raise exception 'Not allowed' using errcode = '42501';
    end if;
    if v_status <> 'Pending' then
      raise exception 'Only a pending request can be cancelled';
    end if;
  else
    if not public.is_admin() then
      raise exception 'Only the administrator can approve or reject' using errcode = '42501';
    end if;
    if v_status <> 'Pending' and not (v_status = 'Approved' and v_new = 'Rejected') then
      raise exception 'This request is already %', lower(v_status);
    end if;
    if v_new = 'Rejected' and coalesce(trim(p_note), '') = '' then
      raise exception 'Give a reason for the rejection';
    end if;
    -- An approved OT already paid out in a salary cannot be withdrawn.
    if p_kind = 'overtime' and v_status = 'Approved' and exists (
      select 1 from public.overtime_entries o join public.salaries s
        on s.staff_id = o.staff_id and s.salary_month = to_char(o.ot_date, 'YYYY-MM')
      where o.id = p_id and s.deleted_at is null and lower(s.status) = 'paid' and s.ot_bonus > 0) then
      raise exception 'The salary with this overtime is already paid';
    end if;
  end if;
  execute format('update public.%I set status = $2, decision_note = $3, decided_by = auth.uid(), decided_at = now() where id = $1 returning to_jsonb(%I.*)', v_table, v_table)
    into v_result using p_id, v_new, nullif(trim(coalesce(p_note, '')), '');
  if v_new in ('Approved', 'Rejected') then
    select profile_id into v_profile from public.staff where id = v_staff;
    if v_profile is not null then
      insert into public.notifications (user_id, title, details, related_to)
      values (v_profile, (case p_kind when 'leave' then 'Leave ' else 'Overtime ' end) || v_number || ' ' || lower(v_new),
              nullif(trim(coalesce(p_note, '')), ''), 'Leave & overtime');
    end if;
  end if;
  return v_result;
end;
$$;

revoke all on function public.submit_leave_request(jsonb), public.submit_overtime(jsonb),
  public.decide_hr_request(text, uuid, text, text), public.hr_target_staff(uuid),
  public.notify_admins(text, text, text) from public, anon;
grant execute on function public.submit_leave_request(jsonb), public.submit_overtime(jsonb),
  public.decide_hr_request(text, uuid, text, text) to authenticated;

------------------------------------------------------------------------------
-- Bonus: approved OT x OT rate + attendance bonus, then added to the salary
------------------------------------------------------------------------------
create or replace function public.bonus_preview(p_month text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_from date;
  v_to date;
  v_rate numeric := public.setting_number('ot_rate_per_hour', 0);
  v_bonus numeric := public.setting_number('attendance_bonus_amount', 0);
  v_max numeric := public.setting_number('attendance_bonus_max_leave_days', 0);
  v_types text[] := public.setting_lines('bonus_counted_leave_types');
begin
  if not public.is_admin() then
    raise exception 'Only the administrator can calculate bonuses' using errcode = '42501';
  end if;
  if p_month !~ '^\d{4}-\d{2}$' then
    raise exception 'Month must look like 2026-11';
  end if;
  v_from := (p_month || '-01')::date;
  v_to := (v_from + interval '1 month - 1 day')::date;
  return jsonb_build_object(
    'month', p_month, 'ot_rate', v_rate, 'attendance_bonus', v_bonus, 'max_leave_days', v_max, 'counted_leave_types', to_jsonb(v_types),
    'rows', coalesce((
      select jsonb_agg(r order by r->>'staff')
      from (
        select jsonb_build_object(
          'staff_id', st.id, 'staff', st.name, 'short_name', st.short_name,
          'ot_hours', ot.hours, 'ot_bonus', round(ot.hours * v_rate, 2),
          'pending_ot', ot.pending,
          'leave_days', lv.days, 'counted_leave_days', lv.counted,
          'attendance_eligible', v_bonus > 0 and lv.counted <= v_max,
          'attendance_bonus', case when v_bonus > 0 and lv.counted <= v_max then v_bonus else 0 end,
          'total', round(ot.hours * v_rate, 2) + case when v_bonus > 0 and lv.counted <= v_max then v_bonus else 0 end,
          'salary_status', sal.status, 'salary_ot_bonus', sal.ot_bonus, 'salary_other_bonus', sal.allowances
        ) as r
        from public.staff st
        cross join lateral (
          select coalesce(sum(hours) filter (where status = 'Approved'), 0) as hours,
                 coalesce(sum(hours) filter (where status = 'Pending'), 0) as pending
          from public.overtime_entries where staff_id = st.id and ot_date between v_from and v_to
        ) ot
        cross join lateral (
          -- Only the part of each approved leave that falls inside the month.
          select coalesce(sum(least(l.days, (least(l.end_date, v_to) - greatest(l.start_date, v_from)) + 1)), 0) as days,
                 coalesce(sum(least(l.days, (least(l.end_date, v_to) - greatest(l.start_date, v_from)) + 1))
                          filter (where l.leave_type = any(v_types)), 0) as counted
          from public.leave_requests l
          where l.staff_id = st.id and l.status = 'Approved' and l.start_date <= v_to and l.end_date >= v_from
        ) lv
        left join public.salaries sal on sal.staff_id = st.id and sal.salary_month = p_month and sal.deleted_at is null
        where st.deleted_at is null and lower(coalesce(st.status, 'active')) = 'active'
      ) x
    ), '[]'::jsonb)
  );
end;
$$;

-- Writes the calculated OT bonus (and attendance bonus, as other bonus) into
-- the month's salary. A missing salary is created as a draft from the staff
-- member's basic salary. Approved and paid salaries are never changed.
create or replace function public.apply_bonus_to_salary(p_month text, p_staff uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row jsonb;
  v_salary public.salaries;
  v_applied integer := 0;
  v_skipped integer := 0;
begin
  if not public.is_admin() then
    raise exception 'Only the administrator can apply bonuses' using errcode = '42501';
  end if;
  for v_row in select value from jsonb_array_elements(public.bonus_preview(p_month)->'rows') loop
    continue when not ((v_row->>'staff_id')::uuid = any(p_staff));
    select * into v_salary from public.salaries
    where staff_id = (v_row->>'staff_id')::uuid and salary_month = p_month and deleted_at is null for update;
    if v_salary.id is not null and lower(v_salary.status) in ('approved', 'paid') then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    if v_salary.id is null then
      insert into public.salaries (staff_id, salary_month, basic_salary, ot_hours, ot_bonus, allowances, status, notes, created_by)
      select st.id, p_month, coalesce(st.salary, 0), (v_row->>'ot_hours')::numeric, (v_row->>'ot_bonus')::numeric,
             (v_row->>'attendance_bonus')::numeric, 'Draft', 'Bonus calculated from approved overtime and leave', auth.uid()
      from public.staff st where st.id = (v_row->>'staff_id')::uuid;
    else
      update public.salaries set ot_hours = (v_row->>'ot_hours')::numeric, ot_bonus = (v_row->>'ot_bonus')::numeric,
             allowances = (v_row->>'attendance_bonus')::numeric
      where id = v_salary.id;
    end if;
    v_applied := v_applied + 1;
  end loop;
  return jsonb_build_object('applied', v_applied, 'skipped', v_skipped);
end;
$$;
revoke all on function public.bonus_preview(text), public.apply_bonus_to_salary(text, uuid[]) from public, anon;
grant execute on function public.bonus_preview(text), public.apply_bonus_to_salary(text, uuid[]) to authenticated;

------------------------------------------------------------------------------
-- Cash movements: staff loans are paid out of cash
------------------------------------------------------------------------------
create or replace function public.cash_movements(p_from date, p_to date)
returns table (
  entry_date date, source text, reference text, category text, job_number text,
  party text, description text, cash_in numeric, cash_out numeric
)
language sql
stable
security definer
set search_path = public
as $$
  select m.* from (
    select ip.date, 'Invoice receipt'::text, i.number, 'Invoice receipt'::text, j.number,
           c.name, concat_ws(' · ', ip.method, nullif(ip.notes, '')), ip.amount, 0::numeric
    from public.invoice_payments ip
    join public.invoices i on i.id = ip.invoice_id and i.deleted_at is null
    left join public.jobs j on j.id = i.job_id
    left join public.customers c on c.id = i.customer_id
    union all
    select ce.date,
           case when lower(ce.type) = 'receipt' then 'Other income' else 'Cash payment' end,
           ce.number,
           coalesce(nullif(ce.reference_type, ''), case when lower(ce.type) = 'receipt' then 'Other income' else 'Cash payment' end),
           j.number, coalesce(ce.counterparty, ce.account), ce.description,
           case when lower(ce.type) = 'receipt' then ce.amount else 0 end,
           case when lower(ce.type) = 'receipt' then 0 else ce.amount end
    from public.cash_entries ce
    left join public.jobs j on j.id = ce.job_id
    where ce.deleted_at is null and lower(ce.status) = 'posted' and lower(ce.type) in ('receipt', 'payment')
    union all
    select coalesce(e.reimbursed_at::date, e.date), 'Expense', e.number, 'Expense · ' || e.category, j.number,
           coalesce(st.name, e.supplier_name, 'Expense'), e.description, 0, e.amount
    from public.expenses e
    left join public.jobs j on j.id = e.job_id
    left join public.staff st on st.id = e.employee_id
    where e.deleted_at is null and lower(e.status) = 'paid'
      and coalesce(e.payment_source, '') not ilike '%advance%'
    union all
    select a.issued_on, 'Staff advance', a.number, 'Staff advance', j.number, st.name, a.purpose, 0, a.amount
    from public.advances a
    left join public.jobs j on j.id = a.job_id
    left join public.staff st on st.id = a.staff_id
    where a.deleted_at is null and a.issued_on is not null and a.kind = 'Advance'
      and lower(a.status) not in ('rejected', 'cancelled', 'pending approval', 'approved')
    union all
    select l.date, 'Staff loan', l.number, 'Staff loan', null::text, st.name, l.reason, 0, l.amount
    from public.staff_loans l
    left join public.staff st on st.id = l.staff_id
    where l.deleted_at is null
  ) as m(entry_date, source, reference, category, job_number, party, description, cash_in, cash_out)
  where (p_from is null or m.entry_date >= p_from)
    and (p_to is null or m.entry_date <= p_to);
$$;
revoke all on function public.cash_movements(date, date) from public, anon, authenticated;

------------------------------------------------------------------------------
-- 9. Master cash book for the Excel export
------------------------------------------------------------------------------
-- Same movements and totals as cash_movements(), with the details people
-- filter on: payment method, bank, team leader, customer / staff, remarks.
create or replace function public.master_cash_book(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_opening numeric;
begin
  if not public.is_finance() then
    raise exception 'Only administrators and finance can export the cash book' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'Choose a valid date range';
  end if;
  v_opening := public.setting_number('opening_cash_balance', 0)
             + coalesce((select sum(cash_in - cash_out) from public.cash_movements(null, p_from - 1)), 0);

  return jsonb_build_object(
    'from', p_from, 'to', p_to, 'opening', v_opening,
    'rows', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.date, r.reference, r.type)
      from (
        select ip.date, ip.receipt_no as reference, 'Customer receipt'::text as type,
               concat_ws(' · ', 'Invoice ' || i.number, nullif(ip.notes, '')) as description,
               c.name as party, j.number as job_order, tl.name as team_leader,
               ip.method, b.name as bank, ip.reference as bank_reference, ip.remarks,
               ip.amount as debit, 0::numeric as credit
        from public.invoice_payments ip
        join public.invoices i on i.id = ip.invoice_id and i.deleted_at is null
        left join public.jobs j on j.id = i.job_id
        left join public.customers c on c.id = i.customer_id
        left join public.staff tl on tl.id = ip.team_leader_id
        left join public.banks b on b.id = ip.bank_id
        where ip.date between p_from and p_to
        union all
        select ce.date, ce.number,
               coalesce(nullif(ce.reference_type, ''), case when lower(ce.type) = 'receipt' then 'Other income' else 'Cash payment' end),
               ce.description, coalesce(ce.counterparty, ce.account), j.number, tl.name,
               ce.method, b.name, ce.source_id, ce.remarks,
               case when lower(ce.type) = 'receipt' then ce.amount else 0 end,
               case when lower(ce.type) = 'receipt' then 0 else ce.amount end
        from public.cash_entries ce
        left join public.jobs j on j.id = ce.job_id
        left join public.staff tl on tl.id = coalesce(ce.team_leader_id, j.team_leader)
        left join public.banks b on b.id = ce.bank_id
        where ce.deleted_at is null and lower(ce.status) = 'posted' and lower(ce.type) in ('receipt', 'payment')
          and ce.date between p_from and p_to
        union all
        select coalesce(e.reimbursed_at::date, e.date), e.number, 'Expense · ' || e.category,
               e.description, coalesce(st.name, e.supplier_name, 'Expense'), j.number, tl.name,
               e.payment_source, null, null, e.notes, 0, e.amount
        from public.expenses e
        left join public.jobs j on j.id = e.job_id
        left join public.staff st on st.id = e.employee_id
        left join public.staff tl on tl.id = j.team_leader
        where e.deleted_at is null and lower(e.status) = 'paid'
          and coalesce(e.payment_source, '') not ilike '%advance%'
          and coalesce(e.reimbursed_at::date, e.date) between p_from and p_to
        union all
        select a.issued_on, a.number, 'Staff advance', a.purpose, st.name, j.number, tl.name,
               a.payment_method, null, a.payment_reference, null, 0, a.amount
        from public.advances a
        left join public.jobs j on j.id = a.job_id
        left join public.staff st on st.id = a.staff_id
        left join public.staff tl on tl.id = j.team_leader
        where a.deleted_at is null and a.issued_on is not null and a.kind = 'Advance'
          and lower(a.status) not in ('rejected', 'cancelled', 'pending approval', 'approved')
          and a.issued_on between p_from and p_to
        union all
        select l.date, l.number, 'Staff loan', l.reason, st.name, null, null,
               l.method, b.name, null, null, 0, l.amount
        from public.staff_loans l
        left join public.staff st on st.id = l.staff_id
        left join public.banks b on b.id = l.bank_id
        where l.deleted_at is null and l.date between p_from and p_to
      ) r
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.master_cash_book(date, date) from public, anon;
grant execute on function public.master_cash_book(date, date) to authenticated;

------------------------------------------------------------------------------
-- 10. Advance sheet for the monthly / yearly Advance Excel
------------------------------------------------------------------------------
-- One row per staff advance released in the period. Submitted = expenses the
-- staff member sent in (not drafts); approved = what the company accepted.
-- Balance > 0: staff still owe the company; < 0: the company still owes staff.
create or replace function public.advance_report(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_finance() then
    raise exception 'Only administrators and finance can export advances' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'Choose a valid date range';
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(r) order by r.date, r.number)
    from (
      select a.number, coalesce(a.issued_on, a.date) as date, st.name as staff, st.short_name, j.number as job_order,
             a.amount, a.purpose, a.status,
             coalesce(x.submitted, 0) as submitted,
             coalesce(x.approved, 0) as approved,
             a.returned_amount as returned,
             a.reimbursed_amount as reimbursed,
             greatest(coalesce(x.approved, 0) - a.amount, 0) as company_pays,
             a.amount - coalesce(x.approved, 0) - a.returned_amount + a.reimbursed_amount as balance,
             a.settled_at
      from public.advances a
      left join public.staff st on st.id = a.staff_id
      left join public.jobs j on j.id = a.job_id
      left join lateral (
        select sum(e.amount) filter (where lower(e.status) <> 'draft') as submitted,
               sum(e.amount) filter (where lower(e.status) in ('approved', 'paid')) as approved
        from public.expenses e
        where e.advance_id = a.id and e.deleted_at is null
      ) x on true
      where a.deleted_at is null and a.kind = 'Advance'
        and lower(a.status) not in ('pending approval', 'approved', 'rejected', 'cancelled')
        and coalesce(a.issued_on, a.date) between p_from and p_to
    ) r
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.advance_report(date, date) from public, anon;
grant execute on function public.advance_report(date, date) to authenticated;

------------------------------------------------------------------------------
-- Recycle bin / audit: new tables are covered by the usual history columns.
------------------------------------------------------------------------------
create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261219000000'::text $$;
grant execute on function public.schema_version() to anon, authenticated;
