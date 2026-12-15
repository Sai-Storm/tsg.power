-- ============================================================================
-- Telegram: connect with a code, admin notifications by Telegram.
-- Runs after 10_ - 80_ (admin a1, finance f1, staff b1).
-- ============================================================================
update public.profiles set telegram_chat_id = '1001', email_alerts = false where id = '00000000-0000-0000-0000-0000000000b1';
update public.profiles set telegram_chat_id = null, email_alerts = false where id = '00000000-0000-0000-0000-0000000000f1';

-- Connect with a one-time code ----------------------------------------------------
select tests.login('00000000-0000-0000-0000-0000000000f1');
set role authenticated;
create temp table tg_code as select public.telegram_link_code()->>'code' as code;
reset role;
select tests.ok('a link code is made', (select length(code) = 32 from tg_code));
select tests.eq('the bot opened with the code connects the account',
  public.telegram_claim_link((select code from tg_code), '1001', 'fin_user'), 'Fin User');
select tests.eq('the chat is stored', (select telegram_chat_id from public.profiles where id = '00000000-0000-0000-0000-0000000000f1'), '1001');
select tests.eq('a chat belongs to one account: the old owner is disconnected',
  (select telegram_chat_id from public.profiles where id = '00000000-0000-0000-0000-0000000000b1'), null::text);
select tests.eq('a code works once', public.telegram_claim_link((select code from tg_code), '1001', 'x'), null::text);
update public.profiles set telegram_chat_id = '2002' where id = '00000000-0000-0000-0000-0000000000b1';
update public.profiles set telegram_chat_id = null where id = '00000000-0000-0000-0000-0000000000f1';

select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.throws('people cannot claim codes themselves',
  $q$select public.telegram_claim_link('abc', '1', 'x')$q$, 'permission denied');
select tests.throws('staff cannot send admin notifications',
  $q$select public.send_admin_notification(array['00000000-0000-0000-0000-0000000000f1']::uuid[], 'Hi', null, null, true, true)$q$, 'Only an administrator');
select tests.throws('staff cannot see who is on Telegram', $q$select public.telegram_reach()$q$, 'Only an administrator');
reset role;

-- Admin sends ------------------------------------------------------------------
select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
create temp table tg_both as select public.send_admin_notification(
  array['00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000f1']::uuid[],
  'Fuel <cash> & ADV_1 *due*', 'Bring receipts', null, true, true) as r;
create temp table tg_app as select public.send_admin_notification(
  array['00000000-0000-0000-0000-0000000000b1']::uuid[], 'App only', null, null, true, false) as r;
create temp table tg_only as select public.send_admin_notification(
  array['00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000f1']::uuid[], 'Telegram only', null, null, false, true) as r;
select tests.ok('the admin sees who Telegram reaches',
  (select public.telegram_reach()->'users' @> '[{"name": "Fin User", "linked": false}]'::jsonb));
select tests.eq('delivery status counts the queued messages', (select public.delivery_status((r->>'batch')::uuid)->>'queued' from tg_both), '1');
reset role;

select tests.eq('in the app and Telegram: both people get the notification', (select (r->>'in_app')::int from tg_both), 2);
select tests.eq('only the connected person gets Telegram', (select (r->>'telegram')::int from tg_both), 1);
select tests.eq('the other is reported as not connected', (select (r->>'not_linked')::int from tg_both), 1);
select tests.eq('the Telegram text is escaped HTML',
  (select replace(body, E'\n', ' / ') from public.outbound_messages where batch = (select (r->>'batch')::uuid from tg_both)),
  '<b>Fuel &lt;cash&gt; &amp; ADV_1 *due*</b> / Bring receipts');
select tests.eq('it is sent as HTML', (select parse_mode from public.outbound_messages where batch = (select (r->>'batch')::uuid from tg_both)), 'HTML');
select tests.eq('in the app only: nothing goes to Telegram', (select (r->>'telegram')::int from tg_app), 0);
select tests.eq('Telegram only: one message', (select (r->>'telegram')::int from tg_only), 1);
select tests.eq('Telegram only: no in-app notification',
  (select count(*) from public.notifications where title = 'Telegram only'), 0::bigint);
select tests.eq('ordinary notifications still reach Telegram afterwards',
  (select count(*) from (select public.notify_managers('Later alert', 'x', 'test')) s), 1::bigint);
