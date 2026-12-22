-- ============================================================================
-- Import old data: Income and Petty cash (history) are saved as cash / bank
-- lines, show in the cash book with the right meaning, and can be undone.
-- ============================================================================
select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
insert into public.import_batches (id, target, file_name, created_by) values
  ('00000000-0000-0000-0000-00000000e101', 'income', 'old-income.xlsx', '00000000-0000-0000-0000-0000000000f1'),
  ('00000000-0000-0000-0000-00000000e102', 'petty-cash', 'old-petty-cash.xlsx', '00000000-0000-0000-0000-0000000000f1');
insert into public.cash_entries (date, type, amount, counterparty, account, method, reference_type, description, status, import_batch) values
  ('2025-03-10', 'Receipt', 900000, 'Old Customer', 'Cash', 'Cash', 'Income (old data)', 'Old receipt', 'Posted', '00000000-0000-0000-0000-00000000e101'),
  ('2025-03-11', 'Payment', 400000, 'Ko Aung', 'Cash', 'Cash', 'Petty cash given (old data)', 'Site float', 'Posted', '00000000-0000-0000-0000-00000000e102'),
  ('2025-03-15', 'Payment', 150000, 'Ko Aung', 'Cash', 'Cash', 'Petty cash · Fuel', 'Fuel voucher', 'Posted', '00000000-0000-0000-0000-00000000e102'),
  ('2025-03-20', 'Receipt', 100000, 'Ko Aung', 'Cash', 'Cash', 'Petty cash returned (old data)', 'Back to office', 'Posted', '00000000-0000-0000-0000-00000000e102');
update public.import_batches set status = 'Done', imported = 1 where id = '00000000-0000-0000-0000-00000000e101';
update public.import_batches set status = 'Done', imported = 3 where id = '00000000-0000-0000-0000-00000000e102';
select tests.eq('old income is cash in', (select sum(debit) from public.master_cash_book('2025-03-01', '2025-03-31') b(r) cross join lateral jsonb_to_recordset(b.r->'rows') as x(type text, debit numeric) where x.type = 'Income (old data)'), 900000::numeric);
select tests.eq('petty cash lines keep their meaning', (select string_agg(x.type, ' | ' order by x.date) from public.master_cash_book('2025-03-01', '2025-03-31') b(r) cross join lateral jsonb_to_recordset(b.r->'rows') as x(date date, type text) where x.type ilike 'petty cash%'),
  'Petty cash given (old data) | Petty cash · Fuel | Petty cash returned (old data)');
select tests.eq('undo old income', public.undo_import('00000000-0000-0000-0000-00000000e101'), '{"removed": 1, "restored": 0}'::jsonb);
select tests.eq('undo old petty cash', public.undo_import('00000000-0000-0000-0000-00000000e102'), '{"removed": 3, "restored": 0}'::jsonb);
reset role;
select tests.eq('undone lines are out of the cash book',
  (select count(*) from public.cash_entries where import_batch in ('00000000-0000-0000-0000-00000000e101', '00000000-0000-0000-0000-00000000e102') and deleted_at is null), 0::bigint);
select tests.ok('schema version 20261231800000 or later', public.schema_version() >= '20261231800000');
