import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BellRing, Send } from 'lucide-react';
import { apiRequest } from '../api/client.js';
import { bellSoundOn, playChime, setBellSound } from '../lib/bell.js';

// Get notifications by email as well as in the app.
export default function AlertSettings({ notify }) {
  const query = useQuery({ queryKey: ['alert-preferences'], queryFn: () => apiRequest('/alerts/preferences'), staleTime: 60_000 });
  const [email, setEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sound, setSound] = useState(bellSoundOn);
  const toggleSound = on => { setSound(on); setBellSound(on); if (on) playChime(); };
  useEffect(() => {
    if (query.data) setEmail(Boolean(query.data.email_alerts));
  }, [query.data]);

  const save = async () => {
    setBusy(true);
    try {
      await apiRequest('/alerts/preferences', { method: 'PUT', body: JSON.stringify({ email_alerts: email }) });
      await query.refetch();
      notify?.(email ? 'You will get your notifications by email too.' : 'Email notifications turned off.');
    } catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(false); }
  };

  return <section className="panel profile-panel alert-settings">
    <h2><BellRing size={18} />Email notifications</h2>
    <p>Approvals, petty cash claims, invoices due and every other notification also reach you by email. Messages the admin sends by email always reach you.</p>
    {query.isError && <p className="form-error">{/could not find|column/i.test(query.error?.message || '') ? 'Email notifications need the latest database update.' : query.error?.message}</p>}
    <div className="record-fields special-fields">
      <label className="alert-check wide-field"><input type="checkbox" checked={email} onChange={e => setEmail(e.target.checked)} disabled={!query.data} />
        <span><b>Email me my notifications</b><small>Sent to {query.data?.email || 'your login email'}</small></span></label>
      <label className="alert-check wide-field"><input type="checkbox" checked={sound} onChange={e => toggleSound(e.target.checked)} />
        <span><b>Bell sound</b><small>A short chime when a new notification arrives. Saved on this device straight away.</small></span></label>
    </div>
    <div className="profile-actions"><button className="primary-button" disabled={busy || !query.data} onClick={save}><Send size={15} />{busy ? 'Saving…' : 'Save'}</button></div>
  </section>;
}
