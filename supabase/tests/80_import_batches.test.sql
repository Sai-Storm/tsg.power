-- ============================================================================
-- Old-data import: undo, update restore, opening stock, opening cash, archive.
-- Runs after 10_ - 70_ (admin a1, finance f1, staff b1).
-- ============================================================================

-- Finance imports two customers and updates one existing customer -------------
select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
insert into public.import_batches (id, target, file_name, created_by)
values ('00000000-0000-0000-0000-00000000e001', 'customers', 'old-customers.xlsx', '00000000-0000-0000-0000-0000000000f1');
insert into public.customers (name, phone, import_batch) values
  ('Imported Alpha Co', '0911', '00000000-0000-0000-0000-00000000e001'),
  ('Imported Beta Co', '0922', '00000000-0000-0000-0000-00000000e001');
reset role;

-- an existing customer the import updated (its old phone is kept on the batch)
insert into public.customers (id, name, phone) values ('00000000-0000-0000-0000-00000000e0c1', 'Existing Gamma Co', '0933');
select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
update public.customers set phone = '0999' where id = '00000000-0000-0000-0000-00000000e0c1';
update public.import_batches set status = 'Done', imported = 2, updated = 1,
  updates = '[{"id": "00000000-0000-0000-0000-00000000e0c1", "before": {"phone": "0933", "is_deleted_flag": true}}]'
where id = '00000000-0000-0000-0000-00000000e001';
reset role;

select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.eq('staff cannot see import history', (select count(*) from public.import_batches), 0::bigint);
select tests.throws('staff cannot undo an import', $q$select public.undo_import('00000000-0000-0000-0000-00000000e001')$q$, 'not allowed');
reset role;

select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
select tests.eq('undo reports what it did',
  public.undo_import('00000000-0000-0000-0000-00000000e001'), '{"removed": 2, "restored": 1}'::jsonb);
reset role;
select tests.eq('imported customers are soft-deleted',
  (select count(*) from public.customers where import_batch = '00000000-0000-0000-0000-00000000e001' and deleted_at is not null), 2::bigint);
select tests.eq('they can be restored from the recycle bin',
  (select count(*) from public.recycle_bin where deletion_mode = 'Import undone' and module = 'customers'), 2::bigint);
select tests.eq('the updated customer gets its old phone back',
  (select phone from public.customers where id = '00000000-0000-0000-0000-00000000e0c1'), '0933');
select tests.eq('the batch is marked undone',
  (select status from public.import_batches where id = '00000000-0000-0000-0000-00000000e001'), 'Undone');
select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
select tests.throws('an import cannot be undone twice', $q$select public.undo_import('00000000-0000-0000-0000-00000000e001')$q$, 'already been undone');
reset role;

-- Undo is refused once later work uses the imported records ------------------
select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
insert into public.import_batches (id, target, created_by) values ('00000000-0000-0000-0000-00000000e002', 'customers', '00000000-0000-0000-0000-0000000000f1');
insert into public.customers (id, name, import_batch) values ('00000000-0000-0000-0000-00000000e0c2', 'Imported Delta Co', '00000000-0000-0000-0000-00000000e002');
reset role;
insert into public.quotations (customer_id, date, valid_until, job_type, scope_of_work)
values ('00000000-0000-0000-0000-00000000e0c2', current_date, current_date + 30, 'Repair', 'Test');
select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
select tests.throws('undo is refused when a quotation uses an imported customer',
  $q$select public.undo_import('00000000-0000-0000-0000-00000000e002')$q$, 'quotations were created');
reset role;

-- Master data is admin-only -----------------------------------------------------
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
insert into public.import_batches (id, target, created_by) values ('00000000-0000-0000-0000-00000000e003', 'inventory', '00000000-0000-0000-0000-0000000000a1');
insert into public.inventory_items (id, sku, name, import_batch) values ('00000000-0000-0000-0000-00000000e0a1', 'IMP-OIL-1', 'Imported oil', '00000000-0000-0000-0000-00000000e003');
select tests.eq('opening stock is added',
  public.import_opening_stock('00000000-0000-0000-0000-00000000e003', '[{"item_id": "00000000-0000-0000-0000-00000000e0a1", "quantity": 12}]'::jsonb), 1);
select tests.eq('quantity on hand includes the opening stock',
  (select qty_on_hand from public.inventory_items where id = '00000000-0000-0000-0000-00000000e0a1'), 12.00);
reset role;

select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
select tests.throws('finance cannot undo an inventory import', $q$select public.undo_import('00000000-0000-0000-0000-00000000e003')$q$, 'not allowed');
select tests.throws('finance cannot add opening stock',
  $q$select public.import_opening_stock('00000000-0000-0000-0000-00000000e003', '[]'::jsonb)$q$, 'Only an administrator');
reset role;

select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select public.undo_import('00000000-0000-0000-0000-00000000e003');
reset role;
select tests.eq('undo removes the opening stock movement',
  (select count(*) from public.stock_movements where item_id = '00000000-0000-0000-0000-00000000e0a1'), 0::bigint);
select tests.eq('undo takes the opening stock off again',
  (select qty_on_hand from public.inventory_items where id = '00000000-0000-0000-0000-00000000e0a1'), 0.00);

-- Opening cash -------------------------------------------------------------------
select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
select tests.throws('finance cannot change opening cash',
  $q$select public.set_opening_cash(current_date, '[{"account": "Cash", "amount": 5}]'::jsonb)$q$, 'Only an administrator');
reset role;
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.eq('opening cash is the total of the accounts',
  public.set_opening_cash('2026-01-01', '[{"account": "Cash", "amount": 150000}, {"account": "KBZ bank", "amount": 2350000}]'::jsonb), 2500000::numeric);
reset role;
select tests.eq('the cash board starts from it',
  (select value from public.settings where key = 'opening_cash_balance'), '2500000');

-- Archive is finance-only and can link to a record -----------------------------
select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
insert into public.archived_documents (title, category, file_url, storage_bucket, record_id, record_label, created_by)
values ('Old invoice 44', 'Invoice', 'f1/old.pdf', 'archive', '00000000-0000-0000-0000-00000000e0c1', 'Existing Gamma Co', '00000000-0000-0000-0000-0000000000f1');
select tests.eq('finance sees documents linked to a record',
  (select count(*) from public.archived_documents where record_id = '00000000-0000-0000-0000-00000000e0c1'), 1::bigint);
reset role;
select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.eq('staff do not see archived documents',
  (select count(*) from public.archived_documents), 0::bigint);
reset role;

-- Opening receivables: an issued invoice for the unpaid amount, undoable -------
select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
insert into public.import_batches (id, target, created_by) values ('00000000-0000-0000-0000-00000000e004', 'receivables', '00000000-0000-0000-0000-0000000000f1');
insert into public.invoices (customer_id, date, due_date, items, subtotal, tax_rate, tax, total, status, import_batch)
values ('00000000-0000-0000-0000-00000000e0c1', '2025-12-10', '2026-01-10',
  '[{"description": "Opening balance · old invoice INV-0091", "qty": 1, "unit": "lot", "unit_price": 750000, "discount": 0}]'::jsonb,
  750000, 0, 0, 750000, 'Issued', '00000000-0000-0000-0000-00000000e004');
select tests.eq('the opening invoice is outstanding in full',
  (select total - amount_received from public.invoices where import_batch = '00000000-0000-0000-0000-00000000e004'), 750000.00);
select tests.ok('it shows in receivables',
  (select public.receivables_summary()::text like '%Existing Gamma Co%'));
select tests.eq('undoing it removes the invoice',
  public.undo_import('00000000-0000-0000-0000-00000000e004')->>'removed', '1');
reset role;
