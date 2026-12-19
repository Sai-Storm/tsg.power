-- ============================================================================
-- Quantities, prices and availability: fixed assets, inventory, suppliers
-- ============================================================================
-- 1. Fixed assets have a quantity and a unit price (purchase cost = unit price
--    x quantity). Units are checked out to a staff member and/or a job order
--    and returned later: 30 owned, 5 out -> 25 available; back to 30 when they
--    come back. Units lost or damaged on return are written off the quantity.
-- 2. Inventory: receive stock from a supplier at a price (the average cost is
--    updated), and adjust stock after a count. The list shows what is issued to
--    jobs and the stock value.
-- 3. Suppliers show what was bought from them: quantity, value, last purchase.
-- All stock and asset movements go through admin-only functions, so the
-- numbers always agree with the history.
-- ============================================================================

-- 1. Fixed assets: quantity and unit price -----------------------------------------
alter table public.fixed_assets add column if not exists quantity numeric(14,2) not null default 1;
alter table public.fixed_assets add column if not exists unit_cost numeric(14,2);
update public.fixed_assets set unit_cost = purchase_cost where unit_cost is null;
do $$ begin
  alter table public.fixed_assets add constraint fixed_assets_quantity_check check (quantity >= 0);
exception when duplicate_object then null; end $$;

create table if not exists public.asset_checkouts (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references public.fixed_assets(id) on delete cascade,
  quantity numeric(14,2) not null check (quantity > 0),
  returned_quantity numeric(14,2) not null default 0 check (returned_quantity >= 0),
  lost_quantity numeric(14,2) not null default 0 check (lost_quantity >= 0),
  staff_id uuid references public.staff(id) on delete set null,
  job_id uuid references public.jobs(id) on delete set null,
  checked_out_on date not null default current_date,
  due_back date,
  returned_on date,
  return_condition text,
  note text,
  return_note text,
  status text not null default 'Out' check (status in ('Out', 'Partly returned', 'Returned')),
  created_by uuid references public.profiles(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (returned_quantity + lost_quantity <= quantity)
);
create index if not exists asset_checkouts_asset_idx on public.asset_checkouts (asset_id) where status <> 'Returned';
create index if not exists asset_checkouts_job_idx on public.asset_checkouts (job_id);
alter table public.asset_checkouts enable row level security;
drop policy if exists asset_checkouts_read on public.asset_checkouts;
create policy asset_checkouts_read on public.asset_checkouts for select to authenticated
  using (public.is_admin() or staff_id = public.current_staff_id());
revoke insert, update, delete on public.asset_checkouts from anon, authenticated;
grant select on public.asset_checkouts to authenticated;

-- Units of an asset that are out and not back yet.
create or replace function public.asset_in_use(p_asset uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(quantity - returned_quantity - lost_quantity), 0)
  from public.asset_checkouts where asset_id = p_asset and status <> 'Returned';
$$;

-- Unit price x quantity = purchase cost; the quantity never drops below what is out.
create or replace function public.fixed_asset_quantity()
returns trigger language plpgsql set search_path = public as $$
begin
  new.quantity := coalesce(new.quantity, 1);
  if tg_op = 'UPDATE' and new.purchase_cost is distinct from old.purchase_cost
     and new.unit_cost is not distinct from old.unit_cost and new.quantity = old.quantity then
    new.unit_cost := null;  -- only the total was edited: work the unit price out from it
  end if;
  if new.unit_cost is null then
    new.unit_cost := case when new.quantity > 0 then round(coalesce(new.purchase_cost, 0) / new.quantity, 2) else 0 end;
  end if;
  new.purchase_cost := round(new.unit_cost * new.quantity, 2);
  if tg_op = 'UPDATE' and new.quantity < public.asset_in_use(new.id) then
    raise exception 'The quantity cannot be less than the % checked out. Record the returns first.', trim_scale(public.asset_in_use(new.id));
  end if;
  return new;
end;
$$;
drop trigger if exists trg_fixed_assets_quantity on public.fixed_assets;
create trigger trg_fixed_assets_quantity before insert or update on public.fixed_assets
  for each row execute function public.fixed_asset_quantity();

-- Check out units to a staff member and/or a job order.
create or replace function public.asset_check_out(p_asset uuid, p_quantity numeric, p_staff uuid default null,
  p_job uuid default null, p_due date default null, p_note text default null, p_date date default null)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_asset public.fixed_assets;
  v_available numeric;
  v_id uuid;
begin
  if not public.is_admin() then raise exception 'Only the admin can check out assets.' using errcode = '42501'; end if;
  if coalesce(p_quantity, 0) <= 0 then raise exception 'Enter how many to check out.'; end if;
  if p_staff is null and p_job is null then raise exception 'Choose who takes it or the job order it is for.'; end if;
  select * into v_asset from public.fixed_assets where id = p_asset and deleted_at is null for update;
  if v_asset.id is null then raise exception 'Asset not found.'; end if;
  if lower(coalesce(v_asset.status, '')) = 'disposed' then raise exception 'This asset is disposed.'; end if;
  v_available := v_asset.quantity - public.asset_in_use(p_asset);
  if p_quantity > v_available then
    raise exception 'Only % available (% owned, % checked out).', trim_scale(v_available), trim_scale(v_asset.quantity), trim_scale(v_asset.quantity - v_available);
  end if;
  if p_due is not null and p_due < coalesce(p_date, public.myanmar_today()) then raise exception 'The return date is before the check-out date.'; end if;
  insert into public.asset_checkouts (asset_id, quantity, staff_id, job_id, checked_out_on, due_back, note)
  values (p_asset, p_quantity, p_staff, p_job, coalesce(p_date, public.myanmar_today()), p_due, nullif(trim(p_note), ''))
  returning id into v_id;
  return v_id;
end;
$$;

-- Record units coming back; lost or damaged units are written off the asset.
create or replace function public.asset_return(p_checkout uuid, p_returned numeric, p_lost numeric default 0,
  p_condition text default null, p_note text default null, p_date date default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_out public.asset_checkouts;
  v_open numeric;
begin
  if not public.is_admin() then raise exception 'Only the admin can record returns.' using errcode = '42501'; end if;
  select * into v_out from public.asset_checkouts where id = p_checkout for update;
  if v_out.id is null then raise exception 'Check-out not found.'; end if;
  v_open := v_out.quantity - v_out.returned_quantity - v_out.lost_quantity;
  if v_open <= 0 then raise exception 'Everything from this check-out is already back.'; end if;
  p_returned := coalesce(p_returned, 0); p_lost := coalesce(p_lost, 0);
  if p_returned < 0 or p_lost < 0 or p_returned + p_lost <= 0 then raise exception 'Enter how many came back (or were lost).'; end if;
  if p_returned + p_lost > v_open then raise exception 'Only % are still out.', trim_scale(v_open); end if;
  update public.asset_checkouts set
    returned_quantity = returned_quantity + p_returned,
    lost_quantity = lost_quantity + p_lost,
    returned_on = coalesce(p_date, public.myanmar_today()),
    return_condition = coalesce(nullif(trim(p_condition), ''), return_condition),
    return_note = coalesce(nullif(trim(p_note), ''), return_note),
    status = case when p_returned + p_lost = v_open then 'Returned' else 'Partly returned' end,
    updated_at = now()
  where id = p_checkout
  returning * into v_out;
  if p_lost > 0 then
    update public.fixed_assets set quantity = quantity - p_lost, updated_at = now() where id = v_out.asset_id;
  end if;
  return to_jsonb(v_out);
end;
$$;

create or replace view public.v_asset_checkouts
with (security_invoker = true) as
select c.*,
  f.name as asset, f.number as asset_code,
  st.name as staff_name, j.number as job_order,
  c.quantity - c.returned_quantity - c.lost_quantity as still_out,
  (c.status <> 'Returned' and c.due_back is not null and c.due_back < public.myanmar_today()) as overdue
from public.asset_checkouts c
join public.fixed_assets f on f.id = c.asset_id
left join public.staff st on st.id = c.staff_id
left join public.jobs j on j.id = c.job_id;
grant select on public.v_asset_checkouts to authenticated;

drop view if exists public.v_fixed_assets;
create view public.v_fixed_assets
with (security_invoker = true) as
select f.*,
  f.name as asset,
  f.number as code,
  f.purchase_date as purchased,
  public.money(f.purchase_cost) as cost,
  coalesce(st.name, 'Unassigned') as assigned_to_name,
  public.money(f.unit_cost) as unit_price,
  public.asset_in_use(f.id) as in_use,
  f.quantity - public.asset_in_use(f.id) as available
from public.fixed_assets f
left join public.staff st on st.id = f.assigned_to
where f.deleted_at is null;
grant select on public.v_fixed_assets to authenticated;

-- 2. Inventory: purchases with price and supplier, stock counts ------------------------
alter table public.stock_movements add column if not exists unit_cost numeric(14,2);
alter table public.stock_movements add column if not exists supplier_id uuid references public.suppliers(id) on delete set null;
alter table public.stock_movements add column if not exists movement_date date;
create index if not exists stock_movements_supplier_idx on public.stock_movements (supplier_id) where supplier_id is not null;

-- Receive stock: quantity up, average cost updated, supplier remembered.
create or replace function public.inventory_receive(p_item uuid, p_quantity numeric, p_unit_cost numeric default null,
  p_supplier uuid default null, p_note text default null, p_date date default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_item public.inventory_items;
begin
  if not public.is_admin() then raise exception 'Only the admin can receive stock.' using errcode = '42501'; end if;
  if coalesce(p_quantity, 0) <= 0 then raise exception 'Enter the quantity received.'; end if;
  if p_unit_cost is not null and p_unit_cost < 0 then raise exception 'The price cannot be negative.'; end if;
  select * into v_item from public.inventory_items where id = p_item and deleted_at is null for update;
  if v_item.id is null then raise exception 'Inventory item not found.'; end if;
  update public.inventory_items set
    cost_price = case when p_unit_cost is null then cost_price
                      when qty_on_hand <= 0 then p_unit_cost
                      else round((qty_on_hand * cost_price + p_quantity * p_unit_cost) / (qty_on_hand + p_quantity), 2) end,
    qty_on_hand = qty_on_hand + p_quantity,
    supplier_id = coalesce(supplier_id, p_supplier),
    updated_at = now()
  where id = p_item returning * into v_item;
  insert into public.stock_movements (item_id, type, quantity, unit_cost, supplier_id, movement_date, note, created_by)
  values (p_item, 'in', p_quantity, p_unit_cost, p_supplier, coalesce(p_date, public.myanmar_today()),
          coalesce(nullif(trim(p_note), ''), 'Stock received'), auth.uid());
  return to_jsonb(v_item);
end;
$$;

-- Stock count: set the counted quantity; the difference is recorded as a movement.
create or replace function public.inventory_adjust(p_item uuid, p_counted numeric, p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_item public.inventory_items;
  v_diff numeric;
begin
  if not public.is_admin() then raise exception 'Only the admin can adjust stock.' using errcode = '42501'; end if;
  if p_counted is null or p_counted < 0 then raise exception 'Enter the counted quantity (0 or more).'; end if;
  select * into v_item from public.inventory_items where id = p_item and deleted_at is null for update;
  if v_item.id is null then raise exception 'Inventory item not found.'; end if;
  v_diff := p_counted - v_item.qty_on_hand;
  if v_diff = 0 then raise exception 'The count is the same as the stock on hand; nothing to change.'; end if;
  update public.inventory_items set qty_on_hand = p_counted, updated_at = now() where id = p_item returning * into v_item;
  insert into public.stock_movements (item_id, type, quantity, unit_cost, movement_date, note, created_by)
  values (p_item, case when v_diff > 0 then 'in' else 'out' end, abs(v_diff), v_item.cost_price, public.myanmar_today(),
          'Stock count' || coalesce(': ' || nullif(trim(p_note), ''), ''), auth.uid());
  return to_jsonb(v_item);
end;
$$;

create or replace view public.v_stock_movements
with (security_invoker = true) as
select m.*,
  coalesce(m.movement_date, (m.created_at at time zone 'Asia/Yangon')::date) as date,
  i.name as item, i.sku, i.unit,
  j.number as job_order, s.name as supplier_name, p.name as recorded_by,
  case when m.type in ('in', 'return') then m.quantity else -m.quantity end as change
from public.stock_movements m
join public.inventory_items i on i.id = m.item_id
left join public.jobs j on j.id = m.job_id
left join public.suppliers s on s.id = m.supplier_id
left join public.profiles p on p.id = m.created_by;
grant select on public.v_stock_movements to authenticated;

drop view if exists public.v_inventory;
create view public.v_inventory
with (security_invoker = true) as
select i.*,
  i.name as item,
  i.qty_on_hand as on_hand,
  i.reorder_level as reorder_at,
  case when coalesce(i.qty_on_hand, 0) <= coalesce(i.reorder_level, 0) then 'Low stock' else 'In stock' end as stock_status,
  s.name as supplier_name,
  greatest(coalesce((select sum(case when m.type = 'issue' then m.quantity when m.type = 'return' then -m.quantity else 0 end)
                     from public.stock_movements m where m.item_id = i.id), 0), 0) as issued,
  public.money(i.cost_price) as unit_price,
  public.money(round(i.qty_on_hand * i.cost_price, 2)) as stock_value,
  (select m.unit_cost from public.stock_movements m where m.item_id = i.id and m.supplier_id is not null
   order by m.created_at desc limit 1) as last_purchase_price
from public.inventory_items i
left join public.suppliers s on s.id = i.supplier_id
where i.deleted_at is null;
grant select on public.v_inventory to authenticated;

-- 3. Suppliers: what was bought from them -------------------------------------------
drop view if exists public.v_suppliers;
create view public.v_suppliers
with (security_invoker = true) as
select s.*,
  s.name as supplier,
  (select count(*) from public.inventory_items i where i.supplier_id = s.id and i.deleted_at is null) as items_supplied,
  coalesce((select sum(m.quantity) from public.stock_movements m where m.supplier_id = s.id and m.type = 'in'), 0)
    + coalesce((select sum(f.quantity) from public.fixed_assets f where f.supplier_id = s.id and f.deleted_at is null), 0) as qty_bought,
  public.money(
    coalesce((select sum(m.quantity * coalesce(m.unit_cost, 0)) from public.stock_movements m where m.supplier_id = s.id and m.type = 'in'), 0)
    + coalesce((select sum(f.purchase_cost) from public.fixed_assets f where f.supplier_id = s.id and f.deleted_at is null), 0)) as purchase_value,
  greatest(
    (select max(coalesce(m.movement_date, (m.created_at at time zone 'Asia/Yangon')::date)) from public.stock_movements m where m.supplier_id = s.id and m.type = 'in'),
    (select max(f.purchase_date) from public.fixed_assets f where f.supplier_id = s.id and f.deleted_at is null)) as last_purchase
from public.suppliers s
where s.deleted_at is null;
grant select on public.v_suppliers to authenticated;

revoke all on function public.asset_check_out(uuid, numeric, uuid, uuid, date, text, date), public.asset_return(uuid, numeric, numeric, text, text, date),
  public.inventory_receive(uuid, numeric, numeric, uuid, text, date), public.inventory_adjust(uuid, numeric, text) from public, anon;
grant execute on function public.asset_check_out(uuid, numeric, uuid, uuid, date, text, date), public.asset_return(uuid, numeric, numeric, text, text, date),
  public.inventory_receive(uuid, numeric, numeric, uuid, text, date), public.inventory_adjust(uuid, numeric, text), public.asset_in_use(uuid) to authenticated;

-- Excel import: fixed assets can carry a quantity and a unit price.
create or replace function public.import_columns(p_target text)
returns text[] language sql immutable as $$
  select case p_target
    when 'customers' then array['name', 'trading_name', 'customer_type', 'tax_number', 'contact_person', 'designation', 'phone', 'email', 'billing_address', 'service_sites', 'payment_terms', 'credit_limit', 'status', 'notes']
    when 'suppliers' then array['name', 'supplier_type', 'tax_number', 'contact', 'phone', 'email', 'address', 'payment_terms', 'currency', 'bank_beneficiary', 'bank_name', 'bank_account', 'status']
    when 'machines' then array['customer_id', 'name', 'site_location', 'machine_type', 'brand', 'model', 'serial_no', 'capacity', 'capacity_unit', 'fuel_type', 'meter_hours', 'install_date', 'warranty_start', 'warranty_until', 'next_service_date', 'status']
    when 'inventory' then array['sku', 'name', 'category', 'specification', 'unit', 'warehouse', 'supplier_id', 'reorder_level', 'cost_price', 'sell_price', 'status']
    when 'fixed-assets' then array['name', 'asset_tag', 'category', 'purchase_date', 'supplier_id', 'quantity', 'unit_cost', 'purchase_cost', 'residual_value', 'useful_life', 'depreciation_method', 'location', 'assigned_to', 'condition', 'status', 'warranty_until']
    when 'staff' then array['name', 'phone', 'email', 'designation', 'join_date', 'salary', 'status']
    when 'jobs' then array['job_date', 'customer_id', 'title', 'job_type', 'priority', 'status', 'department', 'site_location', 'machine_id', 'equipment_type', 'equipment_model', 'serial_number', 'team_leader', 'assigned_to', 'planned_start_date', 'planned_end_date', 'job_amount', 'additional_charges', 'payment_terms', 'description', 'scope_of_work', 'note']
    when 'service-reports' then array['job_id', 'service_date', 'customer_complaint', 'findings', 'work_done', 'test_results', 'recommendations', 'customer_representative', 'customer_acceptance', 'status']
    else array[]::text[]
  end
$$;

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261231000000'::text $$;
