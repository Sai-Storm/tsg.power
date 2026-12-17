import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Cake, Download, PartyPopper, Share2, X } from 'lucide-react';
import { staffBirthdayCard, todaysBirthdays } from '../api/client.js';
import { birthdayCardBlob, birthdayFileName } from '../lib/birthdayCard.js';
import '../birthday.css';

const myanmarToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Yangon' });

/** The card picture with Download and Share. */
export function BirthdayCardDialog({ card, celebrate = false, onClose, notify }) {
  const [state, setState] = useState({ url: '', blob: null, error: '' });
  useEffect(() => {
    let alive = true;
    let url = '';
    birthdayCardBlob(card).then(blob => {
      if (!alive) return;
      url = URL.createObjectURL(blob);
      setState({ url, blob, error: '' });
    }).catch(error => alive && setState({ url: '', blob: null, error: error.message || 'Could not make the card.' }));
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [card]);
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
        <div><div className="eyebrow">{celebrate ? 'HAPPY BIRTHDAY' : 'BIRTHDAY CARD'}</div><h2>{celebrate ? `🎂 မွေးနေ့မှာ ပျော်ရွှင်ပါစေ။ ${card.name}` : card.name}</h2></div>
        <button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button>
      </div>
      <div className="bday-picture">
        {state.url ? <img src={state.url} alt={`Birthday card for ${card.name}`} /> : state.error ? <p className="form-error">{state.error}</p> : <span className="bday-making"><span className="page-spinner" />Making the card…</span>}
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
 * Today's birthdays: a banner on the dashboard for everyone, and the card
 * opens by itself once for the birthday person.
 */
export function BirthdayHost({ user, showBanner, notify }) {
  const query = useQuery({ queryKey: ['todays-birthdays', user?.id, myanmarToday()], queryFn: todaysBirthdays, enabled: Boolean(user?.id), staleTime: 60 * 60_000, retry: false });
  const cards = Array.isArray(query.data) ? query.data : [];
  const [open, setOpen] = useState(null);
  const mine = cards.find(card => card.is_me);

  useEffect(() => {
    if (!mine) return;
    const key = `tsg-bday-shown-${myanmarToday()}-${mine.staff_id}`;
    try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch { /* private mode */ }
    setOpen({ card: mine, celebrate: true });
  }, [mine]);

  return <>
    {showBanner && cards.length > 0 && <section className="bday-banner" aria-label="Today's birthdays">
      <span className="bday-banner-icon"><PartyPopper size={22} /></span>
      <div className="bday-banner-text">
        <b>{mine ? `🎂 မွေးနေ့မှာ ပျော်ရွှင်ပါစေ။ ${mine.name}` : `🎉 Today is ${cards.map(card => card.name).join(' & ')}'s birthday`}</b>
        <span>{mine ? 'Happy birthday from the TSG Power Family!' : 'Send your wishes and share the birthday card.'}</span>
      </div>
      <div className="bday-banner-actions">
        {cards.map(card => <button key={card.staff_id} className="secondary-button" onClick={() => setOpen({ card, celebrate: card.is_me })}><Cake size={15} />{cards.length > 1 ? card.name : 'Birthday card'}</button>)}
      </div>
    </section>}
    {open && <BirthdayCardDialog card={open.card} celebrate={open.celebrate} notify={notify} onClose={() => setOpen(null)} />}
  </>;
}
