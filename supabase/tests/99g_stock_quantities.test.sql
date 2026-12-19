-- ============================================================================
-- Quantities: fixed assets checked out / returned, inventory purchases and
-- counts, supplier purchase totals. Admin a1, staff b1, job d1.
-- ============================================================================
insert into public.suppliers (id, name) values ('00000000-0000-0000-0000-00000000a501', 'Tool Supplier Co') on conflict do nothing;
insert into public.fixed_assets (id, name, category, quantity, unit_cost, supplier_id, purchase_date)
values ('00000000-0000-0000-0000-00000000a601', 'Safety helmet', 'Tools', 30, 15000, '00000000-0000-0000-0000-00000000a501', date '2026-11-01');
insert into public.inventory_items (id, sku, name, qty_on_hand, cost_price) values ('00000000-0000-0000-0000-00000000a701', 'FLT-QTY', 'Oil filter', 10, 1000);
create temp table q as select (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b1') as staff1;
grant select on q to authenticated;

select tests.eq('purchase cost = unit price x quantity', (select purchase_cost from public.fixed_assets where id = '00000000-0000-0000-0000-00000000a601'), 450000.00);
select tests.eq('all 30 available at first', (select available from public.v_fixed_assets where id = '00000000-0000-0000-0000-00000000a601'), 30.00);

-- Staff cannot move assets or stock
select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.throws('staff cannot check out assets', $q$select public.asset_check_out('00000000-0000-0000-0000-00000000a601', 1, (select staff1 from q))$q$, 'Only the admin');
select tests.throws('staff cannot receive stock', $q$select public.inventory_receive('00000000-0000-0000-0000-00000000a701', 1)$q$, 'Only the admin');
select tests.throws('staff cannot write check-outs directly', $q$insert into public.asset_checkouts (asset_id, quantity) values ('00000000-0000-0000-0000-00000000a601', 1)$q$, 'permission denied');
reset role;

-- Admin checks 5 out to staff one for job d1
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
create temp table co as select public.asset_check_out('00000000-0000-0000-0000-00000000a601', 5, (select staff1 from q), '00000000-0000-0000-0000-0000000000d1', null, 'Site work') as id;
select tests.eq('5 in use', (select in_use from public.v_fixed_assets where id = '00000000-0000-0000-0000-00000000a601'), 5.00);
select tests.eq('25 available', (select available from public.v_fixed_assets where id = '00000000-0000-0000-0000-00000000a601'), 25.00);
select tests.eq('the check-out shows its job order', (select job_order from public.v_asset_checkouts where id = (select id from co)), (select number from public.jobs where id = '00000000-0000-0000-0000-0000000000d1'));
select tests.throws('cannot check out more than available', $q$select public.asset_check_out('00000000-0000-0000-0000-00000000a601', 26, null, '00000000-0000-0000-0000-0000000000d1')$q$, 'Only 25 available');
select tests.throws('cannot cut the quantity below what is out', $q$update public.fixed_assets set quantity = 4 where id = '00000000-0000-0000-0000-00000000a601'$q$, 'cannot be less than');

-- 3 come back, then 1 back and 1 lost
select tests.eq('partly returned', (public.asset_return((select id from co), 3) ->> 'status'), 'Partly returned');
select tests.eq('28 available after 3 return', (select available from public.v_fixed_assets where id = '00000000-0000-0000-0000-00000000a601'), 28.00);
select tests.throws('cannot return more than is out', $q$select public.asset_return((select id from co), 3)$q$, 'Only 2 are still out');
select tests.eq('fully returned', (public.asset_return((select id from co), 1, 1, 'Cracked') ->> 'status'), 'Returned');
reset role;
select tests.eq('the lost helmet is written off: 29 owned, all available',
  (select quantity || '/' || available || '/' || in_use from public.v_fixed_assets where id = '00000000-0000-0000-0000-00000000a601'), '29.00/29.00/0');
select tests.eq('the cost follows the quantity', (select purchase_cost from public.fixed_assets where id = '00000000-0000-0000-0000-00000000a601'), 435000.00);

-- Staff see their own check-outs only
select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.eq('staff see what they checked out', (select count(*) from public.v_asset_checkouts), 1::bigint);
reset role;

-- Inventory: receive 10 at 1,600 (average cost 1,300), then count 18
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select public.inventory_receive('00000000-0000-0000-0000-00000000a701', 10, 1600, '00000000-0000-0000-0000-00000000a501', 'PO 12');
select tests.eq('stock up and average cost', (select qty_on_hand || ' @ ' || cost_price from public.inventory_items where id = '00000000-0000-0000-0000-00000000a701'), '20.00 @ 1300.00');
select tests.eq('the item remembers its supplier', (select supplier_name from public.v_inventory where id = '00000000-0000-0000-0000-00000000a701'), 'Tool Supplier Co');
select public.inventory_adjust('00000000-0000-0000-0000-00000000a701', 18, 'Two damaged');
select tests.eq('the count sets the stock', (select qty_on_hand from public.inventory_items where id = '00000000-0000-0000-0000-00000000a701'), 18.00);
select tests.eq('the count is in the history', (select change || ' ' || note from public.v_stock_movements where item_id = '00000000-0000-0000-0000-00000000a701' and type = 'out'), '-2.00 Stock count: Two damaged');
select tests.throws('a count equal to the stock changes nothing', $q$select public.inventory_adjust('00000000-0000-0000-0000-00000000a701', 18)$q$, 'nothing to change');
select tests.eq('stock value', (select stock_value from public.v_inventory where id = '00000000-0000-0000-0000-00000000a701'), public.money(23400));
reset role;

-- Supplier totals: 10 filters (16,000) + 29 helmets (435,000)
select tests.eq('supplier quantity bought', (select qty_bought from public.v_suppliers where id = '00000000-0000-0000-0000-00000000a501'), 39.00);
select tests.eq('supplier purchase value', (select purchase_value from public.v_suppliers where id = '00000000-0000-0000-0000-00000000a501'), public.money(451000));

select tests.ok('fixed-asset import takes quantity and unit price', public.import_columns('fixed-assets') @> array['quantity', 'unit_cost']);

select tests.ok('schema version', public.schema_version() >= '20261231000000');
