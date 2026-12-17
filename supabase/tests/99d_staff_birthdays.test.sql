-- ============================================================================
-- Date of birth, age and birthday cards (admin a1, staff b1 "Staff One", b2).
-- ============================================================================
create temp table bday as select
  (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b1') as s1,
  (select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b2') as s2;
grant select on bday to authenticated;

-- Helpers
select tests.eq('age counts whole years', public.age_on(date '2000-06-15', date '2026-06-14'), 25);
select tests.eq('age goes up on the birthday', public.age_on(date '2000-06-15', date '2026-06-15'), 26);
select tests.eq('29 Feb birthday is on 28 Feb in a normal year', public.birthday_in_year(date '2004-02-29', 2027), date '2027-02-28');
select tests.eq('29 Feb birthday stays in a leap year', public.birthday_in_year(date '2004-02-29', 2028), date '2028-02-29');

-- Validation
select tests.throws('date of birth cannot be in the future',
  $q$update public.staff set date_of_birth = public.myanmar_today() + 1 where id = (select s2 from bday)$q$, 'future');

-- Staff One's birthday is today (30 years ago); Staff Two's is tomorrow
update public.staff set date_of_birth = (public.myanmar_today() - interval '30 years')::date where id = (select s1 from bday);
update public.staff set date_of_birth = (public.myanmar_today() + 1 - interval '25 years')::date where id = (select s2 from bday);
delete from public.notifications;

-- Age is visible to the admin and the person only
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.eq('admin sees the age', (select age from public.v_staff where id = (select s1 from bday)), 30);
reset role;
select tests.login('00000000-0000-0000-0000-0000000000b2');
set role authenticated;
select tests.eq('colleagues do not see the date of birth or age',
  (select coalesce(date_of_birth::text, 'hidden') || ' / ' || coalesce(age::text, 'hidden') from public.v_staff where id = (select s1 from bday)), 'hidden / hidden');
select tests.eq('people see their own age', (select age from public.v_staff where id = (select s2 from bday)), 24);

-- Opening the app creates today's card and tells everyone
select tests.eq('today''s birthday card is created for Staff One only',
  (select string_agg(c ->> 'name', ', ') from jsonb_array_elements(public.todays_birthdays()) c), 'Staff One');
select tests.eq('the card is not created twice', jsonb_array_length(public.todays_birthdays()), 1);
reset role;
select tests.eq('one card in the table', (select count(*) from public.birthday_cards), 1::bigint);
select tests.ok('the birthday person gets the Burmese greeting',
  exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000000b1' and title = '🎂 မွေးနေ့မှာ ပျော်ရွှင်ပါစေ။ Staff One'));
select tests.ok('everyone else is told once',
  (select count(*) from public.notifications where title = '🎉 Today is Staff One''s birthday' and user_id = '00000000-0000-0000-0000-0000000000b2') = 1
  and (select count(*) from public.notifications where title = '🎉 Today is Staff One''s birthday' and user_id = '00000000-0000-0000-0000-0000000000a1') = 1
  and not exists (select 1 from public.notifications where title like '🎉 Today is%' and user_id = '00000000-0000-0000-0000-0000000000b1'));
select tests.eq('the daily job finds nothing new later', public.create_birthday_cards(), 0);

select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.eq('the birthday person sees it as their card', (public.todays_birthdays() -> 0 ->> 'is_me'), 'true');
select tests.throws('staff cannot make cards for others', $q$select public.staff_birthday_card((select s2 from bday))$q$, 'Only the admin');
select tests.throws('staff cannot read the cards table', $q$select count(*) from public.birthday_cards$q$, 'permission denied');
reset role;

-- Admin: a card for anyone
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.eq('admin can make a card for any staff member',
  (select (c ->> 'name') || ' / ' || (c ->> 'age') from (select public.staff_birthday_card((select s2 from bday)) c) x), 'Staff Two / 24');

-- Saving from the staff form, as the app does (update ... returning the readable columns)
update public.staff set date_of_birth = date '1995-03-10' where id = (select s2 from bday)
  returning id, employee_id, name, short_name, phone, email, designation, join_date, status, profile_id, created_at, updated_at;
select tests.eq('the saved date of birth shows in v_staff',
  (select date_of_birth from public.v_staff where id = (select s2 from bday)), date '1995-03-10');
select tests.throws('the date of birth cannot be read straight from the staff table',
  $q$select date_of_birth from public.staff limit 1$q$, 'permission denied');
reset role;

select tests.eq('schema version', public.schema_version(), '20261227000000');
