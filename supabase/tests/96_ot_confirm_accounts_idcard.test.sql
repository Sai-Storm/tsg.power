-- ============================================================================
-- Staff-registered overtime with admin confirmation, advance settlement dates,
-- account short names, staff ID cards and receivables.
-- Runs after 95_ (admin a1, staff b1 "Staff One" SO, b2 "Staff Two").
-- ============================================================================
create temp table ot as select
  (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b1') as s1,
  (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b2') as s2,
  current_date - 2 as d;
grant select on ot to authenticated;

-- Staff register their own overtime --------------------------------------------
select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select public.submit_overtime(jsonb_build_object('ot_date', (select d from ot), 'start_time', '18:00', 'end_time', '21:30', 'reason', 'Generator repair at site'));
select tests.throws('the same time cannot be registered twice',
  format($q$select public.submit_overtime('{"ot_date": "%s", "start_time": "20:00", "end_time": "22:00", "reason": "x"}')$q$, (select d from ot)), 'already registered');
select tests.throws('a reason is required',
  format($q$select public.submit_overtime('{"ot_date": "%s", "start_time": "06:00", "end_time": "07:00"}')$q$, (select d from ot)), 'what the overtime was for');
select tests.throws('no overtime in the future',
  $q$select public.submit_overtime(jsonb_build_object('ot_date', current_date + 1, 'start_time', '18:00', 'end_time', '19:00', 'reason', 'x'))$q$, 'future');
select tests.throws('old overtime goes through the administrator',
  $q$select public.submit_overtime(jsonb_build_object('ot_date', current_date - 60, 'start_time', '18:00', 'end_time', '19:00', 'reason', 'x'))$q$, 'recorded by the administrator');
select tests.throws('staff cannot confirm overtime',
  format($q$select public.confirm_overtime(%L)$q$, (select id from public.overtime_entries where reason = 'Generator repair at site')), 'Only the administrator');
-- a second one that the staff member cancels, and a third that the admin refuses
select public.submit_overtime(jsonb_build_object('ot_date', (select d from ot) - 1, 'start_time', '07:00', 'end_time', '08:00', 'reason', 'Cancel me'));
select public.remove_hr_record('overtime', (select id from public.overtime_entries where reason = 'Cancel me'));
select public.submit_overtime(jsonb_build_object('ot_date', (select d from ot) - 3, 'start_time', '18:00', 'end_time', '20:00', 'reason', 'Refuse me'));
reset role;

select tests.eq('registered overtime waits for confirmation',
  (select status || ' ' || hours || ' ' || submitted_hours from public.overtime_entries where reason = 'Generator repair at site'), 'Pending 3.50 3.50');
select tests.ok('registered overtime gets a number with the short name',
  (select number like 'OT-SO-%' from public.overtime_entries where reason = 'Generator repair at site'));
select tests.ok('the administrator is told',
  exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000000a1' and title like 'Overtime to confirm%'));
select tests.eq('staff can cancel their own pending overtime',
  (select status || ' / ' || removed_reason from public.overtime_entries where reason = 'Cancel me'), 'Removed / Cancelled by the staff member');

create temp table refuse as select id from public.overtime_entries where reason = 'Refuse me';
grant select on refuse to authenticated;
select tests.login('00000000-0000-0000-0000-0000000000b2');
set role authenticated;
select tests.throws('staff cannot cancel someone else''s overtime',
  format($q$select public.remove_hr_record('overtime', %L)$q$, (select id from refuse)), 'Only the administrator');
reset role;

-- Pending overtime does not count yet
create or replace function pg_temp.bonus_ot() returns numeric language sql as $f$
  select coalesce((select (r->>'ot_hours')::numeric from jsonb_array_elements(public.bonus_preview(to_char((select d from ot), 'YYYY-MM'))->'rows') r
                   where r->>'staff_id' = (select s1 from ot)::text), 0)
$f$;
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
create temp table before_confirm as select pg_temp.bonus_ot() as h;
reset role;
select tests.eq('pending overtime is not in the bonus', (select h from before_confirm),
  coalesce((select sum(hours) from public.overtime_entries where staff_id = (select s1 from ot) and status = 'Recorded'
            and to_char(ot_date, 'YYYY-MM') = to_char((select d from ot), 'YYYY-MM')), 0));

-- The administrator confirms (with corrected times) or refuses ------------------
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select public.confirm_overtime((select id from public.overtime_entries where reason = 'Generator repair at site'),
  '{"start_time": "18:00", "end_time": "21:00", "note": "Left at 9 pm"}');
select tests.throws('confirmed overtime cannot be confirmed again',
  format($q$select public.confirm_overtime(%L)$q$, (select id from public.overtime_entries where reason = 'Generator repair at site')), 'already confirmed');
select public.remove_hr_record('overtime', (select id from public.overtime_entries where reason = 'Refuse me'), 'Not approved in advance');
reset role;

select tests.eq('confirmed with the corrected time',
  (select status || ' ' || hours || ' (registered ' || submitted_hours || ')' from public.overtime_entries where reason = 'Generator repair at site'),
  'Recorded 3.00 (registered 3.50)');
select tests.ok('the staff member is told it was confirmed, with the change',
  exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000000b1' and title like 'Overtime confirmed%' and details like '%you registered 3.50 h%'));
select tests.ok('the staff member is told when it is refused',
  exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000000b1' and title like 'Overtime not confirmed%' and details = 'Not approved in advance'));
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.eq('confirmed overtime counts for the bonus', pg_temp.bonus_ot(), (select h + 3 from before_confirm));
reset role;
select tests.ok('confirmed overtime is on the team schedule',
  (select public.team_schedule((select d from ot), (select d from ot))->'overtime') @> jsonb_build_array(jsonb_build_object('hours', 3.00)));

-- an admin cannot confirm their own overtime
insert into public.staff (id, name, profile_id) values ('00000000-0000-0000-0000-00000000aa02', 'Test Admin', '00000000-0000-0000-0000-0000000000a1')
  on conflict do nothing;
insert into public.overtime_entries (staff_id, ot_date, start_time, end_time, hours, reason, status)
  values ((select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000a1'), (select d from ot), '18:00', '19:00', 1, 'Own OT', 'Pending');
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.throws('nobody confirms their own overtime',
  format($q$select public.confirm_overtime(%L)$q$, (select id from public.overtime_entries where reason = 'Own OT')), 'your own overtime');
reset role;

-- Advance expected settlement date ----------------------------------------------
update public.settings set value = '14' where key = 'advance_settlement_days';
insert into public.advances (id, staff_id, job_id, amount, purpose, date)
  values ('00000000-0000-0000-0000-00000000ad61', (select s1 from ot), '00000000-0000-0000-0000-0000000000d1', 5000, 'Auto due', '2026-12-15');
select tests.eq('settlement date defaults to request date + 14 days',
  (select due_date from public.advances where id = '00000000-0000-0000-0000-00000000ad61'), '2026-12-29'::date);
insert into public.advances (id, staff_id, job_id, amount, purpose, date, due_date)
  values ('00000000-0000-0000-0000-00000000ad62', (select s1 from ot), '00000000-0000-0000-0000-0000000000d1', 5000, 'Manual due', '2026-12-15', '2026-12-20');
select tests.eq('a manual settlement date is kept',
  (select due_date from public.advances where id = '00000000-0000-0000-0000-00000000ad62'), '2026-12-20'::date);
select tests.throws('settlement date before the request date is refused',
  $q$update public.advances set due_date = '2026-11-22' where id = '00000000-0000-0000-0000-00000000ad62'$q$, 'cannot be before the request date');
update public.settings set value = '7' where key = 'advance_settlement_days';
insert into public.advances (id, staff_id, job_id, amount, purpose, date)
  values ('00000000-0000-0000-0000-00000000ad63', (select s1 from ot), '00000000-0000-0000-0000-0000000000d1', 5000, 'Seven days', '2026-12-15');
select tests.eq('the settlement period comes from Settings',
  (select due_date from public.advances where id = '00000000-0000-0000-0000-00000000ad63'), '2026-12-22'::date);
update public.settings set value = '14' where key = 'advance_settlement_days';
update public.advances set amount = 6000 where id = '00000000-0000-0000-0000-00000000ad62';
select tests.eq('other edits keep the settlement date', (select due_date from public.advances where id = '00000000-0000-0000-0000-00000000ad62'), '2026-12-20'::date);

-- Account short names --------------------------------------------------------------
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.eq('the account list shows the short name',
  (select short_name from public.v_profiles where id = '00000000-0000-0000-0000-0000000000b1'), 'SO');
select public.set_account_short_name('00000000-0000-0000-0000-0000000000b2', 'ST');
select tests.eq('the admin changes an existing user''s short name',
  (select short_name from public.v_profiles where id = '00000000-0000-0000-0000-0000000000b2'), 'ST');
reset role;

-- Staff ID cards -----------------------------------------------------------------------
update public.staff set blood_group = 'O+', emergency_contact = 'Daw Mya · 09 123', employee_id = 'EMP-001' where id = (select s1 from ot);
select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.eq('staff get only their own card', jsonb_array_length(public.staff_id_cards()), 1);
select tests.eq('the card has the ID, short name and blood group',
  (select c->>'employee_id' || ' ' || (c->>'short_name') || ' ' || (c->>'blood_group') from jsonb_array_elements(public.staff_id_cards()) c), 'EMP-001 SO O+');
select tests.eq('staff cannot ask for other cards',
  (select c->>'name' from jsonb_array_elements(public.staff_id_cards(array[(select s2 from ot)])) c), 'Staff One');
select tests.eq('staff see their own blood group', (select blood_group from public.v_staff where id = (select s1 from ot)), 'O+');
reset role;
select tests.login('00000000-0000-0000-0000-0000000000b2');
set role authenticated;
select tests.eq('other staff do not see it', (select blood_group from public.v_staff where id = (select s1 from ot)), null::text);
reset role;
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.ok('admin gets every active staff member', jsonb_array_length(public.staff_id_cards()) >= 2);
select tests.eq('admin can print chosen cards', jsonb_array_length(public.staff_id_cards(array[(select s1 from ot), (select s2 from ot)])), 2);
reset role;

-- Receivables ------------------------------------------------------------------------------
insert into public.invoices (id, number, customer_id, date, due_date, total, status)
  values ('00000000-0000-0000-0000-0000000096a1', 'INV-NOCUST-1', null, current_date - 30, current_date - 16, 70000, 'Issued');
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.ok('an invoice without a linked customer is still a receivable',
  exists (select 1 from jsonb_array_elements(public.receivables_summary()) c, jsonb_array_elements(c->'invoices') i
          where i->>'number' = 'INV-NOCUST-1' and c->>'customer' = 'No customer linked'));
select tests.eq('receivables page and cash board agree',
  (select sum((c->>'outstanding')::numeric) from jsonb_array_elements(public.receivables_summary()) c),
  (select sum((r->>'outstanding')::numeric) from jsonb_array_elements(public.cash_board(current_date - 364, current_date)->'receivables') r));
reset role;

-- Cash entries list carries bank, team leader and remarks --------------------------------
insert into public.cash_entries (id, type, date, account, amount, method, bank_id, team_leader_id, remarks, status)
  values ('00000000-0000-0000-0000-0000000096c1', 'Receipt', current_date, 'Bank', 1000, 'Bank Transfer',
          '00000000-0000-0000-0000-00000000ba01', (select s1 from ot), 'Deposit slip 55', 'Pending Approval');
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.eq('the cash entry list shows bank, team leader and remarks',
  (select bank_name || ' / ' || team_leader_name || ' / ' || remarks from public.v_cash_entries where id = '00000000-0000-0000-0000-0000000096c1'),
  'KBZ Bank / Staff One / Deposit slip 55');
reset role;

select tests.eq('schema version', public.schema_version(), '20261221000000');
