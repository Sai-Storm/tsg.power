-- ============================================================================
-- Every notification also goes out by email. Runs last.
-- ============================================================================
-- A stand-in for pg_net that records the requests.
create schema if not exists net;
create table net.calls (id serial, url text, headers jsonb);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds integer default 5000)
returns bigint language sql as $$ insert into net.calls (url, headers) values ($1, $4) returning id::bigint $$;
update public.outbound_messages set status = 'Sent' where status = 'Queued';

select tests.eq('new accounts get emails by default',
  (select column_default from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'email_alerts'), 'true');
update public.profiles set email_alerts = true where id in ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000f1');

insert into public.notifications (user_id, title, details, related_to) values
  ('00000000-0000-0000-0000-0000000000b1', 'Advance approved', 'ADV-1 was approved.', 'T-99i'),
  ('00000000-0000-0000-0000-0000000000f1', 'Advance approved', 'ADV-1 was approved.', 'T-99i');
select tests.eq('a notification queues an email per person', (select count(*) from public.outbound_messages where related_to = 'T-99i'), 2::bigint);
select tests.eq('one save asks the sender once', (select count(*) from net.calls), 1::bigint);
select tests.ok('the request carries the shared token',
  (select headers ->> 'x-tsg-token' = (select token from public.email_delivery_config) and url like '%/deliver-messages' from net.calls limit 1));

update public.settings set value = 'off' where key = 'notification_emails';
insert into public.notifications (user_id, title, related_to) values ('00000000-0000-0000-0000-0000000000b1', 'Quiet', 'T-99i-off');
select tests.eq('admin switch off: no email', (select count(*) from public.outbound_messages where related_to = 'T-99i-off'), 0::bigint);
select tests.eq('admin switch off: still in the app', (select count(*) from public.notifications where related_to = 'T-99i-off'), 1::bigint);
update public.settings set value = 'on' where key = 'notification_emails';

-- A broken sender never blocks the save.
alter function net.http_post(text, jsonb, jsonb, jsonb, integer) rename to http_post_gone;
insert into public.notifications (user_id, title, related_to) values ('00000000-0000-0000-0000-0000000000b1', 'Sender down', 'T-99i-down');
select tests.eq('sender down: the notification is still saved', (select count(*) from public.notifications where related_to = 'T-99i-down'), 1::bigint);
alter function net.http_post_gone(text, jsonb, jsonb, jsonb, integer) rename to http_post;

-- Claiming
set role service_role;
create temp table c1 as select * from public.claim_outbound_emails(50);
create temp table c2 as select * from public.claim_outbound_emails(50);
reset role;
select tests.eq('the sender takes all waiting emails', (select count(*) from c1), 3::bigint);
select tests.eq('a second sender gets none of them', (select count(*) from c2), 0::bigint);
update public.outbound_messages set claimed_at = now() - interval '11 minutes' where related_to = 'T-99i';
select tests.eq('unsent emails are tried again after 10 minutes', (select count(*) from public.claim_outbound_emails(50)), 2::bigint);
update public.outbound_messages set created_at = now() - interval '4 days', claimed_at = null where related_to = 'T-99i-down';
select tests.eq('old emails are not sent', (select count(*) from public.claim_outbound_emails(50)), 0::bigint);
select tests.eq('old emails are marked', (select status from public.outbound_messages where related_to = 'T-99i-down'), 'Failed');
update public.outbound_messages set status = 'Failed', error = 'Invalid login', attempts = 5 where related_to = 'T-99i';

select tests.login('00000000-0000-0000-0000-0000000000b1');
set role authenticated;
select tests.throws('staff cannot see email status', 'select public.email_status()', 'Only an administrator');
select tests.throws('staff cannot send a test email', 'select public.send_test_email()', 'Only an administrator');
select tests.throws('staff cannot retry emails', 'select public.retry_failed_emails()', 'Only an administrator');
select tests.throws('staff cannot read the token', 'select token from public.email_delivery_config', 'permission denied');
select tests.throws('staff cannot take emails', 'select * from public.claim_outbound_emails(5)', 'permission denied');
reset role;

select tests.login('00000000-0000-0000-0000-0000000000a1');
set role authenticated;
select tests.throws('admin cannot read the token either', 'select token from public.email_delivery_config', 'permission denied');
select tests.ok('admin sees the status', (select (s ->> 'instant')::boolean and (s ->> 'failed')::int >= 2 and s ->> 'error' = 'Invalid login' from public.email_status() s));
select tests.eq('admin retries failed emails, not the old ones', public.retry_failed_emails(), 2);
create temp table te as select public.send_test_email() as r;
select tests.eq('test email is queued', (select public.delivery_status((r ->> 'batch')::uuid) ->> 'queued' from te), '1');
reset role;
select tests.ok('schema version', public.schema_version() >= '20261231200000');
drop schema net cascade;
