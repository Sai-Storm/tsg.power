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

-- Opening the app creates today's card; only the birthday person sees it
select tests.eq('colleagues do not see someone else''s birthday card', jsonb_array_length(public.todays_birthdays()), 0);
reset role;
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.eq('the admin does not see staff birthday cards either', jsonb_array_length(public.todays_birthdays()), 0);
reset role;
select tests.eq('one card in the table', (select count(*) from public.birthday_cards), 1::bigint);
select tests.ok('the birthday person gets the Burmese greeting',
  exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000000b1' and title = '🎉 မွေးနေ့မှာ ပျော်ရွှင်ပါစေ။ Staff One 🎂'));
select tests.eq('no one else is told about the birthday',
  (select count(*) from public.notifications where related_to = 'Birthday' and user_id <> '00000000-0000-0000-0000-0000000000b1'), 0::bigint);
select tests.eq('the daily job finds nothing new later', public.create_birthday_cards(), 0);

select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.eq('the birthday person sees their own card', (select string_agg((c ->> 'name') || ':' || (c ->> 'is_me'), ', ') from jsonb_array_elements(public.todays_birthdays()) c), 'Staff One:true');
select tests.eq('the card is not created twice', jsonb_array_length(public.todays_birthdays()), 1);
select tests.eq('everyone can read the birthday card wording', (select value from public.settings where key = 'birthday_signature'), 'TSG Power Family ❤️');
select tests.throws('staff cannot change the birthday card wording',
  $q$do $d$ begin update public.settings set value = 'x' where key = 'birthday_greeting'; if not found then raise exception 'permission denied (no rows)'; end if; end $d$$q$, 'permission denied');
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

-- The admin's own wording is used for the next birthday greeting
update public.settings set value = 'Happy birthday,' where key = 'birthday_greeting';
update public.staff set date_of_birth = (public.myanmar_today() - interval '40 years')::date
  where profile_id = '00000000-0000-0000-0000-0000000000a1';
select tests.eq('a new card uses the admin''s greeting', public.create_birthday_cards(), 1);
select tests.ok('the admin is greeted on her own birthday',
  exists (select 1 from public.notifications where user_id = '00000000-0000-0000-0000-0000000000a1' and title = 'Happy birthday, Test Admin 🎂'));
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.eq('the admin sees only her own card', (select string_agg(c ->> 'name', ', ') from jsonb_array_elements(public.todays_birthdays()) c), 'Test Admin');
reset role;

select tests.ok('schema version', public.schema_version() >= '20261228000000');
