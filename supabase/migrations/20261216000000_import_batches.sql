-- ============================================================================
-- Old-data import, part 2
-- ============================================================================
--   1. Private 'archive' storage bucket: archived documents are readable by
--      Finance/Admin only (the shared 'attachments' bucket is readable by every
--      signed-in user).
--   2. Import batches: every record an import creates is tagged with its batch,
--      so a whole import can be undone (records go to the recycle bin, updated
--      records get their previous values back, opening stock is reversed).
--   3. Opening stock and opening cash/bank balances.
--   4. Archived documents can be linked to one record (customer, job, invoice…).

-- 1. Private archive bucket ------------------------------------------------------
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public) values ('archive', 'archive', false)
    on conflict (id) do update set public = false;

    execute 'drop policy if exists archive_read on storage.objects';
    execute 'create policy archive_read on storage.objects for select to authenticated using (bucket_id = ''archive'' and public.is_finance())';
    execute 'drop policy if exists archive_insert on storage.objects';
    execute 'create policy archive_insert on storage.objects for insert to authenticated with check (bucket_id = ''archive'' and public.is_finance() and (storage.foldername(name))[1] = auth.uid()::text)';
    execute 'drop policy if exists archive_delete on storage.objects';
    execute 'create policy archive_delete on storage.objects for delete to authenticated using (bucket_id = ''archive'' and public.is_admin())';
  end if;
end $$;

-- 2. Import batches ---------------------------------------------------------------
create table if not exists public.import_batches (
  id uuid primary key default gen_random_uuid(),
  target text not null,
  file_name text,
  sheet text,
  total_rows integer not null default 0,
  imported integer not null default 0,
  updated integer not null default 0,
  failed integer not null default 0,
  -- records changed by "update existing": [{ "id": uuid, "before": { column: old value } }]
  updates jsonb not null default '[]'::jsonb,
  archived_document_id uuid references public.archived_documents(id) on delete set null,
  status text not null default 'Running' check (status in ('Running', 'Done', 'Undone')),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  undone_at timestamptz,
  undone_by uuid references public.profiles(id) on delete set null
);
create index if not exists import_batches_created_at_idx on public.import_batches (created_at desc);

alter table public.import_batches enable row level security;
drop policy if exists import_batches_read on public.import_batches;
create policy import_batches_read on public.import_batches for select to authenticated using (public.is_finance());
drop policy if exists import_batches_insert on public.import_batches;
create policy import_batches_insert on public.import_batches for insert to authenticated
  with check (public.is_finance() and created_by = auth.uid() and status = 'Running');
drop policy if exists import_batches_update on public.import_batches;
create policy import_batches_update on public.import_batches for update to authenticated
  using (public.is_finance() and created_by = auth.uid() and status <> 'Undone')
  with check (public.is_finance() and created_by = auth.uid() and status <> 'Undone');
grant select, insert, update on public.import_batches to authenticated;

do $$
declare t text;
begin
  foreach t in array array['customers', 'suppliers', 'machines', 'inventory_items', 'fixed_assets', 'staff',
                           'expenses', 'cash_entries', 'invoices', 'stock_movements']
  loop
    execute format('alter table public.%I add column if not exists import_batch uuid references public.import_batches(id) on delete set null', t);
    execute format('create index if not exists %I on public.%I (import_batch) where import_batch is not null', t || '_import_batch_idx', t);
  end loop;
end $$;

-- Targets only an administrator may import into (master data is admin-only).
create or replace function public.import_target_admin_only(p_target text)
returns boolean language sql immutable as $$
  select p_target in ('suppliers', 'machines', 'inventory', 'fixed-assets', 'staff', 'opening-stock')
$$;

-- Columns an undo may put back for records updated by an import.
create or replace function public.import_columns(p_target text)
returns text[] language sql immutable as $$
  select case p_target
    when 'customers' then array['name', 'trading_name', 'customer_type', 'tax_number', 'contact_person', 'designation', 'phone', 'email', 'billing_address', 'service_sites', 'payment_terms', 'credit_limit', 'status', 'notes']
    when 'suppliers' then array['name', 'supplier_type', 'tax_number', 'contact', 'phone', 'email', 'address', 'payment_terms', 'currency', 'bank_beneficiary', 'bank_name', 'bank_account', 'status']
    when 'machines' then array['customer_id', 'name', 'site_location', 'machine_type', 'brand', 'model', 'serial_no', 'capacity', 'capacity_unit', 'fuel_type', 'meter_hours', 'install_date', 'warranty_start', 'warranty_until', 'next_service_date', 'status']
    when 'inventory' then array['sku', 'name', 'category', 'specification', 'unit', 'warehouse', 'supplier_id', 'reorder_level', 'cost_price', 'sell_price', 'status']
    when 'fixed-assets' then array['name', 'asset_tag', 'category', 'purchase_date', 'supplier_id', 'purchase_cost', 'residual_value', 'useful_life', 'depreciation_method', 'location', 'assigned_to', 'condition', 'status', 'warranty_until']
    when 'staff' then array['name', 'phone', 'email', 'designation', 'join_date', 'salary', 'status']
    else array[]::text[]
  end
$$;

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
    ('receivables', 'invoices', 'invoices', 'Invoices')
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

-- 3a. Opening stock: [{ "item_id": uuid, "quantity": number, "note": text }] ------
create or replace function public.import_opening_stock(p_batch uuid, p_items jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_count integer := 0;
begin
  if not public.is_admin() then
    raise exception 'Only an administrator can add opening stock.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.import_batches where id = p_batch and status = 'Running' and created_by = auth.uid()) then
    raise exception 'Import batch not found.';
  end if;
  for r in select (e->>'item_id')::uuid as item_id, (e->>'quantity')::numeric as qty, nullif(e->>'note', '') as note
           from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) as e loop
    if r.qty is null or r.qty <= 0 then raise exception 'Opening quantity must be more than 0.'; end if;
    update public.inventory_items set qty_on_hand = qty_on_hand + r.qty, updated_at = now()
    where id = r.item_id and deleted_at is null;
    if not found then raise exception 'Inventory item % not found.', r.item_id; end if;
    insert into public.stock_movements (item_id, type, quantity, note, created_by, import_batch)
    values (r.item_id, 'in', r.qty, coalesce(r.note, 'Opening stock'), auth.uid(), p_batch);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function public.import_opening_stock(uuid, jsonb) from public, anon;
grant execute on function public.import_opening_stock(uuid, jsonb) to authenticated;

-- 3b. Opening cash / bank balances -------------------------------------------------
-- The cash board starts from settings.opening_cash_balance; the per-account
-- breakdown and the as-of date are kept next to it.
create or replace function public.set_opening_cash(p_as_of date, p_accounts jsonb)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total numeric;
begin
  if not public.is_admin() then
    raise exception 'Only an administrator can set opening balances.' using errcode = '42501';
  end if;
  select coalesce(sum((e->>'amount')::numeric), 0) into v_total
  from jsonb_array_elements(coalesce(p_accounts, '[]'::jsonb)) as e;

  insert into public.settings (key, label, value, updated_by, updated_at)
  values ('opening_cash_balance', 'Opening cash balance', v_total::text, auth.uid(), now())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  insert into public.settings (key, label, value, updated_by, updated_at)
  values ('opening_cash_breakdown', 'Opening cash and bank balances',
          jsonb_build_object('as_of', p_as_of, 'accounts', coalesce(p_accounts, '[]'::jsonb))::text, auth.uid(), now())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  return v_total;
end;
$$;
revoke all on function public.set_opening_cash(date, jsonb) from public, anon;
grant execute on function public.set_opening_cash(date, jsonb) to authenticated;

-- 4. Archive: private bucket, link to a record, link to an import -----------------
alter table public.archived_documents add column if not exists storage_bucket text not null default 'attachments';
alter table public.archived_documents add column if not exists record_id uuid;
alter table public.archived_documents add column if not exists record_label text;
alter table public.archived_documents add column if not exists import_batch uuid references public.import_batches(id) on delete set null;
create index if not exists archived_documents_record_idx on public.archived_documents (record_id) where record_id is not null;

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261216000000'::text $$;
grant execute on function public.schema_version() to anon, authenticated;
