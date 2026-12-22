-- Old staff advances are retired: petty cash replaced them.
-- Nothing is deleted. The old advance records and their cash lines stay, so the
-- cash book balance stays right. This migration only:
--   1. stops the daily advance reminder,
--   2. counts approved petty cash claims in job costs (job profitability and the
--      management report), instead of the old "open advances" figure,
--   3. shows the petty cash staff still hold in the management report.

-- 1. Stop the daily advance reminder (pg_cron may not be installed).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'tsg-advance-reminders';
  end if;
exception when others then
  raise notice 'pg_cron unschedule skipped: %', sqlerrm;
end;
$$;

-- 2. Job profitability: costs = approved/paid expenses + approved or repaid
--    petty cash claims for the job + materials issued at cost price.
create or replace function public.job_profitability(p_from date default null, p_to date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only administrators can view job profitability' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(row_to_json(t)::jsonb order by t.margin asc, t.number)
    from (
      select
        j.id,
        j.number,
        coalesce(nullif(j.title, ''), j.job_type, 'Job') as title,
        c.name as customer,
        j.status,
        j.job_date,
        coalesce(inv.revenue, 0) as revenue,
        coalesce(inv.collected, 0) as collected,
        coalesce(exp.expenses, 0) + coalesce(pcc.petty_cash, 0) as expenses,
        coalesce(pcc.petty_cash, 0) as petty_cash,
        coalesce(mat.materials, 0) as materials,
        coalesce(exp.expenses, 0) + coalesce(pcc.petty_cash, 0) + coalesce(mat.materials, 0) as costs,
        coalesce(inv.revenue, 0) - coalesce(exp.expenses, 0) - coalesce(pcc.petty_cash, 0) - coalesce(mat.materials, 0) as margin,
        case when coalesce(inv.revenue, 0) > 0
             then round(((coalesce(inv.revenue, 0) - coalesce(exp.expenses, 0) - coalesce(pcc.petty_cash, 0) - coalesce(mat.materials, 0)) / inv.revenue) * 100, 1)
        end as margin_pct,
        coalesce(exp.by_category, '{}'::jsonb)
          || case when coalesce(pcc.petty_cash, 0) <> 0 then jsonb_build_object('Petty cash', pcc.petty_cash) else '{}'::jsonb end as cost_by_category
      from public.jobs j
      left join public.customers c on c.id = j.customer_id
      left join lateral (
        select sum(i.total) as revenue, sum(i.amount_received) as collected
        from public.invoices i
        where i.job_id = j.id and i.deleted_at is null and lower(i.status) not in ('draft', 'cancelled', 'void')
      ) inv on true
      left join lateral (
        select sum(x.total) as expenses, jsonb_object_agg(x.category, x.total) as by_category
        from (
          select coalesce(e.category, 'Other') as category, sum(e.amount) as total
          from public.expenses e
          where e.job_id = j.id and e.deleted_at is null and lower(e.status) in ('approved', 'paid')
          group by 1
        ) x
      ) exp on true
      left join lateral (
        select sum(pc.amount) as petty_cash
        from public.petty_cash_claims pc
        where pc.job_id = j.id and pc.status in ('Approved', 'Repaid')
      ) pcc on true
      left join lateral (
        select sum(case when lower(sm.type) = 'return' then -1 else 1 end * sm.quantity * ii.cost_price) as materials
        from public.stock_movements sm
        join public.inventory_items ii on ii.id = sm.item_id
        where sm.job_id = j.id and lower(sm.type) in ('issue', 'out', 'return')
      ) mat on true
      where j.deleted_at is null
        and (p_from is null or j.job_date >= p_from)
        and (p_to is null or j.job_date <= p_to)
    ) t
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.job_profitability(date, date) from public, anon;
grant execute on function public.job_profitability(date, date) to authenticated;

-- 3. Management report: petty cash claims count as job costs, and the
--    "held by staff" figure is the petty cash still in staff hands.
create or replace function public.management_report(p_month date)
returns jsonb language plpgsql stable security definer set search_path = public
as $$
declare
  v_from date := date_trunc('month', p_month)::date;
  v_to date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
begin
  if not public.is_finance() then
    raise exception 'Only administrators and finance can view the management report' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'from', v_from, 'to', v_to,
    'invoiced', coalesce((select sum(total) from public.invoices where deleted_at is null and lower(status) not in ('draft', 'cancelled', 'void') and date between v_from and v_to), 0),
    'collected', coalesce((select sum(p.amount) from public.invoice_payments p join public.invoices i on i.id = p.invoice_id where i.deleted_at is null and p.date between v_from and v_to), 0),
    'expenses', coalesce((select sum(amount) from public.expenses where deleted_at is null and lower(status) in ('approved', 'paid') and date between v_from and v_to), 0),
    'cash_in', coalesce((select sum(cash_in) from public.cash_movements(v_from, v_to)), 0),
    'cash_out', coalesce((select sum(cash_out) from public.cash_movements(v_from, v_to)), 0),
    'expense_by_category', coalesce((
      select jsonb_agg(jsonb_build_object('category', category, 'amount', amount) order by amount desc) from (
        select coalesce(nullif(category, ''), 'Other') as category, sum(amount) as amount from public.expenses
        where deleted_at is null and lower(status) in ('approved', 'paid') and date between v_from and v_to
        group by 1) e), '[]'::jsonb),
    'jobs', coalesce((
      select jsonb_agg(j order by (j->>'margin')::numeric) from (
        select jsonb_build_object('number', jb.number, 'title', jb.title, 'customer', cu.name,
          'revenue', rev.v, 'costs', cost.v, 'margin', rev.v - cost.v) as j
        from public.jobs jb
        left join public.customers cu on cu.id = jb.customer_id
        cross join lateral (select coalesce(sum(i.total), 0) v from public.invoices i
          where i.job_id = jb.id and i.deleted_at is null and lower(i.status) not in ('draft', 'cancelled', 'void') and i.date between v_from and v_to) rev
        cross join lateral (select coalesce((select sum(e.amount) from public.expenses e
            where e.job_id = jb.id and e.deleted_at is null and lower(e.status) in ('approved', 'paid') and e.date between v_from and v_to), 0)
          + coalesce((select sum(pc.amount) from public.petty_cash_claims pc
            where pc.job_id = jb.id and pc.status in ('Approved', 'Repaid') and pc.claim_date between v_from and v_to), 0)
          + coalesce((select sum(case when m.type = 'return' then -1 else 1 end * m.quantity * it.cost_price)
            from public.stock_movements m join public.inventory_items it on it.id = m.item_id
            where m.job_id = jb.id and m.type in ('issue', 'return') and m.created_at::date between v_from and v_to), 0) v) cost
        where jb.deleted_at is null and (rev.v <> 0 or cost.v <> 0)
      ) x), '[]'::jsonb),
    'receivables', coalesce((select sum(total - amount_received) from public.invoices where deleted_at is null and lower(status) not in ('draft', 'cancelled', 'void') and total - amount_received > 0), 0),
    'petty_cash_in_hand', coalesce((select sum(in_hand) from public.v_petty_cash where status = 'Open'), 0)
  );
end;
$$;
revoke all on function public.management_report(date) from public, anon;
grant execute on function public.management_report(date) to authenticated;

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261231700000'::text $$;
grant execute on function public.schema_version() to anon, authenticated;

notify pgrst, 'reload schema';
