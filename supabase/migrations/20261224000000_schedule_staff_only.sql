-- ============================================================================
-- Team schedule shows staff only; "Admin", not "Administrator"
-- ============================================================================
-- Every account now has a staff record (20261223), so Admin accounts would
-- show up on the team schedule. The schedule lists Staff accounts (and staff
-- records without an account) only.
-- The two roles are Admin and Staff: an admin's staff record gets the
-- designation "Admin" (not "Administrator").
--
-- Idempotent: safe to run more than once.

do $$
declare
  v_def text;
  v_new text;
begin
  -- 1. Team schedule: leave Admin accounts out of the staff list.
  v_def := pg_get_functiondef('public.team_schedule(date, date)'::regprocedure);
  if v_def not like '%schedule: staff only%' then
    v_new := replace(v_def,
      $r$and lower(coalesce(s.status, 'active')) = 'active'$r$,
      $r$and lower(coalesce(s.status, 'active')) = 'active'
        -- schedule: staff only (Admin accounts are not scheduled)
        and not exists (select 1 from public.profiles p where p.id = s.profile_id and lower(p.role) = 'admin')$r$);
    if v_new = v_def then
      raise exception 'team_schedule patch did not apply';
    end if;
    execute v_new;
  end if;

end $$;

-- 2. Admin accounts: designation "Admin" ------------------------------------------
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
         -- an Admin account without a designation shows as "Admin"
         designation = case when lower(coalesce(new.role, '')) = 'admin' and coalesce(nullif(s.designation, ''), 'Administrator') = 'Administrator'
                            then 'Admin' else s.designation end,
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
  values (v_name, new.phone, new.email, case when lower(coalesce(new.role, '')) = 'admin' then 'Admin' end, v_status, new.id)
  on conflict (profile_id) do nothing;
  return new;
end;
$$;


update public.staff s set designation = 'Admin'
 where s.deleted_at is null
   and (s.designation = 'Administrator'
        or (coalesce(s.designation, '') = '' and exists (select 1 from public.profiles p where p.id = s.profile_id and lower(p.role) = 'admin')));

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261224000000'::text $$;
