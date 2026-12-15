import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer, X } from 'lucide-react';
import { staffIdCards } from '../api/client.js';
import { idCardsDocument, idCardValidUntil, printIdCards } from '../lib/idCard.js';
import '../hr.css';

// Staff ID cards. Admin chooses staff (all active staff are listed); everyone
// else gets their own card. Shows a live preview and prints / saves as PDF.
export default function IdCardDialog({ admin, notify, onClose }) {
  const query = useQuery({ queryKey: ['staff-id-cards'], queryFn: () => staffIdCards() });
  const cards = useMemo(() => query.data || [], [query.data]);
  const [picked, setPicked] = useState(null);
  const [issued, setIssued] = useState(() => new Date().toISOString().slice(0, 10));
  const [validUntil, setValidUntil] = useState(() => idCardValidUntil(new Date().toISOString().slice(0, 10)));
  const [search, setSearch] = useState('');
  const chosenIds = picked ?? (admin ? [] : cards.map(card => card.id));
  const chosen = cards.filter(card => chosenIds.includes(card.id));
  const previewCard = chosen[0] || cards[0];
  const visible = cards.filter(card => !search || `${card.name} ${card.short_name} ${card.employee_id} ${card.designation}`.toLowerCase().includes(search.toLowerCase()));
  const toggle = id => setPicked(old => { const list = old ?? []; return list.includes(id) ? list.filter(x => x !== id) : [...list, id]; });
  const missing = previewCard ? ['avatar', 'phone', 'blood_group', 'emergency_contact'].filter(key => !previewCard[key]) : [];
  const preview = previewCard ? idCardsDocument([previewCard], { logoUrl: new URL('/tsg-mark.png', window.location.href).href, issued, validUntil }) : '';

  const print = () => {
    try { printIdCards(chosen, { issued, validUntil }); notify?.(`${chosen.length} ID card${chosen.length === 1 ? '' : 's'} ready to print or save as PDF.`); }
    catch (error) { notify?.(error.message, 'error'); }
  };

  return <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <section className="modal idcard-modal" role="dialog" aria-modal="true" aria-labelledby="idcard-title">
      <div className="modal-header">
        <div><div className="eyebrow">STAFF ID CARD</div><h2 id="idcard-title">{admin ? 'Generate staff ID cards' : 'My staff ID card'}</h2></div>
        <button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={18} /></button>
      </div>
      {query.isError && <p className="ins-error">{query.error?.message}</p>}
      <div className="idcard-layout">
        <div className="idcard-side">
          <div className="idcard-dates">
            <label>Issued<input type="date" value={issued} onChange={e => { setIssued(e.target.value); setValidUntil(idCardValidUntil(e.target.value)); }} /></label>
            <label>Valid until<input type="date" min={issued} value={validUntil} onChange={e => setValidUntil(e.target.value)} /></label>
          </div>
          {admin && <>
            <div className="idcard-tools">
              <input placeholder="Search staff…" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search staff" />
              <button type="button" className="ins-btn" onClick={() => setPicked(chosenIds.length === cards.length ? [] : cards.map(card => card.id))}>{chosenIds.length === cards.length && cards.length ? 'Clear' : 'All'}</button>
            </div>
            <div className="idcard-list" role="list">
              {query.isLoading && <p className="hr-muted">Loading staff…</p>}
              {visible.map(card => <label key={card.id} role="listitem" className={chosenIds.includes(card.id) ? 'on' : ''}>
                <input type="checkbox" checked={chosenIds.includes(card.id)} onChange={() => toggle(card.id)} />
                <span><b>{card.name}</b><small>{[card.employee_id, card.designation].filter(Boolean).join(' · ')}</small></span>
              </label>)}
            </div>
          </>}
          {missing.length > 0 && <p className="ins-hint">{previewCard.name}: no {missing.map(key => ({ avatar: 'photo', phone: 'phone', blood_group: 'blood group', emergency_contact: 'emergency contact' })[key]).join(', ')} yet. {admin ? 'Add them in Staff management (photo: Account management → Update photo).' : 'Ask the administrator to add them.'}</p>}
        </div>
        <div className="idcard-preview">
          {preview ? <iframe title="ID card preview" srcDoc={preview} /> : <p className="hr-muted">{query.isLoading ? '' : 'No staff record found.'}</p>}
        </div>
      </div>
      <div className="modal-footer">
        <button className="secondary-button" onClick={onClose}>Close</button>
        <button className="primary-button" disabled={!chosen.length} onClick={print}><Printer size={15} />{chosen.length > 1 ? `Print ${chosen.length} cards / PDF` : 'Print / save PDF'}</button>
      </div>
    </section>
  </div>;
}

