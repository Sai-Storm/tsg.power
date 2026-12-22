import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PartyPopper, Send, Sparkles, Trash2, X } from 'lucide-react';
import { deleteCelebration, listCelebrations, sendCelebration, settingLists } from '../api/client.js';
import { confirmDialog } from './AskDialog.jsx';
import { listOrDefaults } from '../lib/dropdownLists.js';
import '../celebrations.css';

// Celebration cards (Christmas, New Year, company anniversary...). The admin
// writes one in Settings > Celebration cards and sends it to everyone: each
// person gets a notification, and the card opens once when they use the app
// between the "show from" and "show until" dates.

export const CELEBRATION_THEMES = [
  ['festive', 'Christmas red & green'], ['gold', 'Anniversary gold'], ['night', 'New Year night'], ['bloom', 'Flowers pink'], ['ocean', 'Calm blue'],
];
const TEMPLATES = {
  Christmas: { title: 'Merry Christmas! 🎄', message: 'Thank you for your hard work this year. Wishing you and your family a joyful Christmas full of peace and happiness.', theme: 'festive' },
  'New Year': { title: 'Happy New Year! 🎆', message: 'May the new year bring you good health, success and many happy moments. Thank you for being part of our team.', theme: 'night' },
  'Company anniversary': { title: 'Happy Company Anniversary! 🎉', message: 'Today we celebrate another year of TSG Power. Every job done well is thanks to you. Thank you for growing with us!', theme: 'gold' },
  Thingyan: { title: 'Happy Thingyan! 💦', message: 'Wishing you a happy and peaceful water festival and a bright Myanmar New Year.', theme: 'ocean' },
  Thadingyut: { title: 'Happy Thadingyut! 🪔', message: 'May the festival of lights bring you and your family happiness and good health.', theme: 'night' },
};
const today = () => new Date().toLocaleDateString('en-CA');
const addDays = (iso, days) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + days); return d.toLocaleDateString('en-CA'); };
const fmt = iso => (iso ? new Date(`${String(iso).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const seenKey = id => `tsg-celebration-seen-${id}`;

export function CelebrationCard({ card, compact = false }) {
  const pieces = useMemo(() => Array.from({ length: compact ? 14 : 26 }, (_, index) => ({
    left: (index * 37) % 100, delay: (index % 9) * 0.45, size: 6 + (index % 4) * 3,
  })), [compact]);
  return <article className={`cel-card cel-${card.theme || 'festive'}${compact ? ' compact' : ''}`} aria-label={card.title}>
    <div className="cel-fall" aria-hidden="true">{pieces.map((piece, index) => <i key={index} style={{ left: `${piece.left}%`, animationDelay: `${piece.delay}s`, width: piece.size, height: piece.size }} />)}</div>
    <div className="cel-body">
      <span className="cel-occasion"><Sparkles size={14} />{card.occasion}</span>
      <h2>{card.title}</h2>
      <p>{card.message}</p>
      <span className="cel-sign">{card.sign_off || 'TSG Power Family ❤️'}</span>
    </div>
  </article>;
}

/** Shows an active card once per person (on every device they use, at most once a day after closing). */
export function CelebrationHost({ user }) {
  const query = useQuery({ queryKey: ['celebrations'], queryFn: listCelebrations, enabled: Boolean(user?.id), staleTime: 30 * 60_000, retry: false });
  const [open, setOpen] = useState(null);
  useEffect(() => {
    const day = today();
    const card = (query.data || []).find(item => String(item.show_from) <= day && String(item.show_until) >= day && !localStorage.getItem(seenKey(item.id)));
    if (card) setOpen(card);
  }, [query.data]);
  if (!open) return null;
  const close = () => { try { localStorage.setItem(seenKey(open.id), '1'); } catch { /* private mode */ } setOpen(null); };
  return createPortal(<div className="modal-backdrop cel-backdrop" onMouseDown={event => event.target === event.currentTarget && close()}>
    <section className="cel-dialog" role="dialog" aria-modal="true" aria-label={open.title}>
      <button type="button" className="cel-close" onClick={close} aria-label="Close"><X size={18} /></button>
      <CelebrationCard card={open} />
      <button type="button" className="primary-button cel-thanks" onClick={close}>Thank you!</button>
    </section>
  </div>, document.body);
}

/** Admin: Settings > Celebration cards. */
export function CelebrationSettings({ notify }) {
  const client = useQueryClient();
  const sent = useQuery({ queryKey: ['celebrations'], queryFn: listCelebrations });
  const occasions = useQuery({ queryKey: ['setting-lists', ['celebration_occasions']], queryFn: () => settingLists(['celebration_occasions']) });
  const occasionList = listOrDefaults('celebration_occasions', occasions.data?.celebration_occasions);
  const [form, setForm] = useState(() => ({ occasion: 'Christmas', ...TEMPLATES.Christmas, sign_off: 'TSG Power Family ❤️', show_from: today(), show_until: addDays(today(), 2) }));
  const [busy, setBusy] = useState(false);
  const set = (key, value) => setForm(old => ({ ...old, [key]: value }));
  const pickOccasion = occasion => setForm(old => ({ ...old, occasion, ...(TEMPLATES[occasion] || {}) }));

  const send = async event => {
    event.preventDefault();
    if (!form.message.trim()) { notify?.('Write the message on the card.', 'error'); return; }
    if (form.show_until < form.show_from) { notify?.('"Show until" cannot be before "Show from".', 'error'); return; }
    if (!await confirmDialog(`Send "${form.title}" to everyone?\n\nEach person gets a notification, and the card opens once when they use the app between ${fmt(form.show_from)} and ${fmt(form.show_until)}.`, { title: 'Send celebration card', confirmLabel: 'Send to everyone' })) return;
    setBusy(true);
    try {
      await sendCelebration(form);
      await client.invalidateQueries({ queryKey: ['celebrations'] });
      notify?.('Celebration card sent to everyone.');
    } catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(false); }
  };
  const remove = async card => {
    if (!await confirmDialog(`Delete "${card.title}"? It will no longer open for anyone.`, { title: 'Delete card', confirmLabel: 'Delete', tone: 'danger' })) return;
    try { await deleteCelebration(card.id); await client.invalidateQueries({ queryKey: ['celebrations'] }); notify?.('Card deleted.'); }
    catch (error) { notify?.(error.message, 'error'); }
  };

  return <div className="cel-settings">
    <section className="ins-panel">
      <h2 className="ins-title"><PartyPopper size={16} /> New card</h2>
      <form className="hr-grid cel-form" onSubmit={send}>
        <label className="hr-field">Occasion<select value={form.occasion} onChange={e => pickOccasion(e.target.value)}>{[...new Set([...occasionList, form.occasion])].map(item => <option key={item}>{item}</option>)}</select>
          <small>Change the list in Settings → Dropdown lists.</small></label>
        <label className="hr-field">Colours<select value={form.theme} onChange={e => set('theme', e.target.value)}>{CELEBRATION_THEMES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="hr-field settings-wide">Title<input required maxLength={80} value={form.title} onChange={e => set('title', e.target.value)} /></label>
        <label className="hr-field settings-wide">Message<textarea required rows={4} maxLength={600} value={form.message} onChange={e => set('message', e.target.value)} /></label>
        <label className="hr-field">From<input maxLength={60} value={form.sign_off} onChange={e => set('sign_off', e.target.value)} placeholder="TSG Power Family ❤️" /></label>
        <label className="hr-field">Show from<input type="date" required value={form.show_from} onChange={e => setForm(old => ({ ...old, show_from: e.target.value, show_until: old.show_until < e.target.value ? e.target.value : old.show_until }))} /></label>
        <label className="hr-field">Show until<input type="date" required min={form.show_from} value={form.show_until} onChange={e => set('show_until', e.target.value)} /></label>
        <div className="settings-wide hr-form-actions"><button className="primary-button" disabled={busy}><Send size={15} />{busy ? 'Sending…' : 'Send to everyone'}</button></div>
      </form>
    </section>
    <section className="ins-panel">
      <h2 className="ins-title">Preview</h2>
      <CelebrationCard card={form} compact />
    </section>
    <section className="ins-panel settings-wide-panel">
      <h2 className="ins-title">Cards sent</h2>
      {sent.isError && <p className="ins-error">{/celebrations|schema cache/i.test(sent.error?.message || '') ? 'Celebration cards need the latest database update.' : sent.error?.message}</p>}
      {!sent.isLoading && !(sent.data || []).length && <p className="ins-empty">No cards yet.</p>}
      <ul className="cel-sent">
        {(sent.data || []).map(card => <li key={card.id}>
          <span><b>{card.title}</b><small>{card.occasion} · shown {fmt(card.show_from)} – {fmt(card.show_until)}</small></span>
          <button type="button" className="ins-btn danger" onClick={() => remove(card)} aria-label={`Delete ${card.title}`}><Trash2 size={14} /></button>
        </li>)}
      </ul>
    </section>
  </div>;
}
