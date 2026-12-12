-- ============================================================================
-- Jobs close only through "Close job"; Cash Book report with running balance
-- ============================================================================
-- Before: anyone allowed to edit a job could set its status to
-- "Closed - Paid" directly, without any payment being recorded.
-- Now:
--   * "Closed - Paid" / "Closed - Pending Payment" can only be set by
--     close_job(), which applies the customer payment;
--   * a closed job cannot be changed back (or edited) except by an admin.

-- 1. close_job() marks its own update as allowed ------------------------------
do $$
declare
  v_def text := pg_get_functiondef('public.close_job(uuid, text, numeric, date)'::regprocedure);
  v_new text;
begin
  v_new := regexp_replace(v_def, '(\n\s*update public\.jobs set)',
    E'\n  perform set_config(''tsg.closing_job'', ''on'', true);\\1', '');
  if v_new = v_def then raise exception 'close_job patch did not apply'; end if;
  execute v_new;
end $$;

-- 2. The guard --------------------------------------------------------------------
create or replace function public.guard_job_close()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_closed constant text[] := array['closed - paid', 'closed - pending payment'];
  v_via_close boolean := coalesce(current_setting('tsg.closing_job', true), '') = 'on';
begin
  if auth.uid() is null or public.is_admin() then return new; end if;

  if tg_op = 'INSERT' then
    if lower(coalesce(new.status, '')) = any (v_closed) then
      raise exception 'A new job cannot start as closed.' using errcode = '42501';
    end if;
    return new;
  end if;

  if lower(coalesce(old.status, '')) = any (v_closed) and not v_via_close then
    raise exception 'This job is closed. Ask an administrator if it needs a change.' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and lower(coalesce(new.status, '')) = any (v_closed) and not v_via_close then
    raise exception 'Use "Close job" to close a job; it records the customer payment.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_jobs_close_guard on public.jobs;
create trigger trg_jobs_close_guard
before insert or update on public.jobs
for each row execute function public.guard_job_close();

-- 3. Cash book report: every cash movement with a running balance ---------------
-- Same movements as the Cash board (customer receipts, posted cash entries,
-- paid expenses, advances handed out), oldest first. The balance starts from
-- the opening cash balance (Settings) plus everything before p_from.
create or replace function public.cash_book(p_from date default null, p_to date default null)
returns table (
  id text, date date, source text, reference text, category text, job_order text,
  party text, description text, cash_in text, cash_out text, balance text,
  cash_in_value numeric, cash_out_value numeric, balance_value numeric
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_opening numeric := 0;
begin
  if not public.is_finance() then
    raise exception 'Only administrators can see the cash book' using errcode = '42501';
  end if;
  select coalesce(nullif(regexp_replace(value, '[^0-9.-]', '', 'g'), '')::numeric, 0) into v_opening
  from public.settings where key = 'opening_cash_balance';
  v_opening := coalesce(v_opening, 0);
  if p_from is not null then
    v_opening := v_opening + coalesce((select sum(m.cash_in - m.cash_out) from public.cash_movements(null, p_from - 1) m), 0);
  end if;

  return query
  select (row_number() over w)::text,
         m.entry_date, m.source, m.reference, m.category, m.job_number, m.party, m.description,
         case when m.cash_in > 0 then public.money(m.cash_in) else '' end,
         case when m.cash_out > 0 then public.money(m.cash_out) else '' end,
         public.money(v_opening + sum(m.cash_in - m.cash_out) over w),
         m.cash_in, m.cash_out,
         v_opening + sum(m.cash_in - m.cash_out) over w
  from public.cash_movements(p_from, p_to) m
  window w as (order by m.entry_date, m.reference, m.source rows between unbounded preceding and current row)
  order by m.entry_date, m.reference, m.source;
end;
$$;

revoke all on function public.cash_book(date, date) from public, anon;
grant execute on function public.cash_book(date, date) to authenticated;

-- 4. Version --------------------------------------------------------------------------
create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261202000000'::text $$;
grant execute on function public.schema_version() to anon, authenticated;
