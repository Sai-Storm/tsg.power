-- ============================================================================
-- Staff records filled from the account
-- ============================================================================
-- When an account is created, its staff record carries everything the
-- account already knows, so nothing is typed twice in Staff management:
-- name, email, phone, short name (initials), status, "Admin" as the
-- designation for admins, and the join date (the day the account was
-- created). Existing linked staff records get missing phone, email and join
-- date filled in from their account.
-- Name, email and phone stay managed in Account management.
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
         -- an Admin account without a designation shows as "Admin"
         designation = case when lower(coalesce(new.role, '')) = 'admin' and coalesce(nullif(s.designation, ''), 'Administrator') = 'Administrator'
                            then 'Admin' else s.designation end,
         join_date = coalesce(s.join_date, new.created_at::date),
         updated_at = now()
   where s.profile_id = new.id and s.deleted_at is null;
  if found then
    return new;
  end if;

  -- 2. Link an existing staff record without an account, by email.
  update public.staff s
     set profile_id = new.id, email = coalesce(nullif(s.email, ''), new.email), phone = coalesce(nullif(s.phone, ''), new.phone),
         join_date = coalesce(s.join_date, new.created_at::date), status = v_status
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
     set profile_id = new.id, email = coalesce(nullif(s.email, ''), new.email), phone = coalesce(nullif(s.phone, ''), new.phone),
         join_date = coalesce(s.join_date, new.created_at::date), status = v_status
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
  insert into public.staff (name, phone, email, designation, status, profile_id, join_date)
  values (v_name, new.phone, new.email, case when lower(coalesce(new.role, '')) = 'admin' then 'Admin' end, v_status, new.id,
          coalesce(new.created_at, now())::date)
  on conflict (profile_id) do nothing;
  return new;
end;
$$;

update public.staff s
   set phone = coalesce(nullif(s.phone, ''), p.phone),
       email = coalesce(nullif(s.email, ''), p.email),
       join_date = coalesce(s.join_date, p.created_at::date)
  from public.profiles p
 where p.id = s.profile_id and s.deleted_at is null
   and (nullif(s.phone, '') is null or nullif(s.email, '') is null or s.join_date is null);

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261225000000'::text $$;
