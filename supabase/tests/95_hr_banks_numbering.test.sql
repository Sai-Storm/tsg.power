-- ============================================================================
-- Banks, numbering, short names, due dates, receipts, salary, loans,
-- leave / overtime / bonus and the master cash book.
-- Runs after 10_ - 90_ (admin a1, finance f1, staff b1 "Staff One", b2 "Staff Two").
-- ============================================================================

-- Banks ----------------------------------------------------------------------
select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.throws('staff cannot add banks', $q$insert into public.banks (name) values ('Staff Bank')$q$, 'row-level security');
reset role;

select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
insert into public.banks (id, name) values
  ('00000000-0000-0000-0000-00000000ba01', 'KBZ Bank'),
  ('00000000-0000-0000-0000-00000000ba02', 'AYA Bank');
update public.banks set is_active = false where id = '00000000-0000-0000-0000-00000000ba02';
select tests.throws('bank names are unique', $q$insert into public.banks (name) values (' kbz bank ')$q$, 'banks_name_uq');
select tests.eq('admin sees inactive banks too', (select count(*) from public.banks), 2::bigint);
reset role;

select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.eq('staff see only active banks', (select string_agg(name, ',') from public.banks), 'KBZ Bank');
reset role;

-- Staff short names ----------------------------------------------------------
select tests.eq('short name from initials', (select short_name from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b1'), 'SO');
select tests.eq('initials of a three-word name', public.staff_initials('Aung Min Thu'), 'AMT');
insert into public.staff (id, name, designation) values ('00000000-0000-0000-0000-00000000aa01', 'Soe Oo', 'Driver');
select tests.eq('a clashing short name gets a number', (select short_name from public.staff where id = '00000000-0000-0000-0000-00000000aa01'), 'SO2');
select tests.throws('two staff cannot share a short name',
  $q$update public.staff set short_name = 'so' where id = '00000000-0000-0000-0000-00000000aa01'$q$, 'already used');
update public.staff set short_name = 'soe' where id = '00000000-0000-0000-0000-00000000aa01';
select tests.eq('a short name can be customised', (select short_name from public.staff where id = '00000000-0000-0000-0000-00000000aa01'), 'SOE');

-- Job order numbers: PREFIX-STAFF-Mon-NNN --------------------------------------
create temp table jn as select 'TSG-SO-' || to_char(now() at time zone 'Asia/Yangon', 'Mon') || '-' as so,
                               'TSG-ST-' || to_char(now() at time zone 'Asia/Yangon', 'Mon') || '-' as st;
select tests.login('00000000-0000-0000-0000-0000000000b1');
insert into public.jobs (id, title, customer_id) values ('00000000-0000-0000-0000-00000000fb01', 'Numbering one', '00000000-0000-0000-0000-0000000000c1');
insert into public.jobs (id, title, customer_id) values ('00000000-0000-0000-0000-00000000fb02', 'Numbering two', '00000000-0000-0000-0000-0000000000c1');
select tests.eq('job number uses the creator''s short name and month', (select number from public.jobs where id = '00000000-0000-0000-0000-00000000fb01'), (select so from jn) || '001');
select tests.eq('the sequence goes up per staff and month', (select number from public.jobs where id = '00000000-0000-0000-0000-00000000fb02'), (select so from jn) || '002');
delete from public.jobs where id = '00000000-0000-0000-0000-00000000fb02';
insert into public.jobs (id, title, customer_id) values ('00000000-0000-0000-0000-00000000fb03', 'Numbering three', '00000000-0000-0000-0000-0000000000c1');
select tests.eq('a deleted number is never reused', (select number from public.jobs where id = '00000000-0000-0000-0000-00000000fb03'), (select so from jn) || '003');

-- An administrator without a staff record: the team leader's short name.
select tests.login('00000000-0000-0000-0000-0000000000a1');
insert into public.jobs (id, title, customer_id, team_leader) values ('00000000-0000-0000-0000-00000000fb04', 'Admin made', '00000000-0000-0000-0000-0000000000c1',
  (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b2'));
select tests.eq('each staff member has their own sequence', (select number from public.jobs where id = '00000000-0000-0000-0000-00000000fb04'), (select st from jn) || '001');

update public.settings set value = 'PWR' where key = 'job_order_prefix';
insert into public.jobs (id, title, customer_id, team_leader) values ('00000000-0000-0000-0000-00000000fb05', 'New prefix', '00000000-0000-0000-0000-0000000000c1',
  (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b2'));
select tests.eq('the job prefix comes from Settings', (select number from public.jobs where id = '00000000-0000-0000-0000-00000000fb05'), replace((select st from jn), 'TSG', 'PWR') || '002');
update public.settings set value = 'TSG' where key = 'job_order_prefix';

-- Invoice prefix and default due date ------------------------------------------
update public.settings set value = 'TI-' where key = 'invoice_prefix';
insert into public.invoices (id, customer_id, job_id, date, total, status) values
  ('00000000-0000-0000-0000-00000000fc01', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-00000000fb01', '2026-12-01', 500000, 'Unpaid');
select tests.ok('the invoice prefix comes from Settings', (select number like 'TI-' || to_char(now(), 'YYYY') || '-%' from public.invoices where id = '00000000-0000-0000-0000-00000000fc01'));
update public.settings set value = 'INV-' where key = 'invoice_prefix';
select tests.eq('no due date: invoice date + 14 days', (select due_date from public.invoices where id = '00000000-0000-0000-0000-00000000fc01'), '2026-12-15'::date);
insert into public.invoices (id, customer_id, date, due_date, total, status) values
  ('00000000-0000-0000-0000-00000000fc02', '00000000-0000-0000-0000-0000000000c1', '2026-12-01', '2026-12-05', 100, 'Unpaid');
select tests.eq('a manual due date is kept', (select due_date from public.invoices where id = '00000000-0000-0000-0000-00000000fc02'), '2026-12-05'::date);

-- Customer receipts: receipt number, bank, team leader, no duplicates ----------
update public.jobs set team_leader = (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b2') where id = '00000000-0000-0000-0000-00000000fb01';
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select public.record_invoice_payment('00000000-0000-0000-0000-00000000fc01',
  '{"amount": 200000, "date": "2026-12-03", "method": "Bank Transfer", "bank_id": "00000000-0000-0000-0000-00000000ba01", "reference": "KBZ-778", "remarks": "First part"}');
select tests.throws('the same bank reference cannot be recorded twice',
  $q$select public.record_invoice_payment('00000000-0000-0000-0000-00000000fc01', '{"amount": 1000, "reference": "kbz-778"}')$q$, 'already recorded');
select tests.throws('an inactive bank cannot be used',
  $q$select public.record_invoice_payment('00000000-0000-0000-0000-00000000fc01', '{"amount": 1000, "bank_id": "00000000-0000-0000-0000-00000000ba02"}')$q$, 'active bank');
reset role;
select tests.ok('the receipt gets an official receipt number', (select receipt_no like 'OR-' || to_char(now(), 'YYYY') || '-%' from public.invoice_payments where reference = 'KBZ-778'));
select tests.eq('the team leader comes from the job order', (select tl.name from public.invoice_payments p join public.staff tl on tl.id = p.team_leader_id where p.reference = 'KBZ-778'), 'Staff Two');
select tests.eq('the invoice is part paid', (select status || ' ' || amount_received from public.invoices where id = '00000000-0000-0000-0000-00000000fc01'), 'Partially paid 200000.00');

-- Salary, loans, staff read-only view ------------------------------------------
create temp table sal as select (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b1') as s1;
grant select on sal to authenticated;
insert into public.staff_loans (id, staff_id, date, amount, reason) values
  ('00000000-0000-0000-0000-00000000fd01', (select s1 from sal), '2026-12-02', 100000, 'Family emergency');
insert into public.salaries (id, staff_id, salary_month, basic_salary, allowances, ot_bonus, loan_deduction, deductions, status) values
  ('00000000-0000-0000-0000-00000000fe01', (select s1 from sal), '2025-01', 500000, 20000, 30000, 40000, 10000, 'Approved');
select tests.eq('net = basic + OT bonus + other bonus - loan - deductions', (select net_pay from public.salaries where id = '00000000-0000-0000-0000-00000000fe01'), 500000.00);
select tests.eq('loan still owed after an approved deduction', public.staff_loan_outstanding((select s1 from sal)), 60000.00);
select tests.throws('cannot deduct more loan than is owed',
  format($q$insert into public.salaries (staff_id, salary_month, basic_salary, loan_deduction) values (%L, '2025-02', 500000, 70000)$q$, (select s1 from sal)), 'more than the loan');
insert into public.salaries (staff_id, salary_month, basic_salary, status) values ((select s1 from sal), '2025-02', 500000, 'Draft');
select tests.throws('one salary per staff member and month',
  format($q$insert into public.salaries (staff_id, salary_month, basic_salary) values (%L, '2025-01', 1)$q$, (select s1 from sal)), 'salaries_staff_month_uq');
update public.salaries set status = 'Paid', paid_on = '2026-12-05' where id = '00000000-0000-0000-0000-00000000fe01';
select tests.eq('paying the salary posts the net amount', (select amount from public.cash_entries where source_id = '00000000-0000-0000-0000-00000000fe01'), 500000.00);
select tests.throws('a paid salary cannot be changed',
  $q$update public.salaries set ot_bonus = 99 where id = '00000000-0000-0000-0000-00000000fe01'$q$, 'paid salary');

select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.eq('staff cannot read the salaries table', (select count(*) from public.salaries), 0::bigint);
select tests.eq('staff cannot read loans directly', (select count(*) from public.staff_loans), 0::bigint);
select tests.eq('my salary: drafts hidden', (select count(*) from jsonb_array_elements(public.my_salary()->'salaries') s where s->>'month' = '2025-02'), 0::bigint);
select tests.eq('my salary: net and OT bonus', (select (s->>'net')::numeric || '/' || (s->>'ot_bonus')::numeric from jsonb_array_elements(public.my_salary()->'salaries') s where s->>'month' = '2025-01'), '500000.00/30000.00');
select tests.eq('my salary: loan still owed', (public.my_salary()->>'loan_outstanding')::numeric, 60000.00);
update public.salaries set basic_salary = 9 where staff_id = (select s1 from sal);
reset role;
select tests.eq('staff cannot change their salary', (select basic_salary from public.salaries where id = '00000000-0000-0000-0000-00000000fe01'), 500000.00);

select tests.login('00000000-0000-0000-0000-0000000000b2');
set role authenticated;
select tests.eq('another staff member sees none of it', jsonb_array_length(public.my_salary()->'salaries'), 0);
reset role;

-- Leave -------------------------------------------------------------------------
select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select public.submit_leave_request('{"leave_type": "Casual leave", "start_date": "2026-11-10", "end_date": "2026-11-11", "reason": "Family"}');
select tests.throws('overlapping leave is refused',
  $q$select public.submit_leave_request('{"leave_type": "Sick leave", "start_date": "2026-11-11"}')$q$, 'already a leave');
select tests.throws('unknown leave types are refused',
  $q$select public.submit_leave_request('{"leave_type": "Holiday", "start_date": "2026-11-20"}')$q$, 'Unknown leave');
select tests.throws('staff cannot write leave directly',
  format($q$insert into public.leave_requests (staff_id, leave_type, start_date, end_date, days) values (%L, 'Sick leave', '2026-11-25', '2026-11-25', 1)$q$, (select s1 from sal)), 'permission denied');
select tests.throws('staff cannot approve leave',
  $q$select public.decide_hr_request('leave', (select id from public.leave_requests limit 1), 'approve')$q$, 'Only the administrator');
select tests.eq('leave days counted', (select days from public.leave_requests), 2.0);
reset role;

select tests.login('00000000-0000-0000-0000-0000000000b2');
set role authenticated;
select tests.eq('staff do not see other people''s leave', (select count(*) from public.leave_requests), 0::bigint);
reset role;

select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.throws('rejecting needs a reason',
  $q$select public.decide_hr_request('leave', (select id from public.leave_requests limit 1), 'reject')$q$, 'reason');
select public.decide_hr_request('leave', (select id from public.leave_requests limit 1), 'approve');
reset role;
select tests.eq('approved leave', (select status from public.leave_requests), 'Approved');
select tests.ok('the staff member is told', exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000000b1' and title like 'Leave % approved'));

-- Overtime ------------------------------------------------------------------------
select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select public.submit_overtime('{"ot_date": "2026-11-12", "start_time": "18:00", "end_time": "21:00", "reason": "Generator repair"}');
select public.submit_overtime('{"ot_date": "2026-11-13", "start_time": "22:00", "end_time": "02:00", "reason": "Night shift"}');
select public.submit_overtime('{"ot_date": "2026-11-14", "start_time": "18:00", "end_time": "19:00", "reason": "Pending one"}');
select tests.throws('overlapping overtime is refused',
  $q$select public.submit_overtime('{"ot_date": "2026-11-12", "start_time": "20:00", "end_time": "22:00"}')$q$, 'already overtime');
reset role;
select tests.eq('OT hours, including past midnight', (select string_agg(hours::text, ',' order by ot_date) from public.overtime_entries), '3.00,4.00,1.00');

select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select public.decide_hr_request('overtime', (select id from public.overtime_entries where ot_date = '2026-11-12'), 'approve');
select public.decide_hr_request('overtime', (select id from public.overtime_entries where ot_date = '2026-11-13'), 'reject', 'Not authorised in advance');
reset role;

-- Bonus ---------------------------------------------------------------------------
update public.settings set value = '2000' where key = 'ot_rate_per_hour';
update public.settings set value = '50000' where key = 'attendance_bonus_amount';
update public.settings set value = '1' where key = 'attendance_bonus_max_leave_days';

select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.throws('staff cannot calculate bonuses', $q$select public.bonus_preview('2026-11')$q$, 'Only the administrator');
reset role;

select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
create temp table bonus as select r from jsonb_array_elements(public.bonus_preview('2026-11')->'rows') r where r->>'staff' = 'Staff One';
select tests.eq('only approved OT counts (pending and rejected do not)', (select (r->>'ot_hours')::numeric from bonus), 3.00);
select tests.eq('OT bonus = hours x rate', (select (r->>'ot_bonus')::numeric from bonus), 6000.00);
select tests.eq('pending OT is shown separately', (select (r->>'pending_ot')::numeric from bonus), 1.00);
select tests.eq('2 days of casual leave: no attendance bonus', (select (r->>'attendance_bonus')::numeric from bonus), 0::numeric);
reset role;
update public.salaries set status = 'Approved' where staff_id = (select s1 from sal) and salary_month = '2026-11' and lower(status) <> 'paid';
set role authenticated;
select tests.eq('an approved salary is not changed', public.apply_bonus_to_salary('2026-11', array[(select s1 from sal)]), '{"applied": 0, "skipped": 1}'::jsonb);
select tests.eq('applying creates the draft salary', public.apply_bonus_to_salary('2026-11',
  array[(select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b2')]), '{"applied": 1, "skipped": 0}'::jsonb);
reset role;
select tests.eq('staff two gets the attendance bonus as other bonus', (select s.allowances || '/' || s.status from public.salaries s join public.staff st on st.id = s.staff_id where st.profile_id = '00000000-0000-0000-0000-0000000000b2' and salary_month = '2026-11'), '50000.00/Draft');

-- Master cash book ------------------------------------------------------------------
select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.throws('staff cannot export the cash book', $q$select public.master_cash_book('2026-01-01', '2026-12-31')$q$, 'Only administrators');
reset role;

select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
create temp table mcb as select public.master_cash_book('2026-01-01', '2026-12-31') as b;
reset role;
select tests.eq('master cash book debits match the cash book',
  (select sum((r->>'debit')::numeric) from mcb, jsonb_array_elements(b->'rows') r),
  (select sum(cash_in) from public.cash_movements('2026-01-01', '2026-12-31')));
select tests.eq('master cash book credits match the cash book',
  (select sum((r->>'credit')::numeric) from mcb, jsonb_array_elements(b->'rows') r),
  (select sum(cash_out) from public.cash_movements('2026-01-01', '2026-12-31')));
select tests.eq('the receipt row has bank, reference and team leader',
  (select r->>'bank' || '|' || (r->>'bank_reference') || '|' || (r->>'team_leader') || '|' || (r->>'method') from mcb, jsonb_array_elements(b->'rows') r where r->>'bank_reference' = 'KBZ-778'),
  'KBZ Bank|KBZ-778|Staff Two|Bank Transfer');
select tests.ok('the staff loan is cash out', exists (select 1 from mcb, jsonb_array_elements(b->'rows') r where r->>'type' = 'Staff loan' and (r->>'credit')::numeric = 100000));

-- Advance sheet ---------------------------------------------------------------------
select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
create temp table adv as select public.advance_report('2020-01-01', '2030-12-31') as r;
reset role;
select tests.ok('advance sheet lists released advances only',
  (select bool_and(lower(x->>'status') not in ('pending approval', 'approved', 'rejected')) and count(*) > 0 from adv, jsonb_array_elements(r) x));
select tests.ok('balance = advance - approved - returned + reimbursed',
  (select bool_and((x->>'balance')::numeric = (x->>'amount')::numeric - (x->>'approved')::numeric - (x->>'returned')::numeric + (x->>'reimbursed')::numeric) from adv, jsonb_array_elements(r) x));
select tests.ok('approved never exceeds submitted',
  (select bool_and((x->>'approved')::numeric <= (x->>'submitted')::numeric) from adv, jsonb_array_elements(r) x));
select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.throws('staff cannot export the advance sheet', $q$select public.advance_report('2026-01-01', '2026-12-31')$q$, 'Only administrators');
reset role;
