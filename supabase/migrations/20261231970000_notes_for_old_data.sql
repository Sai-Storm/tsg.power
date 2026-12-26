-- ============================================================================
-- A Notes field for suppliers, machines, inventory items, fixed assets, staff
-- and service reports, so columns of an old Excel file that the ERP does not
-- have are kept with the record. Safe to run more than once.
-- ============================================================================
alter table public.suppliers add column if not exists notes text;
alter table public.machines add column if not exists notes text;
alter table public.inventory_items add column if not exists notes text;
alter table public.fixed_assets add column if not exists notes text;
alter table public.staff add column if not exists notes text;
alter table public.service_reports add column if not exists notes text;

-- "Show records" of a saved staff list looks rows up by their save. Notes on
-- staff stay unreadable here: only the admin sees them, through v_staff.
grant select (import_batch) on public.staff to authenticated;

-- Each list shows the new column last; the rest of the view stays as it is.
do $$
declare
  v record;
  v_def text;
  v_new text;
  v_path text := current_setting('search_path');
begin
  perform set_config('search_path', '', true);   -- names come back with their schema
  for v in select * from (values
    ('v_suppliers', 'suppliers'), ('v_machines', 'machines'), ('v_inventory', 'inventory_items'),
    ('v_fixed_assets', 'fixed_assets'), ('v_staff', 'staff'), ('v_service_reports', 'service_reports')) as t(view_name, table_name)
  loop
    if exists (select 1 from information_schema.columns c where c.table_schema = 'public' and c.table_name = v.view_name and c.column_name = 'notes') then continue; end if;
    v_def := pg_get_viewdef(format('public.%I', v.view_name)::regclass, true);
    -- The main FROM is the only one indented by three spaces.
    v_new := regexp_replace(v_def, E'\n   FROM public\\.' || v.table_name || ' (\w+)\M',
      case when v.view_name = 'v_staff' then E',\n    case when public.is_admin() then \\1.notes end as notes\n   FROM public.' else E',\n    \\1.notes\n   FROM public.' end || v.table_name || ' \1');
    if v_new = v_def then raise exception 'Could not add notes to %', v.view_name; end if;
    execute format('create or replace view public.%I %s as %s', v.view_name, case when v.view_name = 'v_staff' then '' else 'with (security_invoker = true)' end, v_new);
  end loop;
  perform set_config('search_path', v_path, true);
end;
$$;

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261231970000'::text $$;
grant execute on function public.schema_version() to anon, authenticated;

notify pgrst, 'reload schema';
