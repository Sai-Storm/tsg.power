-- ============================================================================
-- Staff ID cards are issued by the administrator
-- ============================================================================
-- The administrator generates a staff member's ID card from Staff management:
-- fills in the card details (employee ID, designation, phone, blood group,
-- emergency contact) and the issue / expiry dates, which are stored on the
-- staff record (issue_id_card). The photo is always the account's profile
-- picture.
-- Staff can only download their own card, exactly as issued (my_id_card);
-- they cannot change anything on it. Before the card is issued there is
-- nothing to download.
--
-- Excel: the advance report also returns how each advance was paid out
-- (payment method and reference), shown as columns on the advance sheets.
--
-- Idempotent: safe to run more than once.

alter table public.staff add column if not exists id_card_issued_on date;
alter table public.staff add column if not exists id_card_valid_until date;

-- One card as JSON (photo = profile picture).
create or replace function public.id_card_json(p_staff uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id,
    'employee_id', coalesce(nullif(s.employee_id, ''), s.short_name),
    'name', s.name,
    'short_name', s.short_name,
    'designation', coalesce(nullif(s.designation, ''), 'Staff'),
    'phone', s.phone,
    'join_date', s.join_date,
    'blood_group', s.blood_group,
    'emergency_contact', s.emergency_contact,
    'avatar', p.avatar,
    'has_photo', p.avatar is not null and p.avatar <> '',
    'issued_on', s.id_card_issued_on,
    'valid_until', s.id_card_valid_until)
  from public.staff s left join public.profiles p on p.id = s.profile_id
  where s.id = p_staff and s.deleted_at is null
$$;
revoke all on function public.id_card_json(uuid) from public, anon, authenticated;

-- Admin: cards of the staff asked for (all active staff when none given).
create or replace function public.staff_id_cards(p_staff uuid[] default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only the administrator generates ID cards' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(public.id_card_json(s.id) order by s.name)
    from public.staff s
    where s.deleted_at is null
      and ((p_staff is null and lower(coalesce(s.status, 'active')) = 'active') or s.id = any(p_staff))
  ), '[]'::jsonb);
end;
$$;

-- Admin fills in the card details and issues the card.
create or replace function public.issue_id_card(p_staff uuid, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_issued date := coalesce(nullif(p_payload->>'issued_on', '')::date, current_date);
  v_valid date := nullif(p_payload->>'valid_until', '')::date;
  v_employee text := nullif(trim(coalesce(p_payload->>'employee_id', '')), '');
  v_designation text := nullif(trim(coalesce(p_payload->>'designation', '')), '');
  v_profile uuid;
begin
  if not public.is_admin() then
    raise exception 'Only the administrator generates ID cards' using errcode = '42501';
  end if;
  if not exists (select 1 from public.staff where id = p_staff and deleted_at is null) then
    raise exception 'Staff member not found';
  end if;
  if v_employee is null then raise exception 'Enter the employee ID for the card'; end if;
  if v_designation is null then raise exception 'Enter the designation for the card'; end if;
  v_valid := coalesce(v_valid, (v_issued + interval '1 year' - interval '1 day')::date);
  if v_valid <= v_issued then
    raise exception 'The card must be valid after the issue date';
  end if;
  if exists (select 1 from public.staff where lower(employee_id) = lower(v_employee) and id <> p_staff and deleted_at is null) then
    raise exception 'Employee ID % is already used by another staff member', v_employee using errcode = '23505';
  end if;
  update public.staff set
    employee_id = v_employee,
    designation = v_designation,
    phone = nullif(trim(coalesce(p_payload->>'phone', '')), ''),
    blood_group = nullif(trim(coalesce(p_payload->>'blood_group', '')), ''),
    emergency_contact = nullif(trim(coalesce(p_payload->>'emergency_contact', '')), ''),
    id_card_issued_on = v_issued,
    id_card_valid_until = v_valid,
    updated_at = now()
  where id = p_staff
  returning profile_id into v_profile;
  if v_profile is not null and v_profile is distinct from auth.uid() then
    insert into public.notifications (user_id, title, details, related_to)
    values (v_profile, 'Your staff ID card is ready',
            'Valid until ' || to_char(v_valid, 'DD Mon YYYY') || '. Download it with the Download ID card button on the left.', 'Staff ID card');
  end if;
  return public.id_card_json(p_staff);
end;
$$;

-- Anyone: their own card as issued, or null when it has not been issued yet.
create or replace function public.my_id_card()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select public.id_card_json(s.id)
  from public.staff s
  where s.profile_id = auth.uid() and s.deleted_at is null and s.id_card_issued_on is not null
  limit 1
$$;

revoke all on function public.staff_id_cards(uuid[]), public.issue_id_card(uuid, jsonb), public.my_id_card() from public, anon;
grant execute on function public.staff_id_cards(uuid[]), public.issue_id_card(uuid, jsonb), public.my_id_card() to authenticated;

-- Advance report with the payment method -------------------------------------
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
             a.amount, a.purpose, a.status, a.payment_method, a.payment_reference,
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

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261222000000'::text $$;
