-- ============================================================================
-- Notifications leave the app by email only (Telegram removed)
-- ============================================================================
--   * Telegram connections, link codes and queued Telegram messages are removed.
--   * People who switch on "Email me" (My profile) get their notifications by email.
--   * The admin's "Send notification" can also email every chosen person at
--     their login email, whatever their own setting, and reports delivery.

-- 1. Remove Telegram -------------------------------------------------------------
drop function if exists public.telegram_link_code();
drop function if exists public.telegram_claim_link(text, text, text);
drop function if exists public.telegram_unlink_chat(text);
drop function if exists public.telegram_reach();
drop table if exists public.telegram_link_codes;
delete from public.outbound_messages where channel = 'telegram' and status = 'Queued';
delete from public.settings where key = 'telegram_bot_username';
alter table public.profiles drop column if exists telegram_username;
alter table public.profiles drop column if exists telegram_linked_at;
update public.profiles set telegram_chat_id = null where telegram_chat_id is not null;

-- 2. Notifications -> email for people who opted in ---------------------------------
create or replace function public.queue_notification_delivery()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  p public.profiles;
  v_batch uuid := nullif(current_setting('tsg.delivery_batch', true), '')::uuid;
begin
  -- An admin broadcast queues its own emails.
  if coalesce(current_setting('tsg.skip_email', true), '') = 'on' then return new; end if;
  select * into p from public.profiles where id = new.user_id and is_active;
  if p.id is null then return new; end if;
  if p.email_alerts and coalesce(p.email, '') <> '' and p.email not ilike '%@tsg.local' then
    insert into public.outbound_messages (channel, recipient, subject, body, related_to, batch)
    values ('email', p.email, 'TSG Power: ' || new.title, coalesce(new.details, new.title), new.related_to, v_batch);
  end if;
  return new;
end;
$$;

-- 3. Admin notification: in the app, by email, or both -------------------------------
drop function if exists public.send_admin_notification(uuid[], text, text, text, boolean, boolean);
create function public.send_admin_notification(
  p_users uuid[], p_title text, p_details text, p_related text, p_in_app boolean, p_email boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch uuid := gen_random_uuid();
  v_title text := nullif(trim(p_title), '');
  v_details text := nullif(trim(p_details), '');
  v_related text := coalesce(nullif(trim(p_related), ''), 'Message from admin');
  v_users uuid[];
  v_in_app integer := 0;
  v_email integer := 0;
begin
  if not public.is_admin() then raise exception 'Only an administrator can send notifications.' using errcode = '42501'; end if;
  if v_title is null then raise exception 'Write a title for the notification.'; end if;
  if not coalesce(p_in_app, false) and not coalesce(p_email, false) then raise exception 'Choose how to send it: in the app, by email, or both.'; end if;

  select coalesce(array_agg(id), '{}') into v_users from public.profiles where id = any(p_users) and is_active;
  if cardinality(v_users) = 0 then raise exception 'There is no one to send this to. Choose at least one person.'; end if;

  if p_in_app then
    perform set_config('tsg.skip_email', 'on', true);
    insert into public.notifications (user_id, title, details, related_to)
    select u, v_title, v_details, v_related from unnest(v_users) as u;
    get diagnostics v_in_app = row_count;
    perform set_config('tsg.skip_email', '', true);
  end if;

  if p_email then
    insert into public.outbound_messages (channel, recipient, subject, body, related_to, batch)
    select 'email', p.email, 'TSG Power: ' || v_title,
           v_title || coalesce(E'\n\n' || v_details, '') || E'\n\n— Sent from TSG Power by ' || coalesce((select name from public.profiles where id = auth.uid()), 'the administrator'),
           v_related, v_batch
    from public.profiles p
    where p.id = any(v_users) and coalesce(p.email, '') <> '' and p.email not ilike '%@tsg.local';
    get diagnostics v_email = row_count;
  end if;

  return jsonb_build_object('batch', v_batch, 'in_app', v_in_app, 'email', v_email,
                            'no_email', case when p_email then cardinality(v_users) - v_email else 0 end,
                            'people', cardinality(v_users));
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
    from public.outbound_messages where batch = p_batch and channel = 'email');
end;
$$;

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261218000000'::text $$;
grant execute on function public.schema_version() to anon, authenticated;
