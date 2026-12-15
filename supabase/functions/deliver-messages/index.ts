// Sends queued alerts (public.outbound_messages) by email.
//
// Secrets (Supabase dashboard > Edge Functions > Secrets):
//   TSG_SECRET_KEY      your sb_secret_ key (Project Settings > API Keys)
// and one way to send:
//   GMAIL_USER          a Gmail address, e.g. tsgpower.alerts@gmail.com
//   GMAIL_APP_PASSWORD  its 16-letter App Password (Google Account > Security > App passwords)
//   GMAIL_FROM_NAME     optional sender name, default "TSG Power"
// or
//   RESEND_API_KEY      email through https://resend.com (needs a verified domain)
//   ALERT_EMAIL_FROM    sender, e.g. "TSG Power <alerts@yourdomain.com>"
// Gmail is used when both Gmail secrets are set. Without either, messages stay queued.
//
// Called by the app after it queues messages, and every few minutes by
// pg_cron (see README). Any signed-in user may trigger it: it only sends what
// the database already queued, at most 50 messages per call.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SMTPClient } from 'https://deno.land/x/denomailer@1.6.0/mod.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

type Message = { id: string; recipient: string; subject: string | null; body: string; attempts: number };

async function sendEmail(m: Message, key: string, from: string) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [m.recipient], subject: m.subject || 'TSG Power', text: m.body }),
  });
  if (!res.ok) throw new Error(`Email failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  // New secret key (TSG_SECRET_KEY function secret); legacy key until it is set.
  const serviceKey = (Deno.env.get('TSG_SECRET_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'))!;
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // Caller must be a signed-in user, or the scheduled job sending the secret key.
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return json({ error: 'Sign in required' }, 401);
  if (token !== serviceKey) {
    const { data, error } = await admin.auth.getUser(token);
    if (error || !data?.user) return json({ error: 'Sign in required' }, 401);
  }

  const gmailUser = (Deno.env.get('GMAIL_USER') || '').trim();
  const gmailPassword = (Deno.env.get('GMAIL_APP_PASSWORD') || '').replace(/\s+/g, ''); // Google shows it with spaces
  const resendKey = Deno.env.get('RESEND_API_KEY') || '';
  const useGmail = Boolean(gmailUser && gmailPassword);
  if (!useGmail && !resendKey) return json({ sent: 0, failed: 0, note: 'Email is not configured (set GMAIL_USER and GMAIL_APP_PASSWORD, or RESEND_API_KEY).' });
  const from = useGmail
    ? `${Deno.env.get('GMAIL_FROM_NAME') || 'TSG Power'} <${gmailUser}>`
    : Deno.env.get('ALERT_EMAIL_FROM') || 'TSG Power <onboarding@resend.dev>';

  const { data: queue, error } = await admin.from('outbound_messages')
    .select('id, recipient, subject, body, attempts')
    .eq('status', 'Queued').eq('channel', 'email').lt('attempts', 5)
    .order('created_at').limit(50);
  if (error) return json({ error: error.message }, 500);

  const messages = (queue || []) as Message[];
  if (!messages.length) return json({ sent: 0, failed: 0 });

  // Gmail: one secure connection (port 465) for the whole batch.
  let smtp: SMTPClient | null = null;
  if (useGmail) {
    smtp = new SMTPClient({
      connection: { hostname: 'smtp.gmail.com', port: 465, tls: true, auth: { username: gmailUser, password: gmailPassword } },
    });
  }
  const send = (m: Message) => smtp
    ? smtp.send({ from, to: m.recipient, subject: m.subject || 'TSG Power', content: m.body })
    : sendEmail(m, resendKey, from);

  let sent = 0;
  let failed = 0;
  for (const m of messages) {
    try {
      await send(m);
      await admin.from('outbound_messages').update({ status: 'Sent', sent_at: new Date().toISOString(), attempts: m.attempts + 1, error: null }).eq('id', m.id);
      sent += 1;
    } catch (e) {
      const attempts = m.attempts + 1;
      await admin.from('outbound_messages').update({ status: attempts >= 5 ? 'Failed' : 'Queued', attempts, error: e instanceof Error ? e.message : String(e) }).eq('id', m.id);
      failed += 1;
    }
  }
  try { await smtp?.close(); } catch { /* connection already closed */ }
  return json({ sent, failed });
});
