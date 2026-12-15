-- ============================================================================
-- Telegram: one-click connect, and admin notifications by Telegram
-- ============================================================================
--   * "Connect Telegram" on My profile: the app makes a one-time code, the
--     person opens the bot with it, and the telegram-webhook function stores
--     their chat. No more looking up chat IDs.
--   * The admin's "Send notification" can go in the app, by Telegram, or both,
--     and reports how many people Telegram reaches and what was delivered.
--   * Telegram messages are sent as HTML with the text escaped, so titles with
--     _ or * no longer break delivery.

alter table public.profiles add column if not exists telegram_username text;
alter table public.profiles add column if not exists telegram_linked_at timestamptz;

create table if not exists public.telegram_link_codes (
  code text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.telegram_link_codes enable row level security; -- no policies: functions only

alter table public.outbound_messages add column if not exists batch uuid;
alter table public.outbound_messages add column if not exists parse_mode text;
create index if not exists idx_outbound_batch on public.outbound_messages(batch) where batch is not null;

create or replace function public.tg_html(p_text text)
returns text language sql immutable as $$
  select replace(replace(replace(coalesce(p_text, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;')
$$;

-- Notifications reach Telegram as escaped HTML; an admin broadcast tags its
-- messages with a batch, and can leave Telegram out.
create or replace function public.queue_notification_delivery()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  p public.profiles;
  v_batch uuid := nullif(current_setting('tsg.delivery_batch', true), '')::uuid;
  v_skip_telegram boolean := coalesce(current_setting('tsg.skip_telegram', true), '') = 'on';
begin
  select * into p from public.profiles where id = new.user_id and is_active;
  if p.id is null then return new; end if;
  if p.email_alerts and coalesce(p.email, '') <> '' then
    insert into public.outbound_messages (channel, recipient, subject, body, related_to, batch)
    values ('email', p.email, 'TSG Power: ' || new.title, coalesce(new.details, new.title), new.related_to, v_batch);
  end if;
  if not v_skip_telegram and coalesce(trim(p.telegram_chat_id), '') <> '' then
    insert into public.outbound_messages (channel, recipient, body, related_to, batch, parse_mode)
    values ('telegram', trim(p.telegram_chat_id),
            '<b>' || public.tg_html(new.title) || '</b>' || coalesce(E'\n' || public.tg_html(new.details), ''),
            new.related_to, v_batch, 'HTML');
  end if;
  return new;
end;
$$;

-- 1. Connect Telegram ---------------------------------------------------------
create or replace function public.telegram_link_code()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := replace(gen_random_uuid()::text, '-', '');
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  delete from public.telegram_link_codes where user_id = auth.uid() or expires_at < now();
  insert into public.telegram_link_codes (code, user_id, expires_at) values (v_code, auth.uid(), now() + interval '30 minutes');
  return jsonb_build_object(
    'code', v_code,
    'bot', (select nullif(value, '') from public.settings where key = 'telegram_bot_username'),
    'expires_at', now() + interval '30 minutes');
end;
$$;
revoke all on function public.telegram_link_code() from public, anon;
grant execute on function public.telegram_link_code() to authenticated;

-- Called by the telegram-webhook function (secret key) when someone opens the bot with a code.
create or replace function public.telegram_claim_link(p_code text, p_chat text, p_username text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_name text;
begin
  select user_id into v_user from public.telegram_link_codes where code = p_code and expires_at > now();
  if v_user is null then return null; end if;
  -- One Telegram chat belongs to one account.
  update public.profiles set telegram_chat_id = null, telegram_username = null, telegram_linked_at = null
  where telegram_chat_id = p_chat and id <> v_user;
  update public.profiles set telegram_chat_id = p_chat, telegram_username = nullif(p_username, ''), telegram_linked_at = now()
  where id = v_user returning name into v_name;
  delete from public.telegram_link_codes where user_id = v_user;
  return coalesce(v_name, 'your account');
end;
$$;
revoke all on function public.telegram_claim_link(text, text, text) from public, anon, authenticated;

create or replace function public.telegram_unlink_chat(p_chat text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare v_count integer;
begin
  update public.profiles set telegram_chat_id = null, telegram_username = null, telegram_linked_at = null where telegram_chat_id = p_chat;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.telegram_unlink_chat(text) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.telegram_claim_link(text, text, text) to service_role;
    grant execute on function public.telegram_unlink_chat(text) to service_role;
  end if;
end $$;

-- 2. Who Telegram reaches (admin) -----------------------------------------------
create or replace function public.telegram_reach()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Only an administrator can see this.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'bot', (select nullif(value, '') from public.settings where key = 'telegram_bot_username'),
    'users', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'role', p.role,
                                          'linked', coalesce(trim(p.telegram_chat_id), '') <> '',
                                          'username', p.telegram_username) order by p.name)
      from public.profiles p where p.is_active), '[]'::jsonb));
end;
$$;
revoke all on function public.telegram_reach() from public, anon;
grant execute on function public.telegram_reach() to authenticated;

-- 3. Admin notification: in the app, by Telegram, or both -----------------------
create or replace function public.send_admin_notification(
  p_users uuid[], p_title text, p_details text, p_related text, p_in_app boolean, p_telegram boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch uuid := gen_random_uuid();
  v_title text := nullif(trim(p_title), '');
  v_details text := nullif(trim(p_details), '');
  v_users uuid[];
  v_in_app integer := 0;
  v_telegram integer := 0;
  v_not_linked integer := 0;
begin
  if not public.is_admin() then raise exception 'Only an administrator can send notifications.' using errcode = '42501'; end if;
  if v_title is null then raise exception 'Write a title for the notification.'; end if;
  if not coalesce(p_in_app, false) and not coalesce(p_telegram, false) then raise exception 'Choose how to send it: in the app, by Telegram, or both.'; end if;

  select coalesce(array_agg(id), '{}') into v_users from public.profiles where id = any(p_users) and is_active;
  if cardinality(v_users) = 0 then raise exception 'There is no one to send this to. Choose at least one person.'; end if;

  perform set_config('tsg.delivery_batch', v_batch::text, true);
  perform set_config('tsg.skip_telegram', case when p_telegram then 'off' else 'on' end, true);

  if p_in_app then
    insert into public.notifications (user_id, title, details, related_to)
    select u, v_title, v_details, coalesce(nullif(trim(p_related), ''), 'Message from admin') from unnest(v_users) as u;
    get diagnostics v_in_app = row_count;
  elsif p_telegram then
    insert into public.outbound_messages (channel, recipient, body, related_to, batch, parse_mode)
    select 'telegram', trim(p.telegram_chat_id),
           '<b>' || public.tg_html(v_title) || '</b>' || coalesce(E'\n' || public.tg_html(v_details), ''),
           coalesce(nullif(trim(p_related), ''), 'Message from admin'), v_batch, 'HTML'
    from public.profiles p where p.id = any(v_users) and coalesce(trim(p.telegram_chat_id), '') <> '';
  end if;

  perform set_config('tsg.delivery_batch', '', true);
  perform set_config('tsg.skip_telegram', '', true);

  select count(*) into v_telegram from public.outbound_messages where batch = v_batch and channel = 'telegram';
  select count(*) into v_not_linked from public.profiles where id = any(v_users) and coalesce(trim(telegram_chat_id), '') = '';
  return jsonb_build_object('batch', v_batch, 'in_app', v_in_app, 'telegram', v_telegram,
                            'not_linked', case when p_telegram then v_not_linked else 0 end, 'people', cardinality(v_users));
end;
$$;
revoke all on function public.send_admin_notification(uuid[], text, text, text, boolean, boolean) from public, anon;
grant execute on function public.send_admin_notification(uuid[], text, text, text, boolean, boolean) to authenticated;

create or replace function public.delivery_status(p_batch uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Only an administrator can see this.' using errcode = '42501'; end if;
  return (select jsonb_build_object(
      'queued', count(*) filter (where status = 'Queued'),
      'sent', count(*) filter (where status = 'Sent'),
      'failed', count(*) filter (where status = 'Failed'),
      'error', (array_agg(error order by created_at) filter (where error is not null))[1])
    from public.outbound_messages where batch = p_batch and channel = 'telegram');
end;
$$;
revoke all on function public.delivery_status(uuid) from public, anon;
grant execute on function public.delivery_status(uuid) to authenticated;

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261217000000'::text $$;
grant execute on function public.schema_version() to anon, authenticated;
