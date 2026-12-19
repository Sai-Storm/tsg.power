import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { shortNameAvailable } from '../../api/client.js';
import { FieldProblem, MissingSummary, useMissingFields } from '../../components/MissingFields.jsx';

// Admin edits an existing account: name, username, phone, short name and role.
// The short name goes into every document number this person makes.
// Two roles: Admin and Staff.
const ROLE_NOTES = {
  Admin: 'Approves, releases, settles and manages everything.',
  Staff: 'Sees only their own work.',
};
const initialsOf = name => String(name || '').split(/\s+/).filter(Boolean).map(word => word[0]).join('').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

export default function AccountEditDialog({ dialog, currentUserId, onClose, onConfirm }) {
  const record = dialog.row?._record || {};
  const self = String(record.id || dialog.row?._id) === String(currentUserId);
  const [form, setForm] = useState({
    name: record.user || record.name || dialog.row?.[0] || '',
    username: record.username || '',
    phone: record.phone || '',
    short_name: record.short_name || '',
    role: record.role === 'Admin' ? 'Admin' : 'Staff',
  });
  const [taken, setTaken] = useState(false);
  const set = (key, value) => setForm(old => ({ ...old, [key]: value }));
  const changedShort = form.short_name !== (record.short_name || '');

  useEffect(() => {
    if (!changedShort || !/^[A-Z0-9]{1,6}$/.test(form.short_name)) { setTaken(false); return undefined; }
    let live = true;
    const timer = setTimeout(async () => {
      try {
        // The account's own staff record may keep its current short name.
        const free = await shortNameAvailable(form.short_name, null);
        if (live) setTaken(!free);
      } catch { if (live) setTaken(false); }
    }, 300);
    return () => { live = false; clearTimeout(timer); };
  }, [form.short_name, changedShort]);

  const problems = [];
  if (form.name.trim().length < 2) problems.push({ key: 'name', label: 'Full name', message: form.name.trim() ? 'At least 2 letters' : 'Required' });
  if (form.username.trim().length < 3) problems.push({ key: 'username', label: 'Username', message: form.username.trim() ? 'At least 3 characters' : 'Required' });
  if (!/^[A-Z0-9]{1,6}$/.test(form.short_name)) problems.push({ key: 'short_name', label: 'Short name', message: 'Required' });
  else if (taken) problems.push({ key: 'short_name', label: 'Short name', message: 'Already used by someone else' });
  const missing = useMissingFields(problems);
  const say = key => <FieldProblem message={missing.problemFor(key)} />;
  const save = () => {
    if (!missing.check()) return;
    onConfirm({ accountEdit: { ...form, name: form.name.trim(), username: form.username.trim(), phone: form.phone.trim(), original: record } });
  };
  const month = new Date().toLocaleString('en-US', { month: 'short' });

  return <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <section className="modal" ref={missing.root} role="dialog" aria-modal="true" aria-labelledby="account-edit-title">
      <div className="modal-header">
        <div><div className="eyebrow">ACCOUNT · {dialog.row?.[0]}</div><h2 id="account-edit-title">Edit account</h2></div>
        <button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={18} /></button>
      </div>
      <div className="record-fields special-fields">
        <label {...missing.attrs('name')}>Full name<input value={form.name} onChange={e => set('name', e.target.value)} placeholder="Staff member name" />{say('name')}</label>
        <label {...missing.attrs('username')}>Username<input value={form.username} onChange={e => set('username', e.target.value.trim())} />{say('username')}</label>
        <label>Phone<input value={form.phone} onChange={e => set('phone', e.target.value)} placeholder="09 …" /></label>
        <label {...missing.attrs('short_name')}>Short name
          <input value={form.short_name} maxLength={6} onChange={e => set('short_name', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} placeholder={initialsOf(form.name) || 'e.g. NP'} />
          <small className={taken ? 'field-error' : ''}>{taken
            ? `${form.short_name} is already used by someone else.`
            : `Used in new document numbers, e.g. TSG-${form.short_name || 'NP'}-${month}-001. Old numbers do not change.`}</small>
          {!taken && say('short_name')}
        </label>
        <label>Role
          <select value={form.role} disabled={self} onChange={e => set('role', e.target.value)}>
            {['Staff', 'Admin'].map(role => <option key={role}>{role}</option>)}
          </select>
          <small>{self ? 'You cannot change your own role.' : ROLE_NOTES[form.role]}</small>
        </label>
      </div>
      <MissingSummary missing={missing} />
      <div className="modal-footer">
        <button className="secondary-button" onClick={onClose}>Cancel</button>
        <button className="primary-button" onClick={save}>Save account</button>
      </div>
    </section>
  </div>;
}
