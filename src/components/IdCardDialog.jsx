import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Printer, X } from 'lucide-react';
import { issueIdCard, myIdCard, staffIdCards } from '../api/client.js';
import { idCardsDocument, idCardValidUntil, printIdCards } from '../lib/idCard.js';
import { FieldProblem, MissingSummary, useMissingFields } from './MissingFields.jsx';
import '../hr.css';

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const todayIso = () => new Date().toISOString().slice(0, 10);
const logoUrl = () => new URL('/tsg-mark.png', window.location.href).href;
const Preview = ({ card }) => <div className="idcard-preview"><iframe title="ID card preview" srcDoc={idCardsDocument([card], { logoUrl: logoUrl() })} /></div>;

// Admin: Staff management → ⋯ → Generate ID card. The admin fills in every
// detail on the card and its dates; the photo is the account's profile picture.
export default function IdCardDialog({ staffId, staffName, notify, onClose }) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['staff-id-card', staffId], queryFn: () => staffIdCards([staffId]).then(list => list[0] || null) });
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (key, value) => setForm(old => ({ ...old, [key]: value }));

  useEffect(() => {
    const card = query.data;
    if (!card || form) return;
    const issued = card.issued_on || todayIso();
    setForm({
      employee_id: card.employee_id || '', designation: card.designation === 'Staff' ? '' : card.designation || '', phone: card.phone || '',
      blood_group: card.blood_group || '', emergency_contact: card.emergency_contact || '',
      issued_on: issued, valid_until: card.valid_until || idCardValidUntil(issued),
    });
  }, [query.data, form]);

  const card = query.data && form ? { ...query.data, ...form } : null;
  const toFill = [];
  if (form) {
    if (!form.employee_id.trim()) toFill.push({ key: 'employee_id', label: 'Employee ID', message: 'Required' });
    if (!form.designation.trim()) toFill.push({ key: 'designation', label: 'Designation', message: 'Required' });
    if (!form.issued_on) toFill.push({ key: 'issued_on', label: 'Issued', message: 'Required' });
    if (!form.valid_until) toFill.push({ key: 'valid_until', label: 'Valid until', message: 'Required' });
    else if (form.issued_on && form.valid_until <= form.issued_on) toFill.push({ key: 'valid_until', label: 'Valid until', message: 'Must be after the issue date' });
  }
  const missing = useMissingFields(toFill);
  const say = key => <FieldProblem message={missing.problemFor(key)} />;

  const save = async () => {
    setBusy(true);
    try {
      const issued = await issueIdCard(staffId, form);
      await client.invalidateQueries({ queryKey: ['module', 'staff'] });
      await client.invalidateQueries({ queryKey: ['staff-id-card', staffId] });
      try { printIdCards([issued]); } catch (error) { notify?.(error.message, 'error'); }
      notify?.(`ID card for ${issued.name} saved. ${staffName || 'The staff member'} can now download it with the Download ID card button in the sidebar.`);
      onClose();
    } catch (error) { notify?.(/staff_employee_id_key|already used/i.test(error.message) ? 'That employee ID is already used by another staff member.' : error.message, 'error'); }
    finally { setBusy(false); }
  };

  return <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <section className="modal idcard-modal" ref={missing.root} role="dialog" aria-modal="true" aria-labelledby="idcard-title">
      <div className="modal-header">
        <div><div className="eyebrow">STAFF ID CARD · {staffName}</div><h2 id="idcard-title">Generate ID card</h2></div>
        <button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={18} /></button>
      </div>
      {query.isError && <p className="ins-error">{query.error?.message}</p>}
      {query.isLoading && <p className="hr-muted">Loading…</p>}
      {card && <div className="idcard-layout">
        <div className="idcard-side idcard-form">
          <label {...missing.attrs('employee_id')}>Employee ID<input value={form.employee_id} onChange={e => set('employee_id', e.target.value.toUpperCase())} placeholder="e.g. TSG-0012" />{say('employee_id')}</label>
          <label {...missing.attrs('designation')}>Designation<input value={form.designation} onChange={e => set('designation', e.target.value)} placeholder="e.g. Senior Technician" />{say('designation')}</label>
          <label>Phone<input value={form.phone} onChange={e => set('phone', e.target.value)} placeholder="09 …" /></label>
          <label>Blood group<select value={form.blood_group} onChange={e => set('blood_group', e.target.value)}><option value="">—</option>{BLOOD_GROUPS.map(group => <option key={group}>{group}</option>)}</select></label>
          <label className="idcard-wide">Emergency contact<input value={form.emergency_contact} onChange={e => set('emergency_contact', e.target.value)} placeholder="e.g. Daw Mya · 09 123456789" /></label>
          <label {...missing.attrs('issued_on')}>Issued<input type="date" value={form.issued_on} onChange={e => setForm(old => ({ ...old, issued_on: e.target.value, valid_until: idCardValidUntil(e.target.value) }))} />{say('issued_on')}</label>
          <label {...missing.attrs('valid_until')}>Valid until<input type="date" min={form.issued_on} value={form.valid_until} onChange={e => set('valid_until', e.target.value)} />{say('valid_until')}</label>
          <p className="ins-hint idcard-wide">{card.has_photo
            ? 'Photo: taken from the profile picture.'
            : 'No profile picture yet: the card shows initials. Add one in Account management → Update photo.'}
            {' '}Name and short name come from the staff record.</p>
          {form.valid_until <= form.issued_on && <p className="field-error idcard-wide">The card must be valid after the issue date.</p>}
        </div>
        <Preview card={card} />
      </div>}
      <MissingSummary missing={missing} />
      <div className="modal-footer">
        <button className="secondary-button" onClick={onClose}>Cancel</button>
        <button className="primary-button" disabled={busy || !form} onClick={() => missing.check() && save()}><Printer size={15} />{busy ? 'Saving…' : 'Save & download ID card'}</button>
      </div>
    </section>
  </div>;
}

// Staff (sidebar button): their own card exactly as the admin issued it. Download only.
function MyIdCard({ notify }) {
  const query = useQuery({ queryKey: ['my-id-card'], queryFn: myIdCard });
  const card = query.data;
  const expired = card?.valid_until && card.valid_until < todayIso();
  return <section className="panel idcard-panel">
    <div className="idcard-panel-head">
      <div><h2>My staff ID card</h2>
        <p className="hr-muted">{card
          ? `Issued by the admin · valid until ${new Date(`${card.valid_until}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}${expired ? ' (expired: ask the admin for a new card)' : ''}. To correct anything on it, ask the admin.`
          : query.isLoading ? 'Loading…' : 'Your ID card has not been issued yet. The admin generates it.'}</p></div>
      {card && <button className="primary-button" onClick={() => { try { printIdCards([card]); } catch (error) { notify?.(error.message, 'error'); } }}><Download size={15} />Download ID card</button>}
    </div>
    {query.isError && <p className="ins-error">{query.error?.message}</p>}
    {card && <Preview card={card} />}
  </section>;
}

// Staff sidebar button → their own card in a window. Download only.
export function MyIdCardDialog({ notify, onClose }) {
  return <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <section className="modal idcard-modal idcard-mine" role="dialog" aria-modal="true" aria-label="My staff ID card">
      <div className="modal-header">
        <div><div className="eyebrow">STAFF ID CARD</div></div>
        <button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={18} /></button>
      </div>
      <MyIdCard notify={notify} />
    </section>
  </div>;
}
