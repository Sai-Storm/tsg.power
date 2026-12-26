-- ============================================================================
-- Notes of suppliers, machines, stock, assets, staff and service reports.
-- Runs after 10_ - 99r_ (admin a1, finance f1).
-- ============================================================================
select tests.eq('every list shows notes last', (select count(*) from information_schema.columns where table_schema = 'public' and column_name = 'notes'
  and table_name in ('v_suppliers', 'v_machines', 'v_inventory', 'v_fixed_assets', 'v_staff', 'v_service_reports')), 6::bigint);
select tests.eq('the lists still follow the rights of the user', (select count(*) from pg_class where relname in ('v_suppliers', 'v_machines', 'v_inventory', 'v_fixed_assets', 'v_service_reports') and reloptions @> array['security_invoker=true']), 5::bigint);

insert into public.suppliers (name, notes) values ('Notes Supplier', 'Truck no.: 7K-1');
insert into public.staff (id, name, notes) values ('00000000-0000-0000-0000-000000009761', 'Notes Person', 'Old ID: 12');
select tests.eq('supplier notes', (select notes from public.v_suppliers where name = 'Notes Supplier'), 'Truck no.: 7K-1');

select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.eq('the admin reads staff notes', (select notes from public.v_staff where name = 'Notes Person'), 'Old ID: 12');
select tests.eq('the admin finds staff by their save', (select count(*) from public.staff where name = 'Notes Person' and import_batch is null), 1::bigint);
reset role;
select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
select tests.eq('others do not see staff notes', (select count(*) from public.v_staff where notes is not null), 0::bigint);
reset role;
