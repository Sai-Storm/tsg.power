-- ============================================================================
-- Staff privacy: each account sees only its own staff record and money;
-- the admin sees everyone. Admin a1, staff b1 / b2, finance f1, job d1.
-- ============================================================================
create temp table p as select
  (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b1') as b1s,
  (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b2') as b2s,
  (select count(*) from public.staff where deleted_at is null) as total;
grant select on p to authenticated;
update public.staff set phone = '09 222 222', email = 'two@example.com', employee_id = 'EMP-B2' where id = (select b2s from p);
-- b1 leads a job with b2 on the team, so b2's name must still show on it
update public.jobs set team_leader = (select b1s from p), assigned_to = (select b2s from p) where id = '00000000-0000-0000-0000-0000000000d1';
insert into public.staff_loans (staff_id, amount, date, reason) values ((select b2s from p), 300000, date '2026-12-01', 'Test loan');

-- Staff member b1
select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.eq('staff sees only their own staff row', (select count(*) from public.staff), 1::bigint);
select tests.eq('own row is theirs', (select id from public.staff), (select b1s from p));
select tests.eq('staff cannot read a colleague''s phone', (select phone from public.v_staff where id = (select b2s from p)), null::text);
select tests.eq('staff cannot read a colleague''s email', (select email from public.v_staff where id = (select b2s from p)), null::text);
select tests.eq('staff cannot read a colleague''s employee ID', (select employee_id from public.v_staff where id = (select b2s from p)), null::text);
select tests.eq('staff cannot read a colleague''s account link', (select profile_id from public.v_staff where id = (select b2s from p)), null::uuid);
select tests.eq('colleague''s name still listed for choosing team members', (select name from public.v_staff where id = (select b2s from p)), 'Staff Two');
select tests.ok('staff still see their own phone and account link', (select profile_id from public.v_staff where id = (select b1s from p)) = '00000000-0000-0000-0000-0000000000b1');
select tests.eq('directory shows names', (select name from public.staff_directory where id = (select b2s from p)), 'Staff Two');
select tests.ok('directory has no contact details', not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'staff_directory' and column_name in ('phone', 'email', 'salary', 'date_of_birth', 'profile_id', 'employee_id')));
select tests.eq('teammate''s name still shows on the job', (select assigned_to_name from public.v_jobs where id = '00000000-0000-0000-0000-0000000000d1'), 'Staff Two');
select tests.eq('team leader name shows on the job', (select team_leader_name from public.v_jobs where id = '00000000-0000-0000-0000-0000000000d1'), 'Staff One');
select tests.throws('staff cannot see a colleague''s loan balance', $q$select public.staff_loan_outstanding((select b2s from p))$q$, 'only see your own');
select tests.ok('staff can see their own loan balance', public.staff_loan_outstanding((select b1s from p)) is not null);
select tests.ok('staff dashboard has no company revenue', not ((public.dashboard_summary() -> 'counts') ? 'totalRevenue'));
select tests.ok('staff dashboard has no cash balance', not ((public.dashboard_summary() -> 'counts') ? 'netCashBalance'));
select tests.ok('staff dashboard keeps their own numbers', (public.dashboard_summary() -> 'counts') ? 'myAssignedJobs');
select tests.eq('staff dashboard has no monthly money chart', public.dashboard_summary() -> 'monthlyCashFlow', '[]'::jsonb);
select tests.throws('staff cannot call the full summary', $q$select public.dashboard_summary_all()$q$, 'permission denied');
with changed as (update public.staff set phone = 'x' where id = (select b2s from p) returning id)
select tests.eq('staff cannot change a colleague''s record', (select count(*) from changed), 0::bigint);
reset role;
select tests.eq('colleague''s phone unchanged', (select phone from public.staff where id = (select b2s from p)), '09 222 222');

-- Finance f1: names for payroll, but not the staff directory's contact details
select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
select tests.eq('finance does not read other staff rows', (select count(*) from public.staff where id = (select b2s from p)), 0::bigint);
select tests.eq('finance sees the colleague''s loan balance (payroll)', public.staff_loan_outstanding((select b2s from p)), 300000::numeric);
select tests.ok('finance dashboard keeps company totals', (public.dashboard_summary() -> 'counts') ? 'totalRevenue');
reset role;

-- Admin a1 sees everyone and everything
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.eq('admin sees every staff row', (select count(*) from public.staff where deleted_at is null), (select total from p));
select tests.eq('admin sees a colleague''s phone', (select phone from public.v_staff where id = (select b2s from p)), '09 222 222');
select tests.eq('admin sees employee ID', (select employee_id from public.v_staff where id = (select b2s from p)), 'EMP-B2');
select tests.ok('admin dashboard keeps company totals', (public.dashboard_summary() -> 'counts') ? 'netCashBalance');
reset role;

select tests.ok('schema version', public.schema_version() >= '20261231100000');
