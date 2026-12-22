-- ============================================================================
-- Import old data: two more modules, both saved as cash / bank lines.
--   income      old money received (customer receipts and other income)
--   petty-cash  old petty cash: given to staff, returned by staff, and
--               vouchers the company repaid (spending)
-- Undo works for them like for "Cash / bank transactions".
-- ============================================================================

create or replace function public.undo_import(p_batch uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch public.import_batches;
  v_table text;
  v_module text;
  v_title text;
  v_name text := (select name from public.profiles where id = auth.uid());
  v_ids uuid[];
  v_used text;
  r record;
  u jsonb;
  v_cols text;
  v_removed integer := 0;
  v_restored integer := 0;
begin
  select * into v_batch from public.import_batches where id = p_batch for update;
  if v_batch.id is null then raise exception 'Import not found'; end if;
  if v_batch.status = 'Undone' then raise exception 'This import has already been undone.'; end if;
  if not public.is_finance() or (public.import_target_admin_only(v_batch.target) and not public.is_admin()) then
    raise exception 'You are not allowed to undo this import.' using errcode = '42501';
  end if;

  select t.tbl, t.module, t.title into v_table, v_module, v_title
  from (values
    ('customers', 'customers', 'customers', 'Customers'),
    ('suppliers', 'suppliers', 'suppliers', 'Suppliers'),
    ('machines', 'machines', 'machines', 'Machines'),
    ('inventory', 'inventory_items', 'inventory', 'Inventory'),
    ('fixed-assets', 'fixed_assets', 'fixed-assets', 'Fixed assets'),
    ('staff', 'staff', 'staff', 'Staff management'),
    ('expenses', 'expenses', 'expenses', 'Cash & claims'),
    ('cash-entries', 'cash_entries', 'cash_entries', 'Cash & claims'),
    ('income', 'cash_entries', 'cash_entries', 'Cash & claims'),
    ('petty-cash', 'cash_entries', 'cash_entries', 'Cash & claims'),
    ('receivables', 'invoices', 'invoices', 'Invoices'),
    ('jobs', 'jobs', 'jobs', 'Job orders'),
    ('service-reports', 'service_reports', 'service-reports', 'Service reports')
  ) as t(target, tbl, module, title)
  where t.target = v_batch.target;

  -- Refuse when later work already uses the imported records.
  if v_table is not null then
    execute format('select coalesce(array_agg(id), ''{}'') from public.%I where import_batch = $1 and deleted_at is null', v_table)
      into v_ids using p_batch;
    v_used := case
      when v_batch.target = 'customers' then
        case when exists (select 1 from public.jobs where customer_id = any(v_ids) and deleted_at is null) then 'job orders were created for these customers'
             when exists (select 1 from public.quotations where customer_id = any(v_ids) and deleted_at is null) then 'quotations were created for these customers'
             when exists (select 1 from public.invoices where customer_id = any(v_ids) and deleted_at is null and import_batch is distinct from p_batch) then 'invoices were created for these customers'
             when exists (select 1 from public.machines where customer_id = any(v_ids) and deleted_at is null and import_batch is distinct from p_batch) then 'machines were added for these customers' end
      when v_batch.target = 'suppliers' then
        case when exists (select 1 from public.inventory_items where supplier_id = any(v_ids) and deleted_at is null and import_batch is distinct from p_batch) then 'inventory items use these suppliers'
             when exists (select 1 from public.expenses where supplier_id = any(v_ids) and deleted_at is null and import_batch is distinct from p_batch) then 'expenses use these suppliers'
             when exists (select 1 from public.fixed_assets where supplier_id = any(v_ids) and deleted_at is null and import_batch is distinct from p_batch) then 'fixed assets use these suppliers' end
      when v_batch.target = 'staff' then
        case when exists (select 1 from public.advances where staff_id = any(v_ids) and deleted_at is null) then 'advances were given to these staff'
             when exists (select 1 from public.salaries where staff_id = any(v_ids) and deleted_at is null) then 'salaries were prepared for these staff'
             when exists (select 1 from public.expenses where employee_id = any(v_ids) and deleted_at is null and import_batch is distinct from p_batch) then 'expenses are linked to these staff' end
      when v_batch.target = 'machines' then
        case when exists (select 1 from public.jobs where machine_id = any(v_ids) and deleted_at is null) then 'job orders were created for these machines' end
      when v_batch.target = 'inventory' then
        case when exists (select 1 from public.stock_movements where item_id = any(v_ids) and import_batch is distinct from p_batch) then 'stock of these items has moved since the import' end
      when v_batch.target = 'jobs' then
        case when exists (select 1 from public.service_reports where job_id = any(v_ids) and deleted_at is null and import_batch is distinct from p_batch) then 'service reports are linked to these job orders'
             when exists (select 1 from public.invoices where job_id = any(v_ids) and deleted_at is null) then 'invoices are linked to these job orders'
             when exists (select 1 from public.expenses where job_id = any(v_ids) and deleted_at is null) then 'expenses are linked to these job orders'
             when exists (select 1 from public.cash_entries where job_id = any(v_ids) and deleted_at is null) then 'cash or bank entries are linked to these job orders'
             when exists (select 1 from public.advances where job_id = any(v_ids) and deleted_at is null) then 'advances are linked to these job orders'
             when exists (select 1 from public.material_requests where job_id = any(v_ids) and deleted_at is null) then 'material requests are linked to these job orders' end
      when v_batch.target = 'receivables' then
        case when exists (select 1 from public.invoice_payments where invoice_id = any(v_ids)) then 'payments were recorded against these invoices' end
    end;
    if v_used is not null then
      raise exception 'This import cannot be undone: % after it.', v_used;
    end if;
  end if;

  -- Opening stock from this import.
  for r in select item_id, sum(quantity) as qty from public.stock_movements where import_batch = p_batch group by item_id loop
    update public.inventory_items set qty_on_hand = qty_on_hand - r.qty, updated_at = now()
    where id = r.item_id and qty_on_hand >= r.qty;
    if not found then
      raise exception 'Stock added by this import has already been used, so it cannot be undone.';
    end if;
  end loop;
  delete from public.stock_movements where import_batch = p_batch;

  -- Records created by the import go to the recycle bin.
  if v_table is not null then
    for r in execute format('select t.id, to_jsonb(t) as rec from public.%I t where t.import_batch = $1 and t.deleted_at is null', v_table) using p_batch loop
      insert into public.recycle_bin (module, module_title, record_id, record, deleted_by, deleted_by_name, deletion_mode)
      values (v_module, v_title, r.id, r.rec, auth.uid(), v_name, 'Import undone');
      v_removed := v_removed + 1;
    end loop;
    execute format('update public.%I set deleted_at = now(), deleted_by = auth.uid() where import_batch = $1 and deleted_at is null', v_table) using p_batch;

    -- Records updated by the import get their previous values back.
    for u in select * from jsonb_array_elements(v_batch.updates) loop
      select string_agg(quote_ident(k), ', ') into v_cols
      from jsonb_object_keys(coalesce(u->'before', '{}'::jsonb)) as k
      where k = any(public.import_columns(v_batch.target));
      if v_cols is not null then
        execute format('update public.%1$I t set (%2$s) = (select %2$s from jsonb_populate_record(null::public.%1$I, $2)), updated_at = now() where t.id = $1',
                       v_table, v_cols)
          using (u->>'id')::uuid, u->'before';
        v_restored := v_restored + 1;
      end if;
    end loop;
  end if;

  update public.import_batches set status = 'Undone', undone_at = now(), undone_by = auth.uid() where id = p_batch;
  return jsonb_build_object('removed', v_removed, 'restored', v_restored);
end;
$$;

revoke all on function public.undo_import(uuid) from public, anon;
grant execute on function public.undo_import(uuid) to authenticated;

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261231800000'::text $$;
grant execute on function public.schema_version() to anon, authenticated;

notify pgrst, 'reload schema';
