// Telegram bot: connects people's Telegram chats to their TSG accounts.
//
// Two kinds of calls:
//   * From the app, by an administrator: { "action": "setup" } registers this
//     function as the bot's webhook and remembers the bot's @username.
//   * From Telegram (the webhook): "/start <code>" connects the chat to the
//     account that made the code (My profile -> Connect Telegram); "/stop"
//     disconnects it.
//
// Secrets: TELEGRAM_BOT_TOKEN and TSG_SECRET_KEY (same as deliver-messages).
// Telegram proves its calls with a secret derived from those two values.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function webhookSecret(botToken: string, serviceKey: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`tsg-telegram:${botToken}:${serviceKey}`));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('').slice(0, 64);
}

async function telegram(botToken: string, method: string, body: Record<string, unknown>) {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.description || `Telegram ${method} failed (${res.status})`);
  return data.result;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = (Deno.env.get('TSG_SECRET_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'))!;
  const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN') || '';
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
  const body = await req.json().catch(() => ({}));

  // --- Setup, by an administrator signed in to the app -----------------------
  if (body?.action === 'setup') {
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    const { data: userData } = token ? await admin.auth.getUser(token) : { data: null };
    if (!userData?.user) return json({ error: 'Sign in required' }, 401);
    const { data: profile } = await admin.from('profiles').select('role, is_active').eq('id', userData.user.id).single();
    if (String(profile?.role).toLowerCase() !== 'admin' || profile?.is_active !== true) return json({ error: 'Only an administrator can set up Telegram.' }, 403);
    if (!botToken) return json({ error: 'Add the TELEGRAM_BOT_TOKEN secret in Supabase (Edge Functions → Secrets) first. Create the bot with @BotFather.' }, 400);
    try {
      const me = await telegram(botToken, 'getMe', {});
      await telegram(botToken, 'setWebhook', {
        url: `${url}/functions/v1/telegram-webhook`,
        secret_token: await webhookSecret(botToken, serviceKey),
        allowed_updates: ['message'],
        drop_pending_updates: true,
      });
      await telegram(botToken, 'setMyCommands', { commands: [
        { command: 'start', description: 'Connect this chat to your TSG account' },
        { command: 'stop', description: 'Stop TSG notifications here' },
      ] }).catch(() => null);
      const { error } = await admin.from('settings').upsert({ key: 'telegram_bot_username', label: 'Telegram bot', value: me.username, updated_by: userData.user.id, updated_at: new Date().toISOString() });
      if (error) throw new Error(error.message);
      return json({ bot: me.username });
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : String(e) }, 502);
    }
  }

  // --- Updates from Telegram ----------------------------------------------------
  if (!botToken) return json({ ok: true });
  if (req.headers.get('x-telegram-bot-api-secret-token') !== await webhookSecret(botToken, serviceKey)) return json({ error: 'Forbidden' }, 403);

  const message = body?.message;
  const text = String(message?.text || '').trim();
  const chatId = message?.chat?.id != null ? String(message.chat.id) : '';
  if (!chatId || !text.startsWith('/')) return json({ ok: true });
  const reply = (replyText: string) => telegram(botToken, 'sendMessage', { chat_id: chatId, text: replyText }).catch(() => null);

  if (message.chat.type !== 'private') {
    await reply('Open this bot in a private chat to get your TSG notifications.');
    return json({ ok: true });
  }

  const start = text.match(/^\/start(?:@\w+)?(?:\s+([A-Za-z0-9_-]{8,64}))?$/);
  if (start) {
    if (!start[1]) {
      await reply('To get TSG notifications here, open the TSG app → My profile → Alerts outside the app → Connect Telegram.');
    } else {
      const { data: name, error } = await admin.rpc('telegram_claim_link', { p_code: start[1], p_chat: chatId, p_username: message.from?.username || '' });
      if (error) await reply('Something went wrong connecting this chat. Please try again from the app.');
      else if (!name) await reply('This link has expired or was already used. Press Connect Telegram in the app again.');
      else await reply(`Connected ✅ ${name} will now get TSG notifications here. Send /stop to turn them off.`);
    }
  } else if (/^\/stop(?:@\w+)?$/.test(text)) {
    await admin.rpc('telegram_unlink_chat', { p_chat: chatId });
    await reply('Done. This chat will no longer get TSG notifications. Connect again from the app any time.');
  }
  return json({ ok: true });
});
