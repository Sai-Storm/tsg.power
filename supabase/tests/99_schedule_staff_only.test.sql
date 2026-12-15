-- ============================================================================
-- Team schedule lists staff only; admin staff records say "Admin".
-- ============================================================================
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
create temp table sched as select public.team_schedule(current_date, current_date) as t;
reset role;
select tests.ok('the admin is not on the team schedule',
  not exists (select 1 from jsonb_array_elements((select t from sched)->'staff') x
              where (x->>'id')::uuid in (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000a1')));
select tests.ok('staff are on the team schedule',
  exists (select 1 from jsonb_array_elements((select t from sched)->'staff') x
          where (x->>'id')::uuid = (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b1')));
select tests.ok('staff records without an account are still scheduled',
  exists (select 1 from jsonb_array_elements((select t from sched)->'staff') x where x->>'name' = 'Soe Oo'));

-- a new Admin account gets the designation "Admin"
insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values
  ('00000000-0000-0000-0000-0000000000c7', 'boss@test.local', '{"name":"New Boss","role":"Admin","username":"boss"}', '{"created_by_admin":true}')
on conflict do nothing;
insert into public.profiles (id, email, username, name, role) values
  ('00000000-0000-0000-0000-0000000000c7', 'boss@test.local', 'boss', 'New Boss', 'Admin')
on conflict (id) do nothing;
-- accounts start as Staff; the admin role is then set (as the admin-users function does)
update public.profiles set role = 'Admin' where id = '00000000-0000-0000-0000-0000000000c7';
select tests.eq('admin staff record says Admin',
  (select designation from public.staff where profile_id = '00000000-0000-0000-0000-0000000000c7'), 'Admin');
select tests.eq('no "Administrator" designations', (select count(*) from public.staff where designation = 'Administrator'), 0::bigint);

select tests.ok('schema version', public.schema_version() >= '20261224000000');
