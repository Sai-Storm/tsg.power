-- ============================================================================
-- Staff privacy: each person sees only their own staff record; the admin sees
-- everyone's.
--
-- Before: any signed-in user could read every staff row (name, phone, email,
-- employee ID, join date, status) through public.staff and public.v_staff,
-- any user could ask for anyone's loan balance, and the dashboard summary
-- gave staff the company's revenue, expenses and cash balance.
--
-- Now:
--   * public.staff rows: the admin, or the person themselves.
--   * public.v_staff: the admin and the person see the full record; others
--     see only the name, short name, job title and status (needed to choose
--     team members on job orders and service reports). Phone, email, employee
--     ID, join date, account link and active jobs are hidden.
--   * public.staff_directory: id, name, short name, job title and status of
--     every staff member. Views that print a staff member's name (jobs,
--     salaries, advances, expenses, claims, material requests, assets) read
--     names from here, so names still show where the record itself is visible.
--   * staff_loan_outstanding: admin, finance or the person themselves.
--   * dashboard_summary: company money totals only for admin and finance.
-- ============================================================================

-- 1. Staff rows -----------------------------------------------------------------
drop policy if exists staff_read on public.staff;
create policy staff_read on public.staff for select to authenticated
  using (public.is_admin() or profile_id = auth.uid());

-- 2. Names-only directory (runs as the view owner, so it lists everyone) --------
create or replace view public.staff_directory as
select s.id, s.name, s.short_name, s.designation, s.status, s.deleted_at
from public.staff s;
comment on view public.staff_directory is 'Names only (no contact or HR details): used to show who is on a job, advance, claim or salary.';
revoke all on public.staff_directory from public, anon;
grant select on public.staff_directory to authenticated;

-- 3. v_staff: full record for the admin and the person, names for everyone else --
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
  case when public.is_admin() or s.profile_id = auth.uid() then public.age_on(s.date_of_birth) end as age
from public.staff s
where s.deleted_at is null and (public.is_admin() or public.is_staff());

-- 4. Views that show staff names read them from the directory --------------------
-- (They run with the caller's rights, so with step 1 they would otherwise show
-- blank names for colleagues.) Each view's own definition is kept; only the
-- table it takes names from changes.
do $$
declare
  v record;
  v_def text;
  v_new text;
  v_done int := 0;
begin
  for v in
    select c.oid, c.relname
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'v'
      and c.relname not in ('v_staff', 'staff_directory', 'v_profiles')
      and coalesce((select option_value from pg_options_to_table(c.reloptions) where option_name = 'security_invoker'), 'false') = 'true'
  loop
    v_def := pg_get_viewdef(v.oid, true);
    v_new := regexp_replace(v_def, '(FROM|JOIN)\s+(public\.)?staff(\s)', '\1 public.staff_directory\3', 'g');
    if v_new <> v_def then
      execute format('create or replace view public.%I with (security_invoker = true) as %s', v.relname, rtrim(v_new, E'; \n'));
      v_done := v_done + 1;
    end if;
  end loop;
  if v_done < 9 then
    raise exception 'Expected to move at least 9 views to staff_directory, moved %', v_done;
  end if;
end $$;

-- 5. Loan balance: admin, finance or the person ---------------------------------
create or replace function public.staff_loan_outstanding(p_staff uuid, p_except_salary uuid default null)
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not (public.is_admin() or public.is_finance() or p_staff = public.current_staff_id()) then
    raise exception 'You can only see your own loan balance.' using errcode = '42501';
  end if;
  return coalesce((select sum(amount) from public.staff_loans where staff_id = p_staff and deleted_at is null), 0)
       - coalesce((select sum(loan_deduction) from public.salaries
                   where staff_id = p_staff and deleted_at is null
                     and (p_except_salary is null or id <> p_except_salary)
                     and lower(status) <> 'draft'), 0);
end;
$$;
revoke all on function public.staff_loan_outstanding(uuid, uuid) from public, anon;
grant execute on function public.staff_loan_outstanding(uuid, uuid) to authenticated;

-- 6. Dashboard: company money totals only for admin and finance -----------------
-- The full summary keeps its code under a new name that only this wrapper calls.
alter function public.dashboard_summary() rename to dashboard_summary_all;
revoke all on function public.dashboard_summary_all() from public, anon, authenticated;

create or replace function public.dashboard_summary()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v jsonb := public.dashboard_summary_all();
begin
  if public.is_admin() or public.is_finance() then
    return v;
  end if;
  return jsonb_set(v, '{counts}', (v -> 'counts')
           - array['outstandingPayments', 'totalRevenue', 'totalExpenses', 'netCashBalance', 'unpaidInvoices',
                   'pendingAdvances', 'pendingExpenseClaims', 'customers'])
         || jsonb_build_object('monthlyRevenueExpenses', '[]'::jsonb, 'monthlyCashFlow', '[]'::jsonb, 'jobsByStatus', '{}'::jsonb);
end;
$$;
revoke all on function public.dashboard_summary() from public, anon;
grant execute on function public.dashboard_summary() to authenticated;

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261231100000'::text $$;
