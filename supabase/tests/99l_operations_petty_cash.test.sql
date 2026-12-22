-- ============================================================================
-- Customer machines, team leaders registering for their workers, vehicles,
-- the TSG Library, celebration cards and petty cash (float, claims, repay,
-- sign-off and the cash book).
-- ============================================================================
create temp table pc_ids as select
  (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b1') as b1,
  (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b2') as b2,
  '00000000-0000-0000-0000-0000000000c1'::uuid as cust;
grant select on pc_ids to authenticated;
create temp table pc (k text primary key, id uuid);
grant all on pc to authenticated;
update public.staff set reports_to = (select b1 from pc_ids) where id = (select b2 from pc_ids);

-- Customer machines (staff) ------------------------------------------------------
select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.eq('staff add two machines to a customer',
  jsonb_array_length(public.save_customer_machines((select cust from pc_ids), '[{"machine_type":"Generator","model":"M1 500kVA","serial_no":"S-1"},{"machine_type":"Generator","model":"M2 250kVA","serial_no":"S-2"},{"machine_type":"","model":""}]')) >= 2, true);
insert into pc select 'm2', (select id from public.machines where serial_no = 'S-2');
select tests.ok('machines are listed for the customer with a code', exists (
  select 1 from jsonb_array_elements(public.customer_machines((select cust from pc_ids))) m where m->>'model' = 'M2 250kVA' and m->>'code' like 'MCH-%'));
reset role;
insert into public.jobs (title, job_type, customer_id, machine_id, job_date) values ('M2 service', 'Maintenance', '00000000-0000-0000-0000-0000000000c1', (select id from pc where k = 'm2'), current_date);
select tests.ok('machine history shows the job', exists (
  select 1 from jsonb_array_elements(public.customer_machines('00000000-0000-0000-0000-0000000000c1')) m, jsonb_array_elements(m->'history') h
  where m->>'serial_no' = 'S-2' and h->>'title' = 'M2 service'));
select tests.ok('the job shows the machine code', (select machine_code like 'MCH-%' from public.v_jobs where title = 'M2 service'));
select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select public.save_customer_machines((select cust from pc_ids), jsonb_build_array(jsonb_build_object('id', (select id from pc where k = 'm2'), 'remove', true)));
reset role;
select tests.eq('a machine with jobs is retired, not deleted', (select status || ' ' || (deleted_at is null) from public.machines where id = (select id from pc where k = 'm2')), 'Retired true');

-- Team leader registers leave and overtime for a worker -----------------------------
select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.eq('the leader sees the worker in the team', (select count(*) from public.my_team() t where t.id = (select b2 from pc_ids)), 1::bigint);
insert into pc select 'lv', (public.submit_leave(jsonb_build_object('staff_id', (select b2 from pc_ids), 'leave_type', 'Sick leave', 'start_date', current_date + 50)) ->> 'id')::uuid;
select tests.eq('leave registered for the worker', (select staff_id = (select b2 from pc_ids) from public.leave_requests where id = (select id from pc where k = 'lv')), true);
select tests.ok('overtime for the worker', (public.submit_overtime(jsonb_build_object('staff_id', (select b2 from pc_ids), 'ot_date', current_date - 1, 'start_time', '18:00', 'end_time', '20:00', 'reason', 'Site')) ->> 'staff_id')::uuid = (select b2 from pc_ids));
select public.remove_hr_record('leave', (select id from pc where k = 'lv'));
reset role;
select tests.eq('the leader can cancel what is waiting', (select status from public.leave_requests where id = (select id from pc where k = 'lv')), 'Removed');
select tests.ok('the admin is told who registered it', exists (select 1 from public.notifications where title like 'Leave to confirm%' and details like '%(registered by Staff One)'));
select tests.login('00000000-0000-0000-0000-0000000000b2');
set role authenticated;
select tests.throws('a worker cannot register for the leader', format($q$select public.submit_leave('{"staff_id":"%s","leave_type":"Sick leave","start_date":"%s"}')$q$, (select b1 from pc_ids), current_date + 60), 'yourself or the workers');

-- Vehicles: staff register their own --------------------------------------------------
insert into public.vehicles (staff_id, plate_number, vehicle_type) values ((select b2 from pc_ids), '1A-2345', 'Pickup');
select tests.throws('not a vehicle for someone else', format($q$insert into public.vehicles (staff_id, plate_number) values ('%s', '9Z-9999')$q$, (select b1 from pc_ids)), 'row-level security');
select tests.throws('one plate number once', format($q$insert into public.vehicles (staff_id, plate_number) values ('%s', ' 1a-2345')$q$, (select b2 from pc_ids)), 'duplicate key');

-- Library -------------------------------------------------------------------------------
insert into public.library_entries (machine_name, issue, solution) values ('Cummins 500kVA', 'Low oil pressure', 'Changed the oil filter');
reset role;
select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.eq('everyone reads the library, with the author', (select author from public.v_library where issue = 'Low oil pressure'), 'Staff Two');
update public.library_entries set solution = 'x' where issue = 'Low oil pressure';
reset role;
select tests.eq('others cannot change an entry', (select solution from public.library_entries where issue = 'Low oil pressure'), 'Changed the oil filter');

-- Celebration cards -------------------------------------------------------------------
select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.throws('staff cannot send celebration cards', $q$select public.send_celebration('{"title":"x","message":"y"}')$q$, 'Only the administrator');
reset role;
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select public.send_celebration(jsonb_build_object('occasion', 'Christmas', 'title', 'Merry Christmas', 'message', 'Thank you for this year', 'show_from', current_date, 'show_until', current_date + 3));
reset role;
select tests.ok('everyone is told about the card', exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000000b2' and title = 'Merry Christmas'));

-- Petty cash ------------------------------------------------------------------------------
select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.throws('staff cannot give petty cash', format($q$select public.issue_petty_cash('{"staff_id":"%s","purpose":"x","approved_amount":1}')$q$, (select b1 from pc_ids)), 'Only the administrator or finance');
reset role;
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
insert into pc select 'f', (public.issue_petty_cash(jsonb_build_object('staff_id', (select b1 from pc_ids), 'job_id', '00000000-0000-0000-0000-0000000000d1',
  'purpose', 'Site work', 'approved_amount', 3000000, 'issue_date', '2026-12-01')) ->> 'id')::uuid;
reset role;
select tests.ok('numbered PC-', (select number like 'PC-%' from public.petty_cash where id = (select id from pc where k = 'f')));

select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.throws('a claim needs a voucher', format($q$select public.submit_petty_cash_claim('{"petty_cash_id":"%s","amount":500000,"job_purpose":"Job expense","expense_type":"Parts"}')$q$, (select id from pc where k = 'f')), 'voucher');
select tests.throws('Other needs the text', format($q$select public.submit_petty_cash_claim('{"petty_cash_id":"%s","amount":5,"job_purpose":"Other","expense_type":"Parts","vouchers":["v.jpg"]}')$q$, (select id from pc where k = 'f')), 'other purpose');
select tests.throws('not more than the float', format($q$select public.submit_petty_cash_claim('{"petty_cash_id":"%s","amount":3000001,"job_purpose":"Office expense","expense_type":"Parts","vouchers":["v.jpg"]}')$q$, (select id from pc where k = 'f')), 'More than the money left');
insert into pc select 'c1', (public.submit_petty_cash_claim(jsonb_build_object('petty_cash_id', (select id from pc where k = 'f'), 'amount', 500000, 'claim_date', '2026-12-02',
  'job_purpose', 'Job expense', 'expense_type', 'Parts', 'vouchers', jsonb_build_array('v1.jpg'))) ->> 'id')::uuid;
insert into pc select 'c2', (public.submit_petty_cash_claim(jsonb_build_object('petty_cash_id', (select id from pc where k = 'f'), 'amount', 200000,
  'job_purpose', 'Other', 'purpose_other', 'Parking', 'expense_type', 'Tip money', 'vouchers', jsonb_build_array('v2.jpg'))) ->> 'id')::uuid;
insert into pc select 'c3', (public.submit_petty_cash_claim(jsonb_build_object('petty_cash_id', (select id from pc where k = 'f'), 'amount', 100000,
  'job_purpose', 'Office expense', 'expense_type', 'Repair', 'vouchers', jsonb_build_array('v3.jpg'))) ->> 'id')::uuid;
select tests.eq('in hand after three claims', (select in_hand from public.v_petty_cash where id = (select id from pc where k = 'f')), 2200000.00);
select tests.eq('a job expense takes the float''s job', (select job_id from public.petty_cash_claims where id = (select id from pc where k = 'c1')), '00000000-0000-0000-0000-0000000000d1'::uuid);
select tests.throws('staff cannot approve', format('select public.review_petty_cash_claim(%L, true)', (select id from pc where k = 'c1')), 'Only the administrator or finance');
reset role;
select tests.login('00000000-0000-0000-0000-0000000000b2');
set role authenticated;
select tests.eq('a colleague sees nothing', (select count(*) from public.v_petty_cash), 0::bigint);
reset role;

select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select public.review_petty_cash_claim((select id from pc where k = 'c1'), true);
select public.review_petty_cash_claim((select id from pc where k = 'c2'), true);
select tests.throws('a rejection needs a reason', format('select public.review_petty_cash_claim(%L, false)', (select id from pc where k = 'c3')), 'why');
select public.review_petty_cash_claim((select id from pc where k = 'c3'), false, 'No voucher date');
select tests.eq('a rejected claim goes back into the float', (select in_hand from public.v_petty_cash where id = (select id from pc where k = 'f')), 2300000.00);
select public.repay_petty_cash_claims(array[(select id from pc where k = 'c1')], '{"date":"2026-12-05","method":"Cash"}');
select tests.eq('repaid: back to 2,800,000 in hand', (select in_hand || ' / ' || to_return from public.v_petty_cash where id = (select id from pc where k = 'f')), '2800000.00 / 2800000.00');
select tests.throws('return more than expected is refused', format($q$select public.close_petty_cash(%L, '{"returned_amount":3000000}')$q$, (select id from pc where k = 'f')), 'between 0 and');
select public.close_petty_cash((select id from pc where k = 'f'), '{"date":"2026-12-10"}');
select tests.eq('sign-off: the approved claim is settled, the float returned less it', (select status || ' ' || returned_amount from public.petty_cash where id = (select id from pc where k = 'f')), 'Closed 2800000.00');
select tests.eq('settled claim', (select status || ' ' || settled_on_close from public.petty_cash_claims where id = (select id from pc where k = 'c2')), 'Repaid true');
select tests.eq('cash book: given, repaid, returned', (
  select string_agg(r->>'type' || ' ' || (r->>'debit') || '/' || (r->>'credit'), ', ' order by r->>'date', r->>'type')
  from jsonb_array_elements(public.master_cash_book('2026-12-01', '2026-12-31') -> 'rows') r where r->>'type' like 'Petty cash%'),
  'Petty cash given 0/3000000.00, Petty cash · Parts 0/500000.00, Petty cash returned 2800000.00/0');
select tests.eq('the cash book lines carry the job type', (
  select count(*) from jsonb_array_elements(public.master_cash_book('2026-12-01', '2026-12-31') -> 'rows') r where r->>'type' = 'Petty cash given' and r ? 'job_type'), 1::bigint);
reset role;
select tests.eq('net cash out = the expenses (500,000 + 200,000)', (select sum(cash_out - cash_in) from public.cash_movements('2026-12-01', '2026-12-31') where source like 'Petty cash%'), 700000.00);
reset role;
select tests.ok('staff told about the rejection', exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000000b1' and title like 'Petty cash claim rejected%' and details like '%No voucher date'));
select tests.ok('schema version', public.schema_version() >= '20261231400000');

-- Staff list: team leader and account role; assigning a job -----------------------
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.eq('the staff list shows the team leader', (select team_leader_name = (select name from public.staff where id = (select b1 from pc_ids)) from public.v_staff where id = (select b2 from pc_ids)), true);
select tests.eq('admin accounts are marked (left out of Requested by)', (select account_role from public.v_staff where profile_id = '00000000-0000-0000-0000-0000000000a1'), 'Admin');
select tests.eq('staff accounts are marked Staff', (select account_role from public.v_staff where id = (select b1 from pc_ids)), 'Staff');
select public.assign_job((select id from public.jobs where title = 'M2 service'),
  jsonb_build_object('team_leader', (select b1 from pc_ids), 'supporting_staff', 'Ko Aung, Ko Min'));
select tests.eq('assigning a job saves the typed supporting employees', (select supporting_staff from public.jobs where title = 'M2 service'), 'Ko Aung, Ko Min');
reset role;

-- Cash board import: a posted bank row counts in the cash book with its bank --------
insert into public.banks (name) values ('Import Test Bank') on conflict do nothing;
select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
insert into public.cash_entries (type, date, account, reference_type, amount, method, bank_id, counterparty, description, status)
values ('Receipt', '2026-12-15', 'Bank', 'Opening data', 123456, 'Bank Transfer', (select id from public.banks where name = 'Import Test Bank'), 'Old customer', 'Imported row', 'Posted');
select tests.eq('an imported posted row shows in the cash book with its bank', (
  select count(*) from jsonb_array_elements(public.master_cash_book('2026-12-01', '2026-12-31') -> 'rows') r
  where r->>'bank' = 'Import Test Bank' and (r->>'debit')::numeric = 123456), 1::bigint);
reset role;

-- Checking your own petty cash claim: the admin may, finance may not -------------------
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
insert into pc select 'fa', (public.issue_petty_cash(jsonb_build_object('staff_id', (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000a1' and deleted_at is null limit 1),
  'purpose', 'Admin errands', 'approved_amount', 100000)) ->> 'id')::uuid;
insert into pc select 'ffin', (public.issue_petty_cash(jsonb_build_object('staff_id', (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000f1' and deleted_at is null limit 1),
  'purpose', 'Finance errands', 'approved_amount', 100000)) ->> 'id')::uuid;
insert into pc select 'ca', (public.submit_petty_cash_claim(jsonb_build_object('petty_cash_id', (select id from pc where k = 'fa'), 'amount', 10000,
  'job_purpose', 'Office expense', 'expense_type', 'Parts', 'vouchers', jsonb_build_array('admin-v.jpg'))) ->> 'id')::uuid;
select tests.eq('the admin approves their own claim', (public.review_petty_cash_claim((select id from pc where k = 'ca'), true)) ->> 'status', 'Approved');
reset role;
select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
insert into pc select 'cf', (public.submit_petty_cash_claim(jsonb_build_object('petty_cash_id', (select id from pc where k = 'ffin'), 'amount', 10000,
  'job_purpose', 'Office expense', 'expense_type', 'Parts', 'vouchers', jsonb_build_array('fin-v.jpg'))) ->> 'id')::uuid;
select tests.throws('finance cannot approve their own claim', format('select public.review_petty_cash_claim(%L, true)', (select id from pc where k = 'cf')), 'own claim');
reset role;
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.eq('the admin approves the finance claim', (public.review_petty_cash_claim((select id from pc where k = 'cf'), true)) ->> 'status', 'Approved');
reset role;
select tests.ok('claim vouchers are private files', public.is_private_attachment('fin-v.jpg'));
select tests.ok('schema version 20261231500000 or later', public.schema_version() >= '20261231500000');
