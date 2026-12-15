import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BellRing, CheckCircle2, Send, Unlink } from 'lucide-react';
import { apiRequest, telegramLinkCode } from '../api/client.js';

const WAIT_MS = 3 * 60 * 1000;

// Get notifications outside the app: by email and/or Telegram.
export default function AlertSettings({ notify }) {
  const [waitingUntil, setWaitingUntil] = useState(0);
  const waiting = waitingUntil > Date.now();
  const query = useQuery({
    queryKey: ['alert-preferences'],
    queryFn: () => apiRequest('/alerts/preferences'),
    staleTime: 60_000,
    refetchInterval: waiting ? 3000 : false, // until the bot confirms the connection
  });
  const [email, setEmail] = useState(false);
  const [chat, setChat] = useState('');
  const [busy, setBusy] = useState('');
  const connected = Boolean(query.data?.telegram_chat_id);

  useEffect(() => {
    if (!query.data) return;
    setEmail(Boolean(query.data.email_alerts));
    setChat(query.data.telegram_chat_id || '');
  }, [query.data]);
  useEffect(() => {
    if (waiting && connected) { setWaitingUntil(0); notify?.('Telegram connected. You will get your notifications there too.'); }
  }, [waiting, connected, notify]);
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = window.setTimeout(() => setWaitingUntil(0), waitingUntil - Date.now());
    return () => window.clearTimeout(timer);
  }, [waiting, waitingUntil]);

  const save = async (next = {}, message = 'Alert settings saved.') => {
    setBusy('save');
    try {
      await apiRequest('/alerts/preferences', { method: 'PUT', body: JSON.stringify({ email_alerts: email, telegram_chat_id: chat, ...next }) });
      await query.refetch();
      notify?.(message);
    } catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(''); }
  };

  const connect = async () => {
    // Open the tab first so the browser does not block it as a pop-up.
    const win = window.open('', '_blank');
    setBusy('connect');
    try {
      const link = await telegramLinkCode();
      if (!link?.bot) {
        win?.close();
        notify?.('Telegram is not set up for the company yet. Ask your administrator to connect the bot (Notifications → Send notification).', 'error');
        return;
      }
      const url = `https://t.me/${link.bot}?start=${link.code}`;
      if (win) win.location.href = url; else window.location.href = url;
      setWaitingUntil(Date.now() + WAIT_MS);
    } catch (error) {
      win?.close();
      notify?.(/telegram_link_code|function/i.test(error.message) ? 'Telegram needs the latest database update.' : error.message, 'error');
    } finally { setBusy(''); }
  };

  return <section className="panel profile-panel alert-settings">
    <h2><BellRing size={18} />Alerts outside the app</h2>
    <p>Approvals, overdue advances, invoices due, messages from the administrator and other notifications can also reach you here.</p>
    {query.isError && <p className="form-error">{/could not find|column/i.test(query.error?.message || '') ? 'Alerts need the latest database update.' : query.error?.message}</p>}
    <div className="record-fields special-fields">
      <label className="alert-check wide-field"><input type="checkbox" checked={email} onChange={e => setEmail(e.target.checked)} disabled={!query.data} />
        <span><b>Email me</b><small>Sent to {query.data?.email || 'your login email'}</small></span></label>

      <div className="wide-field telegram-connect">
        <b>Telegram</b>
        {connected
          ? <div className="telegram-state connected">
            <CheckCircle2 size={18} />
            <span>Connected{query.data?.telegram_username ? ` as @${query.data.telegram_username}` : ''}<small>Notifications arrive in your chat with the company bot.</small></span>
            <button type="button" className="secondary-button" disabled={Boolean(busy)} onClick={() => save({ telegram_chat_id: '' }, 'Telegram disconnected.')}><Unlink size={15} />Disconnect</button>
          </div>
          : <div className="telegram-state">
            <span>{waiting ? 'Waiting for Telegram… press Start in the chat that opened.' : 'Not connected'}<small>{waiting ? 'This page updates by itself once you press Start.' : 'Opens the company bot in Telegram. Press Start there and you are done.'}</small></span>
            <button type="button" className="primary-button" disabled={Boolean(busy) || !query.data} onClick={connect}><Send size={15} />{busy === 'connect' ? 'Opening…' : waiting ? 'Open Telegram again' : 'Connect Telegram'}</button>
          </div>}
        <details className="telegram-manual">
          <summary>Enter a chat ID instead</summary>
          <label>Telegram chat ID
            <input inputMode="numeric" value={chat} onChange={e => setChat(e.target.value.trim())} placeholder="e.g. 123456789 (leave empty for no Telegram)" disabled={!query.data} />
            <small>Press Start on the company bot first, then message <b>@userinfobot</b> to see your chat ID.</small>
          </label>
        </details>
      </div>
    </div>
    <div className="profile-actions"><button className="primary-button" disabled={Boolean(busy) || !query.data} onClick={() => save()}><Send size={15} />{busy === 'save' ? 'Saving…' : 'Save alert settings'}</button></div>
  </section>;
}
