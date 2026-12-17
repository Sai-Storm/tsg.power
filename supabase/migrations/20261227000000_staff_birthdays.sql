-- ============================================================================
-- Staff date of birth, age and automatic birthday cards
-- ============================================================================
-- 1. staff.date_of_birth (set by the admin in Staff management). The age is
--    worked out from it; both are shown only to the admin and the person.
-- 2. On a staff member's birthday (Myanmar time) a birthday card is created
--    once (birthday_cards) and everyone is notified; the person gets their own
--    greeting. 29 February birthdays are celebrated on 28 February in other
--    years. Runs from pg_cron just after midnight when available, and whenever
--    someone opens the app (todays_birthdays), so it never depends on one.
-- ============================================================================

alter table public.staff add column if not exists date_of_birth date;

create or replace function public.myanmar_today()
returns date language sql stable as $$ select (now() at time zone 'Asia/Yangon')::date $$;

create or replace function public.age_on(p_birth date, p_day date default null)
returns integer language sql stable as $$
  select case when p_birth is null then null
              else date_part('year', age(coalesce(p_day, public.myanmar_today()), p_birth))::integer end;
$$;

-- The birthday in a given year (29 Feb -> 28 Feb when the year has no 29 Feb).
create or replace function public.birthday_in_year(p_birth date, p_year integer)
returns date language sql immutable as $$
  select case when p_birth is null then null
              when extract(month from p_birth) = 2 and extract(day from p_birth) = 29
                   and not (p_year % 4 = 0 and (p_year % 100 <> 0 or p_year % 400 = 0))
                then make_date(p_year, 2, 28)
              else make_date(p_year, extract(month from p_birth)::int, extract(day from p_birth)::int) end;
$$;

create or replace function public.check_staff_birth_date()
returns trigger language plpgsql as $$
begin
  if new.date_of_birth is not null then
    if new.date_of_birth > public.myanmar_today() then raise exception 'The date of birth cannot be in the future.'; end if;
    if new.date_of_birth < date '1900-01-01' then raise exception 'Check the date of birth: it is before 1900.'; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_staff_birth_date on public.staff;
create trigger trg_staff_birth_date before insert or update of date_of_birth on public.staff
  for each row execute function public.check_staff_birth_date();

-- v_staff: same as before plus date of birth and age (admin or the person only).
create or replace view public.v_staff
with (security_invoker = false) as
select
  s.id, s.employee_id, s.name, s.phone, s.email, s.designation, s.join_date,
  case when public.is_admin() then s.salary end as salary,
  s.status, s.profile_id, s.created_at, s.updated_at, s.deleted_at, s.deleted_by,
  s.name as staff_member,
  (
    select count(*) from public.jobs j
    where j.deleted_at is null
      and (j.assigned_to = s.id or j.team_leader = s.id or coalesce(j.assigned_employees, '[]'::jsonb) ? (s.id::text))
      and lower(j.status) not in ('completed', 'cancelled', 'closed - paid', 'closed - pending payment')
  ) as active_jobs,
  s.short_name,
  case when public.is_admin() or s.profile_id = auth.uid() then s.blood_group end as blood_group,
  case when public.is_admin() or s.profile_id = auth.uid() then s.emergency_contact end as emergency_contact,
  case when public.is_admin() or s.profile_id = auth.uid() then s.date_of_birth end as date_of_birth,
  case when public.is_admin() or s.profile_id = auth.uid() then public.age_on(s.date_of_birth) end as age
from public.staff s
where s.deleted_at is null
  and (public.is_admin() or public.is_staff());

-- Birthday cards: one per person per year.
create table if not exists public.birthday_cards (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.staff(id) on delete cascade,
  year integer not null,
  birthday date not null,
  name text not null,
  created_at timestamptz not null default now(),
  unique (staff_id, year)
);
alter table public.birthday_cards enable row level security;
revoke all on public.birthday_cards from anon, authenticated;

create or replace function public.birthday_card_json(p_card public.birthday_cards)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', p_card.id, 'staff_id', p_card.staff_id, 'name', p_card.name, 'birthday', p_card.birthday,
    'designation', s.designation,
    'avatar', p.avatar,
    'is_me', s.profile_id is not null and s.profile_id = auth.uid())
  from public.staff s left join public.profiles p on p.id = s.profile_id
  where s.id = p_card.staff_id;
$$;

-- Creates today's cards (once) and tells everyone. Safe to call any time.
create or replace function public.create_birthday_cards()
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_today date := public.myanmar_today();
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
    -- The person
    if v_profile is not null then
      insert into public.notifications (user_id, title, details, related_to)
      values (v_profile, '🎂 မွေးနေ့မှာ ပျော်ရွှင်ပါစေ။ ' || v_card.name,
              'Happy birthday from TSG Power Family! Your birthday card is on the dashboard.', 'Birthday');
    end if;
    -- Everyone else
    insert into public.notifications (user_id, title, details, related_to)
    select p.id, '🎉 Today is ' || v_card.name || '''s birthday',
           'Open the dashboard to see the birthday card and send your wishes.', 'Birthday'
    from public.profiles p
    where p.is_active and p.id is distinct from v_profile;
  end loop;
  return v_new;
end;
$$;

-- Today's birthday cards, for the dashboard. Also creates them if the daily
-- job has not run yet.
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
                   where c.birthday = public.myanmar_today()), '[]'::jsonb);
end;
$$;

-- Admin: a birthday card for anyone, any day (Staff management > Birthday card).
create or replace function public.staff_birthday_card(p_staff uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_staff public.staff;
begin
  if not public.is_admin() then raise exception 'Only the admin can make birthday cards for others.' using errcode = '42501'; end if;
  select * into v_staff from public.staff where id = p_staff and deleted_at is null;
  if v_staff.id is null then raise exception 'Staff member not found.'; end if;
  return jsonb_build_object('staff_id', v_staff.id, 'name', v_staff.name, 'designation', v_staff.designation,
    'avatar', (select avatar from public.profiles where id = v_staff.profile_id),
    'birthday', public.birthday_in_year(v_staff.date_of_birth, extract(year from public.myanmar_today())::int),
    'age', public.age_on(v_staff.date_of_birth));
end;
$$;

revoke all on function public.create_birthday_cards(), public.todays_birthdays(), public.staff_birthday_card(uuid),
  public.birthday_card_json(public.birthday_cards) from public, anon;
grant execute on function public.todays_birthdays(), public.staff_birthday_card(uuid) to authenticated;
grant execute on function public.age_on(date, date), public.birthday_in_year(date, integer), public.myanmar_today() to authenticated;

-- Daily at 00:05 Myanmar time (17:35 UTC) when pg_cron is installed.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('tsg-birthday-cards', '35 17 * * *', 'select public.create_birthday_cards()');
  end if;
exception when others then
  raise notice 'pg_cron schedule skipped: %', sqlerrm;
end $$;

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261227000000'::text $$;
