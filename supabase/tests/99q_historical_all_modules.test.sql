-- ============================================================================
-- Historical records of the other modules (customers, staff, job orders…):
-- saved as a 'Historical entry' batch, every change logged, salary never logged.
-- ============================================================================
reset role;
create temp table hq as select
  gen_random_uuid() as cust_batch, gen_random_uuid() as staff_batch, gen_random_uuid() as excel_batch;
grant select on hq to authenticated;
insert into public.import_batches (id, target, file_name, total_rows, status, source, created_by)
select cust_batch, 'customers', 'Historical records', 1, 'Done', 'Historical entry', '00000000-0000-0000-0000-0000000000a1' from hq
union all select staff_batch, 'staff', 'Historical records', 1, 'Done', 'Historical entry', '00000000-0000-0000-0000-0000000000a1' from hq
union all select excel_batch, 'customers', 'old.xlsx', 1, 'Done', 'Excel', '00000000-0000-0000-0000-0000000000a1' from hq;

insert into public.customers (name, import_batch) select 'Hist Customer Ltd', cust_batch from hq;
insert into public.customers (name, import_batch) select 'Excel Customer Ltd', excel_batch from hq;
insert into public.customers (name) values ('Live Customer Ltd');
select set_config('tsg.audit_reason', 'Old phone corrected', false);
update public.customers set phone = '09 123' where name = 'Hist Customer Ltd';
update public.customers set phone = '09 999' where name = 'Live Customer Ltd';
select set_config('tsg.audit_reason', '', false);
insert into public.staff (name, salary, import_batch) select 'Hist Staff Member', 900000, staff_batch from hq;

select tests.ok('triggers on the other modules', (select count(*) from pg_trigger where tgname in ('trg_customers_audit', 'trg_jobs_audit', 'trg_staff_audit', 'trg_service_reports_audit', 'trg_invoices_audit')) = 5);
select tests.eq('only historical rows are logged', (select count(*) from public.audit_log where after->>'name' = 'Live Customer Ltd'), 0::bigint);
select tests.ok('salary is never logged', not exists (select 1 from public.audit_log where table_name = 'staff' and (after ? 'salary' or before ? 'salary')));

select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
select tests.eq('customers history: added and changed', (select string_agg(x->>'action' || ':' || coalesce(x->>'reason', ''), ' | ' order by x->>'action') from jsonb_array_elements(public.historical_audit('customers')) x),
  'Added: | Changed:Old phone corrected');
select tests.eq('finance does not see staff history', jsonb_array_length(public.historical_audit('staff')), 0);
reset role;

select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.eq('admin sees staff history', jsonb_array_length(public.historical_audit('staff')), 1);
select tests.eq('undo moves the customer to the recycle bin', (public.undo_import((select cust_batch from hq))->>'removed')::int, 1);
select tests.eq('undo is logged', (select count(*) from jsonb_array_elements(public.historical_audit('customers')) x where x->>'action' = 'Deleted'), 1::bigint);
reset role;
select tests.ok('schema version 20261231950000 or later', public.schema_version() >= '20261231950000');
