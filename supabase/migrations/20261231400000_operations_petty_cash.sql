-- ============================================================================
-- Customers with their machines, linked quotation / job / invoice / service
-- report, service charge and travelling fees, staff vehicles, team leaders who
-- register leave and overtime for their workers, the TSG Library,
-- celebration cards, and Petty cash (replaces the advance flow).
-- ============================================================================

-- 1. New columns -----------------------------------------------------------------
alter table public.quotations add column if not exists machine_id uuid references public.machines(id) on delete set null;
alter table public.quotations add column if not exists service_charge numeric(14,2) not null default 0;
alter table public.quotations add column if not exists travel_fee numeric(14,2) not null default 0;
alter table public.invoices add column if not exists service_charge numeric(14,2) not null default 0;
alter table public.invoices add column if not exists travel_fee numeric(14,2) not null default 0;
alter table public.jobs add column if not exists supporting_staff text;
alter table public.jobs add column if not exists service_charge numeric(14,2) not null default 0;
alter table public.jobs add column if not exists travel_fee numeric(14,2) not null default 0;
-- The worker's team leader: the leader may register leave and overtime for them.
alter table public.staff add column if not exists reports_to uuid references public.staff(id) on delete set null;
alter table public.staff drop constraint if exists staff_not_own_leader;
alter table public.staff add constraint staff_not_own_leader check (reports_to is null or reports_to <> id);

-- 2. Staff vehicles -----------------------------------------------------------------
create table if not exists public.vehicles (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid references public.staff(id) on delete set null,
  plate_number text not null,
  vehicle_type text,
  brand_model text,
  color text,
  notes text,
  photos jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists vehicles_plate_uq on public.vehicles (lower(trim(plate_number)));
alter table public.vehicles enable row level security;
drop policy if exists vehicles_read on public.vehicles;
create policy vehicles_read on public.vehicles for select to authenticated using (true);
drop policy if exists vehicles_write on public.vehicles;
create policy vehicles_write on public.vehicles for insert to authenticated
  with check (public.is_admin() or staff_id in (select public.my_staff_ids()));
drop policy if exists vehicles_update on public.vehicles;
create policy vehicles_update on public.vehicles for update to authenticated
  using (public.is_admin() or staff_id in (select public.my_staff_ids()))
  with check (public.is_admin() or staff_id in (select public.my_staff_ids()));
drop policy if exists vehicles_delete on public.vehicles;
create policy vehicles_delete on public.vehicles for delete to authenticated
  using (public.is_admin() or staff_id in (select public.my_staff_ids()));
grant select, insert, update, delete on public.vehicles to authenticated;

alter table public.jobs add column if not exists vehicle_id uuid references public.vehicles(id) on delete set null;

-- 3. Customer machines ---------------------------------------------------------------
-- Staff create customers, so they also record the customer's machines (type,
-- model, serial number). Machines with job orders are never deleted, only retired.
create or replace function public.save_customer_machines(p_customer uuid, p_machines jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_item jsonb;
  v_id uuid;
  v_type text;
  v_model text;
  v_serial text;
begin
  if not (public.is_staff() or public.is_admin()) then
    raise exception 'Not authorized to change machines' using errcode = '42501';
  end if;
  if not exists (select 1 from public.customers where id = p_customer and deleted_at is null) then
    raise exception 'Customer not found';
  end if;
  for v_item in select * from jsonb_array_elements(coalesce(p_machines, '[]'::jsonb)) loop
    v_id := nullif(v_item->>'id', '')::uuid;
    v_type := nullif(trim(coalesce(v_item->>'machine_type', '')), '');
    v_model := nullif(trim(coalesce(v_item->>'model', '')), '');
    v_serial := nullif(trim(coalesce(v_item->>'serial_no', '')), '');
    if v_id is not null and coalesce((v_item->>'remove')::boolean, false) then
      update public.machines set deleted_at = now(), deleted_by = auth.uid()
      where id = v_id and customer_id = p_customer
        and not exists (select 1 from public.jobs j where j.machine_id = v_id and j.deleted_at is null);
      update public.machines set status = 'Retired'
      where id = v_id and customer_id = p_customer and deleted_at is null;
      continue;
    end if;
    if v_type is null and v_model is null and v_serial is null then continue; end if;
    if v_id is not null then
      update public.machines set machine_type = v_type, model = v_model, serial_no = v_serial,
        name = coalesce(concat_ws(' ', v_type, v_model), 'Machine'), updated_at = now()
      where id = v_id and customer_id = p_customer;
    else
      insert into public.machines (customer_id, machine_type, model, serial_no, name, status, created_by, site_location)
      select p_customer, v_type, v_model, v_serial, coalesce(concat_ws(' ', v_type, v_model), 'Machine'), 'Operational', auth.uid(),
             coalesce(c.service_sites, c.billing_address)
      from public.customers c where c.id = p_customer;
    end if;
  end loop;
  return coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at) from public.machines m
                   where m.customer_id = p_customer and m.deleted_at is null), '[]'::jsonb);
end;
$$;

-- A customer's machines with their service history (job orders and reports).
create or replace function public.customer_machines(p_customer uuid)
returns jsonb language sql stable security definer set search_path = public
as $$
  select case when not (public.is_staff() or public.is_admin()) then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', m.id, 'code', m.number, 'name', m.name, 'machine_type', m.machine_type, 'brand', m.brand, 'model', m.model,
      'serial_no', m.serial_no, 'capacity', m.capacity, 'capacity_unit', m.capacity_unit, 'fuel_type', m.fuel_type,
      'meter_hours', m.meter_hours, 'site_location', m.site_location, 'install_date', m.install_date,
      'warranty_until', m.warranty_until, 'next_service_date', m.next_service_date, 'status', m.status,
      'history', coalesce((
        select jsonb_agg(jsonb_build_object(
          'job_id', j.id, 'number', j.number, 'date', j.job_date, 'title', coalesce(j.title, j.job_type), 'status', j.status,
          'team_leader', tl.name,
          'findings', (select sr.findings from public.service_reports sr where sr.job_id = j.id and sr.deleted_at is null order by sr.service_date desc limit 1),
          'work_done', (select sr.work_done from public.service_reports sr where sr.job_id = j.id and sr.deleted_at is null order by sr.service_date desc limit 1))
          order by j.job_date desc, j.created_at desc)
        from public.jobs j left join public.staff tl on tl.id = j.team_leader
        where j.machine_id = m.id and j.deleted_at is null), '[]'::jsonb))
      order by m.created_at)
    from public.machines m where m.customer_id = p_customer and m.deleted_at is null), '[]'::jsonb) end;
$$;

-- 4. Views with the linked details ------------------------------------------------------
drop view if exists public.v_quotations;
create view public.v_quotations with (security_invoker = true) as
select q.*,
  c.name as customer,
  public.money(q.total) as amount,
  c.name as customer_name,
  c.billing_address as customer_address,
  coalesce(nullif(q.attention, ''), c.contact_person) as customer_contact,
  c.phone as customer_phone,
  c.email as customer_email,
  m.number as machine_code,
  public.format_machine_label(q.machine_id, null, null, null) as machine_label
from public.quotations q
left join public.customers c on c.id = q.customer_id
left join public.machines m on m.id = q.machine_id
where q.deleted_at is null;
grant select on public.v_quotations to authenticated;

drop view if exists public.v_invoices;
create view public.v_invoices with (security_invoker = true) as
select i.*,
  c.name as customer,
  i.date as issued,
  public.money(i.total) as amount,
  c.name as customer_name,
  c.billing_address as customer_address,
  coalesce(nullif(i.attention, ''), c.contact_person) as customer_contact,
  j.number as job_number,
  j.number as job_order,
  j.title as job_title,
  public.format_machine_label(j.machine_id, j.equipment_type, j.equipment_model, j.serial_number) as machine_label,
  public.money(i.total) as invoice_amount,
  public.money(i.amount_received) as received,
  public.money(greatest(i.total - i.amount_received, 0)) as outstanding,
  greatest(i.total - i.amount_received, 0) as outstanding_value
from public.invoices i
left join public.customers c on c.id = i.customer_id
left join public.jobs j on j.id = i.job_id
where i.deleted_at is null;
grant select on public.v_invoices to authenticated;

drop view if exists public.v_jobs;
create view public.v_jobs with (security_invoker = true) as
select j.*,
  c.name as customer_name,
  j.planned_end_date as due_date,
  coalesce(c.name || ' · ' || nullif(coalesce(m.name, j.equipment_type, j.title, ''), ''), j.title, '—') as customer_machine,
  coalesce(st.name, 'Unassigned') as assigned_to_name,
  coalesce(tl.name, 'Unassigned') as team_leader_name,
  public.format_machine_label(j.machine_id, j.equipment_type, j.equipment_model, j.serial_number) as machine_label,
  m.number as machine_code,
  c.billing_address as customer_address,
  c.contact_person as customer_contact,
  c.phone as customer_phone,
  q.number as quotation_number,
  concat_ws(' · ', v.plate_number, nullif(v.brand_model, '')) as vehicle_label
from public.jobs j
left join public.customers c on c.id = j.customer_id
left join public.machines m on m.id = j.machine_id
left join public.quotations q on q.id = j.quotation_id
left join public.vehicles v on v.id = j.vehicle_id
left join public.staff_directory st on st.id = j.assigned_to
left join public.staff_directory tl on tl.id = j.team_leader
where j.deleted_at is null;
grant select on public.v_jobs to authenticated;

drop view if exists public.v_service_reports;
create view public.v_service_reports with (security_invoker = true) as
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
  coalesce(p.name, '—') as prepared_by
from public.service_reports sr
left join public.jobs j on j.id = sr.job_id
left join public.customers c on c.id = j.customer_id
left join public.machines m on m.id = j.machine_id
left join public.profiles p on p.id = sr.submitted_by
where sr.deleted_at is null;
grant select on public.v_service_reports to authenticated;

drop view if exists public.v_material_requests;
create view public.v_material_requests with (security_invoker = true) as
select r.*,
  r.number as request,
  j.number as job_order,
  j.title as job_title,
  st.name as requested_by,
  r.required_date as date,
  (
    select string_agg(
      coalesce(i.name, it->>'description', 'Item') || ' × ' || coalesce(it->>'qty', '0') || coalesce(' ' || nullif(coalesce(it->>'unit', i.unit), ''), ''),
      ', ')
    from jsonb_array_elements(coalesce(r.items, '[]'::jsonb)) it
    left join public.inventory_items i on i.id::text = it->>'item_id'
  ) as items_display
from public.material_requests r
left join public.jobs j on j.id = r.job_id
left join public.staff_directory st on st.id = r.requester_id
where r.deleted_at is null;
grant select on public.v_material_requests to authenticated;

-- 5. Team leaders register leave and overtime for their workers ------------------------
create or replace function public.my_team()
returns table (id uuid, name text, employee_id text)
language sql stable security definer set search_path = public
as $$
  select s.id, s.name, s.employee_id from public.staff s
  where s.reports_to in (select public.my_staff_ids()) and coalesce(s.status, 'Active') = 'Active'
  order by s.name;
$$;

create or replace function public.leave_for_whom(p_staff uuid)
returns uuid language plpgsql stable security definer set search_path = public
as $$
declare v_me uuid := public.current_staff_id();
begin
  if v_me is null then
    raise exception 'Your account is not linked to a staff record. Ask the administrator.' using errcode = '42501';
  end if;
  if p_staff is null or p_staff = v_me then return v_me; end if;
  if not exists (select 1 from public.staff where id = p_staff and reports_to in (select public.my_staff_ids())) then
    raise exception 'You can only register for yourself or the workers in your team' using errcode = '42501';
  end if;
  return p_staff;
end;
$$;

create or replace function public.submit_leave(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_staff uuid := public.leave_for_whom(nullif(p_payload->>'staff_id', '')::uuid);
  v_start date := nullif(p_payload->>'start_date', '')::date;
  v_end date := coalesce(nullif(p_payload->>'end_date', '')::date, nullif(p_payload->>'start_date', '')::date);
  v_type text := nullif(trim(coalesce(p_payload->>'leave_type', '')), '');
  v_days numeric := nullif(p_payload->>'days', '')::numeric;
  v_reason text := nullif(trim(coalesce(p_payload->>'reason', '')), '');
  v_row public.leave_requests;
  v_name text;
  v_by text;
begin
  if v_start is null or v_type is null then raise exception 'Leave type and start date are required'; end if;
  if v_end < v_start then raise exception 'The end date is before the start date'; end if;
  if not (v_type = any(public.setting_lines('leave_types'))) then raise exception 'Unknown leave type %', v_type; end if;
  if v_start < current_date - 31 then raise exception 'Leave older than 31 days must be recorded by the administrator'; end if;
  if v_end > current_date + 366 then raise exception 'Leave can be registered up to one year ahead'; end if;
  v_days := coalesce(v_days, (v_end - v_start) + 1);
  if v_days <= 0 or v_days > (v_end - v_start) + 1 then
    raise exception 'Number of days must be between 0.5 and %', (v_end - v_start) + 1;
  end if;
  if length(v_reason) > 500 then raise exception 'Keep the reason under 500 characters'; end if;
  perform pg_advisory_xact_lock(hashtext('leave:' || v_staff::text));   -- a double click registers once
  if exists (select 1 from public.leave_requests
             where staff_id = v_staff and status in ('Pending', 'Recorded')
               and daterange(start_date, end_date, '[]') && daterange(v_start, v_end, '[]')) then
    raise exception 'Leave is already registered for these dates' using errcode = '23505';
  end if;
  insert into public.leave_requests (staff_id, leave_type, start_date, end_date, days, reason, status, created_by)
  values (v_staff, v_type, v_start, v_end, v_days, v_reason, 'Pending', auth.uid())
  returning * into v_row;
  select name into v_name from public.staff where id = v_staff;
  if v_staff <> public.current_staff_id() then
    select name into v_by from public.staff where id = public.current_staff_id();
  end if;
  perform public.notify_admins('Leave to confirm · ' || v_row.number,
    v_name || ': ' || v_type || ', ' || trim_scale(v_row.days) || ' day(s), ' || to_char(v_start, 'DD Mon YYYY')
      || case when v_end > v_start then ' to ' || to_char(v_end, 'DD Mon YYYY') else '' end
      || coalesce(' – ' || v_reason, '') || coalesce(' (registered by ' || v_by || ')', ''), 'Leave & overtime');
  return to_jsonb(v_row);
end;
$$;

create or replace function public.submit_overtime(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_staff uuid := public.leave_for_whom(nullif(p_payload->>'staff_id', '')::uuid);
  v_date date := nullif(p_payload->>'ot_date', '')::date;
  v_start time := nullif(p_payload->>'start_time', '')::time;
  v_end time := nullif(p_payload->>'end_time', '')::time;
  v_reason text := nullif(trim(coalesce(p_payload->>'reason', '')), '');
  v_back integer := public.setting_number('overtime_submit_days', 31)::integer;
  v_hours numeric;
  v_row public.overtime_entries;
  v_name text;
  v_by text;
begin
  if v_date is null or v_start is null or v_end is null then
    raise exception 'OT date, start time and end time are required';
  end if;
  if v_reason is null then raise exception 'Write what the overtime was for'; end if;
  if v_date > current_date then raise exception 'Overtime cannot be registered for a future date'; end if;
  if v_date < current_date - v_back then
    raise exception 'Overtime older than % days must be recorded by the administrator', v_back;
  end if;
  v_hours := public.ot_hours(v_start, v_end);
  if public.ot_overlaps(v_staff, v_date, v_start, v_hours) then
    raise exception 'Overtime is already registered for this time' using errcode = '23505';
  end if;
  insert into public.overtime_entries (staff_id, ot_date, start_time, end_time, hours, submitted_hours, job_id, reason, status, created_by)
  values (v_staff, v_date, v_start, v_end, v_hours, v_hours, nullif(p_payload->>'job_id', '')::uuid, v_reason, 'Pending', auth.uid())
  returning * into v_row;
  select name into v_name from public.staff where id = v_staff;
  if v_staff <> public.current_staff_id() then
    select name into v_by from public.staff where id = public.current_staff_id();
  end if;
  perform public.notify_admins('Overtime to confirm · ' || v_row.number,
    v_name || ': ' || v_hours || ' h on ' || to_char(v_date, 'DD Mon YYYY') || ' – ' || v_reason
      || coalesce(' (registered by ' || v_by || ')', ''), 'Leave & overtime');
  return to_jsonb(v_row);
end;
$$;

-- Leaders see (and may cancel, while waiting) what they registered for their team.
drop policy if exists leave_requests_read on public.leave_requests;
create policy leave_requests_read on public.leave_requests for select to authenticated
  using (public.is_admin() or staff_id in (select public.my_staff_ids()) or staff_id in (select t.id from public.my_team() t));
drop policy if exists overtime_entries_read on public.overtime_entries;
create policy overtime_entries_read on public.overtime_entries for select to authenticated
  using (public.is_admin() or staff_id in (select public.my_staff_ids()) or staff_id in (select t.id from public.my_team() t));

do $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.remove_hr_record(text, uuid, text)'::regprocedure);
  if v_def like '%my_team()%' then return; end if;
  v_new := replace(v_def, 'v_staff is distinct from public.current_staff_id()',
    '(v_staff is distinct from public.current_staff_id() and v_staff not in (select t.id from public.my_team() t))');
  if v_new not like '%my_team()%' then raise exception 'remove_hr_record patch did not apply'; end if;
  execute v_new;
end $$;

-- 6. TSG Library: troubleshooting history ----------------------------------------------
create table if not exists public.library_entries (
  id uuid primary key default gen_random_uuid(),
  machine_name text not null,
  issue text not null,
  solution text not null,
  photos jsonb not null default '[]'::jsonb,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.library_entries enable row level security;
drop policy if exists library_read on public.library_entries;
create policy library_read on public.library_entries for select to authenticated using (true);
drop policy if exists library_insert on public.library_entries;
create policy library_insert on public.library_entries for insert to authenticated with check (created_by = auth.uid());
drop policy if exists library_update on public.library_entries;
create policy library_update on public.library_entries for update to authenticated
  using (created_by = auth.uid() or public.is_admin()) with check (created_by = auth.uid() or public.is_admin());
drop policy if exists library_delete on public.library_entries;
create policy library_delete on public.library_entries for delete to authenticated using (created_by = auth.uid() or public.is_admin());
grant select, insert, update, delete on public.library_entries to authenticated;

-- Account names for the views below (profiles are private to each person).
create or replace function public.profile_name(p_id uuid)
returns text language sql stable security definer set search_path = public
as $$ select name from public.profiles where id = p_id $$;
grant execute on function public.profile_name(uuid) to authenticated;

create or replace view public.v_library with (security_invoker = true) as
select l.*, public.profile_name(l.created_by) as author from public.library_entries l;
grant select on public.v_library to authenticated;

-- 7. Celebration cards (Christmas, company anniversary, ...) --------------------------
create table if not exists public.celebrations (
  id uuid primary key default gen_random_uuid(),
  occasion text not null,
  title text not null,
  message text not null,
  sign_off text,
  theme text not null default 'festive',
  show_from date not null default current_date,
  show_until date not null default current_date,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  constraint celebrations_dates check (show_until >= show_from)
);
alter table public.celebrations enable row level security;
drop policy if exists celebrations_read on public.celebrations;
create policy celebrations_read on public.celebrations for select to authenticated using (true);
drop policy if exists celebrations_admin on public.celebrations;
create policy celebrations_admin on public.celebrations for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.celebrations to authenticated;

create or replace function public.send_celebration(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_row public.celebrations;
begin
  if not public.is_admin() then raise exception 'Only the administrator sends celebration cards' using errcode = '42501'; end if;
  insert into public.celebrations (occasion, title, message, sign_off, theme, show_from, show_until)
  values (coalesce(nullif(trim(p_payload->>'occasion'), ''), 'Celebration'),
          coalesce(nullif(trim(p_payload->>'title'), ''), 'Season''s greetings'),
          coalesce(nullif(trim(p_payload->>'message'), ''), ''),
          nullif(trim(p_payload->>'sign_off'), ''),
          coalesce(nullif(p_payload->>'theme', ''), 'festive'),
          coalesce(nullif(p_payload->>'show_from', '')::date, current_date),
          coalesce(nullif(p_payload->>'show_until', '')::date, nullif(p_payload->>'show_from', '')::date, current_date))
  returning * into v_row;
  if v_row.message = '' then raise exception 'Write the message on the card'; end if;
  insert into public.notifications (user_id, title, details, related_to)
  select p.id, v_row.title, left(v_row.message, 300), 'Celebration'
  from public.profiles p where p.is_active;
  return to_jsonb(v_row);
end;
$$;

-- 8. Petty cash --------------------------------------------------------------------------
-- The company gives a staff member a float (e.g. 3,000,000). The staff member
-- spends from it and claims each expense with a voucher. Finance approves the
-- claim and repays it, so the float is full again. When the job is signed off,
-- the staff member returns the float. Approved claims that were not repaid yet
-- are settled on that day: the staff member returns the float less those claims.
create table if not exists public.petty_cash (
  id uuid primary key default gen_random_uuid(),
  number text unique,
  staff_id uuid not null references public.staff(id),
  job_id uuid references public.jobs(id) on delete set null,
  purpose text not null,
  approved_amount numeric(14,2) not null check (approved_amount > 0),
  issue_date date not null default current_date,
  method text not null default 'Cash',
  bank_id uuid references public.banks(id),
  reference text,
  status text not null default 'Open' check (status in ('Open', 'Closed', 'Cancelled')),
  returned_amount numeric(14,2),
  returned_on date,
  return_method text,
  close_note text,
  closed_by uuid references public.profiles(id),
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.petty_cash_claims (
  id uuid primary key default gen_random_uuid(),
  number text unique,
  petty_cash_id uuid not null references public.petty_cash(id) on delete cascade,
  staff_id uuid not null references public.staff(id),
  claim_date date not null default current_date,
  amount numeric(14,2) not null check (amount > 0),
  job_purpose text not null check (job_purpose in ('Job expense', 'Office expense', 'Salary expense', 'Other')),
  purpose_other text,
  job_id uuid references public.jobs(id) on delete set null,
  expense_type text not null,
  description text,
  vouchers jsonb not null default '[]'::jsonb,
  status text not null default 'Submitted' check (status in ('Submitted', 'Approved', 'Rejected', 'Repaid')),
  review_note text,
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  repaid_on date,
  repaid_method text,
  repaid_bank_id uuid references public.banks(id),
  repaid_reference text,
  settled_on_close boolean not null default false,
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists petty_cash_claims_float_idx on public.petty_cash_claims (petty_cash_id);

-- Numbers: PC-<short name>-Dec-001 and PCC-<short name>-Dec-001 (prefixes in Settings).
do $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.set_staff_document_number()'::regprocedure);
  if v_def like '%petty_cash%' then return; end if;
  v_new := replace(v_def, $r$when 'advances' then v_row->>'staff_id'$r$,
    $r$when 'advances' then v_row->>'staff_id'
      when 'petty_cash' then v_row->>'staff_id'
      when 'petty_cash_claims' then v_row->>'staff_id'$r$);
  if v_new not like '%petty_cash_claims%' then raise exception 'set_staff_document_number patch did not apply'; end if;
  execute v_new;
end $$;
drop trigger if exists trg_petty_cash_number on public.petty_cash;
create trigger trg_petty_cash_number before insert on public.petty_cash
  for each row execute function public.set_staff_document_number('petty_cash', 'PC');
drop trigger if exists trg_petty_cash_claims_number on public.petty_cash_claims;
create trigger trg_petty_cash_claims_number before insert on public.petty_cash_claims
  for each row execute function public.set_staff_document_number('petty_cash_claim', 'PCC');
insert into public.settings (key, label, value) values
  ('petty_cash_prefix', 'Petty cash prefix', 'PC'),
  ('petty_cash_claim_prefix', 'Petty cash claim prefix', 'PCC'),
  ('petty_cash_expense_types', 'Petty cash expense types (one per line)', E'Parts\nTip money\nRepair\nLabor')
on conflict (key) do nothing;

alter table public.petty_cash enable row level security;
alter table public.petty_cash_claims enable row level security;
drop policy if exists petty_cash_read on public.petty_cash;
create policy petty_cash_read on public.petty_cash for select to authenticated
  using (public.is_finance() or staff_id in (select public.my_staff_ids()));
drop policy if exists petty_cash_claims_read on public.petty_cash_claims;
create policy petty_cash_claims_read on public.petty_cash_claims for select to authenticated
  using (public.is_finance() or staff_id in (select public.my_staff_ids()));
revoke all on public.petty_cash, public.petty_cash_claims from anon, authenticated;
grant select on public.petty_cash, public.petty_cash_claims to authenticated;   -- changes go through the functions below

create or replace view public.v_petty_cash with (security_invoker = true) as
select pc.*,
  st.name as staff_name,
  j.number as job_number,
  j.title as job_title,
  b.name as bank_name,
  s.submitted, s.approved_unpaid, s.repaid, s.claims, s.waiting,
  -- Money the staff member still holds: the float less what was spent and not repaid yet.
  case when pc.status = 'Open' then pc.approved_amount - s.submitted - s.approved_unpaid else 0 end as in_hand,
  -- What the staff member returns at sign-off (claims still waiting must be decided first).
  case when pc.status = 'Open' then pc.approved_amount - s.approved_unpaid else 0 end as to_return
from public.petty_cash pc
left join public.staff_directory st on st.id = pc.staff_id
left join public.jobs j on j.id = pc.job_id
left join public.banks b on b.id = pc.bank_id
cross join lateral (
  select coalesce(sum(c.amount) filter (where c.status = 'Submitted'), 0) as submitted,
         coalesce(sum(c.amount) filter (where c.status = 'Approved'), 0) as approved_unpaid,
         coalesce(sum(c.amount) filter (where c.status = 'Repaid'), 0) as repaid,
         count(c.id) filter (where c.status <> 'Rejected') as claims,
         count(c.id) filter (where c.status = 'Submitted') as waiting
  from public.petty_cash_claims c where c.petty_cash_id = pc.id
) s;
grant select on public.v_petty_cash to authenticated;

create or replace view public.v_petty_cash_claims with (security_invoker = true) as
select c.*,
  pc.number as petty_cash_number,
  st.name as staff_name,
  j.number as job_number,
  j.job_type,
  b.name as repaid_bank_name,
  public.profile_name(c.reviewed_by) as reviewed_by_name
from public.petty_cash_claims c
join public.petty_cash pc on pc.id = c.petty_cash_id
left join public.staff_directory st on st.id = c.staff_id
left join public.jobs j on j.id = c.job_id
left join public.banks b on b.id = c.repaid_bank_id;
grant select on public.v_petty_cash_claims to authenticated;

create or replace function public.notify_staff(p_staff uuid, p_title text, p_details text, p_related text)
returns void language sql security definer set search_path = public
as $$
  insert into public.notifications (user_id, title, details, related_to)
  select s.profile_id, p_title, p_details, p_related from public.staff s where s.id = p_staff and s.profile_id is not null;
$$;
revoke all on function public.notify_staff(uuid, text, text, text) from public, anon, authenticated;

-- Finance gives the float.
create or replace function public.issue_petty_cash(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_row public.petty_cash;
  v_amount numeric := nullif(p_payload->>'approved_amount', '')::numeric;
  v_purpose text := nullif(trim(coalesce(p_payload->>'purpose', '')), '');
  v_bank uuid := nullif(p_payload->>'bank_id', '')::uuid;
begin
  if not public.is_finance() then raise exception 'Only the administrator or finance gives petty cash' using errcode = '42501'; end if;
  if nullif(p_payload->>'staff_id', '') is null then raise exception 'Choose the staff member'; end if;
  if v_purpose is null then raise exception 'Write the purpose'; end if;
  if coalesce(v_amount, 0) <= 0 then raise exception 'The approved amount must be more than 0'; end if;
  perform public.check_active_bank(v_bank);
  insert into public.petty_cash (staff_id, job_id, purpose, approved_amount, issue_date, method, bank_id, reference)
  values ((p_payload->>'staff_id')::uuid, nullif(p_payload->>'job_id', '')::uuid, v_purpose, v_amount,
          coalesce(nullif(p_payload->>'issue_date', '')::date, current_date),
          coalesce(nullif(p_payload->>'method', ''), 'Cash'), v_bank, nullif(trim(coalesce(p_payload->>'reference', '')), ''))
  returning * into v_row;
  perform public.notify_staff(v_row.staff_id, 'Petty cash given · ' || v_row.number,
    'MMK ' || to_char(v_row.approved_amount, 'FM999,999,999,990') || ' for ' || v_purpose
      || '. Claim what you spend with the voucher; it is repaid after approval.', 'Petty cash');
  return to_jsonb(v_row);
end;
$$;

-- The staff member claims an expense paid from the float.
create or replace function public.submit_petty_cash_claim(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_float public.petty_cash;
  v_left numeric;
  v_amount numeric := nullif(p_payload->>'amount', '')::numeric;
  v_purpose text := nullif(trim(coalesce(p_payload->>'job_purpose', '')), '');
  v_other text := nullif(trim(coalesce(p_payload->>'purpose_other', '')), '');
  v_type text := nullif(trim(coalesce(p_payload->>'expense_type', '')), '');
  v_vouchers jsonb := coalesce(p_payload->'vouchers', '[]'::jsonb);
  v_job uuid := nullif(p_payload->>'job_id', '')::uuid;
  v_row public.petty_cash_claims;
  v_name text;
begin
  select * into v_float from public.petty_cash where id = nullif(p_payload->>'petty_cash_id', '')::uuid for update;
  if not found then raise exception 'Petty cash not found'; end if;
  if not (v_float.staff_id in (select public.my_staff_ids()) or public.is_finance()) then
    raise exception 'You can only claim from your own petty cash' using errcode = '42501';
  end if;
  if v_float.status <> 'Open' then raise exception 'This petty cash is already %', lower(v_float.status); end if;
  if coalesce(v_amount, 0) <= 0 then raise exception 'The amount must be more than 0'; end if;
  if v_purpose is null or v_purpose not in ('Job expense', 'Office expense', 'Salary expense', 'Other') then
    raise exception 'Choose the purpose: job expense, office expense, salary expense or other';
  end if;
  if v_purpose = 'Other' and v_other is null then raise exception 'Write what the other purpose is'; end if;
  if v_purpose = 'Job expense' then v_job := coalesce(v_job, v_float.job_id); end if;
  if v_purpose = 'Job expense' and v_job is null then raise exception 'Choose the job order for a job expense'; end if;
  if v_type is null then raise exception 'Choose the expense type'; end if;
  if jsonb_typeof(v_vouchers) <> 'array' or jsonb_array_length(v_vouchers) = 0 then
    raise exception 'Attach the voucher or receipt as proof';
  end if;
  select approved_amount - submitted - approved_unpaid into v_left from public.v_petty_cash where id = v_float.id;
  if v_amount > v_left then
    raise exception 'More than the money left in this petty cash (MMK %)', to_char(v_left, 'FM999,999,999,990');
  end if;
  insert into public.petty_cash_claims (petty_cash_id, staff_id, claim_date, amount, job_purpose, purpose_other, job_id, expense_type, description, vouchers)
  values (v_float.id, v_float.staff_id, coalesce(nullif(p_payload->>'claim_date', '')::date, current_date), v_amount, v_purpose,
          case when v_purpose = 'Other' then v_other end, case when v_purpose = 'Job expense' then v_job end, v_type,
          nullif(trim(coalesce(p_payload->>'description', '')), ''), v_vouchers)
  returning * into v_row;
  select name into v_name from public.staff where id = v_float.staff_id;
  perform public.notify_admins('Petty cash claim to check · ' || v_row.number,
    v_name || ': MMK ' || to_char(v_amount, 'FM999,999,999,990') || ' · ' || v_purpose || ' · ' || v_type, 'Petty cash');
  perform public.notify_finance('Petty cash claim to check · ' || v_row.number,
    v_name || ': MMK ' || to_char(v_amount, 'FM999,999,999,990') || ' · ' || v_purpose || ' · ' || v_type, 'Petty cash');
  return to_jsonb(v_row);
end;
$$;

-- The staff member withdraws a claim that is still waiting.
create or replace function public.cancel_petty_cash_claim(p_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  delete from public.petty_cash_claims
  where id = p_id and status = 'Submitted' and (staff_id in (select public.my_staff_ids()) or public.is_finance());
  if not found then raise exception 'Only a claim that is still waiting can be withdrawn'; end if;
end;
$$;

-- Finance approves or rejects a claim.
create or replace function public.review_petty_cash_claim(p_id uuid, p_approve boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_row public.petty_cash_claims;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not public.is_finance() then raise exception 'Only the administrator or finance checks claims' using errcode = '42501'; end if;
  select * into v_row from public.petty_cash_claims where id = p_id for update;
  if not found then raise exception 'Claim not found'; end if;
  if v_row.status <> 'Submitted' then raise exception 'This claim is already %', lower(v_row.status); end if;
  if v_row.staff_id in (select public.my_staff_ids()) then raise exception 'You cannot approve your own claim' using errcode = '42501'; end if;
  if not p_approve and v_note is null then raise exception 'Write why the claim is rejected'; end if;
  update public.petty_cash_claims set status = case when p_approve then 'Approved' else 'Rejected' end,
    review_note = v_note, reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now()
  where id = p_id returning * into v_row;
  perform public.notify_staff(v_row.staff_id,
    'Petty cash claim ' || case when p_approve then 'approved' else 'rejected' end || ' · ' || v_row.number,
    'MMK ' || to_char(v_row.amount, 'FM999,999,999,990') || coalesce(' – ' || v_note, '')
      || case when p_approve then '. It will be repaid to you.' else '' end, 'Petty cash');
  return to_jsonb(v_row);
end;
$$;

-- Finance repays approved claims: the float is full again.
create or replace function public.repay_petty_cash_claims(p_ids uuid[], p_payload jsonb)
returns integer language plpgsql security definer set search_path = public
as $$
declare
  v_bank uuid := nullif(p_payload->>'bank_id', '')::uuid;
  v_count integer;
  v_total numeric;
  v_staff uuid;
begin
  if not public.is_finance() then raise exception 'Only the administrator or finance repays claims' using errcode = '42501'; end if;
  if exists (select 1 from public.petty_cash_claims where id = any(p_ids) and status <> 'Approved') then
    raise exception 'Only approved claims can be repaid';
  end if;
  perform public.check_active_bank(v_bank);
  update public.petty_cash_claims set status = 'Repaid',
    repaid_on = coalesce(nullif(p_payload->>'date', '')::date, current_date),
    repaid_method = coalesce(nullif(p_payload->>'method', ''), 'Cash'), repaid_bank_id = v_bank,
    repaid_reference = nullif(trim(coalesce(p_payload->>'reference', '')), ''), updated_at = now()
  where id = any(p_ids) and status = 'Approved';
  get diagnostics v_count = row_count;
  if v_count = 0 then raise exception 'Choose at least one approved claim'; end if;
  for v_staff, v_total in select staff_id, sum(amount) from public.petty_cash_claims where id = any(p_ids) group by staff_id loop
    perform public.notify_staff(v_staff, 'Petty cash claims repaid',
      'MMK ' || to_char(v_total, 'FM999,999,999,990') || ' repaid to you.', 'Petty cash');
  end loop;
  return v_count;
end;
$$;

-- Sign-off: the staff member returns the float.
create or replace function public.close_petty_cash(p_id uuid, p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_row public.v_petty_cash;
  v_float public.petty_cash;
  v_returned numeric := nullif(p_payload->>'returned_amount', '')::numeric;
  v_date date := coalesce(nullif(p_payload->>'date', '')::date, current_date);
  v_note text := nullif(trim(coalesce(p_payload->>'note', '')), '');
begin
  if not public.is_finance() then raise exception 'Only the administrator or finance signs off petty cash' using errcode = '42501'; end if;
  perform 1 from public.petty_cash where id = p_id for update;
  select * into v_row from public.v_petty_cash where id = p_id;
  if not found then raise exception 'Petty cash not found'; end if;
  if v_row.status <> 'Open' then raise exception 'This petty cash is already %', lower(v_row.status); end if;
  if v_row.waiting > 0 then raise exception 'Approve or reject the % claim(s) still waiting first', v_row.waiting; end if;
  v_returned := coalesce(v_returned, v_row.to_return);
  if v_returned < 0 or v_returned > v_row.to_return then
    raise exception 'The returned amount must be between 0 and MMK %', to_char(v_row.to_return, 'FM999,999,999,990');
  end if;
  if v_returned < v_row.to_return and v_note is null then
    raise exception 'Less than expected is returned: write a note';
  end if;
  update public.petty_cash_claims set status = 'Repaid', repaid_on = v_date, repaid_method = 'Settled on return',
    settled_on_close = true, updated_at = now()
  where petty_cash_id = p_id and status = 'Approved';
  update public.petty_cash set status = 'Closed', returned_amount = v_returned, returned_on = v_date,
    return_method = coalesce(nullif(p_payload->>'method', ''), 'Cash'), close_note = v_note, closed_by = auth.uid(), updated_at = now()
  where id = p_id returning * into v_float;
  perform public.notify_staff(v_float.staff_id, 'Petty cash signed off · ' || v_float.number,
    'MMK ' || to_char(v_returned, 'FM999,999,999,990') || ' returned on ' || to_char(v_date, 'DD Mon YYYY') || '.', 'Petty cash');
  return to_jsonb(v_float);
end;
$$;

-- A float given by mistake can be cancelled before anything is claimed.
create or replace function public.cancel_petty_cash(p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_finance() then raise exception 'Only the administrator or finance cancels petty cash' using errcode = '42501'; end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'Write why it is cancelled'; end if;
  if exists (select 1 from public.petty_cash_claims where petty_cash_id = p_id and status <> 'Rejected') then
    raise exception 'This petty cash has claims; sign it off instead';
  end if;
  update public.petty_cash set status = 'Cancelled', close_note = trim(p_reason), closed_by = auth.uid(), updated_at = now()
  where id = p_id and status = 'Open';
  if not found then raise exception 'Only open petty cash can be cancelled'; end if;
end;
$$;

-- 9. Cash book: petty cash and the job type of every line ------------------------------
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
    union all
    select pc.issue_date, 'Petty cash given', pc.number, 'Petty cash given', j.number, st.name, pc.purpose, 0, pc.approved_amount
    from public.petty_cash pc
    left join public.jobs j on j.id = pc.job_id
    left join public.staff st on st.id = pc.staff_id
    where pc.status <> 'Cancelled'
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
        select ce.date, ce.number,
               coalesce(nullif(ce.reference_type, ''), case when lower(ce.type) = 'receipt' then 'Other income' else 'Cash payment' end),
               ce.description, coalesce(ce.counterparty, ce.account), j.number, j.job_type, tl.name,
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
               e.description, coalesce(st.name, e.supplier_name, 'Expense'), j.number, j.job_type, tl.name,
               e.payment_source, null, null, e.notes, 0, e.amount
        from public.expenses e
        left join public.jobs j on j.id = e.job_id
        left join public.staff st on st.id = e.employee_id
        left join public.staff tl on tl.id = j.team_leader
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
        where pc.status <> 'Cancelled' and pc.issue_date between p_from and p_to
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

revoke all on function public.save_customer_machines(uuid, jsonb), public.customer_machines(uuid), public.my_team(),
  public.leave_for_whom(uuid), public.send_celebration(jsonb), public.issue_petty_cash(jsonb), public.submit_petty_cash_claim(jsonb),
  public.cancel_petty_cash_claim(uuid), public.review_petty_cash_claim(uuid, boolean, text), public.repay_petty_cash_claims(uuid[], jsonb),
  public.close_petty_cash(uuid, jsonb), public.cancel_petty_cash(uuid, text) from public, anon;
grant execute on function public.save_customer_machines(uuid, jsonb), public.customer_machines(uuid), public.my_team(),
  public.leave_for_whom(uuid), public.send_celebration(jsonb), public.issue_petty_cash(jsonb), public.submit_petty_cash_claim(jsonb),
  public.cancel_petty_cash_claim(uuid), public.review_petty_cash_claim(uuid, boolean, text), public.repay_petty_cash_claims(uuid[], jsonb),
  public.close_petty_cash(uuid, jsonb), public.cancel_petty_cash(uuid, text) to authenticated;

-- 10. Staff list: team leader and account role (Requested by lists show staff only) --
create or replace view public.v_staff as
select s.id,
  case when public.is_admin() or s.profile_id = auth.uid() then s.employee_id end as employee_id,
  s.name,
  case when public.is_admin() or s.profile_id = auth.uid() then s.phone end as phone,
  case when public.is_admin() or s.profile_id = auth.uid() then s.email end as email,
  s.designation,
  case when public.is_admin() or s.profile_id = auth.uid() then s.join_date end as join_date,
  case when public.is_admin() then s.salary else null::numeric end as salary,
  s.status,
  case when public.is_admin() or s.profile_id = auth.uid() then s.profile_id end as profile_id,
  s.created_at,
  s.updated_at,
  s.deleted_at,
  case when public.is_admin() then s.deleted_by end as deleted_by,
  s.name as staff_member,
  case when public.is_admin() or s.profile_id = auth.uid() then (
    select count(*) from public.jobs j
    where j.deleted_at is null
      and (j.assigned_to = s.id or j.team_leader = s.id or coalesce(j.assigned_employees, '[]'::jsonb) ? s.id::text)
      and lower(j.status) <> all (array['completed', 'cancelled', 'closed - paid', 'closed - pending payment'])
  ) end as active_jobs,
  s.short_name,
  case when public.is_admin() or s.profile_id = auth.uid() then s.blood_group end as blood_group,
  case when public.is_admin() or s.profile_id = auth.uid() then s.emergency_contact end as emergency_contact,
  case when public.is_admin() or s.profile_id = auth.uid() then s.date_of_birth end as date_of_birth,
  case when public.is_admin() or s.profile_id = auth.uid() then public.age_on(s.date_of_birth) end as age,
  s.reports_to,
  (select l.name from public.staff l where l.id = s.reports_to) as team_leader_name,
  coalesce((select p.role from public.profiles p where p.id = s.profile_id), 'Staff') as account_role
from public.staff s
where s.deleted_at is null and (public.is_admin() or public.is_staff());

-- 11. Assign a job: supporting employees are typed names, the vehicle comes from Vehicles --
create or replace function public.assign_job(p_job uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.jobs;
  v_status text;
begin
  if not (
    public.is_admin()
    or public.is_job_member(p_job)
    or exists (select 1 from public.jobs j where j.id = p_job and j.created_by = auth.uid())
  ) then
    raise exception 'Not authorized to assign this job' using errcode = '42501';
  end if;

  v_status := case
    when nullif(p_payload->>'planned_start_date', '') is not null or nullif(p_payload->>'planned_end_date', '') is not null then 'Scheduled'
    else 'Assigned'
  end;

  update public.jobs set
    team_leader = coalesce(nullif(p_payload->>'team_leader', '')::uuid, team_leader),
    assigned_to = coalesce(nullif(p_payload->>'assigned_to', '')::uuid, assigned_to),
    assigned_employees = coalesce(p_payload->'assigned_employees', assigned_employees),
    supporting_staff = case when p_payload ? 'supporting_staff' then nullif(trim(p_payload->>'supporting_staff'), '') else supporting_staff end,
    vehicle_id = case when p_payload ? 'vehicle_id' then nullif(p_payload->>'vehicle_id', '')::uuid else vehicle_id end,
    planned_start_date = coalesce(nullif(p_payload->>'planned_start_date', '')::date, planned_start_date),
    planned_end_date = coalesce(nullif(p_payload->>'planned_end_date', '')::date, planned_end_date),
    assigned_vehicle = coalesce(nullif(p_payload->>'assigned_vehicle', '')::uuid, assigned_vehicle),
    responsibilities = coalesce(nullif(p_payload->>'responsibilities', ''), responsibilities),
    assignment_date = current_date,
    status = case when lower(status) in ('draft', 'new', 'pending approval', 'approved', 'assigned', 'scheduled') then v_status else status end
  where id = p_job and deleted_at is null
  returning * into v_row;

  if v_row.id is null then
    raise exception 'Job not found';
  end if;
  return to_jsonb(v_row);
end;
$$;
grant execute on function public.assign_job(uuid, jsonb) to authenticated;

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261231400000'::text $$;
grant execute on function public.schema_version() to anon, authenticated;

notify pgrst, 'reload schema';
