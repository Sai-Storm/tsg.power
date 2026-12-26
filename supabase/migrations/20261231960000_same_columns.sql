-- ============================================================================
-- Old data and the working Excel files use the same columns.
-- ============================================================================
-- Old income, cash & bank and expense records keep both the old reference
-- number ("Reference") and the bank or slip number ("Bank / slip ref."), and
-- old expenses keep their bank. Exports then show each value in the column it
-- was entered in. The number the ERP gave is in Remarks.
-- The functions below are those of 20261231900000 with these columns added.
-- Safe to run again.
-- ============================================================================

-- 1. Columns -------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'cash_entries' and column_name = 'old_reference') then
    alter table public.cash_entries add column old_reference text;
    -- Old records saved before this had their reference in the slip column. Only once.
    perform set_config('tsg.audit_reason', 'Reference moved to its own column', true);
    update public.cash_entries ce set old_reference = ce.source_id, source_id = null
    from public.import_batches b
    where b.id = ce.import_batch and b.source = 'Historical entry' and nullif(ce.source_id, '') is not null;
    perform set_config('tsg.audit_reason', '', true);
  end if;
end $$;
alter table public.expenses add column if not exists old_reference text;
alter table public.expenses add column if not exists bank_id uuid references public.banks(id) on delete set null;
alter table public.expenses add column if not exists bank_reference text;

-- 2. Views for the lists and exports (new columns at the end) --------------------
create or replace view public.v_cash_entries
with (security_invoker = true) as
select ce.id, ce.number, ce.type, ce.date, ce.account, ce.reference_type, ce.source_id,
  ce.job_id, ce.counterparty, ce.amount, ce.method, ce.description, ce.attachment,
  ce.status, ce.posted_at, ce.created_by, ce.created_at, ce.updated_at,
  ce.deleted_at, ce.deleted_by,
  j.number as job_order,
  ce.bank_id, ce.team_leader_id, ce.remarks,
  b.name as bank_name,
  tl.name as team_leader_name,
  ce.import_batch,
  (ce.import_batch is not null) as historical,
  ce.old_reference
from public.cash_entries ce
left join public.jobs j on j.id = ce.job_id
left join public.banks b on b.id = ce.bank_id
left join public.staff tl on tl.id = ce.team_leader_id
where ce.deleted_at is null;

create or replace view public.v_expenses
with (security_invoker = true) as
select
  e.id,
  e.number as reference,
  e.number as voucher,
  case when e.payment_source = 'Employee' and e.employee_id is not null
       then 'Staff expense claim' else 'Expense' end::text as type,
  e.category,
  coalesce(st.name, e.supplier_name, 'Company') as employee_source,
  j.number as job_order,
  e.date,
  public.money(e.amount) as amount,
  e.status,
  e.id as expense_id,
  e.amount as amount_value,
  e.employee_id,
  e.job_id,
  e.office_type,
  e.supplier_id,
  e.supplier_name,
  e.currency,
  e.description,
  e.payment_source,
  e.advance_id,
  e.receipt_file,
  e.exception_reason,
  e.approved_by,
  e.approved_at,
  e.reimbursed_at,
  e.created_by,
  e.created_at,
  e.updated_at,
  (e.import_batch is not null) as historical,
  e.old_reference,
  eb.name as bank_name,
  e.bank_reference,
  e.payment_source as payment_method
from public.expenses e
left join public.staff st on st.id = e.employee_id
left join public.jobs j on j.id = e.job_id
left join public.banks eb on eb.id = e.bank_id
where e.deleted_at is null
  and e.advance_id is null
union all
select
  ce.id,
  ce.number,
  ce.number,
  ('Cash ' || ce.type)::text,
  'Cash'::text,
  coalesce(ce.counterparty, ce.account, 'Company cash'),
  j.number,
  ce.date,
  public.money(ce.amount),
  ce.status,
  ce.id,
  ce.amount,
  null,
  ce.job_id,
  null,
  null,
  null,
  null,
  ce.description,
  null,
  null,
  ce.attachment,
  null,
  null,
  null,
  null,
  ce.created_by,
  ce.created_at,
  ce.updated_at,
  (ce.import_batch is not null),
  ce.old_reference,
  cb.name,
  ce.source_id,
  ce.method
from public.cash_entries ce
left join public.jobs j on j.id = ce.job_id
left join public.banks cb on cb.id = ce.bank_id
where ce.deleted_at is null and public.is_finance();

create or replace view public.v_fixed_assets
with (security_invoker = true) as
select f.*,
  f.name as asset,
  f.number as code,
  f.purchase_date as purchased,
  public.money(f.purchase_cost) as cost,
  coalesce(st.name, 'Unassigned') as assigned_to_name,
  public.money(f.unit_cost) as unit_price,
  public.asset_in_use(f.id) as in_use,
  f.quantity - public.asset_in_use(f.id) as available,
  sp.name as supplier_name
from public.fixed_assets f
left join public.staff st on st.id = f.assigned_to
left join public.suppliers sp on sp.id = f.supplier_id
where f.deleted_at is null;
create or replace view public.v_service_reports with (security_invoker = true) as
select sr.*,
  sr.number as report,
  j.number as job_order,
  j.title as job_title,
  c.name as customer,
  c.name as customer_name,
  c.contact_person as customer_contact,
  c.phone as customer_phone,
  coalesce(nullif(j.site_location, ''), c.billing_address) as site_location,
  m.number as machine_code,
  public.format_machine_label(j.machine_id, j.equipment_type, j.equipment_model, j.serial_number) as machine_label,
  sr.service_date as delivered,
  coalesce(p.name, '—') as prepared_by,
  (select string_agg(st.name, ', ' order by st.name) from public.staff_directory st where coalesce(sr.technicians, '[]'::jsonb) ? st.id::text) as technician_names
from public.service_reports sr
left join public.jobs j on j.id = sr.job_id
left join public.customers c on c.id = j.customer_id
left join public.machines m on m.id = j.machine_id
left join public.profiles p on p.id = sr.submitted_by
where sr.deleted_at is null;

-- 3. Cash book -------------------------------------------------------------------
create or replace function public.cash_movements(p_from date, p_to date)
returns table (
  entry_date date, source text, reference text, category text, job_number text,
  party text, description text, cash_in numeric, cash_out numeric
)
language sql stable security definer set search_path = public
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
           coalesce(ce.old_reference, ce.number),
           coalesce(nullif(ce.reference_type, ''), case when lower(ce.type) = 'receipt' then 'Other income' else 'Cash payment' end),
           j.number, coalesce(ce.counterparty, ce.account), ce.description,
           case when lower(ce.type) = 'receipt' then ce.amount else 0 end,
           case when lower(ce.type) = 'receipt' then 0 else ce.amount end
    from public.cash_entries ce
    left join public.jobs j on j.id = ce.job_id
    where ce.deleted_at is null and lower(ce.status) = 'posted' and lower(ce.type) in ('receipt', 'payment')
    union all
    select coalesce(e.reimbursed_at::date, e.date), 'Expense', coalesce(e.old_reference, e.number), 'Expense · ' || e.category, j.number,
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
    union all
    select pc.issue_date, 'Petty cash given', pc.number, 'Petty cash given', j.number, st.name, pc.purpose, 0, pc.approved_amount
    from public.petty_cash pc
    left join public.jobs j on j.id = pc.job_id
    left join public.staff st on st.id = pc.staff_id
    where pc.status <> 'Cancelled' and not pc.is_opening
    union all
    select c.repaid_on, 'Petty cash repaid', c.number, 'Petty cash · ' || c.expense_type, j.number, st.name,
           concat_ws(' · ', c.job_purpose, c.purpose_other, c.description), 0, c.amount
    from public.petty_cash_claims c
    left join public.jobs j on j.id = c.job_id
    left join public.staff st on st.id = c.staff_id
    where c.status = 'Repaid' and not c.settled_on_close
    union all
    select pc.returned_on, 'Petty cash returned', pc.number, 'Petty cash returned', j.number, st.name, pc.purpose, pc.returned_amount, 0
    from public.petty_cash pc
    left join public.jobs j on j.id = pc.job_id
    left join public.staff st on st.id = pc.staff_id
    where pc.status = 'Closed' and coalesce(pc.returned_amount, 0) > 0
  ) as m(entry_date, source, reference, category, job_number, party, description, cash_in, cash_out)
  where (p_from is null or m.entry_date >= p_from)
    and (p_to is null or m.entry_date <= p_to);
$$;

create or replace function public.master_cash_book(p_from date, p_to date)
returns jsonb
language plpgsql stable security definer set search_path = public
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
               c.name as party, j.number as job_order, j.job_type, tl.name as team_leader,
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
        select ce.date, coalesce(ce.old_reference, ce.number),
               coalesce(nullif(ce.reference_type, ''), case when lower(ce.type) = 'receipt' then 'Other income' else 'Cash payment' end),
               ce.description, coalesce(ce.counterparty, ce.account), j.number, j.job_type, tl.name,
               ce.method, b.name, ce.source_id, concat_ws(' · ', nullif(ce.remarks, ''), case when ce.old_reference is not null then 'ERP no. ' || ce.number end),
               case when lower(ce.type) = 'receipt' then ce.amount else 0 end,
               case when lower(ce.type) = 'receipt' then 0 else ce.amount end
        from public.cash_entries ce
        left join public.jobs j on j.id = ce.job_id
        left join public.staff tl on tl.id = coalesce(ce.team_leader_id, j.team_leader)
        left join public.banks b on b.id = ce.bank_id
        where ce.deleted_at is null and lower(ce.status) = 'posted' and lower(ce.type) in ('receipt', 'payment')
          and ce.date between p_from and p_to
        union all
        select coalesce(e.reimbursed_at::date, e.date), coalesce(e.old_reference, e.number), 'Expense · ' || e.category,
               e.description, coalesce(st.name, e.supplier_name, 'Expense'), j.number, j.job_type, tl.name,
               e.payment_source, b.name, e.bank_reference, concat_ws(' · ', nullif(e.notes, ''), case when e.old_reference is not null then 'ERP no. ' || e.number end), 0, e.amount
        from public.expenses e
        left join public.jobs j on j.id = e.job_id
        left join public.staff st on st.id = e.employee_id
        left join public.staff tl on tl.id = j.team_leader
        left join public.banks b on b.id = e.bank_id
        where e.deleted_at is null and lower(e.status) = 'paid'
          and coalesce(e.payment_source, '') not ilike '%advance%'
          and coalesce(e.reimbursed_at::date, e.date) between p_from and p_to
        union all
        select a.issued_on, a.number, 'Staff advance', a.purpose, st.name, j.number, j.job_type, tl.name,
               a.payment_method, null, a.payment_reference, null, 0, a.amount
        from public.advances a
        left join public.jobs j on j.id = a.job_id
        left join public.staff st on st.id = a.staff_id
        left join public.staff tl on tl.id = j.team_leader
        where a.deleted_at is null and a.issued_on is not null and a.kind = 'Advance'
          and lower(a.status) not in ('rejected', 'cancelled', 'pending approval', 'approved')
          and a.issued_on between p_from and p_to
        union all
        select l.date, l.number, 'Staff loan', l.reason, st.name, null, null, null,
               l.method, b.name, null, null, 0, l.amount
        from public.staff_loans l
        left join public.staff st on st.id = l.staff_id
        left join public.banks b on b.id = l.bank_id
        where l.deleted_at is null and l.date between p_from and p_to
        union all
        select pc.issue_date, pc.number, 'Petty cash given', pc.purpose, st.name, j.number, j.job_type, tl.name,
               pc.method, b.name, pc.reference, null, 0, pc.approved_amount
        from public.petty_cash pc
        left join public.jobs j on j.id = pc.job_id
        left join public.staff st on st.id = pc.staff_id
        left join public.staff tl on tl.id = j.team_leader
        left join public.banks b on b.id = pc.bank_id
        where pc.status <> 'Cancelled' and not pc.is_opening and pc.issue_date between p_from and p_to
        union all
        select c.repaid_on, c.number, 'Petty cash · ' || c.expense_type,
               concat_ws(' · ', c.job_purpose, c.purpose_other, c.description), st.name, j.number, j.job_type, tl.name,
               c.repaid_method, b.name, c.repaid_reference, null, 0, c.amount
        from public.petty_cash_claims c
        left join public.jobs j on j.id = c.job_id
        left join public.staff st on st.id = c.staff_id
        left join public.staff tl on tl.id = j.team_leader
        left join public.banks b on b.id = c.repaid_bank_id
        where c.status = 'Repaid' and not c.settled_on_close and c.repaid_on between p_from and p_to
        union all
        select pc.returned_on, pc.number, 'Petty cash returned', concat_ws(' · ', pc.purpose, pc.close_note), st.name, j.number, j.job_type, tl.name,
               pc.return_method, null, null, null, pc.returned_amount, 0
        from public.petty_cash pc
        left join public.jobs j on j.id = pc.job_id
        left join public.staff st on st.id = pc.staff_id
        left join public.staff tl on tl.id = j.team_leader
        where pc.status = 'Closed' and coalesce(pc.returned_amount, 0) > 0 and pc.returned_on between p_from and p_to
      ) r
    ), '[]'::jsonb)
  );
end;
$$;

-- 4. Save, list and change old records --------------------------------------------
create or replace function public.save_historical_records(p_module text, p_payload jsonb, p_check_only boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_from date := nullif(p_payload->>'period_from', '')::date;
  v_to date := nullif(p_payload->>'period_to', '')::date;
  v_rows jsonb := coalesce(p_payload->'rows', '[]'::jsonb);
  v_issues jsonb := '[]'::jsonb;
  v_seen jsonb := '{}'::jsonb;
  v_batch uuid;
  v_saved integer := 0;
  r jsonb;
  n integer := 0;
  v_date date;
  v_amount numeric;
  v_in numeric;
  v_out numeric;
  v_type text;
  v_party text;
  v_bank uuid;
  v_job uuid;
  v_staff uuid;
  v_key text;
  v_dup text;
  v_entry text;
  v_text text;
  -- petty cash
  p record;
  f record;
  v_left numeric;
  v_take numeric;
  v_float uuid;
  v_held numeric;
begin
  if not public.is_finance() then
    raise exception 'Only the administrator or finance can add historical records.' using errcode = '42501';
  end if;
  if p_module not in ('income', 'cash-bank', 'expenses', 'petty-cash') then
    raise exception 'Unknown module %', p_module;
  end if;
  if v_from is null or v_to is null or v_to < v_from then
    raise exception 'Choose the historical period (from and to dates).';
  end if;
  if v_to > current_date then
    raise exception 'Historical records are for past dates: the period must end today or earlier.';
  end if;
  if jsonb_typeof(v_rows) <> 'array' or jsonb_array_length(v_rows) = 0 then
    raise exception 'Add at least one row.';
  end if;
  if jsonb_array_length(v_rows) > 2000 then
    raise exception 'Save at most 2,000 rows at a time.';
  end if;

  create temp table if not exists hist_rows (n int, d jsonb, staff uuid, job uuid, bank uuid, dt date, amount numeric, kind text) on commit drop;
  truncate hist_rows;

  -- Check every row --------------------------------------------------------
  for r in select value from jsonb_array_elements(v_rows) loop
    n := n + 1;
    begin
      v_date := nullif(trim(r->>'date'), '')::date;
    exception when others then v_date := null;
    end;
    v_job := null; v_bank := null; v_staff := null; v_amount := null; v_type := null;
    if v_date is null then
      v_issues := v_issues || jsonb_build_object('row', n, 'error', 'Date is missing or not a date');
    elsif v_date < v_from or v_date > v_to then
      v_issues := v_issues || jsonb_build_object('row', n, 'error', 'Date ' || to_char(v_date, 'DD Mon YYYY') || ' is outside the period');
    end if;

    if nullif(trim(r->>'job'), '') is not null then
      select id into v_job from public.jobs where deleted_at is null and lower(number) = lower(trim(r->>'job')) limit 1;
      if v_job is null then v_issues := v_issues || jsonb_build_object('row', n, 'error', 'Job order "' || trim(r->>'job') || '" is not in the ERP'); end if;
    end if;
    if nullif(trim(r->>'bank'), '') is not null then
      select id into v_bank from public.banks where is_active and (lower(name) = lower(trim(r->>'bank')) or lower(coalesce(account_number, '')) = lower(trim(r->>'bank'))) limit 1;
      if v_bank is null then v_issues := v_issues || jsonb_build_object('row', n, 'error', 'Bank "' || trim(r->>'bank') || '" is not in Settings → Bank accounts'); end if;
    end if;

    if p_module = 'cash-bank' then
      v_in := nullif(r->>'cash_in', '')::numeric; v_out := nullif(r->>'cash_out', '')::numeric;
      if coalesce(v_in, 0) > 0 and coalesce(v_out, 0) > 0 then
        v_issues := v_issues || jsonb_build_object('row', n, 'error', 'Cash in and Cash out both have an amount: use two rows');
      elsif coalesce(v_in, 0) <= 0 and coalesce(v_out, 0) <= 0 then
        v_issues := v_issues || jsonb_build_object('row', n, 'error', 'Cash in or Cash out is needed');
      end if;
      v_amount := coalesce(nullif(v_in, 0), v_out);
      v_type := case when coalesce(v_in, 0) > 0 then 'Receipt' else 'Payment' end;
    else
      v_amount := nullif(r->>'amount', '')::numeric;
      if v_amount is null or v_amount <= 0 then
        v_issues := v_issues || jsonb_build_object('row', n, 'error', 'Amount must be more than 0');
      end if;
      v_type := case p_module when 'income' then 'Receipt' when 'expenses' then 'Expense' else null end;
    end if;

    if p_module in ('income', 'cash-bank') then
      v_party := nullif(trim(r->>'party'), '');
      v_key := v_type || '|' || coalesce(v_date::text, '') || '|' || coalesce(v_amount::text, '') || '|' || lower(coalesce(v_party, ''));
      select number into v_dup from public.cash_entries
      where deleted_at is null and date = v_date and amount = v_amount and lower(type) = lower(v_type)
        and lower(coalesce(counterparty, '')) = lower(coalesce(v_party, '')) limit 1;
    elsif p_module = 'expenses' then
      v_party := nullif(trim(r->>'paid_to'), '');
      v_key := coalesce(v_date::text, '') || '|' || coalesce(v_amount::text, '') || '|' || lower(coalesce(v_party, '')) || '|' || lower(coalesce(r->>'category', ''));
      select number into v_dup from public.expenses
      where deleted_at is null and date = v_date and amount = v_amount
        and lower(coalesce(supplier_name, '')) = lower(coalesce(v_party, ''))
        and lower(category) = lower(coalesce(nullif(trim(r->>'category'), ''), 'Other')) limit 1;
    else
      v_entry := initcap(coalesce(nullif(trim(r->>'entry'), ''), 'Spent'));
      if v_entry not in ('Opening Balance', 'Given', 'Spent', 'Returned') then
        v_issues := v_issues || jsonb_build_object('row', n, 'error', 'Entry must be Opening balance, Given, Spent or Returned');
      end if;
      if nullif(trim(r->>'staff'), '') is null then
        v_issues := v_issues || jsonb_build_object('row', n, 'error', 'Staff member is missing');
      else
        select id into v_staff from public.staff where deleted_at is null
          and (lower(name) = lower(trim(r->>'staff')) or lower(coalesce(short_name, '')) = lower(trim(r->>'staff')) or lower(coalesce(employee_id, '')) = lower(trim(r->>'staff'))) limit 1;
        if v_staff is null then v_issues := v_issues || jsonb_build_object('row', n, 'error', 'Staff member "' || trim(r->>'staff') || '" is not in the ERP'); end if;
      end if;
      v_key := v_entry || '|' || coalesce(v_staff::text, '') || '|' || coalesce(v_date::text, '') || '|' || coalesce(v_amount::text, '') || '|' || lower(coalesce(r->>'expense_type', ''));
      v_dup := null;
      if v_entry = 'Spent' then
        select number into v_dup from public.petty_cash_claims
        where staff_id = v_staff and claim_date = v_date and amount = v_amount and status <> 'Rejected'
          and lower(expense_type) = lower(coalesce(nullif(trim(r->>'expense_type'), ''), 'Other')) limit 1;
      elsif v_entry in ('Given', 'Opening Balance') then
        select number into v_dup from public.petty_cash
        where staff_id = v_staff and issue_date = v_date and approved_amount = v_amount and status <> 'Cancelled' limit 1;
      end if;
      v_type := v_entry;
    end if;

    if v_dup is not null then
      v_issues := v_issues || jsonb_build_object('row', n, 'error', 'Already in the ERP as ' || v_dup);
    elsif v_amount is not null and v_date is not null and v_seen ? v_key then
      v_issues := v_issues || jsonb_build_object('row', n, 'error', 'Same as row ' || (v_seen->>v_key));
    end if;
    if v_amount is not null and v_date is not null and not v_seen ? v_key then v_seen := v_seen || jsonb_build_object(v_key, n); end if;

    insert into hist_rows values (n, r, v_staff, v_job, v_bank, v_date, v_amount, v_type);
  end loop;

  -- Petty cash: money given, spent and returned must add up for each staff member.
  if p_module = 'petty-cash' and jsonb_array_length(v_issues) = 0 then
    for p in select distinct staff from hist_rows loop
      v_held := 0;
      for r in select to_jsonb(h) from hist_rows h where h.staff = p.staff order by h.dt, h.n loop
        v_amount := (r->>'amount')::numeric;
        if r->>'kind' in ('Opening Balance', 'Given') then v_held := v_held + v_amount;
        elsif v_amount > v_held then
          v_issues := v_issues || jsonb_build_object('row', (r->>'n')::int, 'error',
            (select name from public.staff where id = p.staff) || ' holds only ' || public.historical_money(v_held) || ' on ' || to_char((r->>'dt')::date, 'DD Mon YYYY') || ': ' || lower(r->>'kind') || ' ' || public.historical_money(v_amount) || ' is more');
          exit;
        elsif r->>'kind' = 'Returned' then v_held := 0;
        else v_held := v_held - v_amount;
        end if;
      end loop;
      if (select count(*) from hist_rows where staff = p.staff and kind = 'Opening Balance') > 1 then
        v_issues := v_issues || jsonb_build_object('row', (select min(n) from hist_rows where staff = p.staff and kind = 'Opening Balance'), 'error', 'Only one opening balance per staff member');
      end if;
    end loop;
  end if;

  if jsonb_array_length(v_issues) > 0 or p_check_only then
    return jsonb_build_object('ok', jsonb_array_length(v_issues) = 0, 'issues', v_issues, 'saved', 0, 'rows', jsonb_array_length(v_rows));
  end if;

  -- Save ------------------------------------------------------------------------
  insert into public.import_batches (target, file_name, total_rows, status, source, period_from, period_to, opening_balance, note, created_by)
  values (case p_module when 'cash-bank' then 'cash-entries' else p_module end, 'Historical records', jsonb_array_length(v_rows), 'Running', 'Historical entry',
          v_from, v_to, nullif(p_payload->>'opening_balance', '')::numeric, nullif(trim(p_payload->>'note'), ''), auth.uid())
  returning id into v_batch;
  perform set_config('tsg.audit_reason', 'Historical records saved', true);

  if p_module in ('income', 'cash-bank') then
    insert into public.cash_entries (type, date, account, reference_type, source_id, old_reference, job_id, counterparty, amount, method, bank_id, description, status, posted_at, created_by, import_batch)
    select h.kind, h.dt, case when h.bank is not null then 'Bank' else 'Cash' end,
           coalesce(nullif(trim(h.d->>case when p_module = 'income' then 'income_type' else 'category' end), ''), case when p_module = 'income' then 'Income (old data)' when h.kind = 'Receipt' then 'Other income' else 'Cash payment' end),
           nullif(trim(h.d->>'bank_reference'), ''), nullif(trim(h.d->>'reference'), ''), h.job, nullif(trim(h.d->>'party'), ''), h.amount,
           coalesce(nullif(trim(h.d->>'method'), ''), case when h.bank is not null then 'Bank Transfer' else 'Cash' end), h.bank,
           nullif(trim(h.d->>'description'), ''), 'Posted', now(), auth.uid(), v_batch
    from hist_rows h order by h.n;
    get diagnostics v_saved = row_count;
  elsif p_module = 'expenses' then
    insert into public.expenses (category, job_id, supplier_name, date, amount, currency, description, old_reference, bank_id, bank_reference, payment_source, status, approved_by, approved_at, reimbursed_at, created_by, import_batch)
    select coalesce(nullif(trim(h.d->>'category'), ''), 'Other'), h.job, nullif(trim(h.d->>'paid_to'), ''), h.dt, h.amount, 'MMK',
           nullif(trim(h.d->>'description'), ''), nullif(trim(h.d->>'reference'), ''), h.bank, nullif(trim(h.d->>'bank_reference'), ''),
           coalesce(nullif(trim(h.d->>'paid_by'), ''), case when h.bank is not null then 'Bank Transfer' else 'Company cash' end), 'Paid', auth.uid(), now(), h.dt::timestamptz, auth.uid(), v_batch
    from hist_rows h order by h.n;
    get diagnostics v_saved = row_count;
  else
    for r in select to_jsonb(h) from hist_rows h order by h.staff, h.dt, h.n loop
      v_amount := (r->>'amount')::numeric;
      v_date := (r->>'dt')::date;
      v_staff := (r->>'staff')::uuid;
      v_job := nullif(r->>'job', '')::uuid;
      if r->>'kind' in ('Opening Balance', 'Given') then
        insert into public.petty_cash (staff_id, job_id, purpose, approved_amount, issue_date, method, bank_id, reference, status, created_by, import_batch, is_opening)
        values (v_staff, v_job,
                coalesce(nullif(trim(r->'d'->>'description'), ''), case when r->>'kind' = 'Given' then 'Petty cash (historical)' else 'Opening balance (historical)' end),
                v_amount, v_date, coalesce(nullif(trim(r->'d'->>'method'), ''), 'Cash'), nullif(r->>'bank', '')::uuid,
                nullif(trim(r->'d'->>'voucher'), ''), 'Open', auth.uid(), v_batch, r->>'kind' = 'Opening Balance');
      elsif r->>'kind' = 'Spent' then
        -- Spending comes out of the oldest float that still has money.
        v_left := v_amount;
        for f in select v.id, v.in_hand from public.v_petty_cash v where v.staff_id = v_staff and v.import_batch = v_batch and v.status = 'Open' and v.in_hand > 0 order by v.issue_date, v.created_at loop
          exit when v_left <= 0;
          v_take := least(v_left, f.in_hand);
          insert into public.petty_cash_claims (petty_cash_id, staff_id, claim_date, amount, job_purpose, purpose_other, job_id, expense_type, description, vouchers, status, review_note, reviewed_by, reviewed_at, created_by, import_batch)
          values (f.id, v_staff, v_date, v_take, case when v_job is not null then 'Job expense' else 'Other' end, case when v_job is null then 'Historical record' end, v_job,
                  coalesce(nullif(trim(r->'d'->>'expense_type'), ''), 'Other'),
                  nullif(concat_ws(' · ', nullif(trim(r->'d'->>'description'), ''), case when nullif(trim(r->'d'->>'voucher'), '') is not null then 'Voucher ' || trim(r->'d'->>'voucher') end), ''),
                  '[]'::jsonb, 'Approved', 'Historical record', auth.uid(), now(), auth.uid(), v_batch);
          v_left := v_left - v_take;
        end loop;
      else
        -- Money returned closes the staff member's open floats; spending on them is settled.
        v_left := v_amount;
        for f in select v.id, v.to_return from public.v_petty_cash v where v.staff_id = v_staff and v.import_batch = v_batch and v.status = 'Open' order by v.issue_date, v.created_at loop
          v_take := least(v_left, f.to_return);
          update public.petty_cash_claims set status = 'Repaid', repaid_on = v_date, repaid_method = 'Settled on return', settled_on_close = true, updated_at = now()
          where petty_cash_id = f.id and status = 'Approved';
          update public.petty_cash set status = 'Closed', returned_amount = v_take, returned_on = v_date, return_method = coalesce(nullif(trim(r->'d'->>'method'), ''), 'Cash'),
            close_note = case when v_take < f.to_return then 'Historical record: returned ' || public.historical_money(v_take) || ' of ' || public.historical_money(f.to_return) else 'Historical record' end,
            closed_by = auth.uid(), updated_at = now()
          where id = f.id;
          v_left := v_left - v_take;
        end loop;
      end if;
    end loop;
    select count(*) into v_saved from hist_rows;
  end if;

  update public.import_batches set status = 'Done', imported = v_saved where id = v_batch;
  return jsonb_build_object('ok', true, 'issues', '[]'::jsonb, 'saved', v_saved, 'batch', v_batch, 'rows', jsonb_array_length(v_rows));
end;
$$;

create or replace function public.historical_records(p_module text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_target text := case p_module when 'cash-bank' then 'cash-entries' else p_module end;
begin
  if not public.is_finance() then
    raise exception 'Only the administrator or finance can see historical records.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'batches', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'period_from', b.period_from, 'period_to', b.period_to, 'opening_balance', b.opening_balance,
        'note', b.note, 'saved', b.imported, 'status', b.status, 'created_at', b.created_at, 'by', public.profile_name(b.created_by)) order by b.created_at desc)
      from public.import_batches b where b.target = v_target and b.source = 'Historical entry'), '[]'::jsonb),
    'rows', coalesce(case
      when p_module in ('income', 'cash-bank') then (
        select jsonb_agg(jsonb_build_object('id', ce.id, 'batch', ce.import_batch, 'number', ce.number, 'date', ce.date, 'party', ce.counterparty,
          'income_type', ce.reference_type, 'category', ce.reference_type, 'amount', ce.amount,
          'cash_in', case when ce.type = 'Receipt' then ce.amount end, 'cash_out', case when ce.type = 'Payment' then ce.amount end,
          'method', ce.method, 'bank', b.name, 'reference', ce.old_reference, 'bank_reference', ce.source_id, 'job', j.number, 'description', ce.description) order by ce.date, ce.number)
        from public.cash_entries ce
        join public.import_batches ib on ib.id = ce.import_batch and ib.source = 'Historical entry' and ib.target = v_target
        left join public.banks b on b.id = ce.bank_id left join public.jobs j on j.id = ce.job_id
        where ce.deleted_at is null)
      when p_module = 'expenses' then (
        select jsonb_agg(jsonb_build_object('id', e.id, 'batch', e.import_batch, 'number', e.number, 'date', e.date, 'category', e.category, 'paid_to', e.supplier_name,
          'amount', e.amount, 'paid_by', e.payment_source, 'reference', e.old_reference, 'bank', b.name, 'bank_reference', e.bank_reference, 'job', j.number, 'description', e.description) order by e.date, e.number)
        from public.expenses e
        join public.import_batches ib on ib.id = e.import_batch and ib.source = 'Historical entry'
        left join public.jobs j on j.id = e.job_id left join public.banks b on b.id = e.bank_id
        where e.deleted_at is null)
      else (
        select jsonb_agg(x.j order by x.d, x.o) from (
          select pc.issue_date d, 0 o, jsonb_build_object('id', pc.id, 'kind', 'float', 'batch', pc.import_batch, 'number', pc.number, 'date', pc.issue_date, 'staff', st.name,
            'entry', case when pc.is_opening then 'Opening balance' else 'Given' end, 'amount', pc.approved_amount, 'job', j.number, 'voucher', pc.reference, 'method', pc.method, 'bank', b.name,
            'description', pc.purpose, 'status', pc.status) j
          from public.petty_cash pc join public.staff st on st.id = pc.staff_id left join public.jobs j on j.id = pc.job_id left join public.banks b on b.id = pc.bank_id
          where pc.import_batch is not null
          union all
          select c.claim_date, 1, jsonb_build_object('id', c.id, 'kind', 'claim', 'batch', c.import_batch, 'number', c.number, 'date', c.claim_date, 'staff', st.name,
            'entry', 'Spent', 'expense_type', c.expense_type, 'amount', c.amount, 'job', j.number, 'description', c.description, 'status', c.status)
          from public.petty_cash_claims c join public.staff st on st.id = c.staff_id left join public.jobs j on j.id = c.job_id
          where c.import_batch is not null
          union all
          select pc.returned_on, 2, jsonb_build_object('id', pc.id, 'kind', 'return', 'batch', pc.import_batch, 'number', pc.number, 'date', pc.returned_on, 'staff', st.name,
            'entry', 'Returned', 'amount', pc.returned_amount, 'method', pc.return_method, 'description', pc.close_note, 'status', pc.status)
          from public.petty_cash pc join public.staff st on st.id = pc.staff_id
          where pc.import_batch is not null and pc.status = 'Closed' and pc.returned_on is not null
        ) x)
    end, '[]'::jsonb)
  );
end;
$$;

create or replace function public.update_historical_record(p_module text, p_id uuid, p_row jsonb, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job uuid;
  v_bank uuid;
  v_date date := nullif(p_row->>'date', '')::date;
  v_amount numeric;
  v_type text;
  v_batch public.import_batches;
  v_dup text;
begin
  if not public.is_finance() then
    raise exception 'Only the administrator or finance can change historical records.' using errcode = '42501';
  end if;
  if nullif(trim(p_reason), '') is null then raise exception 'Write why this record is changed.'; end if;
  perform set_config('tsg.audit_reason', trim(p_reason), true);
  if nullif(trim(p_row->>'job'), '') is not null then
    select id into v_job from public.jobs where deleted_at is null and lower(number) = lower(trim(p_row->>'job')) limit 1;
    if v_job is null then raise exception 'Job order "%" is not in the ERP', trim(p_row->>'job'); end if;
  end if;
  if nullif(trim(p_row->>'bank'), '') is not null then
    select id into v_bank from public.banks where is_active and lower(name) = lower(trim(p_row->>'bank')) limit 1;
    if v_bank is null then raise exception 'Bank "%" is not in Settings → Bank accounts', trim(p_row->>'bank'); end if;
  end if;

  if p_module in ('income', 'cash-bank') then
    select b.* into v_batch from public.cash_entries ce join public.import_batches b on b.id = ce.import_batch where ce.id = p_id and ce.deleted_at is null;
    if v_batch.id is null then raise exception 'This historical record was not found.'; end if;
    if p_module = 'cash-bank' then
      v_amount := coalesce(nullif(nullif(p_row->>'cash_in', '')::numeric, 0), nullif(p_row->>'cash_out', '')::numeric);
      v_type := case when coalesce(nullif(p_row->>'cash_in', '')::numeric, 0) > 0 then 'Receipt' else 'Payment' end;
    else
      v_amount := nullif(p_row->>'amount', '')::numeric; v_type := 'Receipt';
    end if;
    if v_date is null or v_amount is null or v_amount <= 0 then raise exception 'Date and an amount more than 0 are needed.'; end if;
    if v_date < v_batch.period_from or v_date > v_batch.period_to then raise exception 'The date is outside the period of these historical records.'; end if;
    select number into v_dup from public.cash_entries where deleted_at is null and id <> p_id and date = v_date and amount = v_amount and lower(type) = lower(v_type)
      and lower(coalesce(counterparty, '')) = lower(coalesce(nullif(trim(p_row->>'party'), ''), '')) limit 1;
    if v_dup is not null then raise exception 'This would be the same as %', v_dup; end if;
    update public.cash_entries set type = v_type, date = v_date, amount = v_amount, counterparty = nullif(trim(p_row->>'party'), ''),
      reference_type = coalesce(nullif(trim(p_row->>case when p_module = 'income' then 'income_type' else 'category' end), ''), reference_type),
      method = coalesce(nullif(trim(p_row->>'method'), ''), method), bank_id = v_bank, account = case when v_bank is not null then 'Bank' else 'Cash' end,
      source_id = nullif(trim(p_row->>'bank_reference'), ''), old_reference = nullif(trim(p_row->>'reference'), ''), job_id = v_job, description = nullif(trim(p_row->>'description'), ''), updated_at = now()
    where id = p_id;
  elsif p_module = 'expenses' then
    select b.* into v_batch from public.expenses e join public.import_batches b on b.id = e.import_batch where e.id = p_id and e.deleted_at is null;
    if v_batch.id is null then raise exception 'This historical record was not found.'; end if;
    v_amount := nullif(p_row->>'amount', '')::numeric;
    if v_date is null or v_amount is null or v_amount <= 0 then raise exception 'Date and an amount more than 0 are needed.'; end if;
    if v_date < v_batch.period_from or v_date > v_batch.period_to then raise exception 'The date is outside the period of these historical records.'; end if;
    update public.expenses set date = v_date, amount = v_amount, category = coalesce(nullif(trim(p_row->>'category'), ''), 'Other'),
      supplier_name = nullif(trim(p_row->>'paid_to'), ''), payment_source = coalesce(nullif(trim(p_row->>'paid_by'), ''), payment_source),
      job_id = v_job, description = nullif(trim(p_row->>'description'), ''), old_reference = nullif(trim(p_row->>'reference'), ''), bank_id = v_bank, bank_reference = nullif(trim(p_row->>'bank_reference'), ''),
      reimbursed_at = v_date::timestamptz, updated_at = now()
    where id = p_id;
  elsif p_module = 'petty-cash' then
    if exists (select 1 from public.petty_cash_claims where id = p_id and import_batch is not null) then
      update public.petty_cash_claims set expense_type = coalesce(nullif(trim(p_row->>'expense_type'), ''), expense_type),
        description = nullif(trim(p_row->>'description'), ''), job_id = v_job,
        job_purpose = case when v_job is not null then 'Job expense' when job_purpose = 'Job expense' then 'Other' else job_purpose end,
        purpose_other = case when v_job is null and job_purpose <> 'Office expense' then coalesce(purpose_other, 'Historical record') else purpose_other end,
        updated_at = now()
      where id = p_id;
    elsif exists (select 1 from public.petty_cash where id = p_id and import_batch is not null) then
      update public.petty_cash set purpose = coalesce(nullif(trim(p_row->>'description'), ''), purpose), job_id = v_job, updated_at = now() where id = p_id;
    else
      raise exception 'This historical record was not found.';
    end if;
  else
    raise exception 'Unknown module %', p_module;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261231960000'::text $$;
grant execute on function public.schema_version() to anon, authenticated;

notify pgrst, 'reload schema';
