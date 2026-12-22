-- ============================================================================
-- Old staff advances are retired: approved petty cash claims count as job
-- costs, and the management report shows petty cash held by staff.
-- ============================================================================
reset role;
create temp table ra as select
  (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b1' and deleted_at is null limit 1) as b1;
insert into public.jobs (title, job_type, customer_id, job_date) values ('Retire advances job', 'Repair', '00000000-0000-0000-0000-0000000000c1', current_date);
alter table ra add column job uuid;
update ra set job = (select id from public.jobs where title = 'Retire advances job' limit 1);
alter table ra add column float uuid, add column c1 uuid, add column c2 uuid, add column c3 uuid;
grant all on ra to authenticated;

select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
update ra set float = (public.issue_petty_cash(jsonb_build_object('staff_id', (select b1 from ra), 'job_id', (select job from ra),
  'purpose', 'Repair work', 'approved_amount', 1000000, 'issue_date', current_date)) ->> 'id')::uuid;
reset role;

select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
update ra set c1 = (public.submit_petty_cash_claim(jsonb_build_object('petty_cash_id', (select float from ra), 'amount', 300000,
  'job_purpose', 'Job expense', 'expense_type', 'Parts', 'vouchers', jsonb_build_array('r1.jpg'))) ->> 'id')::uuid;
update ra set c2 = (public.submit_petty_cash_claim(jsonb_build_object('petty_cash_id', (select float from ra), 'amount', 100000,
  'job_purpose', 'Job expense', 'expense_type', 'Transport', 'vouchers', jsonb_build_array('r2.jpg'))) ->> 'id')::uuid;
update ra set c3 = (public.submit_petty_cash_claim(jsonb_build_object('petty_cash_id', (select float from ra), 'amount', 50000,
  'job_purpose', 'Job expense', 'expense_type', 'Food', 'vouchers', jsonb_build_array('r3.jpg'))) ->> 'id')::uuid;
reset role;

select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
select public.review_petty_cash_claim((select c1 from ra), true);
select public.review_petty_cash_claim((select c2 from ra), false, 'No receipt');
reset role;

select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
create temp table ra_profit as
select j from jsonb_array_elements(public.job_profitability(null, null)) j where (j->>'id')::uuid = (select job from ra);
select tests.eq('approved petty cash claim is a job cost (rejected and waiting are not)', (select (j->>'petty_cash')::numeric from ra_profit), 300000::numeric);
select tests.eq('job costs include petty cash', (select (j->>'costs')::numeric from ra_profit), 300000::numeric);
select tests.eq('job margin takes petty cash off', (select (j->>'margin')::numeric from ra_profit), -300000::numeric);
select tests.eq('cost by category shows petty cash', (select (j->'cost_by_category'->>'Petty cash')::numeric from ra_profit), 300000::numeric);
select tests.ok('no open advances figure', not (select j ? 'open_advances' from ra_profit));

create temp table ra_mr as select public.management_report(current_date) as r;
select tests.ok('management report has petty cash in hand', (select r ? 'petty_cash_in_hand' from ra_mr));
select tests.ok('management report has no open advances', not (select r ? 'open_advances' from ra_mr));
select tests.ok('petty cash in hand counts this float', (select (r->>'petty_cash_in_hand')::numeric >= 650000 from ra_mr));
select tests.eq('management report job costs include petty cash',
  (select (x->>'costs')::numeric from ra_mr, jsonb_array_elements(r->'jobs') x where x->>'title' = 'Retire advances job'), 300000::numeric);
reset role;

select tests.ok('schema version 20261231700000 or later', public.schema_version() >= '20261231700000');
