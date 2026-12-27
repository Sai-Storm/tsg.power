-- ============================================================================
-- Old numbers can be entered again after an undo or a delete: a number is
-- unique among the records in use, not among those in the recycle bin.
-- Staff can keep their old employee ID. Safe to run more than once.
-- ============================================================================
alter table public.jobs drop constraint if exists jobs_number_key;
alter table public.service_reports drop constraint if exists service_reports_number_key;
alter table public.invoices drop constraint if exists invoices_number_key;
alter table public.staff drop constraint if exists staff_employee_id_key;
create unique index if not exists jobs_number_live_uq on public.jobs (number) where deleted_at is null;
create unique index if not exists service_reports_number_live_uq on public.service_reports (number) where deleted_at is null;
create unique index if not exists invoices_number_live_uq on public.invoices (number) where deleted_at is null;
create unique index if not exists staff_employee_id_live_uq on public.staff (employee_id) where deleted_at is null;

-- A new employee ID skips the ones typed in from the old records.
create or replace function public.set_staff_employee_id()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.employee_id is null or new.employee_id = '' then
    loop
      new.employee_id := public.next_document_number('staff', 'ST-', 4);
      exit when not exists (select 1 from public.staff where employee_id = new.employee_id);
    end loop;
  end if;
  return new;
end;
$$;

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261231980000'::text $$;
grant execute on function public.schema_version() to anon, authenticated;

notify pgrst, 'reload schema';
