import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Cake, Download, PartyPopper, RotateCcw, Save, Share2, X } from 'lucide-react';
import { birthdaySettings, saveBirthdaySettings, staffBirthdayCard, todaysBirthdays } from '../api/client.js';
import { birthdayCardBlob, birthdayFileName } from '../lib/birthdayCard.js';
import { BIRTHDAY_DEFAULTS, BIRTHDAY_THEMES, birthdayTitle } from '../lib/birthdaySettings.js';
import { PercentSpinner } from './LoadingPercent.jsx';
import '../birthday.css';

const myanmarToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Yangon' });
const useBirthdaySettings = () => useQuery({ queryKey: ['birthday-settings'], queryFn: birthdaySettings, staleTime: 5 * 60_000, retry: false });

/** The card picture as an object URL (redrawn when the card or the settings change). */
function useCardPicture(card, settings, delay = 0) {
  const [state, setState] = useState({ url: '', blob: null, error: '' });
  useEffect(() => {
    if (!card || !settings) return undefined;
    let alive = true;
    let url = '';
    const timer = setTimeout(() => {
      birthdayCardBlob(card, settings).then(blob => {
        if (!alive) return;
        url = URL.createObjectURL(blob);
        setState({ url, blob, error: '' });
      }).catch(error => alive && setState({ url: '', blob: null, error: error.message || 'Could not make the card.' }));
    }, delay);
    return () => { alive = false; clearTimeout(timer); if (url) URL.revokeObjectURL(url); };
  }, [card, settings, delay]);
  return state;
}

/** The card picture with Download and Share. */
export function BirthdayCardDialog({ card, celebrate = false, onClose, notify }) {
  const settingsQuery = useBirthdaySettings();
  // Old database or no access to settings: fall back to the default wording.
  const settings = settingsQuery.data || (settingsQuery.isError ? BIRTHDAY_DEFAULTS : null);
  const state = useCardPicture(card, settings);
  useEffect(() => {
    const key = event => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  const fileName = birthdayFileName(card.name);
  const file = state.blob ? new File([state.blob], fileName, { type: 'image/png' }) : null;
  const canShare = Boolean(file && navigator.canShare?.({ files: [file] }));
  const share = async () => {
    try { await navigator.share({ files: [file], title: `Happy birthday ${card.name}` }); } catch (error) { if (error?.name !== 'AbortError') notify?.('Could not share the card. Download it instead.', 'error'); }
  };

  return <div className="modal-backdrop bday-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    {celebrate && <div className="bday-burst" aria-hidden="true">{Array.from({ length: 36 }, (_, i) => <i key={i} style={{ '--i': i }} />)}</div>}
    <section className="modal bday-modal" role="dialog" aria-label={`Birthday card for ${card.name}`}>
      <div className="modal-header">
        <div><div className="eyebrow">{celebrate ? 'HAPPY BIRTHDAY' : 'BIRTHDAY CARD'}</div><h2>{celebrate ? birthdayTitle(settings, card.name) : card.name}</h2></div>
        <button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button>
      </div>
      <div className="bday-picture">
        {state.url ? <img src={state.url} alt={`Birthday card for ${card.name}`} /> : state.error ? <p className="form-error">{state.error}</p> : <span className="bday-making"><PercentSpinner />Making the card…</span>}
      </div>
      <div className="modal-footer">
        {canShare && <button className="secondary-button" onClick={share}><Share2 size={15} />Share</button>}
        <a className={`primary-button${state.url ? '' : ' is-disabled'}`} href={state.url || undefined} download={fileName} aria-disabled={!state.url}><Download size={15} />Download picture</a>
      </div>
    </section>
  </div>;
}

/** Admin: Staff management > Birthday card. */
export function StaffBirthdayCard({ staffId, onClose, notify }) {
  const query = useQuery({ queryKey: ['birthday-card', staffId], queryFn: () => staffBirthdayCard(staffId) });
  if (query.isError) {
    return <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
      <section className="modal" role="dialog" aria-label="Birthday card">
        <div className="modal-header"><div><div className="eyebrow">BIRTHDAY CARD</div><h2>Could not make the card</h2></div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        <p className="form-error">{/staff_birthday_card|schema cache/i.test(query.error?.message || '') ? 'Birthday cards need the latest database update.' : query.error?.message}</p>
      </section>
    </div>;
  }
  if (!query.data) return null;
  return <BirthdayCardDialog card={query.data} onClose={onClose} notify={notify} />;
}

/**
 * The signed-in person's own birthday: a banner on their dashboard and the
 * card opens by itself once that day. Nobody else (admins included) sees it.
 */
export function BirthdayHost({ user, showBanner, notify }) {
  const query = useQuery({ queryKey: ['todays-birthdays', user?.id, myanmarToday()], queryFn: todaysBirthdays, enabled: Boolean(user?.id), staleTime: 60 * 60_000, retry: false });
  const cards = Array.isArray(query.data) ? query.data : [];
  const mine = cards.find(card => card.is_me);
  const settingsQuery = useBirthdaySettings();
  const [open, setOpen] = useState(null);

  useEffect(() => {
    if (!mine) return;
    const key = `tsg-bday-shown-${myanmarToday()}-${mine.staff_id}`;
    try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch { /* private mode */ }
    setOpen(mine);
  }, [mine]);

  if (!mine) return null;
  return <>
    {showBanner && <section className="bday-banner" aria-label="Your birthday">
      <span className="bday-banner-icon"><PartyPopper size={22} /></span>
      <div className="bday-banner-text">
        <b>{birthdayTitle(settingsQuery.data, mine.name)}</b>
        <span>Happy birthday from {(settingsQuery.data || BIRTHDAY_DEFAULTS).signature}</span>
      </div>
      <div className="bday-banner-actions">
        <button className="secondary-button" onClick={() => setOpen(mine)}><Cake size={15} />Birthday card</button>
      </div>
    </section>}
    {open && createPortal(<BirthdayCardDialog card={open} celebrate notify={notify} onClose={() => setOpen(null)} />, document.body)}
  </>;
}

/** Admin: Settings > Birthday card. Wording, colours and layout with a live preview. */
export function BirthdayCardSettings({ user, notify }) {
  const client = useQueryClient();
  const query = useBirthdaySettings();
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (query.data) setForm({ ...query.data, wishes: query.data.wishes.join('\n') }); }, [query.data]);
  const set = (key, value) => setForm(old => ({ ...old, [key]: value }));
  const [sample] = useState(() => ({ name: user?.name || 'Ngwe Phyo', designation: user?.designation || 'Service Engineer', avatar: user?.avatar || '' }));
  const settings = useMemo(() => (form ? { ...form, wishes: String(form.wishes).split(/\r?\n/).map(line => line.trim()).filter(Boolean) } : null), [form]);
  const preview = useCardPicture(sample, settings, 350);

  const save = async () => {
    setBusy(true);
    try {
      await saveBirthdaySettings(settings);
      await client.invalidateQueries({ queryKey: ['birthday-settings'] });
      notify?.('Birthday card saved. The next birthday cards use it.');
    } catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(false); }
  };
  const reset = () => setForm({ ...BIRTHDAY_DEFAULTS, wishes: BIRTHDAY_DEFAULTS.wishes.join('\n') });

  if (query.isError) return <section className="ins-panel"><p className="ins-error">{/birthday|schema cache/i.test(query.error?.message || '') ? 'The birthday card settings need the latest database update.' : query.error?.message}</p></section>;
  if (!form) return <section className="ins-panel"><p className="ins-empty">Loading…</p></section>;
  return <div className="bday-settings">
    <section className="ins-panel">
      <h2 className="ins-title"><Cake size={16} /> Wording</h2>
      <p className="ins-hint">Each staff member sees their card only in their own account, on their birthday. The person's name is added under the greeting automatically.</p>
      <div className="bday-form">
        <label className="hr-field">Greeting<input value={form.greeting} onChange={e => set('greeting', e.target.value)} placeholder={BIRTHDAY_DEFAULTS.greeting} maxLength={80} /></label>
        <label className="hr-field">Wishes (each line is a paragraph)<textarea rows={6} value={form.wishes} onChange={e => set('wishes', e.target.value)} maxLength={900} /></label>
        <div className="hr-grid">
          <label className="hr-field">Sign-off<input value={form.signOff} onChange={e => set('signOff', e.target.value)} placeholder="With Best Wishes," maxLength={60} /></label>
          <label className="hr-field">From<input value={form.signature} onChange={e => set('signature', e.target.value)} placeholder="TSG Power Family ❤️" maxLength={50} /></label>
        </div>
        <label className="hr-field">Company line (top of the card)<input value={form.header} onChange={e => set('header', e.target.value)} maxLength={40} /></label>
      </div>
      <h2 className="ins-title">Look</h2>
      <div className="bday-themes" role="radiogroup" aria-label="Colour theme">
        {BIRTHDAY_THEMES.map(([key, label]) => <button key={key} type="button" role="radio" aria-checked={form.theme === key}
          className={`bday-theme bday-theme-${key}${form.theme === key ? ' active' : ''}`} onClick={() => set('theme', key)}><i />{label}</button>)}
      </div>
      <div className="bday-checks">
        <label><input type="checkbox" checked={form.showPhoto} onChange={e => set('showPhoto', e.target.checked)} />Profile photo (a cake when off)</label>
        <label><input type="checkbox" checked={form.showDesignation} onChange={e => set('showDesignation', e.target.checked)} />Job title</label>
        <label><input type="checkbox" checked={form.showDecorations} onChange={e => set('showDecorations', e.target.checked)} />Balloons and confetti</label>
      </div>
      <div className="hr-savebar">
        <button className="secondary-button" type="button" onClick={reset}><RotateCcw size={15} />Back to the original</button>
        <button className="primary-button" disabled={busy} onClick={save}><Save size={15} />{busy ? 'Saving…' : 'Save birthday card'}</button>
      </div>
    </section>
    <section className="ins-panel bday-preview">
      <h2 className="ins-title">Preview</h2>
      <div className="bday-picture">
        {preview.url ? <img src={preview.url} alt="Birthday card preview" /> : preview.error ? <p className="form-error">{preview.error}</p> : <span className="bday-making"><PercentSpinner />Making the card…</span>}
      </div>
      <p className="ins-hint">Shown with your name as an example.</p>
    </section>
  </div>;
}
