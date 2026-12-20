import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Mail, RefreshCw, Save, Send } from 'lucide-react';
import { emailSettings, retryFailedEmails, saveEmailSettings, sendTestEmail } from '../api/client.js';

// Settings > Email (admin): notifications by email on/off, is it working, test.

const SETUP = {
  unreachable: ['The email service is not installed yet', 'Deploy the "deliver-messages" function in Supabase (see "Email notifications" in the README).'],
  'not-configured': ['The sending account is missing', 'In Supabase > Edge Functions > Secrets, add GMAIL_USER and GMAIL_APP_PASSWORD.'],
};

export default function EmailSettings({ notify }) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['email-settings'], queryFn: emailSettings });
  const [enabled, setEnabled] = useState(true);
  const [appUrl, setAppUrl] = useState('');
  const [busy, setBusy] = useState('');
  const saved = query.data;
  useEffect(() => { if (saved) { setEnabled(saved.enabled); setAppUrl(saved.appUrl); } }, [saved?.enabled, saved?.appUrl]);   // not on every status refresh: keeps what is being typed

  const run = async (name, work) => {
    setBusy(name);
    try { await work(); } catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(''); queryClient.invalidateQueries({ queryKey: ['email-settings'] }); }
  };
  const save = () => run('save', async () => {
    await saveEmailSettings({ enabled, appUrl });
    notify?.(enabled ? 'Notifications are sent by email too.' : 'Notification emails are off. Notifications stay in the app.');
  });
  const test = () => run('test', async () => {
    const { email, delivery } = await sendTestEmail();
    if (delivery.sent) notify?.(`Test email sent to ${email}. Check the spam folder if you do not see it.`);
    else if (SETUP[delivery.note]) notify?.(`${SETUP[delivery.note][0]}. ${SETUP[delivery.note][1]}`, 'error');
    else if (delivery.error) notify?.(`The test email was not sent: ${delivery.error}`, 'error');
    else notify?.(`The test email to ${email} is still being sent.`, 'info');
  });
  const retry = () => run('retry', async () => {
    const count = await retryFailedEmails();
    notify?.(count ? `Trying ${count} email${count === 1 ? '' : 's'} again.` : 'There is nothing to send again.', 'info');
  });

  if (query.isLoading) return <section className="ins-panel"><p className="ins-empty">Loading…</p></section>;
  if (query.isError) return <section className="ins-panel"><p className="ins-error">{/could not find the function|email_status/i.test(query.error?.message || '') ? 'Email settings need the latest database update.' : query.error?.message}</p></section>;

  const { status } = saved;
  const problem = SETUP[saved.service] || (status.error ? ['The last email could not be sent', status.error] : null);
  return <>
    <section className="ins-panel">
      <h2 className="ins-title"><Mail size={16} /> Notifications by email</h2>
      <div className={`email-state ${problem ? 'bad' : 'ok'}`} role="status">
        {problem ? <AlertCircle size={20} /> : <CheckCircle2 size={20} />}
        <span><b>{problem ? problem[0] : 'Email is set up'}</b>
          <small>{problem ? problem[1] : `Sending with ${saved.service === 'gmail' ? 'Gmail' : 'Resend'}. ${status.instant ? 'Emails go out as soon as a notification is created.' : 'Switch on the pg_net extension in Supabase so emails go out straight away.'}`}</small></span>
      </div>
      <label className="voice-switch-row">
        <span><b>Email every notification</b><small>{enabled ? `${status.receiving} of ${status.accounts} accounts get emails. Each person can switch theirs off in My profile.` : 'Notifications are shown in the app only.'}</small></span>
        <button type="button" role="switch" aria-checked={enabled} aria-label="Email every notification" className={`voice-switch${enabled ? ' on' : ''}`} onClick={() => setEnabled(value => !value)}><i /></button>
      </label>
      <div className="hr-grid">
        <label className="hr-field">Address of the app
          <input inputMode="url" value={appUrl} maxLength={200} onChange={event => setAppUrl(event.target.value)} placeholder="https://erp.tsgpower.workers.dev" />
          <small>The &quot;Open TSG Power&quot; button in each email goes here.</small>
        </label>
      </div>
      <dl className="email-counts">
        <div><dt>Sent, last 7 days</dt><dd>{status.sent}</dd></div>
        <div><dt>Waiting</dt><dd>{status.queued}</dd></div>
        <div><dt>Failed, last 3 days</dt><dd>{status.failed}</dd></div>
      </dl>
      <div className="voice-actions">
        <button type="button" className="secondary-button" onClick={test} disabled={Boolean(busy)}><Send size={15} />{busy === 'test' ? 'Sending…' : 'Send me a test email'}</button>
        {status.error && <button type="button" className="secondary-button" onClick={retry} disabled={Boolean(busy)}><RefreshCw size={15} />{busy === 'retry' ? 'Trying…' : 'Try failed emails again'}</button>}
      </div>
    </section>
    <div className="hr-savebar settings-static"><button className="primary-button" disabled={Boolean(busy)} onClick={save}><Save size={15} />{busy === 'save' ? 'Saving…' : 'Save'}</button></div>
  </>;
}
