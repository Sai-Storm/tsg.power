-- ============================================================================
-- Pictures in notifications, and News & moments (admin a1, staff b1/b2).
-- ============================================================================
create temp table pic as select
  'https://x.supabase.co/storage/v1/object/public/attachments/00000000-0000-0000-0000-0000000000a1/1-team.jpg'::text as ok_url,
  'https://evil.example/tracker.png'::text as bad_url;
grant select on pic to authenticated;

-- Admin sends a notification with a picture
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.throws('only pictures uploaded to the app are accepted',
  $q$select public.send_admin_notification(array['00000000-0000-0000-0000-0000000000b1']::uuid[], 'Hello', null, null, true, false, (select bad_url from pic))$q$, 'Upload the picture again');
select public.send_admin_notification(array['00000000-0000-0000-0000-0000000000b1']::uuid[], 'Safety day photos', 'Thanks everyone', null, true, true, (select ok_url from pic));
select tests.ok('the old call without a picture still works',
  (public.send_admin_notification(array['00000000-0000-0000-0000-0000000000b2']::uuid[], 'Plain note', null, null, true, false) ->> 'in_app')::int = 1);
reset role;
select tests.ok('the email mentions the picture',
  exists (select 1 from public.outbound_messages where subject = 'TSG Power: Safety day photos' and body like '%There is a picture with this message%'));

select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.eq('staff see the picture with their notification',
  (select image_url from public.v_notifications where notification = 'Safety day photos'), (select ok_url from pic));

-- Staff can read news but not post, change or remove it
select tests.throws('staff cannot post news', $q$select public.publish_news('{"title": "Hi", "body": "x"}')$q$, 'Only the admin');
select tests.throws('staff cannot remove news', $q$select public.delete_news(gen_random_uuid())$q$, 'Only the admin');
select tests.throws('staff cannot write the table directly', $q$insert into public.news_posts (title) values ('x')$q$, 'permission denied');
reset role;

-- Admin posts
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.throws('a title is required', $q$select public.publish_news('{"kind": "Newsletter", "body": "x"}')$q$, 'Write a title');
select tests.throws('a moment needs a picture', $q$select public.publish_news('{"kind": "Moment", "title": "Party"}')$q$, 'at least one picture');
select tests.throws('outside picture links are refused',
  format($q$select public.publish_news(%L)$q$, jsonb_build_object('title', 'Party', 'images', jsonb_build_array((select bad_url from pic)))), 'Upload the pictures again');
create temp table posted as select public.publish_news(jsonb_build_object(
  'kind', 'Moment', 'title', 'Year-end dinner 2026', 'body', 'What a night!', 'event_date', '2026-12-15',
  'images', jsonb_build_array((select ok_url from pic), (select ok_url from pic)))) as id;
select public.publish_news('{"kind": "Newsletter", "title": "December newsletter", "body": "New jobs, new team members.", "notify": false}');
reset role;
grant select on posted to authenticated;

select tests.ok('everyone else is told about the new moment, with its picture',
  (select count(*) from public.notifications where title = 'New in News & moments: Year-end dinner 2026' and image_url = (select ok_url from pic)) >= 2
  and not exists (select 1 from public.notifications where title like 'New in News & moments: Year-end%' and user_id = '00000000-0000-0000-0000-0000000000a1'));
select tests.eq('no notification when the admin chooses not to notify',
  (select count(*) from public.notifications where title like 'New in News & moments: December%'), 0::bigint);

select tests.login('00000000-0000-0000-0000-0000000000b2');
set role authenticated;
select tests.eq('staff see the posts with who posted them',
  (select title || ' / ' || cardinality(images) || ' / ' || posted_by from public.v_news_posts where id = (select id from posted)), 'Year-end dinner 2026 / 2 / Test Admin');
reset role;

-- Admin edits and removes
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select public.publish_news(jsonb_build_object('id', (select id from posted), 'kind', 'Moment', 'title', 'Year-end dinner', 'pinned', true,
  'images', jsonb_build_array((select ok_url from pic))));
select tests.eq('the admin can change a post', (select title || ' / ' || pinned from public.news_posts where id = (select id from posted)), 'Year-end dinner / true');
select public.delete_news((select id from posted));
select tests.eq('the admin can remove a post', (select count(*) from public.news_posts where id = (select id from posted)), 0::bigint);
reset role;

select tests.ok('schema version', public.schema_version() >= '20261226000000');
