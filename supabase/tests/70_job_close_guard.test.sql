-- ============================================================================
-- Jobs close only through close_job(), which records the payment.
-- Runs after 10_ - 60_ (staff b1, job d1, admin a1).
-- ============================================================================
-- Put staff b1 on job d1 and bring it to "Invoice Generated".
update public.jobs set assigned_to = (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b1' limit 1),
  status = 'Invoice Generated' where id = '00000000-0000-0000-0000-0000000000d1';

select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.throws('staff cannot mark a job Closed - Paid directly',
  $q$update public.jobs set status = 'Closed - Paid' where id = '00000000-0000-0000-0000-0000000000d1'$q$, 'Close job');
select tests.throws('staff cannot use the status function to close a job either',
  $q$select public.set_job_status('00000000-0000-0000-0000-0000000000d1', 'Closed - Paid')$q$, 'Close job|work progress');
update public.jobs set note = 'Customer asked for invoice copy' where id = '00000000-0000-0000-0000-0000000000d1';
select tests.eq('staff can still edit an open job', (select note from public.jobs where id = '00000000-0000-0000-0000-0000000000d1'), 'Customer asked for invoice copy');

select public.close_job('00000000-0000-0000-0000-0000000000d1', 'Pending', 0, null);
select tests.eq('"Close job" closes it', (select status from public.jobs where id = '00000000-0000-0000-0000-0000000000d1'), 'Closed - Pending Payment');
select tests.throws('a closed job cannot be reopened by staff',
  $q$update public.jobs set status = 'In Progress' where id = '00000000-0000-0000-0000-0000000000d1'$q$, 'This job is closed');
select public.close_job('00000000-0000-0000-0000-0000000000d1', 'Paid', 0, null);
select tests.eq('"Close as paid" still works on a closed job', (select status from public.jobs where id = '00000000-0000-0000-0000-0000000000d1'), 'Closed - Paid');
reset role;

select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
update public.jobs set status = 'Completed' where id = '00000000-0000-0000-0000-0000000000d1';
select tests.eq('an admin can reopen a job', (select status from public.jobs where id = '00000000-0000-0000-0000-0000000000d1'), 'Completed');
reset role;

-- ---------------------------------------------------------------------------
-- Cash book report
-- ---------------------------------------------------------------------------
select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.throws('staff cannot open the cash book', $q$select * from public.cash_book(null, null)$q$, 'Only administrators');
reset role;

select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.ok('cash book lists the same movements as the cash board',
  (select count(*) from public.cash_book('2026-11-01', '2026-11-30')) > 0);
select tests.eq('cash book closing balance = opening + in - out',
  (select balance_value from public.cash_book(null, null) order by id::int desc limit 1),
  (select coalesce(nullif(regexp_replace(value, '[^0-9.-]', '', 'g'), '')::numeric, 0) from public.settings where key = 'opening_cash_balance')
    + (select sum(cash_in_value - cash_out_value) from public.cash_book(null, null)));
select tests.eq('a later period starts from the balance carried forward',
  (select balance_value - cash_in_value + cash_out_value from public.cash_book('2026-11-15', null) order by id::int limit 1),
  (select balance_value from public.cash_book(null, '2026-11-14') order by id::int desc limit 1));
reset role;
