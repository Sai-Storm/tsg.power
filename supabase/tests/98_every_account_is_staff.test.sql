-- ============================================================================
-- Account management and Staff management are linked.
-- Runs after 97_ (admin a1, staff b1 "Staff One", b2 "Staff Two").
-- ============================================================================
select tests.ok('the admin account is in Staff management too',
  exists (select 1 from public.staff where profile_id = '00000000-0000-0000-0000-0000000000a1' and deleted_at is null));
select tests.eq('every account has exactly one staff record',
  (select count(*) from public.profiles p where (select count(*) from public.staff s where s.profile_id = p.id and s.deleted_at is null) <> 1), 0::bigint);

-- A new account is added to Staff management automatically
insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values
  ('00000000-0000-0000-0000-0000000000c9', 'new.person@test.local', '{"name":"Ngwe Phyo","role":"Staff","username":"ngwe"}', '{"created_by_admin":true}')
on conflict do nothing;
insert into public.profiles (id, email, username, name, role, phone) values
  ('00000000-0000-0000-0000-0000000000c9', 'new.person@test.local', 'ngwe', 'Ngwe Phyo', 'Staff', '09 555')
on conflict (id) do nothing;
select tests.eq('a new account appears in Staff management',
  (select name || ' / ' || email || ' / ' || status from public.staff where profile_id = '00000000-0000-0000-0000-0000000000c9'),
  'Ngwe Phyo / new.person@test.local / Active');
select tests.eq('with a short name from the initials',
  (select short_name from public.staff where profile_id = '00000000-0000-0000-0000-0000000000c9'), 'NP');

-- Changes on the account follow to the staff record
update public.profiles set name = 'Ngwe Phyo Aung', phone = '09 777' where id = '00000000-0000-0000-0000-0000000000c9';
select tests.eq('name and phone follow the account',
  (select name || ' / ' || phone from public.staff where profile_id = '00000000-0000-0000-0000-0000000000c9'), 'Ngwe Phyo Aung / 09 777');
update public.profiles set is_active = false where id = '00000000-0000-0000-0000-0000000000c9';
select tests.eq('deactivating the account makes the staff member inactive',
  (select status from public.staff where profile_id = '00000000-0000-0000-0000-0000000000c9'), 'Inactive');
update public.profiles set is_active = true, role = 'Admin' where id = '00000000-0000-0000-0000-0000000000c9';
select tests.eq('changing the role keeps the staff record and reactivates it',
  (select count(*) || ' ' || max(status) from public.staff where profile_id = '00000000-0000-0000-0000-0000000000c9'), '1 Active');

-- An existing staff record without an account is linked, not duplicated
insert into public.staff (id, name, email) values ('00000000-0000-0000-0000-00000000ab98', 'Kyaw Kyaw', 'kyaw@test.local');
insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values
  ('00000000-0000-0000-0000-0000000000c8', 'kyaw@test.local', '{"name":"Kyaw Kyaw","role":"Staff","username":"kyaw"}', '{"created_by_admin":true}')
on conflict do nothing;
insert into public.profiles (id, email, username, name, role) values
  ('00000000-0000-0000-0000-0000000000c8', 'kyaw@test.local', 'kyaw', 'Kyaw Kyaw', 'Staff')
on conflict (id) do nothing;
select tests.eq('the existing staff record is linked to the new account',
  (select profile_id from public.staff where id = '00000000-0000-0000-0000-00000000ab98'), '00000000-0000-0000-0000-0000000000c8'::uuid);
select tests.eq('no duplicate staff record', (select count(*) from public.staff where lower(email) = 'kyaw@test.local' and deleted_at is null), 1::bigint);

select tests.ok('schema version', public.schema_version() >= '20261223000000');
