-- ============================================================================
-- Old records keep every column of the blank sheet and show it in the exports.
-- Runs after 10_ - 99q_ (finance f1).
-- ============================================================================
insert into public.banks (id, name, is_active) values ('00000000-0000-0000-0000-0000000097b1', 'Column Test Bank', true) on conflict do nothing;
insert into public.staff (id, name) values ('00000000-0000-0000-0000-000000009751', 'Column Test Person');

select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
select tests.eq('income is saved', public.save_historical_records('income', '{"period_from":"2019-01-01","period_to":"2019-01-31","rows":[
  {"date":"2019-01-05","reference":"RV-971","income_type":"Service income","party":"Col Co","description":"Repair","method":"Bank Transfer","bank":"Column Test Bank","bank_reference":"SLIP-971","amount":9710},
  {"date":"2019-01-06","party":"No Ref Co","amount":5}]}')->>'saved', '2');
select tests.eq('expenses are saved', public.save_historical_records('expenses', '{"period_from":"2019-01-01","period_to":"2019-01-31","rows":[
  {"date":"2019-01-07","reference":"PV-972","category":"Fuel","paid_to":"Shell 97","description":"Diesel","bank":"Column Test Bank","bank_reference":"T-972","amount":972}]}')->>'saved', '1');
select tests.eq('petty cash is saved', public.save_historical_records('petty-cash', '{"period_from":"2019-01-01","period_to":"2019-01-31","rows":[
  {"date":"2019-01-08","voucher":"PC-973","entry":"Given","staff":"Column Test Person","method":"Bank Transfer","bank":"Column Test Bank","amount":973}]}')->>'saved', '1');

-- the working Excel file (master_cash_book) shows each value in its own column
select tests.eq('income in the cash book', (select r - 'team_leader' - 'job_type' - 'job_order' - 'remarks' from jsonb_array_elements(public.master_cash_book('2019-01-01', '2019-01-31')->'rows') r where r->>'reference' = 'RV-971'),
  '{"date":"2019-01-05","reference":"RV-971","type":"Service income","description":"Repair","party":"Col Co","method":"Bank Transfer","bank":"Column Test Bank","bank_reference":"SLIP-971","debit":9710.00,"credit":0}'::jsonb);
select tests.eq('expense in the cash book', (select jsonb_build_array(r->'bank', r->'bank_reference', r->'method', r->'description') from jsonb_array_elements(public.master_cash_book('2019-01-01', '2019-01-31')->'rows') r where r->>'reference' = 'PV-972'),
  '["Column Test Bank", "T-972", "Bank Transfer", "Diesel"]'::jsonb);
select tests.eq('the ERP number is in the remarks', (select (r->>'remarks') ~ '^ERP no\. .+' from jsonb_array_elements(public.master_cash_book('2019-01-01', '2019-01-31')->'rows') r where r->>'reference' = 'RV-971'), true);
select tests.eq('without an old reference the ERP number is the reference', (select count(*) from jsonb_array_elements(public.master_cash_book('2019-01-01', '2019-01-31')->'rows') r where r->>'party' = 'No Ref Co' and r->>'reference' is not null), 1::bigint);
select tests.eq('expense list', (select jsonb_build_array(old_reference, bank_name, bank_reference) from public.v_expenses where employee_source = 'Shell 97'), '["PV-972", "Column Test Bank", "T-972"]'::jsonb);

-- saved records come back in the same columns and can be changed
select tests.eq('saved income', (select jsonb_build_array(r->'reference', r->'bank_reference', r->'bank') from jsonb_array_elements(public.historical_records('income')->'rows') r where r->>'party' = 'Col Co'), '["RV-971", "SLIP-971", "Column Test Bank"]'::jsonb);
select tests.eq('saved expense', (select jsonb_build_array(r->'reference', r->'bank_reference', r->'bank', r->'paid_by') from jsonb_array_elements(public.historical_records('expenses')->'rows') r where r->>'paid_to' = 'Shell 97'), '["PV-972", "T-972", "Column Test Bank", "Bank Transfer"]'::jsonb);
select tests.eq('saved petty cash', (select jsonb_build_array(r->'voucher', r->'method', r->'bank') from jsonb_array_elements(public.historical_records('petty-cash')->'rows') r where r->>'staff' = 'Column Test Person'), '["PC-973", "Bank Transfer", "Column Test Bank"]'::jsonb);
select public.update_historical_record('income', (select id from public.v_cash_entries where old_reference = 'RV-971'), '{"date":"2019-01-05","reference":"RV-971b","bank_reference":"SLIP-9","party":"Col Co","amount":9710}', 'test');
select public.update_historical_record('expenses', (select id from public.v_expenses where old_reference = 'PV-972'), '{"date":"2019-01-07","reference":"PV-972b","bank_reference":"T-9","bank":"Column Test Bank","paid_to":"Shell 97","amount":972}', 'test');
select tests.eq('changed income', (select jsonb_build_array(old_reference, source_id) from public.v_cash_entries where counterparty = 'Col Co'), '["RV-971b", "SLIP-9"]'::jsonb);
select tests.eq('changed expense', (select jsonb_build_array(old_reference, bank_name, bank_reference) from public.v_expenses where employee_source = 'Shell 97'), '["PV-972b", "Column Test Bank", "T-9"]'::jsonb);
reset role;
