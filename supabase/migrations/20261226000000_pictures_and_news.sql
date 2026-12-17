-- ============================================================================
-- Pictures in admin notifications, and "News & moments" for everyone
-- ============================================================================
-- 1. A notification can carry one picture (notifications.image_url). The admin
--    adds it in "Send notification"; everyone sees it when they open the
--    notification.
-- 2. News & moments: the admin posts a newsletter or photos of a company
--    moment (title, text, up to 12 pictures). Every signed-in person can see
--    them; only the admin can post, change or remove them. A new post can
--    notify everyone.
-- Pictures are uploaded to the existing "attachments" storage bucket; only
-- links to that bucket are accepted.
-- ============================================================================

create or replace function public.is_app_picture(p_url text)
returns boolean language sql immutable as $$
  select coalesce(p_url, '') ~ '/storage/v1/object/(public|sign|authenticated)/attachments/[^?#]+';
$$;

-- 1. Notifications ----------------------------------------------------------------
alter table public.notifications add column if not exists image_url text;

create or replace view public.v_notifications
with (security_invoker = true) as
select n.id,
  n.title as notification,
  n.details,
  n.created_at as received,
  n.related_to,
  case when n.is_read then 'Read' else 'Unread' end as status,
  n.is_read,
  n.user_id,
  n.created_at,
  n.image_url
from public.notifications n;

drop function if exists public.send_admin_notification(uuid[], text, text, text, boolean, boolean);
drop function if exists public.send_admin_notification(uuid[], text, text, text, boolean, boolean, text);
create function public.send_admin_notification(
  p_users uuid[], p_title text, p_details text, p_related text, p_in_app boolean, p_email boolean, p_image text default null)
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
  v_image text := nullif(trim(p_image), '');
  v_users uuid[];
  v_in_app integer := 0;
  v_email integer := 0;
begin
  if not public.is_admin() then raise exception 'Only an administrator can send notifications.' using errcode = '42501'; end if;
  if v_title is null then raise exception 'Write a title for the notification.'; end if;
  if not coalesce(p_in_app, false) and not coalesce(p_email, false) then raise exception 'Choose how to send it: in the app, by email, or both.'; end if;
  if v_image is not null and not public.is_app_picture(v_image) then raise exception 'Upload the picture again.'; end if;

  select coalesce(array_agg(id), '{}') into v_users from public.profiles where id = any(p_users) and is_active;
  if cardinality(v_users) = 0 then raise exception 'There is no one to send this to. Choose at least one person.'; end if;

  if p_in_app then
    perform set_config('tsg.skip_email', 'on', true);
    insert into public.notifications (user_id, title, details, related_to, image_url)
    select u, v_title, v_details, v_related, v_image from unnest(v_users) as u;
    get diagnostics v_in_app = row_count;
    perform set_config('tsg.skip_email', '', true);
  end if;

  if p_email then
    insert into public.outbound_messages (channel, recipient, subject, body, related_to, batch)
    select 'email', p.email, 'TSG Power: ' || v_title,
           v_title || coalesce(E'\n\n' || v_details, '')
             || case when v_image is not null then E'\n\nThere is a picture with this message: open Notifications in TSG Power to see it.' else '' end
             || E'\n\n— Sent from TSG Power by ' || coalesce((select name from public.profiles where id = auth.uid()), 'the administrator'),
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
revoke all on function public.send_admin_notification(uuid[], text, text, text, boolean, boolean, text) from public, anon;
grant execute on function public.send_admin_notification(uuid[], text, text, text, boolean, boolean, text) to authenticated;

-- 2. News & moments ------------------------------------------------------------------
create table if not exists public.news_posts (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'Moment' check (kind in ('Newsletter', 'Moment')),
  title text not null check (length(trim(title)) between 1 and 140),
  body text check (length(body) <= 4000),
  images text[] not null default '{}' check (cardinality(images) <= 12),
  event_date date,
  pinned boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  posted_by text,                                   -- name at the time, readable by everyone
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists news_posts_created_idx on public.news_posts (pinned desc, created_at desc);

alter table public.news_posts enable row level security;
revoke all on public.news_posts from anon;
grant select on public.news_posts to authenticated;
drop policy if exists news_posts_read on public.news_posts;
create policy news_posts_read on public.news_posts for select to authenticated using (true);
-- Writes go through publish_news / delete_news only.

create or replace view public.v_news_posts
with (security_invoker = true) as
select n.id, n.kind, n.title, n.body, n.images, n.event_date, n.pinned, n.created_at, n.updated_at,
       n.created_by, n.posted_by
from public.news_posts n;
grant select on public.v_news_posts to authenticated;

-- Post (no id) or change (with id). Returns the post id.
create or replace function public.publish_news(p_post jsonb)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_id uuid := nullif(p_post ->> 'id', '')::uuid;
  v_kind text := coalesce(nullif(p_post ->> 'kind', ''), 'Moment');
  v_title text := nullif(trim(p_post ->> 'title'), '');
  v_body text := nullif(trim(p_post ->> 'body'), '');
  v_images text[] := coalesce((select array_agg(value) from jsonb_array_elements_text(coalesce(p_post -> 'images', '[]'::jsonb))), '{}');
  v_date date := nullif(p_post ->> 'event_date', '')::date;
  v_pinned boolean := coalesce((p_post ->> 'pinned')::boolean, false);
  v_me uuid := auth.uid();
begin
  if not public.is_admin() then raise exception 'Only the admin can post news and moments.' using errcode = '42501'; end if;
  if v_title is null then raise exception 'Write a title.'; end if;
  if length(v_title) > 140 then raise exception 'Keep the title under 140 characters.'; end if;
  if v_kind not in ('Newsletter', 'Moment') then raise exception 'Choose Newsletter or Moment.'; end if;
  if cardinality(v_images) > 12 then raise exception 'Add up to 12 pictures.'; end if;
  if exists (select 1 from unnest(v_images) u where not public.is_app_picture(u)) then raise exception 'Upload the pictures again.'; end if;
  if v_kind = 'Moment' and cardinality(v_images) = 0 then raise exception 'Add at least one picture of the moment.'; end if;
  if v_body is null and cardinality(v_images) = 0 then raise exception 'Add some text or a picture.'; end if;

  if v_id is null then
    insert into public.news_posts (kind, title, body, images, event_date, pinned, created_by, posted_by)
    values (v_kind, v_title, v_body, v_images, v_date, v_pinned, v_me, (select name from public.profiles where id = v_me))
    returning id into v_id;
    if coalesce((p_post ->> 'notify')::boolean, true) then
      insert into public.notifications (user_id, title, details, related_to, image_url)
      select p.id, 'New in News & moments: ' || v_title, left(v_body, 300), 'News & moments', v_images[1]
      from public.profiles p where p.is_active and p.id <> v_me;
    end if;
  else
    update public.news_posts
       set kind = v_kind, title = v_title, body = v_body, images = v_images, event_date = v_date,
           pinned = v_pinned, updated_at = now()
     where id = v_id;
    if not found then raise exception 'This post no longer exists.'; end if;
  end if;
  return v_id;
end;
$$;

create or replace function public.delete_news(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'Only the admin can remove news and moments.' using errcode = '42501'; end if;
  delete from public.news_posts where id = p_id;
end;
$$;

revoke all on function public.publish_news(jsonb), public.delete_news(uuid) from public, anon;
grant execute on function public.publish_news(jsonb), public.delete_news(uuid) to authenticated;

create or replace function public.schema_version()
returns text language sql immutable as $$ select '20261226000000'::text $$;
