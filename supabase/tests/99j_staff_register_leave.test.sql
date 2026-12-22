-- ============================================================================
-- Staff register their own leave; the administrator confirms or refuses it.
-- ============================================================================
create temp table lv (k text primary key, id uuid);
grant all on lv to authenticated;
create temp table lv_staff as select
  (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b1') as b1,
  (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b2') as b2;
grant select on lv_staff to authenticated;
delete from public.notifications where related_to = 'Leave & overtime';

select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.ok('staff can read the leave types', (select value like '%Annual leave%' from public.settings where key = 'leave_types'));
-- naming a colleague who is not in the team is refused
select tests.throws('leave: not for a colleague outside the team', format($q$select public.submit_leave('{"staff_id":"%s","leave_type":"Casual leave","start_date":"%s"}')$q$, (select b2 from lv_staff), current_date + 10), 'yourself or the workers in your team');
insert into lv select 'a', (public.submit_leave(jsonb_build_object('leave_type', 'Casual leave',
  'start_date', current_date + 10, 'end_date', current_date + 11, 'reason', 'Family')) ->> 'id')::uuid;
insert into lv select 'half', (public.submit_leave(jsonb_build_object('leave_type', 'Sick leave', 'start_date', current_date + 20, 'days', '0.5')) ->> 'id')::uuid;
insert into lv select 'cancel', (public.submit_leave(jsonb_build_object('leave_type', 'Sick leave', 'start_date', current_date + 30)) ->> 'id')::uuid;
select tests.throws('leave: same dates twice', format($q$select public.submit_leave('{"leave_type":"Sick leave","start_date":"%s"}')$q$, current_date + 11), 'already registered');
select tests.throws('leave: unknown type', format($q$select public.submit_leave('{"leave_type":"Holiday","start_date":"%s"}')$q$, current_date + 40), 'Unknown leave');
select tests.throws('leave: end before start', format($q$select public.submit_leave('{"leave_type":"Sick leave","start_date":"%s","end_date":"%s"}')$q$, current_date + 41, current_date + 40), 'before the start');
select tests.throws('leave: too many days', format($q$select public.submit_leave('{"leave_type":"Sick leave","start_date":"%s","days":"2"}')$q$, current_date + 40), 'between 0.5 and 1');
select tests.throws('leave: too long ago', format($q$select public.submit_leave('{"leave_type":"Sick leave","start_date":"%s"}')$q$, current_date - 40), 'older than 31');
select tests.throws('staff cannot confirm leave', format('select public.confirm_leave(%L)', (select id from lv where k = 'a')), 'Only the administrator');
select tests.throws('staff still cannot record leave directly', format($q$select public.record_leave('{"staff_id":"%s","leave_type":"Sick leave","start_date":"%s"}')$q$, (select b1 from lv_staff), current_date + 50), 'Only the administrator');
select public.remove_hr_record('leave', (select id from lv where k = 'cancel'));
reset role;
select tests.eq('registered for the signed-in person, waiting', (select (staff_id = (select b1 from lv_staff)) || ' ' || status || ' ' || days from public.leave_requests where id = (select id from lv where k = 'a')), 'true Pending 2.0');
select tests.eq('half a day of leave', (select days from public.leave_requests where id = (select id from lv where k = 'half')), 0.5);
select tests.eq('own waiting leave can be cancelled', (select status || ' / ' || removed_reason from public.leave_requests where id = (select id from lv where k = 'cancel')), 'Removed / Cancelled by the staff member');
select tests.ok('the admin is told about leave', exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000000a1' and title like 'Leave to confirm%' and details like '%Casual leave, 2 day(s)%Family'));

select tests.login('00000000-0000-0000-0000-0000000000b2');
set role authenticated;
select tests.eq('a colleague does not see the leave', (select count(*) from public.leave_requests where id in (select id from lv)), 0::bigint);
select tests.throws('a colleague cannot cancel it', format('select public.remove_hr_record(%L, %L)', 'leave', (select id from lv where k = 'a')), 'Only the administrator');
select tests.eq('waiting leave is not on the team schedule', (select count(*) from jsonb_array_elements(public.team_schedule(current_date + 5, current_date + 25) -> 'leave') l where l ->> 'id' in (select id::text from lv)), 0::bigint);
reset role;

select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.throws('admin cannot record over waiting leave', format($q$select public.record_leave('{"staff_id":"%s","leave_type":"Sick leave","start_date":"%s"}')$q$, (select b1 from lv_staff), current_date + 10), 'or registered');
select public.confirm_leave((select id from lv where k = 'a'), 'Enjoy');
select tests.throws('leave cannot be confirmed twice', format('select public.confirm_leave(%L)', (select id from lv where k = 'a')), 'already confirmed');
select public.remove_hr_record('leave', (select id from lv where k = 'half'), 'Busy week');
select tests.eq('confirmed leave is on the team schedule, refused is not', (select string_agg(l ->> 'leave_type', ',') from jsonb_array_elements(public.team_schedule(current_date + 5, current_date + 25) -> 'leave') l where l ->> 'id' in (select id::text from lv)), 'Casual leave');
reset role;
select tests.ok('staff told: leave confirmed, with the note', exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000000b1' and title like 'Leave confirmed%' and details like '%Enjoy'));
select tests.ok('staff told: leave refused, with the reason', exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000000b1' and title like 'Leave not confirmed%' and details = 'Busy week'));

select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.throws('staff cannot cancel confirmed leave', format('select public.remove_hr_record(%L, %L)', 'leave', (select id from lv where k = 'a')), 'Only the administrator');
reset role;
select tests.ok('schema version', public.schema_version() >= '20261231300000');
