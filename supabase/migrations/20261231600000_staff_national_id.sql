-- ============================================================================
-- National ID card pictures (front and back) for every staff member.
--   * Kept in a private storage bucket, one folder per staff member
--     (staff-documents/<staff id>/...). Only the person and the admin can open,
--     add or remove them; other staff, finance and visitors cannot.
--   * public.staff keeps the two file paths. They are read through v_staff
--     (only for the admin and the person) and saved with set_national_id().
-- ============================================================================

-- 1. Columns ---------------------------------------------------------------------
alter table public.staff add column if not exists national_id_front text;
alter table public.staff add column if not exists national_id_back text;
alter table public.staff add column if not exists national_id_updated_at timestamptz;

-- 2. Who may handle a file in staff-documents/<staff id>/... -------------------------
create or replace function public.can_manage_staff_document(p_name text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.is_admin() or exists (
    select 1 from public.staff s
    where s.deleted_at is null and s.profile_id = auth.uid()
      and s.id::text = split_part(coalesce(p_name, ''), '/', 1));
$$;
revoke all on function public.can_manage_staff_document(text) from public, anon;
grant execute on function public.can_manage_staff_document(text) to authenticated;

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public) values ('staff-documents', 'staff-documents', false)
    on conflict (id) do update set public = false;
    execute 'drop policy if exists staff_documents_read on storage.objects';
    execute 'create policy staff_documents_read on storage.objects for select to authenticated using (bucket_id = ''staff-documents'' and public.can_manage_staff_document(name))';
    execute 'drop policy if exists staff_documents_insert on storage.objects';
    execute 'create policy staff_documents_insert on storage.objects for insert to authenticated with check (bucket_id = ''staff-documents'' and public.can_manage_staff_document(name))';
    execute 'drop policy if exists staff_documents_update on storage.objects';
    execute 'create policy staff_documents_update on storage.objects for update to authenticated using (bucket_id = ''staff-documents'' and public.can_manage_staff_document(name))';
    execute 'drop policy if exists staff_documents_delete on storage.objects';
    execute 'create policy staff_documents_delete on storage.objects for delete to authenticated using (bucket_id = ''staff-documents'' and public.can_manage_staff_document(name))';
  end if;
end $$;

-- 3. Save one side (front or back). Returns the old file path so the app can
--    delete the old picture. p_path null removes the picture. -------------------------
create or replace function public.set_national_id(p_staff uuid, p_side text, p_path text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_row public.staff;
  v_old text;
  v_path text := nullif(trim(coalesce(p_path, '')), '');
begin
  select * into v_row from public.staff where id = p_staff and deleted_at is null for update;
  if not found then raise exception 'Staff member not found'; end if;
  if not (public.is_admin() or v_row.profile_id = auth.uid()) then
    raise exception 'Only the staff member or the administrator can change the ID card pictures' using errcode = '42501';
  end if;
  if p_side not in ('front', 'back') then raise exception 'Choose the front or the back of the card'; end if;
  if v_path is not null and (split_part(v_path, '/', 1) <> p_staff::text or v_path like '%..%') then
    raise exception 'The picture is not in this staff member''s folder';
  end if;
  v_old := case when p_side = 'front' then v_row.national_id_front else v_row.national_id_back end;
  update public.staff set
    national_id_front = case when p_side = 'front' then v_path else national_id_front end,
    national_id_back = case when p_side = 'back' then v_path else national_id_back end,
    national_id_updated_at = now(),
    updated_at = now()
  where id = p_staff
  returning * into v_row;
  return jsonb_build_object('front', v_row.national_id_front, 'back', v_row.national_id_back,
    'updated_at', v_row.national_id_updated_at, 'old_path', case when v_old is distinct from v_path then v_old end);
end;
$$;
revoke all on function public.set_national_id(uuid, text, text) from public, anon;
grant execute on function public.set_national_id(uuid, text, text) to authenticated;

-- 4. v_staff: the paths and a short status, only for the admin and the person ------
create or replace view public.v_staff as
select s.id,
  case when public.is_admin() or s.profile_id = auth.uid() then s.employee_id end as employee_id,
  s.name,
  case when public.is_admin() or s.profile_id = auth.uid() then s.phone end as phone,
  case when public.is_admin() or s.profile_id = auth.uid() then s.email end as email,
  s.designation,
  case when public.is_admin() or s.profile_id = auth.uid() then s.join_date end as join_date,
  case when public.is_admin() then s.salary else null::numeric end as salary,
  s.status,
  case when public.is_admin() or s.profile_id = auth.uid() then s.profile_id end as profile_id,
  s.created_at,
  s.updated_at,
  s.deleted_at,
  case when public.is_admin() then s.deleted_by end as deleted_by,
  s.name as staff_member,
  case when public.is_admin() or s.profile_id = auth.uid() then (
    select count(*) from public.jobs j
    where j.deleted_at is null
      and (j.assigned_to = s.id or j.team_leader = s.id or coalesce(j.assigned_employees, '[]'::jsonb) ? s.id::text)
      and lower(j.status) <> all (array['completed', 'cancelled', 'closed - paid', 'closed - pending payment'])
  ) end as active_jobs,
  s.short_name,
  case when public.is_admin() or s.profile_id = auth.uid() then s.blood_group end as blood_group,
  case when public.is_admin() or s.profile_id = auth.uid() then s.emergency_contact end as emergency_contact,
  case when public.is_admin() or s.profile_id = auth.uid() then s.date_of_birth end as date_of_birth,
  case when public.is_admin() or s.profile_id = auth.uid() then public.age_on(s.date_of_birth) end as age,
  s.reports_to,
  (select l.name from public.staff l where l.id = s.reports_to) as team_leader_name,
  coalesce((select p.role from public.profiles p where p.id = s.profile_id), 'Staff') as account_role,
  case when public.is_admin() or s.profile_id = auth.uid() then s.national_id_front end as national_id_front,
  case when public.is_admin() or s.profile_id = auth.uid() then s.national_id_back end as national_id_back,
  case when public.is_admin() or s.profile_id = auth.uid() then s.national_id_updated_at end as national_id_updated_at,
  case when public.is_admin() or s.profile_id = auth.uid() then
    case when s.national_id_front is not null and s.national_id_back is not null then 'Front & back'
         when s.national_id_front is not null then 'Back missing'
         when s.national_id_back is not null then 'Front missing'
         else 'Not stored' end
  end as national_id
from public.staff s
where s.deleted_at is null and (public.is_admin() or public.is_staff());

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261231600000'::text $$;
grant execute on function public.schema_version() to anon, authenticated;

notify pgrst, 'reload schema';
