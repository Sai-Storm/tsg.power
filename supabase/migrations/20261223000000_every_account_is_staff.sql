-- ============================================================================
-- Every account is a staff member
-- ============================================================================
-- Account management and Staff management are linked: creating an account
-- (Staff or Admin) automatically adds the person to Staff management, and
-- the two stay in step:
--   * name, phone and email edited on the account update the staff record;
--   * deactivating / reactivating the account marks the staff record
--     Inactive / Active;
--   * changing the role keeps the staff record (history, ID card, salary).
-- Existing accounts without a staff record get one now. Short names are
-- filled from the initials by the existing staff trigger.
--
-- Idempotent: safe to run more than once.

create or replace function public.sync_staff_from_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text := coalesce(nullif(trim(new.name), ''), nullif(new.username, ''), split_part(coalesce(new.email, ''), '@', 1), 'Staff');
  v_status text := case when coalesce(new.is_active, true) then 'Active' else 'Inactive' end;
begin
  -- 1. Already linked: keep the details in step.
  update public.staff s
     set name = v_name,
         phone = coalesce(new.phone, s.phone),
         email = coalesce(nullif(new.email, ''), s.email),
         status = v_status,
         updated_at = now()
   where s.profile_id = new.id and s.deleted_at is null;
  if found then
    return new;
  end if;

  -- 2. Link an existing staff record without an account, by email.
  update public.staff s
     set profile_id = new.id, email = coalesce(nullif(s.email, ''), new.email), status = v_status
   where s.id = (
     select x.id from public.staff x
     where x.profile_id is null and x.deleted_at is null
       and lower(coalesce(new.email, '')) <> '' and lower(coalesce(x.email, '')) = lower(new.email)
     order by x.created_at limit 1);
  if found then
    return new;
  end if;

  -- 3. ... or by name, when exactly one record has that name.
  update public.staff s
     set profile_id = new.id, email = coalesce(nullif(s.email, ''), new.email), status = v_status
   where s.id = (
     select x.id from public.staff x
     where x.profile_id is null and x.deleted_at is null
       and lower(trim(x.name)) = lower(trim(v_name))
       and (select count(*) from public.staff y
            where y.profile_id is null and y.deleted_at is null and lower(trim(y.name)) = lower(trim(v_name))) = 1
     limit 1);
  if found then
    return new;
  end if;

  -- 4. Otherwise add the person to Staff management.
  insert into public.staff (name, phone, email, designation, status, profile_id)
  values (v_name, new.phone, new.email, case when lower(coalesce(new.role, '')) = 'admin' then 'Administrator' end, v_status, new.id)
  on conflict (profile_id) do nothing;
  return new;
end;
$$;

drop trigger if exists trg_profiles_sync_staff on public.profiles;
create trigger trg_profiles_sync_staff
  after insert or update of role, name, email, phone, is_active on public.profiles
  for each row execute function public.sync_staff_from_profile();

-- Accounts that have no staff record yet.
do $$
declare r record;
begin
  for r in select p.id from public.profiles p
           where not exists (select 1 from public.staff s where s.profile_id = p.id and s.deleted_at is null)
  loop
    update public.profiles set name = name where id = r.id;  -- fires the sync above
  end loop;
end $$;

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261223000000'::text $$;
