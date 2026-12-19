-- ============================================================================
-- Excel import of job orders and service reports, and the job order export.
-- Admin a1, finance f1, customer c1.
-- ============================================================================

-- Every list the job order export reads carries the job link (and the totals).
select tests.ok('linked lists carry job_id and job_order', (
  select bool_and(exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = v and c.column_name = 'job_id')
              and exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = v and c.column_name = 'job_order'))
  from unnest(array['v_invoices', 'v_service_reports', 'v_expenses', 'v_cash_entries', 'v_advances', 'v_material_requests']) v));
select tests.ok('invoice totals for the export exist', (
  select count(*) = 3 from information_schema.columns where table_schema = 'public' and table_name = 'v_invoices' and column_name in ('invoice_amount', 'received', 'outstanding')));

-- Finance may not import job orders (admin only)
select tests.ok('job orders and service reports are admin-only imports',
  public.import_target_admin_only('jobs') and public.import_target_admin_only('service-reports'));

-- The admin imports an old job order with its own number, and its service report
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
insert into public.import_batches (id, target, file_name, created_by)
values ('00000000-0000-0000-0000-00000000f101', 'jobs', 'old-jobs.xlsx', '00000000-0000-0000-0000-0000000000a1'),
       ('00000000-0000-0000-0000-00000000f102', 'service-reports', 'old-reports.xlsx', '00000000-0000-0000-0000-0000000000a1');
insert into public.jobs (number, job_date, customer_id, title, status, import_batch)
values ('OLD-JO-0001', date '2025-03-01', '00000000-0000-0000-0000-0000000000c1', 'Old overhaul', 'Completed', '00000000-0000-0000-0000-00000000f101');
insert into public.service_reports (number, job_id, service_date, work_done, status, import_batch)
values ('OLD-SR-0001', (select id from public.jobs where number = 'OLD-JO-0001'), date '2025-03-02', 'Replaced filters', 'Approved', '00000000-0000-0000-0000-00000000f102');
update public.import_batches set status = 'Done', imported = 1 where id in ('00000000-0000-0000-0000-00000000f101', '00000000-0000-0000-0000-00000000f102');
reset role;
select tests.eq('the old job order number is kept', (select count(*) from public.jobs where number = 'OLD-JO-0001'), 1::bigint);
select tests.eq('the old service report number is kept', (select count(*) from public.service_reports where number = 'OLD-SR-0001'), 1::bigint);
select tests.eq('the service report shows its job order', (select job_order from public.v_service_reports where number = 'OLD-SR-0001'), 'OLD-JO-0001');

-- Job orders cannot be undone while their service reports are still there
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.throws('undoing job orders with linked service reports is refused',
  $q$select public.undo_import('00000000-0000-0000-0000-00000000f101')$q$, 'service reports are linked');
select tests.eq('undo the service reports first', (public.undo_import('00000000-0000-0000-0000-00000000f102') ->> 'removed'), '1');
select tests.eq('then the job orders', (public.undo_import('00000000-0000-0000-0000-00000000f101') ->> 'removed'), '1');
reset role;
select tests.ok('the undone job order is in the recycle bin',
  exists (select 1 from public.recycle_bin where module = 'jobs' and record ->> 'number' = 'OLD-JO-0001' and deletion_mode = 'Import undone'));
select tests.eq('the undone job order is hidden', (select count(*) from public.v_jobs where number = 'OLD-JO-0001'), 0::bigint);

select tests.ok('schema version', public.schema_version() >= '20261230000000');
