-- Historical records for every module.
--
-- Job orders, service reports, customers, suppliers, staff, machines, inventory,
-- fixed assets and unpaid invoices can now be entered as historical records
-- (typed or pasted from Excel in the ERP). They are saved as one import batch
-- with source 'Historical entry', like income, cash & bank, expenses and petty
-- cash. This file keeps the change history for those modules too:
--   1. log_historical_change() leaves private staff fields out of the log.
--   2. The audit trigger is added to the tables of the other modules.
--   3. historical_audit() names each record by its number, name, code or serial.

-- 1. The audit log keeps no salary or ID card pictures --------------------------
create or replace function public.log_historical_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch uuid := case when tg_op = 'DELETE' then old.import_batch else coalesce(new.import_batch, old.import_batch) end;
  v_private text[] := array['salary', 'national_id_front', 'national_id_back', 'national_id_updated_at'];
  v_old jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) - v_private end;
  v_new jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) - v_private end;
  v_action text;
  v_reason text := nullif(current_setting('tsg.audit_reason', true), '');
begin
  if v_batch is null then return coalesce(new, old); end if;
  if tg_op = 'INSERT' then v_action := 'Added';
  elsif tg_op = 'DELETE' then v_action := 'Removed';
  elsif (v_old ? 'deleted_at') and v_old->>'deleted_at' is null and v_new->>'deleted_at' is not null then v_action := 'Deleted';
  elsif (v_old ? 'deleted_at') and v_old->>'deleted_at' is not null and v_new->>'deleted_at' is null then v_action := 'Restored';
  else
    if (v_old - 'updated_at') = (v_new - 'updated_at') then return new; end if;
    v_action := 'Changed';
  end if;
  insert into public.audit_log (table_name, record_id, import_batch, action, before, after, reason)
  values (tg_table_name, coalesce((v_new->>'id')::uuid, (v_old->>'id')::uuid), v_batch, v_action, v_old, v_new, v_reason);
  return coalesce(new, old);
end;
$$;

-- 2. Change history on the other modules' tables -------------------------------------
do $$
declare t text;
begin
  foreach t in array array['customers', 'suppliers', 'staff', 'machines', 'inventory_items', 'fixed_assets', 'jobs', 'service_reports', 'invoices'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists %I on public.%I', 'trg_' || t || '_audit', t);
      execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.log_historical_change()', 'trg_' || t || '_audit', t);
    end if;
  end loop;
end $$;

-- 3. Change history of one module's historical records ---------------------------------
create or replace function public.historical_audit(p_module text, p_limit integer default 200)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(x order by (x->>'changed_at') desc), '[]'::jsonb) from (
    select jsonb_build_object('id', a.id, 'action', a.action, 'table', a.table_name, 'record', a.record_id,
      'number', coalesce(a.after->>'number', a.before->>'number', a.after->>'name', a.before->>'name', a.after->>'sku', a.before->>'sku',
        a.after->>'serial_no', a.before->>'serial_no', a.after->>'asset_tag', a.before->>'asset_tag'),
      'before', a.before, 'after', a.after,
      'reason', a.reason, 'by', public.profile_name(a.changed_by), 'changed_at', a.changed_at) x
    from public.audit_log a
    join public.import_batches b on b.id = a.import_batch
    where public.is_finance() and b.source = 'Historical entry'
      and b.target = case p_module when 'cash-bank' then 'cash-entries' else p_module end
      and (public.is_admin() or a.table_name not in ('staff'))
    order by a.changed_at desc
    limit greatest(1, least(coalesce(p_limit, 200), 1000))
  ) t(x);
$$;
revoke all on function public.historical_audit(text, integer) from public, anon;
grant execute on function public.historical_audit(text, integer) to authenticated;

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261231950000'::text $$;
grant execute on function public.schema_version() to anon, authenticated;

notify pgrst, 'reload schema';
