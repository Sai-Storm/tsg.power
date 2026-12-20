// Sends queued notifications (public.outbound_messages) by email.
//
// Secrets (Supabase dashboard > Edge Functions > Secrets), one way to send:
//   GMAIL_USER          a Gmail address, e.g. tsgpower.alerts@gmail.com
//   GMAIL_APP_PASSWORD  its 16-letter App Password (myaccount.google.com/apppasswords)
//   GMAIL_FROM_NAME     optional sender name, default "TSG Power"
// or
//   RESEND_API_KEY      email through https://resend.com (needs a verified domain)
//   ALERT_EMAIL_FROM    sender, e.g. "TSG Power <alerts@yourdomain.com>"
// Gmail is used when both Gmail secrets are set. Without either, messages stay queued.
// The database key is built in (SUPABASE_SECRET_KEYS); TSG_SECRET_KEY can override it.
//
// Called by the database the moment something is queued and every 5 minutes
// (x-tsg-token), and by the app for a signed-in user. It only sends what the
// database already queued, at most 50 messages per call.
// "Enforce JWT verification" must be OFF: the function checks the caller itself.

import { createClient } from 'npm:@supabase/supabase-js@2';
import nodemailer from 'npm:nodemailer@7';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

type Message = { id: string; recipient: string; subject: string | null; body: string; attempts: number };

/** The project's secret key: own secret, else the built-in new keys, else the legacy key. */
function secretKey(): string {
  const own = (Deno.env.get('TSG_SECRET_KEY') || '').trim();
  if (own) return own;
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}') as Record<string, string>;
    const key = keys.default || Object.values(keys)[0];
    if (key) return key;
  } catch { /* not set on this project */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
}

const PREFIX = 'TSG Power: ';   // our own notifications; customer letters have other subjects
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Plain text and a simple designed version of one message. */
function render(m: Message, appUrl: string) {
  const subject = (m.subject || 'TSG Power').replace(/\s+/g, ' ').trim();
  const internal = subject.startsWith(PREFIX);
  const title = internal ? subject.slice(PREFIX.length) : '';
  let body = m.body.trim();
  if (title && body.replace(/\s+/g, ' ').startsWith(title) && body.startsWith(title)) body = body.slice(title.length).trim();
  const link = internal && /^https:\/\//.test(appUrl) ? `${appUrl.replace(/\/+$/, '')}/notifications` : '';
  const text = [title, body, link && `Open TSG Power: ${link}`,
    internal && 'You can switch these emails off in My profile > Email notifications.'].filter(Boolean).join('\n\n');
  const html = `<!doctype html><html><body style="margin:0;padding:24px 12px;background:#eef3fa;font-family:Arial,'Noto Sans Myanmar',sans-serif;color:#1c2b40">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:#0b2a5c;color:#ffffff;padding:16px 24px;font-size:16px;font-weight:bold">TSG Power Engineering</td></tr>
<tr><td style="padding:24px;font-size:15px;line-height:1.6">
${title ? `<div style="font-size:19px;font-weight:bold;margin-bottom:12px">${escapeHtml(title)}</div>` : ''}
${body ? `<div>${escapeHtml(body).replace(/\r?\n/g, '<br>')}</div>` : ''}
${link ? `<div style="margin-top:22px"><a href="${escapeHtml(link)}" style="display:inline-block;background:#1f63d8;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:8px;font-weight:bold">Open TSG Power</a></div>` : ''}
</td></tr>
${internal ? '<tr><td style="padding:14px 24px;border-top:1px solid #e4eaf3;font-size:12px;color:#66758a">You can switch these emails off in My profile &gt; Email notifications.</td></tr>' : ''}
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = secretKey();
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  // Caller: the database (shared token) or a signed-in user.
  const shared = req.headers.get('x-tsg-token') || '';
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  let allowed = Boolean(token) && token === serviceKey;
  if (!allowed && shared) {
    const { data } = await admin.from('email_delivery_config').select('token').maybeSingle();
    allowed = Boolean(data?.token) && data!.token === shared;
  }
  if (!allowed && token) {
    const { data, error } = await admin.auth.getUser(token);
    allowed = !error && Boolean(data?.user);
  }
  if (!allowed) return json({ error: 'Sign in required' }, 401);

  const gmailUser = (Deno.env.get('GMAIL_USER') || '').trim();
  const gmailPassword = (Deno.env.get('GMAIL_APP_PASSWORD') || '').replace(/\s+/g, ''); // Google shows it with spaces
  const resendKey = (Deno.env.get('RESEND_API_KEY') || '').trim();
  const provider = gmailUser && gmailPassword ? 'gmail' : resendKey ? 'resend' : null;

  // Settings > Email asks this: is the function there, and can it send?
  const request = await req.json().catch(() => ({}));
  if (request?.check) return json({ provider });
  if (!provider) return json({ sent: 0, failed: 0, note: 'Email is not configured (set GMAIL_USER and GMAIL_APP_PASSWORD, or RESEND_API_KEY).' });

  const { data: queue, error } = await admin.rpc('claim_outbound_emails', { p_limit: 50 });
  if (error) return json({ error: error.message }, 500);
  const messages = (queue || []) as Message[];
  if (!messages.length) return json({ sent: 0, failed: 0 });

  const { data: setting } = await admin.from('settings').select('value').eq('key', 'app_url').maybeSingle();
  const appUrl = String(setting?.value || '').trim();

  // Gmail: one secure connection for the whole batch.
  const port = Number(Deno.env.get('SMTP_PORT') || 465);
  const smtp = provider === 'gmail' ? nodemailer.createTransport({
    host: Deno.env.get('SMTP_HOST') || 'smtp.gmail.com', port, secure: port === 465, pool: true, maxConnections: 1,
    auth: { user: gmailUser, pass: gmailPassword }, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000,
  }) : null;
  const send = async (m: Message) => {
    const mail = render(m, appUrl);
    if (smtp) {
      await smtp.sendMail({ from: { name: Deno.env.get('GMAIL_FROM_NAME') || 'TSG Power', address: gmailUser }, to: m.recipient, ...mail });
      return;
    }
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: Deno.env.get('ALERT_EMAIL_FROM') || 'TSG Power <onboarding@resend.dev>', to: [m.recipient], ...mail }),
    });
    if (!res.ok) throw new Error(`Email failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  };

  let sent = 0;
  let failed = 0;
  for (const m of messages) {
    try {
      await send(m);
      sent += 1;
      await admin.from('outbound_messages').update({ status: 'Sent', sent_at: new Date().toISOString(), error: null }).eq('id', m.id);
    } catch (e) {
      failed += 1;
      const reason = e instanceof Error ? e.message : String(e);
      await admin.from('outbound_messages').update({ status: m.attempts >= 5 ? 'Failed' : 'Queued', error: reason.slice(0, 300) }).eq('id', m.id);
    }
  }
  smtp?.close();
  return json({ sent, failed });
});
