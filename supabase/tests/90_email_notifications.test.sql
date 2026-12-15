-- ============================================================================
-- Admin notifications by email (Telegram removed).
-- Runs after 10_ - 80_ (admin a1, finance f1, staff b1).
-- ============================================================================
update public.profiles set email_alerts = true where id = '00000000-0000-0000-0000-0000000000b1';
update public.profiles set email_alerts = false where id = '00000000-0000-0000-0000-0000000000f1';

select tests.eq('Telegram is gone',
  (select count(*) from pg_proc where proname in ('telegram_link_code', 'telegram_claim_link', 'telegram_reach')), 0::bigint);

select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.throws('staff cannot send admin notifications',
  $q$select public.send_admin_notification(array['00000000-0000-0000-0000-0000000000f1']::uuid[], 'Hi', null, null, true, true)$q$, 'Only an administrator');
reset role;

select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
create temp table em_both as select public.send_admin_notification(
  array['00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000f1']::uuid[],
  'Submit receipts', 'By Friday please', null, true, true) as r;
create temp table em_app as select public.send_admin_notification(
  array['00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000f1']::uuid[], 'App only', null, null, true, false) as r;
create temp table em_only as select public.send_admin_notification(
  array['00000000-0000-0000-0000-0000000000f1']::uuid[], 'Email only', null, null, false, true) as r;
select tests.eq('delivery status counts the queued emails', (select public.delivery_status((r->>'batch')::uuid)->>'queued' from em_both), '2');
reset role;

select tests.eq('in the app and by email: both get it in the app', (select (r->>'in_app')::int from em_both), 2);
select tests.eq('everyone chosen gets an email, opted in or not', (select (r->>'email')::int from em_both), 2);
select tests.eq('no second email for the person who opted in',
  (select count(*) from public.outbound_messages where subject = 'TSG Power: Submit receipts'), 2::bigint);
select tests.ok('the email has the message and the sender',
  (select bool_and(body like 'Submit receipts%By Friday please%Sent from TSG Power by%') from public.outbound_messages where subject = 'TSG Power: Submit receipts'));
select tests.eq('in the app only: no email', (select (r->>'email')::int from em_app), 0);
select tests.eq('in the app only: nothing queued, even for opted-in people',
  (select count(*) from public.outbound_messages where subject = 'TSG Power: App only'), 0::bigint);
select tests.eq('email only: no in-app notification',
  (select count(*) from public.notifications where title = 'Email only'), 0::bigint);
select tests.eq('email only: one email', (select (r->>'email')::int from em_only), 1);
select public.notify_staff((select id from public.staff where profile_id = '00000000-0000-0000-0000-0000000000b1' limit 1), 'Later alert', 'x', 'T-90');
select tests.eq('ordinary notifications still email people who opted in',
  (select count(*) from public.outbound_messages where related_to = 'T-90' and channel = 'email'), 1::bigint);
