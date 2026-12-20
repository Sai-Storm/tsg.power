-- ============================================================================
-- Every notification also goes out by email
-- ============================================================================
--   * Emails are on for every account; each person can switch theirs off in
--     My profile, and the admin can switch all of them off in Settings > Email.
--   * The database itself asks the deliver-messages function to send, the
--     moment something is queued (pg_net), and retries every 5 minutes (pg_cron).
--     No key has to be pasted anywhere: the two share a random token.
--   * Two senders can never send the same email twice (messages are claimed).
--   * Admin: status, test email and "try again" for Settings > Email.

-- 1. On for everyone (only the first time, so a re-run keeps people's choices) ----
do $$
begin
  if (select column_default from information_schema.columns
      where table_schema = 'public' and table_name = 'profiles' and column_name = 'email_alerts') ilike 'false%' then
    update public.profiles set email_alerts = true where not email_alerts;
    alter table public.profiles alter column email_alerts set default true;
  end if;
end $$;

insert into public.settings (key, label, value) values
  ('notification_emails', 'Notification emails: on or off', 'on'),
  ('app_url', 'Address of the app (button in emails)', 'https://erp.tsgpower.workers.dev')
on conflict (key) do nothing;

-- Emails that waited in the queue before email worked are old news: never send them.
update public.outbound_messages set status = 'Failed', error = 'Not sent: too old'
where status = 'Queued' and created_at < now() - interval '1 day';

-- 2. Where to send from: private, only the function (service role) reads it -------
create table if not exists public.email_delivery_config (
  id boolean primary key default true check (id),
  function_url text,
  token text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
alter table public.email_delivery_config enable row level security;
revoke all on public.email_delivery_config from public, anon, authenticated;
grant select on public.email_delivery_config to service_role;
insert into public.email_delivery_config (id, function_url)
values (true, 'https://zvovtwehjwxxjwvvorrb.supabase.co/functions/v1/deliver-messages')
on conflict (id) do nothing;

do $$ begin create extension if not exists pg_net; exception when others then raise notice 'pg_net not available: %', sqlerrm; end $$;
do $$ begin create extension if not exists pg_cron; exception when others then raise notice 'pg_cron not available: %', sqlerrm; end $$;

-- Asks the function to send the queue. The request leaves after the save is
-- committed. A problem here must never stop the save itself.
create or replace function public.kick_email_delivery()
returns void language plpgsql security definer set search_path = public
as $$
declare c public.email_delivery_config;
begin
  -- Once per save is enough, however many people are notified.
  if current_setting('tsg.email_kicked', true) = txid_current()::text then return; end if;
  if to_regnamespace('net') is null then return; end if;
  select * into c from public.email_delivery_config;
  if coalesce(c.function_url, '') = '' then return; end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 60000)'
    using c.function_url, '{}'::jsonb, jsonb_build_object('Content-Type', 'application/json', 'x-tsg-token', c.token);
  perform set_config('tsg.email_kicked', txid_current()::text, true);
exception when others then
  raise warning 'Email delivery was not started: %', sqlerrm;
end;
$$;

create or replace function public.outbound_messages_kick()
returns trigger language plpgsql security definer set search_path = public
as $$ begin perform public.kick_email_delivery(); return null; end; $$;
drop trigger if exists trg_outbound_messages_kick on public.outbound_messages;
create trigger trg_outbound_messages_kick after insert on public.outbound_messages
  for each statement execute function public.outbound_messages_kick();

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('tsg-deliver-messages', '*/5 * * * *',
      $job$select public.kick_email_delivery() where exists (select 1 from public.outbound_messages where status = 'Queued' and channel = 'email')$job$);
  end if;
exception when others then
  raise notice 'pg_cron schedule skipped: %', sqlerrm;
end $$;

-- 3. The function takes messages with this: each message goes to one sender only.
--    A failed one is tried again after 10 minutes, 5 times at most.
alter table public.outbound_messages add column if not exists claimed_at timestamptz;
create or replace function public.claim_outbound_emails(p_limit integer default 50)
returns table (id uuid, recipient text, subject text, body text, attempts integer)
language plpgsql security definer set search_path = public
as $$
begin
  update public.outbound_messages m set status = 'Failed', error = coalesce(m.error, 'Not sent: too old')
  where m.status = 'Queued' and m.created_at < now() - interval '3 days';
  return query
  update public.outbound_messages m set claimed_at = now(), attempts = m.attempts + 1
  where m.id in (
    select q.id from public.outbound_messages q
    where q.status = 'Queued' and q.channel = 'email' and q.attempts < 5
      and (q.claimed_at is null or q.claimed_at < now() - interval '10 minutes')
    order by q.created_at limit least(greatest(p_limit, 1), 100) for update skip locked)
  returning m.id, m.recipient, m.subject, m.body, m.attempts;
end;
$$;

-- 4. Notification -> email --------------------------------------------------------
create or replace function public.queue_notification_delivery()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  p public.profiles;
  v_batch uuid := nullif(current_setting('tsg.delivery_batch', true), '')::uuid;
begin
  -- An admin broadcast queues its own emails.
  if coalesce(current_setting('tsg.skip_email', true), '') = 'on' then return new; end if;
  if exists (select 1 from public.settings where key = 'notification_emails' and lower(trim(value)) = 'off') then return new; end if;
  select * into p from public.profiles where id = new.user_id and is_active;
  if p.id is null then return new; end if;
  if p.email_alerts and coalesce(p.email, '') <> '' and p.email not ilike '%@tsg.local' then
    insert into public.outbound_messages (channel, recipient, subject, body, related_to, batch)
    values ('email', p.email, 'TSG Power: ' || new.title,
            coalesce(nullif(trim(new.details), ''), new.title)
              || case when new.image_url is not null then E'\n\nThere is a picture with this message: open Notifications in TSG Power to see it.' else '' end,
            new.related_to, v_batch);
  end if;
  return new;
end;
$$;

-- 5. Settings > Email ---------------------------------------------------------------
create or replace function public.email_status()
returns jsonb language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Only an administrator can see this.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'instant', to_regnamespace('net') is not null and exists (select 1 from public.email_delivery_config where coalesce(function_url, '') <> ''),
    'accounts', (select count(*) from public.profiles where is_active),
    'receiving', (select count(*) from public.profiles where is_active and email_alerts and coalesce(email, '') <> '' and email not ilike '%@tsg.local'),
    'queued', (select count(*) from public.outbound_messages where channel = 'email' and status = 'Queued'),
    'sent', (select count(*) from public.outbound_messages where channel = 'email' and status = 'Sent' and sent_at > now() - interval '7 days'),
    'failed', (select count(*) from public.outbound_messages where channel = 'email' and status = 'Failed' and created_at > now() - interval '3 days'),
    'error', (select m.error from public.outbound_messages m where m.channel = 'email' and m.error is not null and m.status <> 'Sent'
                and m.created_at > now() - interval '3 days' order by m.created_at desc limit 1));
end;
$$;

create or replace function public.send_test_email()
returns jsonb language plpgsql security definer set search_path = public
as $$
declare
  v_batch uuid := gen_random_uuid();
  p public.profiles;
begin
  if not public.is_admin() then raise exception 'Only an administrator can send a test email.' using errcode = '42501'; end if;
  select * into p from public.profiles where id = auth.uid();
  if coalesce(p.email, '') = '' or p.email ilike '%@tsg.local' then raise exception 'Your account has no email address to send to.'; end if;
  insert into public.outbound_messages (channel, recipient, subject, body, related_to, batch)
  values ('email', p.email, 'TSG Power: Test email', 'Email works. Notifications from TSG Power will arrive like this one.', 'Test email', v_batch);
  return jsonb_build_object('batch', v_batch, 'email', p.email);
end;
$$;

create or replace function public.retry_failed_emails()
returns integer language plpgsql security definer set search_path = public
as $$
declare n integer;
begin
  if not public.is_admin() then raise exception 'Only an administrator can do this.' using errcode = '42501'; end if;
  update public.outbound_messages set status = 'Queued', attempts = 0, claimed_at = null, error = null
  where channel = 'email' and status in ('Failed', 'Queued') and created_at > now() - interval '3 days'
    and error is not null and error <> 'Not sent: too old';
  get diagnostics n = row_count;
  if n > 0 then perform public.kick_email_delivery(); end if;
  return n;
end;
$$;

revoke all on function public.kick_email_delivery(), public.outbound_messages_kick(), public.claim_outbound_emails(integer) from public, anon, authenticated;
grant execute on function public.claim_outbound_emails(integer) to service_role;
revoke all on function public.email_status(), public.send_test_email(), public.retry_failed_emails() from public, anon;
grant execute on function public.email_status(), public.send_test_email(), public.retry_failed_emails() to authenticated;

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261231200000'::text $$;
grant execute on function public.schema_version() to anon, authenticated;

notify pgrst, 'reload schema';
