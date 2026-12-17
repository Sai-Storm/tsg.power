-- ============================================================================
-- A new account's staff record is filled from the account.
-- ============================================================================
insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values
  ('00000000-0000-0000-0000-0000000000c6', 'aye.aye@test.local', '{"name":"Aye Aye Mon","role":"Staff","username":"ayeaye"}', '{"created_by_admin":true}')
on conflict do nothing;
update public.profiles set phone = '09 123 456' where id = '00000000-0000-0000-0000-0000000000c6';

select tests.eq('name, email, phone, short name, status and join date come from the account',
  (select name || ' / ' || email || ' / ' || phone || ' / ' || short_name || ' / ' || status || ' / ' || (join_date = current_date)
     from public.staff where profile_id = '00000000-0000-0000-0000-0000000000c6'),
  'Aye Aye Mon / aye.aye@test.local / 09 123 456 / AAM / Active / true');
select tests.eq('linked staff records have no missing join date',
  (select count(*) from public.staff s join public.profiles p on p.id = s.profile_id where s.deleted_at is null and s.join_date is null), 0::bigint);

select tests.ok('schema version', public.schema_version() >= '20261225000000');
