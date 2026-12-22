-- ============================================================================
-- Historical records: saved per module with period and opening balance,
-- duplicates refused, petty cash kept like the live module, changes logged.
-- ============================================================================
reset role;
create temp table hr_ctx as select
  (select name from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b1' and deleted_at is null limit 1) as b1_name,
  (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b1' and deleted_at is null limit 1) as b1,
  (select count(*) from public.notifications) as notes_before;
insert into public.banks (name, is_active) select 'Hist Bank', true where not exists (select 1 from public.banks where name = 'Hist Bank');
grant select on hr_ctx to authenticated;
create temp table hr_out (k text primary key, v jsonb);
grant all on hr_out to authenticated;

select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.throws('staff cannot add historical records',
  $q$select public.save_historical_records('income', '{"period_from":"2024-01-01","period_to":"2024-01-31","rows":[{"date":"2024-01-05","amount":1}]}')$q$, 'administrator or finance');
reset role;

select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
-- check only: problems are listed, nothing saved
insert into hr_out values ('check', public.save_historical_records('income', '{"period_from":"2024-01-01","period_to":"2024-01-31","rows":[
  {"date":"2024-01-05","party":"Old Customer","amount":500000,"bank":"Hist Bank"},
  {"date":"2024-01-05","party":"old customer","amount":500000},
  {"date":"2024-02-02","party":"Late","amount":10},
  {"date":"2024-01-09","party":"X","amount":0},
  {"date":"2024-01-10","party":"Y","amount":5,"bank":"No Such Bank"}]}', true));
select tests.eq('check only: nothing saved', (select (v->>'saved')::int from hr_out where k = 'check'), 0);
select tests.eq('check only: problems found', (select string_agg((i->>'row') || ':' || (i->>'error'), ' | ' order by (i->>'row')::int) from hr_out, jsonb_array_elements(v->'issues') i where k = 'check'),
  '2:Same as row 1 | 3:Date 02 Feb 2024 is outside the period | 4:Amount must be more than 0 | 5:Bank "No Such Bank" is not in Settings → Bank accounts');
select tests.eq('a save with problems saves nothing', (public.save_historical_records('income', '{"period_from":"2024-01-01","period_to":"2024-01-31","rows":[{"date":"2024-02-02","amount":10}]}')->>'saved')::int, 0);
select tests.throws('the period must be in the past', $q$select public.save_historical_records('income', '{"period_from":"2024-01-01","period_to":"2099-01-31","rows":[{"date":"2024-01-05","amount":1}]}')$q$, 'past dates');

-- income
insert into hr_out values ('income', public.save_historical_records('income', '{"period_from":"2024-01-01","period_to":"2024-01-31","opening_balance":1000000,"rows":[
  {"date":"2024-01-05","party":"Old Customer","income_type":"Customer receipt","amount":500000,"bank":"Hist Bank","reference":"RV-1"},
  {"date":"2024-01-08","party":"Walk-in","amount":20000}]}'));
select tests.eq('income saved', (select (v->>'saved')::int from hr_out where k = 'income'), 2);
select tests.eq('income is a posted receipt marked historical', (select string_agg(type || ':' || status || ':' || reference_type || ':' || method, ' | ' order by date) from public.cash_entries where import_batch = (select (v->>'batch')::uuid from hr_out where k = 'income')),
  'Receipt:Posted:Customer receipt:Bank Transfer | Receipt:Posted:Income (old data):Cash');
select tests.ok('views mark them historical', (select bool_and(historical) from public.v_cash_entries where import_batch = (select (v->>'batch')::uuid from hr_out where k = 'income')));
select tests.eq('the batch keeps period and opening balance', (select period_from || '/' || period_to || '/' || opening_balance from public.import_batches where id = (select (v->>'batch')::uuid from hr_out where k = 'income')), '2024-01-01/2024-01-31/1000000.00');
select tests.eq('saving the same again is refused', (select i->>'error' from jsonb_array_elements(public.save_historical_records('income', '{"period_from":"2024-01-01","period_to":"2024-01-31","rows":[{"date":"2024-01-08","party":"Walk-in","amount":20000}]}')->'issues') i limit 1) ~ '^Already in the ERP as ', true);
select tests.eq('income is in the cash book', (select sum((x->>'debit')::numeric) from jsonb_array_elements(public.master_cash_book('2024-01-01', '2024-01-31')->'rows') x where x->>'reference' in (select number from public.cash_entries where import_batch = (select (v->>'batch')::uuid from hr_out where k = 'income'))), 520000::numeric);

-- cash & bank
insert into hr_out values ('cash', public.save_historical_records('cash-bank', '{"period_from":"2024-01-01","period_to":"2024-01-31","rows":[
  {"date":"2024-01-03","party":"Shop","cash_out":15000,"category":"Office supplies"},
  {"date":"2024-01-04","party":"Bank","cash_in":7000,"cash_out":1},
  {"date":"2024-01-04","party":"Bank"}]}', true));
select tests.eq('cash & bank: one amount column per row', (select string_agg(i->>'error', ' | ') from hr_out, jsonb_array_elements(v->'issues') i where k = 'cash'), 'Cash in and Cash out both have an amount: use two rows | Cash in or Cash out is needed');
select tests.eq('cash & bank saved', (public.save_historical_records('cash-bank', '{"period_from":"2024-01-01","period_to":"2024-01-31","rows":[{"date":"2024-01-03","party":"Shop","cash_out":15000,"category":"Office supplies"}]}')->>'saved')::int, 1);
select tests.eq('cash out is a payment', (select type || ':' || reference_type from public.cash_entries where counterparty = 'Shop' and date = '2024-01-03'), 'Payment:Office supplies');

-- expenses
insert into hr_out values ('exp', public.save_historical_records('expenses', '{"period_from":"2024-01-01","period_to":"2024-01-31","rows":[
  {"date":"2024-01-06","category":"Fuel","paid_to":"Shell","amount":45000,"reference":"V-9"},
  {"date":"2024-01-07","category":"Meals","paid_to":"Cafe","amount":12000,"paid_by":"Company card"}]}'));
select tests.eq('expenses saved as paid', (select string_agg(status || ':' || payment_source || ':' || coalesce(description, ''), ' | ' order by date) from public.expenses where import_batch = (select (v->>'batch')::uuid from hr_out where k = 'exp')),
  'Paid:Company cash:Ref. V-9 | Paid:Company card:');
reset role;
select tests.eq('no notification for each historical expense', (select count(*) from public.notifications), (select notes_before from hr_ctx));
select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;

-- petty cash: opening 100,000 held, 300,000 given, 130,000 spent, 270,000 returned
insert into hr_out values ('pc_bad', public.save_historical_records('petty-cash', jsonb_build_object('period_from', '2024-01-01', 'period_to', '2024-01-31', 'rows', jsonb_build_array(
  jsonb_build_object('date', '2024-01-02', 'staff', (select b1_name from hr_ctx), 'entry', 'Given', 'amount', 1000),
  jsonb_build_object('date', '2024-01-03', 'staff', (select b1_name from hr_ctx), 'entry', 'Spent', 'amount', 5000),
  jsonb_build_object('date', '2024-01-03', 'staff', 'Nobody Here', 'entry', 'Spent', 'amount', 5)
)), true));
select tests.eq('petty cash: unknown staff', (select count(*) from hr_out, jsonb_array_elements(v->'issues') i where k = 'pc_bad' and i->>'error' = 'Staff member "Nobody Here" is not in the ERP'), 1::bigint);
insert into hr_out values ('pc_bad2', public.save_historical_records('petty-cash', jsonb_build_object('period_from', '2024-01-01', 'period_to', '2024-01-31', 'rows', jsonb_build_array(
  jsonb_build_object('date', '2024-01-02', 'staff', (select b1_name from hr_ctx), 'entry', 'Given', 'amount', 1000),
  jsonb_build_object('date', '2024-01-03', 'staff', (select b1_name from hr_ctx), 'entry', 'Spent', 'amount', 5000)
)), true));
select tests.ok('petty cash: cannot spend more than held', (select v->'issues'->0->>'error' ~ 'holds only MMK 1,000 on 03 Jan 2024' from hr_out where k = 'pc_bad2'));

insert into hr_out values ('pc', public.save_historical_records('petty-cash', jsonb_build_object('period_from', '2024-01-01', 'period_to', '2024-01-31', 'rows', jsonb_build_array(
  jsonb_build_object('date', '2024-01-01', 'staff', (select b1_name from hr_ctx), 'entry', 'Opening balance', 'amount', 100000),
  jsonb_build_object('date', '2024-01-02', 'staff', (select b1_name from hr_ctx), 'entry', 'Given', 'amount', 300000, 'voucher', 'PCV-1'),
  jsonb_build_object('date', '2024-01-03', 'staff', (select b1_name from hr_ctx), 'entry', 'Spent', 'expense_type', 'Fuel', 'amount', 50000, 'job', '', 'description', 'Diesel'),
  jsonb_build_object('date', '2024-01-05', 'staff', (select b1_name from hr_ctx), 'entry', 'Spent', 'expense_type', 'Parts', 'amount', 80000),
  jsonb_build_object('date', '2024-01-10', 'staff', (select b1_name from hr_ctx), 'entry', 'Returned', 'amount', 270000)
))));
select tests.eq('petty cash saved', (select (v->>'saved')::int from hr_out where k = 'pc'), 5);
select tests.eq('two floats, both closed', (select string_agg(is_opening || ':' || approved_amount || ':' || status || ':' || coalesce(returned_amount, 0), ' | ' order by issue_date) from public.petty_cash where import_batch = (select (v->>'batch')::uuid from hr_out where k = 'pc')),
  'true:100000.00:Closed:0.00 | false:300000.00:Closed:270000.00');
select tests.eq('spending is settled claims (oldest money first)', (select string_agg(expense_type || ':' || amount || ':' || status || ':' || settled_on_close, ' | ' order by claim_date, amount) from public.petty_cash_claims where import_batch = (select (v->>'batch')::uuid from hr_out where k = 'pc')),
  'Fuel:50000.00:Repaid:true | Parts:30000.00:Repaid:true | Parts:50000.00:Repaid:true');
select tests.eq('cash book: only money given in the period and returned (not the opening balance)',
  (select string_agg(x->>'type' || ':' || (x->>'debit')::numeric || ':' || (x->>'credit')::numeric, ' | ' order by x->>'date') from jsonb_array_elements(public.master_cash_book('2024-01-01', '2024-01-31')->'rows') x where x->>'type' ilike 'petty cash%'),
  'Petty cash given:0:300000.00 | Petty cash returned:270000.00:0');
reset role;
select tests.eq('cash movements agree (the cash board)', (select sum(cash_in - cash_out) from public.cash_movements('2024-01-01', '2024-01-31') where source ilike 'petty cash%'), -30000::numeric);
select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
select tests.eq('saving the same float again is refused', (select count(*) from jsonb_array_elements(public.save_historical_records('petty-cash', jsonb_build_object('period_from', '2024-01-01', 'period_to', '2024-01-31', 'rows', jsonb_build_array(
  jsonb_build_object('date', '2024-01-02', 'staff', (select b1_name from hr_ctx), 'entry', 'Given', 'amount', 300000))))->'issues') i where i->>'error' ~ '^Already in the ERP'), 1::bigint);

-- list, change, delete, audit
select tests.eq('income rows are listed', (select count(*) from jsonb_array_elements(public.historical_records('income')->'rows')), 2::bigint);
select tests.eq('petty cash rows are listed as entered', (select string_agg(x->>'entry', ',' order by x->>'date', x->>'entry') from jsonb_array_elements(public.historical_records('petty-cash')->'rows') x where x->>'batch' = (select v->>'batch' from hr_out where k = 'pc')),
  'Opening balance,Given,Spent,Spent,Spent,Returned,Returned');
select tests.throws('a change needs a reason', format($q$select public.update_historical_record('income', %L, '{"date":"2024-01-08","amount":25000}', '')$q$, (select id from public.cash_entries where counterparty = 'Walk-in' and date = '2024-01-08')), 'why');
select public.update_historical_record('income', (select id from public.cash_entries where counterparty = 'Walk-in' and date = '2024-01-08'), '{"date":"2024-01-08","party":"Walk-in","amount":25000}', 'Typing mistake');
select tests.eq('the change is saved', (select amount from public.cash_entries where counterparty = 'Walk-in' and date = '2024-01-08'), 25000.00);
select tests.throws('a change cannot leave the period', format($q$select public.update_historical_record('income', %L, '{"date":"2024-03-08","amount":25000}', 'x')$q$, (select id from public.cash_entries where counterparty = 'Walk-in' and date = '2024-01-08')), 'outside the period');
select public.delete_historical_record('expenses', (select id from public.expenses where supplier_name = 'Cafe' and date = '2024-01-07'), 'Entered twice');
select tests.eq('the deleted expense is gone from the list', (select count(*) from jsonb_array_elements(public.historical_records('expenses')->'rows') x where x->>'paid_to' = 'Cafe'), 0::bigint);
select tests.throws('petty cash rows are not deleted one by one', format($q$select public.delete_historical_record('petty-cash', %L, 'x')$q$, gen_random_uuid()), 'Undo the whole save');
select tests.eq('the audit log keeps who changed what and why',
  (select string_agg(x->>'action' || ':' || coalesce(x->>'reason', ''), ' | ' order by x->>'changed_at', x->>'action') from jsonb_array_elements(public.historical_audit('income')) x where x->>'action' <> 'Added'),
  'Changed:Typing mistake');
select tests.ok('the change keeps the old and new amount', (select (x->'before'->>'amount')::numeric = 20000 and (x->'after'->>'amount')::numeric = 25000 from jsonb_array_elements(public.historical_audit('income')) x where x->>'action' = 'Changed'));
select tests.eq('the delete is logged', (select x->>'reason' from jsonb_array_elements(public.historical_audit('expenses')) x where x->>'action' = 'Deleted'), 'Entered twice');
select tests.eq('saving is logged', (select count(*) from jsonb_array_elements(public.historical_audit('petty-cash')) x where x->>'action' = 'Added'), 5::bigint);

-- undo a petty cash save
select tests.eq('undo removes floats and claims', (public.undo_import((select (v->>'batch')::uuid from hr_out where k = 'pc'))->>'removed')::int, 5);
select tests.eq('nothing left of that save', (select count(*) from public.petty_cash where import_batch = (select (v->>'batch')::uuid from hr_out where k = 'pc')), 0::bigint);
reset role;
select tests.ok('schema version 20261231900000 or later', public.schema_version() >= '20261231900000');
