-- ============================================================================
-- Birthday cards: private to the birthday person, wording set by the admin
-- ============================================================================
-- 1. A birthday is shown only in the birthday person's own account: no more
--    "Today is X's birthday" notifications or dashboard banners for everyone
--    else (admins included). todays_birthdays() returns only the caller's card.
-- 2. The card's wording and look are settings the admin can change in
--    Settings > Birthday card (read by everyone, changed by the admin only).
-- ============================================================================

insert into public.settings (key, label, value) values
  ('birthday_header', 'Birthday card: company line', 'TSG POWER ENGINEERING'),
  ('birthday_greeting', 'Birthday card: greeting', '🎉 မွေးနေ့မှာ ပျော်ရွှင်ပါစေ။'),
  ('birthday_wishes', 'Birthday card: wishes (one paragraph per line)',
   'ကျန်းမာချမ်းသာပြီး စိတ်၏ချမ်းသာခြင်း၊ ကိုယ်၏ကျန်းမာခြင်းနှင့် ပြည့်စုံပါစေ။ လုပ်ငန်းဆောင်တာများ အောင်မြင်တိုးတက်ပြီး ရည်မှန်းချက်များအားလုံး ပြည့်ဝပါစေ။' || chr(10) ||
   'ပျော်ရွှင်စရာကောင်းတဲ့ မွေးနေ့လေး ဖြစ်ပါစေလို့ ဆုမွန်ကောင်းတောင်းပေးလိုက်ပါတယ်။'),
  ('birthday_sign_off', 'Birthday card: sign-off', 'With Best Wishes,'),
  ('birthday_signature', 'Birthday card: signed by', 'TSG Power Family ❤️'),
  ('birthday_theme', 'Birthday card: colour theme', 'navy'),
  ('birthday_show_photo', 'Birthday card: show the profile photo', 'yes'),
  ('birthday_show_designation', 'Birthday card: show the job title', 'yes'),
  ('birthday_show_decorations', 'Birthday card: balloons and confetti', 'yes')
on conflict (key) do nothing;

create or replace function public.birthday_setting(p_key text, p_default text)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select nullif(trim(value), '') from public.settings where key = p_key), p_default);
$$;

-- Creates today's cards (once) and tells only the birthday person.
create or replace function public.create_birthday_cards()
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_today date := public.myanmar_today();
  v_greeting text := public.birthday_setting('birthday_greeting', '🎉 မွေးနေ့မှာ ပျော်ရွှင်ပါစေ။');
  v_card public.birthday_cards;
  v_profile uuid;
  v_new integer := 0;
begin
  for v_card in
    insert into public.birthday_cards (staff_id, year, birthday, name)
    select s.id, extract(year from v_today)::int, v_today, s.name
    from public.staff s
    where s.deleted_at is null and lower(coalesce(s.status, 'active')) = 'active'
      and s.date_of_birth is not null
      and public.birthday_in_year(s.date_of_birth, extract(year from v_today)::int) = v_today
    on conflict (staff_id, year) do nothing
    returning *
  loop
    v_new := v_new + 1;
    select profile_id into v_profile from public.staff where id = v_card.staff_id;
    if v_profile is not null then
      insert into public.notifications (user_id, title, details, related_to)
      values (v_profile, v_greeting || ' ' || v_card.name || ' 🎂',
              'Your birthday card is waiting on the dashboard. Download it or share it with your family and friends.', 'Birthday');
    end if;
  end loop;
  return v_new;
end;
$$;

-- The signed-in person's own birthday card today (empty on other days).
create or replace function public.todays_birthdays()
returns jsonb
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform public.create_birthday_cards();
  return coalesce((select jsonb_agg(public.birthday_card_json(c) order by c.name)
                   from public.birthday_cards c
                   join public.staff s on s.id = c.staff_id and s.deleted_at is null
                   where c.birthday = public.myanmar_today() and s.profile_id = auth.uid()), '[]'::jsonb);
end;
$$;

revoke all on function public.birthday_setting(text, text) from public, anon, authenticated;
revoke all on function public.create_birthday_cards(), public.todays_birthdays() from public, anon;
grant execute on function public.todays_birthdays() to authenticated;

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261228000000'::text $$;
