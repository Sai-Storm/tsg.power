-- ============================================================================
-- Staff overtime with admin confirmation, advance settlement dates, account
-- short names, staff ID cards and one receivables definition
-- ============================================================================
-- 1. Overtime: staff register their own overtime (submit_overtime, status
--    Pending). The administrator confirms it (confirm_overtime), and may
--    correct the times first, or refuses it with a reason. Only confirmed
--    overtime (status Recorded) counts for the bonus and the team schedule.
--    The administrator can still record overtime directly (record_overtime).
--    Leave stays admin-recorded.
-- 2. Advances: the expected settlement date is either chosen by hand or,
--    when left empty, the request date + advance_settlement_days (Settings,
--    default 14). It can never be before the request date.
-- 3. Accounts: v_profiles shows each account's short name, so the admin can
--    set or change it for existing users (set_account_short_name).
-- 4. Staff ID cards: blood group and emergency contact on the staff record
--    (admin only), and staff_id_cards() with what the printed card needs.
-- 5. receivables_summary() counts the same open invoices as the cash board
--    (invoices without a linked customer are no longer dropped).
-- 6. v_cash_entries returns bank, team leader and remarks, so editing a cash
--    entry shows them and the Excel export includes them.
--
-- Idempotent: safe to run more than once.

------------------------------------------------------------------------------
-- 0. Settings
------------------------------------------------------------------------------
insert into public.settings (key, label, value)
values ('advance_settlement_days', 'Advance settlement period (days)', '14'),
       ('overtime_submit_days', 'Staff can register overtime up to this many days back', '31')
on conflict (key) do nothing;

------------------------------------------------------------------------------
-- 1. Overtime registered by staff, confirmed by the administrator
------------------------------------------------------------------------------
alter table public.overtime_entries drop constraint if exists overtime_entries_status_check;
alter table public.overtime_entries add constraint overtime_entries_status_check
  check (status in ('Pending', 'Recorded', 'Removed'));
alter table public.overtime_entries add column if not exists submitted_hours numeric(5,2);

-- Hours between two times; an end before the start runs past midnight.
create or replace function public.ot_hours(p_start time, p_end time)
returns numeric language sql immutable as $$
  select round((extract(epoch from (p_end - p_start)) / 3600.0
         + case when p_end <= p_start then 24 else 0 end)::numeric, 2)
$$;

create or replace function public.ot_overlaps(p_staff uuid, p_date date, p_start time, p_hours numeric, p_except uuid default null)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.overtime_entries
    where staff_id = p_staff and status in ('Pending', 'Recorded') and id is distinct from p_except
      and ot_date between p_date - 1 and p_date + 1
      and tsrange(ot_date + start_time, ot_date + start_time + make_interval(secs => hours * 3600))
       && tsrange(p_date + p_start, p_date + p_start + make_interval(secs => p_hours * 3600)))
$$;
revoke all on function public.ot_overlaps(uuid, date, time, numeric, uuid) from public, anon, authenticated;

create or replace function public.submit_overtime(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_staff uuid := public.current_staff_id();
  v_date date := nullif(p_payload->>'ot_date', '')::date;
  v_start time := nullif(p_payload->>'start_time', '')::time;
  v_end time := nullif(p_payload->>'end_time', '')::time;
  v_reason text := nullif(trim(coalesce(p_payload->>'reason', '')), '');
  v_back integer := public.setting_number('overtime_submit_days', 31)::integer;
  v_hours numeric;
  v_row public.overtime_entries;
  v_name text;
begin
  if v_staff is null then
    raise exception 'Your account is not linked to a staff record. Ask the administrator.' using errcode = '42501';
  end if;
  if v_date is null or v_start is null or v_end is null then
    raise exception 'OT date, start time and end time are required';
  end if;
  if v_reason is null then
    raise exception 'Write what the overtime was for';
  end if;
  if v_date > current_date then
    raise exception 'Overtime cannot be registered for a future date';
  end if;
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
  perform public.notify_admins('Overtime to confirm · ' || v_row.number,
    v_name || ': ' || v_hours || ' h on ' || to_char(v_date, 'DD Mon YYYY') || ' – ' || v_reason, 'Leave & overtime');
  return to_jsonb(v_row);
end;
$$;

-- Confirm a pending entry, optionally with corrected times.
create or replace function public.confirm_overtime(p_id uuid, p_payload jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.overtime_entries;
  v_start time;
  v_end time;
  v_hours numeric;
  v_profile uuid;
  v_note text := nullif(trim(coalesce(p_payload->>'note', '')), '');
begin
  if not public.is_admin() then
    raise exception 'Only the administrator confirms overtime' using errcode = '42501';
  end if;
  select * into v_row from public.overtime_entries where id = p_id for update;
  if not found then raise exception 'Record not found'; end if;
  if v_row.status <> 'Pending' then
    raise exception 'This overtime is already %', case v_row.status when 'Recorded' then 'confirmed' else 'removed' end;
  end if;
  if v_row.staff_id = public.current_staff_id() then
    raise exception 'You cannot confirm your own overtime' using errcode = '42501';
  end if;
  v_start := coalesce(nullif(p_payload->>'start_time', '')::time, v_row.start_time);
  v_end := coalesce(nullif(p_payload->>'end_time', '')::time, v_row.end_time);
  v_hours := public.ot_hours(v_start, v_end);
  if public.ot_overlaps(v_row.staff_id, v_row.ot_date, v_start, v_hours, v_row.id) then
    raise exception 'Overtime is already recorded for this time' using errcode = '23505';
  end if;
  update public.overtime_entries
     set start_time = v_start, end_time = v_end, hours = v_hours, status = 'Recorded',
         decision_note = v_note, decided_by = auth.uid(), decided_at = now(), updated_at = now()
   where id = p_id
  returning * into v_row;
  select profile_id into v_profile from public.staff where id = v_row.staff_id;
  if v_profile is not null then
    insert into public.notifications (user_id, title, details, related_to)
    values (v_profile, 'Overtime confirmed · ' || v_row.number,
            v_hours || ' h on ' || to_char(v_row.ot_date, 'DD Mon YYYY')
            || case when v_row.submitted_hours is distinct from v_hours then ' (you registered ' || v_row.submitted_hours || ' h)' else '' end
            || coalesce(' – ' || v_note, ''), 'Leave & overtime');
  end if;
  return to_jsonb(v_row);
end;
$$;

-- Remove (admin) or refuse (admin, pending) a record, or cancel your own pending overtime.
create or replace function public.remove_hr_record(p_kind text, p_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_found boolean;
  v_row public.overtime_entries;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_profile uuid;
begin
  if p_kind = 'leave' then
    if not public.is_admin() then
      raise exception 'Only the administrator can remove leave or overtime' using errcode = '42501';
    end if;
    update public.leave_requests set status = 'Removed', removed_reason = v_reason, decided_by = auth.uid(), decided_at = now()
    where id = p_id and status = 'Recorded' returning true into v_found;
    if not coalesce(v_found, false) then raise exception 'Record not found'; end if;
    return;
  elsif p_kind <> 'overtime' then
    raise exception 'Unknown record type';
  end if;

  select * into v_row from public.overtime_entries where id = p_id and status in ('Pending', 'Recorded') for update;
  if not found then raise exception 'Record not found'; end if;
  if not public.is_admin() then
    if v_row.status <> 'Pending' or v_row.staff_id is distinct from public.current_staff_id() then
      raise exception 'Only the administrator can remove leave or overtime' using errcode = '42501';
    end if;
    v_reason := coalesce(v_reason, 'Cancelled by the staff member');
  end if;
  if v_row.status = 'Recorded' and exists (
    select 1 from public.salaries s
    where s.staff_id = v_row.staff_id and s.salary_month = to_char(v_row.ot_date, 'YYYY-MM')
      and s.deleted_at is null and lower(s.status) = 'paid' and s.ot_bonus > 0) then
    raise exception 'The salary with this overtime is already paid';
  end if;
  update public.overtime_entries set status = 'Removed', removed_reason = v_reason, decided_by = auth.uid(), decided_at = now(), updated_at = now()
  where id = p_id;
  -- Tell the staff member when the administrator refuses their registration.
  select profile_id into v_profile from public.staff where id = v_row.staff_id;
  if v_row.status = 'Pending' and v_profile is not null and v_profile is distinct from auth.uid() then
    insert into public.notifications (user_id, title, details, related_to)
    values (v_profile, 'Overtime not confirmed · ' || v_row.number, coalesce(v_reason, 'No reason given'), 'Leave & overtime');
  end if;
end;
$$;

revoke all on function public.submit_overtime(jsonb), public.confirm_overtime(uuid, jsonb), public.remove_hr_record(text, uuid, text) from public, anon;
grant execute on function public.submit_overtime(jsonb), public.confirm_overtime(uuid, jsonb), public.remove_hr_record(text, uuid, text) to authenticated;

------------------------------------------------------------------------------
-- 2. Advance expected settlement date
------------------------------------------------------------------------------
create or replace function public.set_advance_due_date()
returns trigger language plpgsql set search_path = public as $$
begin
  if coalesce(new.kind, 'Advance') <> 'Advance' then
    return new;
  end if;
  if new.due_date is null then
    new.due_date := coalesce(new.date, current_date) + public.setting_number('advance_settlement_days', 14)::integer;
  elsif new.date is not null and new.due_date < new.date then
    raise exception 'The expected settlement date (%) cannot be before the request date (%)',
      to_char(new.due_date, 'DD Mon YYYY'), to_char(new.date, 'DD Mon YYYY') using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_advance_due_date on public.advances;
create trigger trg_advance_due_date before insert or update of date, due_date, kind on public.advances
  for each row execute function public.set_advance_due_date();

------------------------------------------------------------------------------
-- 3. Short name on the account list
------------------------------------------------------------------------------
create or replace view public.v_profiles
with (security_invoker = true) as
select p.id,
  p.name as user,
  p.username,
  p.role,
  p.last_login,
  p.created_at as created,
  case when p.is_active then 'Active' else 'Inactive' end as status,
  p.email,
  p.avatar,
  p.is_active,
  p.created_at,
  p.updated_at,
  p.phone,
  (select s.short_name from public.staff s where s.profile_id = p.id and s.deleted_at is null limit 1) as short_name
from public.profiles p;

------------------------------------------------------------------------------
-- 4. Staff ID cards
------------------------------------------------------------------------------
alter table public.staff add column if not exists blood_group text;
alter table public.staff add column if not exists emergency_contact text;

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
  s.short_name,
  case when public.is_admin() or s.profile_id = auth.uid() then s.blood_group end as blood_group,
  case when public.is_admin() or s.profile_id = auth.uid() then s.emergency_contact end as emergency_contact
from public.staff s
where s.deleted_at is null
  and (public.is_admin() or public.is_staff());

-- Admin: every active staff member (or the ones asked for); everyone else: their own card.
create or replace function public.staff_id_cards(p_staff uuid[] default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() and public.current_staff_id() is null then
    raise exception 'Your account is not linked to a staff record. Ask the administrator.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.id,
      'employee_id', coalesce(nullif(s.employee_id, ''), s.short_name),
      'name', s.name,
      'short_name', s.short_name,
      'designation', coalesce(nullif(s.designation, ''), p.role, 'Staff'),
      'role', p.role,
      'phone', s.phone,
      'email', coalesce(s.email, p.email),
      'join_date', s.join_date,
      'blood_group', s.blood_group,
      'emergency_contact', s.emergency_contact,
      'avatar', p.avatar
    ) order by s.name)
    from public.staff s
    left join public.profiles p on p.id = s.profile_id
    where s.deleted_at is null
      and (case when public.is_admin()
             then (p_staff is null and lower(coalesce(s.status, 'active')) = 'active') or s.id = any(p_staff)
             else s.id = public.current_staff_id() end)
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.staff_id_cards(uuid[]) from public, anon;
grant execute on function public.staff_id_cards(uuid[]) to authenticated;

------------------------------------------------------------------------------
-- 5. Receivables: same open invoices as the cash board
------------------------------------------------------------------------------
create or replace function public.receivables_summary()
returns jsonb language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_finance() then
    raise exception 'Only administrators and finance can view receivables' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(c order by (c->>'overdue')::numeric desc, (c->>'outstanding')::numeric desc)
    from (
      select jsonb_build_object(
        'customer_id', cu.id, 'customer', coalesce(cu.name, 'No customer linked'), 'email', cu.email, 'phone', cu.phone,
        'outstanding', sum(inv.outstanding),
        'overdue', coalesce(sum(inv.outstanding) filter (where inv.due_date < current_date), 0),
        'oldest_days', coalesce(max(greatest(current_date - inv.due_date, 0)), 0),
        'invoices', jsonb_agg(jsonb_build_object(
          'id', inv.id, 'number', inv.number, 'date', inv.date, 'due_date', inv.due_date, 'job_number', inv.job_number,
          'total', inv.total, 'received', inv.received, 'outstanding', inv.outstanding,
          'days_overdue', greatest(current_date - inv.due_date, 0)) order by inv.due_date nulls last)
      ) as c
      from (
        select i.*, coalesce(p.received, 0) as received, i.total - coalesce(p.received, 0) as outstanding, j.number as job_number
        from public.invoices i
        left join public.jobs j on j.id = i.job_id
        left join lateral (select sum(ip.amount) as received from public.invoice_payments ip where ip.invoice_id = i.id) p on true
        where i.deleted_at is null and lower(i.status) not in ('draft', 'cancelled', 'void')
          and i.total - coalesce(p.received, 0) > 0
      ) inv
      left join public.customers cu on cu.id = inv.customer_id
      group by cu.id, cu.name, cu.email, cu.phone
    ) x
  ), '[]'::jsonb);
end;
$$;

------------------------------------------------------------------------------
-- 6. Cash entries list: bank, team leader and remarks (for editing and Excel)
------------------------------------------------------------------------------
create or replace view public.v_cash_entries
with (security_invoker = true) as
select ce.id, ce.number, ce.type, ce.date, ce.account, ce.reference_type, ce.source_id,
  ce.job_id, ce.counterparty, ce.amount, ce.method, ce.description, ce.attachment,
  ce.status, ce.posted_at, ce.created_by, ce.created_at, ce.updated_at,
  ce.deleted_at, ce.deleted_by,
  j.number as job_order,
  ce.bank_id, ce.team_leader_id, ce.remarks,
  b.name as bank_name,
  tl.name as team_leader_name
from public.cash_entries ce
left join public.jobs j on j.id = ce.job_id
left join public.banks b on b.id = ce.bank_id
left join public.staff tl on tl.id = ce.team_leader_id
where ce.deleted_at is null;
grant select on public.v_cash_entries to authenticated;

------------------------------------------------------------------------------
-- Schema version
------------------------------------------------------------------------------
create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261221000000'::text $$;
