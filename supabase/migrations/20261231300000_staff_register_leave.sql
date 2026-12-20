-- ============================================================================
-- Staff register their own leave; the administrator confirms or refuses it
-- ============================================================================
-- Works like overtime: a registration waits (Pending) until the administrator
-- confirms it (Recorded). Only confirmed leave shows on the team schedule and
-- counts for the attendance bonus. The administrator can still record leave
-- directly, which counts straight away.

alter table public.leave_requests drop constraint if exists leave_requests_status_check;
alter table public.leave_requests add constraint leave_requests_status_check
  check (status in ('Pending', 'Recorded', 'Removed'));

-- 1. Staff: register own leave ---------------------------------------------------
create or replace function public.submit_leave(p_payload jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_staff uuid := public.current_staff_id();   -- always the signed-in person
  v_start date := nullif(p_payload->>'start_date', '')::date;
  v_end date := coalesce(nullif(p_payload->>'end_date', '')::date, nullif(p_payload->>'start_date', '')::date);
  v_type text := nullif(trim(coalesce(p_payload->>'leave_type', '')), '');
  v_days numeric := nullif(p_payload->>'days', '')::numeric;
  v_reason text := nullif(trim(coalesce(p_payload->>'reason', '')), '');
  v_row public.leave_requests;
  v_name text;
begin
  if v_staff is null then
    raise exception 'Your account is not linked to a staff record. Ask the administrator.' using errcode = '42501';
  end if;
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
    raise exception 'You already have leave registered for these dates' using errcode = '23505';
  end if;
  insert into public.leave_requests (staff_id, leave_type, start_date, end_date, days, reason, status, created_by)
  values (v_staff, v_type, v_start, v_end, v_days, v_reason, 'Pending', auth.uid())
  returning * into v_row;
  select name into v_name from public.staff where id = v_staff;
  perform public.notify_admins('Leave to confirm · ' || v_row.number,
    v_name || ': ' || v_type || ', ' || trim_scale(v_row.days) || ' day(s), ' || to_char(v_start, 'DD Mon YYYY')
      || case when v_end > v_start then ' to ' || to_char(v_end, 'DD Mon YYYY') else '' end
      || coalesce(' – ' || v_reason, ''), 'Leave & overtime');
  return to_jsonb(v_row);
end;
$$;

-- 2. Administrator: confirm -------------------------------------------------------
create or replace function public.confirm_leave(p_id uuid, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_row public.leave_requests;
  v_profile uuid;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then raise exception 'Only the administrator confirms leave' using errcode = '42501'; end if;
  select * into v_row from public.leave_requests where id = p_id for update;
  if not found then raise exception 'Record not found'; end if;
  if v_row.status <> 'Pending' then
    raise exception 'This leave is already %', case v_row.status when 'Recorded' then 'confirmed' else 'removed' end;
  end if;
  if v_row.staff_id = public.current_staff_id() then
    raise exception 'You cannot confirm your own leave' using errcode = '42501';
  end if;
  update public.leave_requests set status = 'Recorded', decision_note = v_note, decided_by = auth.uid(), decided_at = now(), updated_at = now()
  where id = p_id returning * into v_row;
  select profile_id into v_profile from public.staff where id = v_row.staff_id;
  if v_profile is not null then
    insert into public.notifications (user_id, title, details, related_to)
    values (v_profile, 'Leave confirmed · ' || v_row.number,
            v_row.leave_type || ', ' || trim_scale(v_row.days) || ' day(s) from ' || to_char(v_row.start_date, 'DD Mon YYYY') || coalesce(' – ' || v_note, ''),
            'Leave & overtime');
  end if;
  return to_jsonb(v_row);
end;
$$;

-- 3. Cancel (own, while waiting), refuse or remove (administrator) -----------------
create or replace function public.remove_hr_record(p_kind text, p_id uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public
as $$
declare
  v_staff uuid;
  v_status text;
  v_number text;
  v_month text;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_profile uuid;
begin
  if p_kind = 'leave' then
    select staff_id, status, number into v_staff, v_status, v_number
    from public.leave_requests where id = p_id and status in ('Pending', 'Recorded') for update;
  elsif p_kind = 'overtime' then
    select staff_id, status, number, to_char(ot_date, 'YYYY-MM') into v_staff, v_status, v_number, v_month
    from public.overtime_entries where id = p_id and status in ('Pending', 'Recorded') for update;
  else
    raise exception 'Unknown record type';
  end if;

  if not public.is_admin() then
    if v_staff is null or v_status <> 'Pending' or v_staff is distinct from public.current_staff_id() then
      raise exception 'Only the administrator can remove leave or overtime' using errcode = '42501';
    end if;
    v_reason := coalesce(v_reason, 'Cancelled by the staff member');
  end if;
  if v_staff is null then raise exception 'Record not found'; end if;

  if p_kind = 'leave' then
    update public.leave_requests set status = 'Removed', removed_reason = v_reason, decided_by = auth.uid(), decided_at = now(), updated_at = now() where id = p_id;
  else
    if v_status = 'Recorded' and exists (
      select 1 from public.salaries s
      where s.staff_id = v_staff and s.salary_month = v_month
        and s.deleted_at is null and lower(s.status) = 'paid' and s.ot_bonus > 0) then
      raise exception 'The salary with this overtime is already paid';
    end if;
    update public.overtime_entries set status = 'Removed', removed_reason = v_reason, decided_by = auth.uid(), decided_at = now(), updated_at = now() where id = p_id;
  end if;

  -- Tell the staff member when the administrator refuses their registration.
  select profile_id into v_profile from public.staff where id = v_staff;
  if v_status = 'Pending' and v_profile is not null and v_profile is distinct from auth.uid() then
    insert into public.notifications (user_id, title, details, related_to)
    values (v_profile, initcap(p_kind) || ' not confirmed · ' || v_number, coalesce(v_reason, 'No reason given'), 'Leave & overtime');
  end if;
end;
$$;

-- 4. Recording directly also respects leave that is waiting ------------------------
do $$
declare v_def text; v_new text;
begin
  v_def := pg_get_functiondef('public.record_leave(jsonb)'::regprocedure);
  if v_def like '%or registered for these dates%' then return; end if;
  v_new := replace(v_def, $r$staff_id = v_staff and status = 'Recorded'$r$, $r$staff_id = v_staff and status in ('Pending', 'Recorded')$r$);
  v_new := replace(v_new, 'Leave is already recorded for these dates', 'Leave is already recorded or registered for these dates');
  if v_new not like '%(''Pending'', ''Recorded'')%' or v_new not like '%or registered for these dates%' then
    raise exception 'record_leave patch did not apply';
  end if;
  execute v_new;
end $$;

revoke all on function public.submit_leave(jsonb), public.confirm_leave(uuid, text), public.remove_hr_record(text, uuid, text) from public, anon;
grant execute on function public.submit_leave(jsonb), public.confirm_leave(uuid, text), public.remove_hr_record(text, uuid, text) to authenticated;

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261231300000'::text $$;
grant execute on function public.schema_version() to anon, authenticated;

notify pgrst, 'reload schema';
