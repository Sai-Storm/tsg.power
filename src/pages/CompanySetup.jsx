import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Hash, Landmark, Save, SlidersHorizontal, UserRound } from 'lucide-react';
import { listBanks, listStaffShortNames, saveBank, saveSettingValues, saveShortName, settingValues } from '../api/client.js';
import '../insights.css';
import '../hr.css';

// Settings that drive numbering, banks, short names, due dates, OT and bonus.
// Admin only (the database refuses anyone else).

const PREFIXES = [
  ['job_order_prefix', 'Job order', 'TSG', p => `${p}-NP-${new Date().toLocaleString('en-US', { month: 'short' })}-001`],
  ['invoice_prefix', 'Invoice', 'INV-', p => `${p}${new Date().getFullYear()}-0001`],
  ['expense_prefix', 'Expense reference', 'EV-', p => `${p}${new Date().getFullYear()}-0001`],
  ['advance_prefix', 'Advance reference', 'ADV-', p => `${p}${new Date().getFullYear()}-0001`],
  ['receipt_prefix', 'Official receipt', 'OR-', p => `${p}${new Date().getFullYear()}-0001`],
  ['cash_prefix', 'Cash / bank voucher (payment reference)', 'CASH-', p => `${p}${new Date().getFullYear()}-0001`],
  ['quotation_prefix', 'Quotation', 'QT-', p => `${p}${new Date().getFullYear()}-0001`],
  ['loan_prefix', 'Staff loan', 'LN-', p => `${p}${new Date().getFullYear()}-0001`],
  ['leave_prefix', 'Leave request', 'LV-', p => `${p}${new Date().getFullYear()}-0001`],
  ['overtime_prefix', 'Overtime', 'OT-', p => `${p}${new Date().getFullYear()}-0001`],
];
const RULES = [
  ['default_due_days', 'Default payment period (days after invoice date)', 'number'],
  ['ot_rate_per_hour', 'Overtime rate per hour (MMK)', 'number'],
  ['attendance_bonus_amount', 'Monthly attendance bonus (MMK, 0 = off)', 'number'],
  ['attendance_bonus_max_leave_days', 'Attendance bonus: most counted leave days in the month', 'number'],
];
const LISTS = [
  ['payment_methods', 'Payment methods'],
  ['expense_categories', 'Expense categories'],
  ['leave_types', 'Leave types'],
  ['bonus_counted_leave_types', 'Leave types that count against the attendance bonus'],
];
const KEYS = [...PREFIXES.map(p => p[0]), ...RULES.map(r => r[0]), ...LISTS.map(l => l[0])];

export default function CompanySetup({ notify }) {
  const [tab, setTab] = useState('numbering');
  return <div className="ins-root">
    <div className="page-heading ins-heading">
      <div><div className="eyebrow">SETTINGS</div><h1>Banks &amp; numbering</h1><p>Document prefixes, staff short names, bank names, payment periods, OT and bonus rules.</p></div>
    </div>
    <div className="cb-toggle hr-tabs" role="tablist">
      {[['numbering', 'Numbering & rules', SlidersHorizontal], ['banks', 'Banks', Landmark], ['short', 'Staff short names', UserRound]].map(([key, label, Icon]) =>
        <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}><Icon size={14} />{label}</button>)}
    </div>
    {tab === 'numbering' && <NumberingRules notify={notify} />}
    {tab === 'banks' && <Banks notify={notify} />}
    {tab === 'short' && <ShortNames notify={notify} />}
  </div>;
}

function NumberingRules({ notify }) {
  const query = useQuery({ queryKey: ['company-setup-settings'], queryFn: () => settingValues(KEYS) });
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (query.data) setValues(query.data); }, [query.data]);
  const set = (key, value) => setValues(old => ({ ...old, [key]: value }));

  const save = async () => {
    const changed = Object.fromEntries(Object.entries(values).filter(([key, value]) => (query.data?.[key] ?? '') !== value));
    if (!Object.keys(changed).length) { notify?.('Nothing changed.', 'info'); return; }
    setBusy(true);
    try { await saveSettingValues(changed); await query.refetch(); notify?.('Settings saved. New documents use them; existing numbers never change.'); }
    catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(false); }
  };

  if (query.isLoading) return <section className="ins-panel"><p className="ins-empty">Loading…</p></section>;
  if (query.isError) return <section className="ins-panel"><p className="ins-error">{query.error?.message}</p></section>;
  return <>
    <section className="ins-panel">
      <h2 className="ins-title"><Hash size={16} /> Document numbering</h2>
      <p className="ins-hint">Numbers are created automatically, never repeat and are never reused after a delete. Changing a prefix only affects new documents.
        Job orders use <b>PREFIX-STAFF-Month-001</b>: the short name of the staff member who creates it, and one sequence per staff member and month.</p>
      <div className="hr-grid">
        {PREFIXES.map(([key, label, fallback, example]) => <label key={key} className="hr-field">{label}
          <input value={values[key] ?? ''} placeholder={fallback} onChange={e => set(key, e.target.value)} maxLength={12} />
          <small>Next looks like <b>{example(values[key] || fallback)}</b></small>
        </label>)}
      </div>
    </section>
    <section className="ins-panel">
      <h2 className="ins-title">Payment period, overtime and bonus</h2>
      <div className="hr-grid">
        {RULES.map(([key, label]) => <label key={key} className="hr-field">{label}
          <input type="number" min="0" step="any" value={values[key] ?? ''} onChange={e => set(key, e.target.value)} />
        </label>)}
      </div>
      <p className="ins-hint">Invoices saved without a due date get the invoice date + the default period. Bonus = approved OT hours × OT rate, plus the attendance bonus when the counted leave days are within the limit. Pending and rejected requests never count.</p>
    </section>
    <section className="ins-panel">
      <h2 className="ins-title">Dropdown lists (one per line)</h2>
      <div className="hr-grid">
        {LISTS.map(([key, label]) => <label key={key} className="hr-field">{label}
          <textarea rows={6} value={values[key] ?? ''} onChange={e => set(key, e.target.value)} />
        </label>)}
      </div>
    </section>
    <div className="hr-savebar"><button className="primary-button" disabled={busy} onClick={save}><Save size={15} />{busy ? 'Saving…' : 'Save settings'}</button></div>
  </>;
}

function Banks({ notify }) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['banks'], queryFn: listBanks });
  const [draft, setDraft] = useState({ name: '', account_number: '' });
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async (bank, message) => {
    setBusy(true);
    try { await saveBank(bank); await client.invalidateQueries({ queryKey: ['banks'] }); notify?.(message); return true; }
    catch (error) { notify?.(/banks_name_uq|duplicate/i.test(error.message) ? 'That bank is already in the list.' : error.message, 'error'); return false; }
    finally { setBusy(false); }
  };
  const banks = query.data || [];
  return <section className="ins-panel">
    <h2 className="ins-title"><Landmark size={16} /> Banks</h2>
    <p className="ins-hint">Staff pick from the active banks when they record cash, bank and customer receipts. A deactivated bank stays on old records.</p>
    <form className="hr-inline" onSubmit={async e => { e.preventDefault(); if (await run(draft, `${draft.name} added.`)) setDraft({ name: '', account_number: '' }); }}>
      <input required value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} placeholder="Bank name, e.g. KBZ Bank" />
      <input value={draft.account_number} onChange={e => setDraft({ ...draft, account_number: e.target.value })} placeholder="Account number (optional)" />
      <button className="primary-button" disabled={busy}>Add bank</button>
    </form>
    {query.isError && <p className="ins-error">{query.error?.message}</p>}
    {!query.isLoading && !banks.length && <p className="ins-empty">No banks yet.</p>}
    {banks.length > 0 && <div className="ins-table-wrap"><table className="ins-table">
      <thead><tr><th>Bank</th><th>Account number</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>{banks.map(bank => editing?.id === bank.id
        ? <tr key={bank.id}>
          <td><input value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} /></td>
          <td><input value={editing.account_number || ''} onChange={e => setEditing({ ...editing, account_number: e.target.value })} /></td>
          <td>{bank.is_active ? 'Active' : 'Inactive'}</td>
          <td><div className="ins-actions"><button className="ins-btn" disabled={busy} onClick={async () => { if (await run(editing, 'Bank updated.')) setEditing(null); }}>Save</button><button className="ins-btn" onClick={() => setEditing(null)}>Cancel</button></div></td>
        </tr>
        : <tr key={bank.id} className={bank.is_active ? '' : 'hr-muted'}>
          <td data-label="Bank"><b>{bank.name}</b></td>
          <td data-label="Account">{bank.account_number || '—'}</td>
          <td data-label="Status"><span className={`hr-pill ${bank.is_active ? 'ok' : 'off'}`}>{bank.is_active ? 'Active' : 'Inactive'}</span></td>
          <td data-label="Actions"><div className="ins-actions">
            <button className="ins-btn" onClick={() => setEditing(bank)}>Edit</button>
            <button className="ins-btn" disabled={busy} onClick={() => run({ ...bank, is_active: !bank.is_active }, `${bank.name} ${bank.is_active ? 'deactivated' : 'reactivated'}.`)}>{bank.is_active ? 'Deactivate' : 'Reactivate'}</button>
          </div></td>
        </tr>)}</tbody>
    </table></div>}
  </section>;
}

function ShortNames({ notify }) {
  const query = useQuery({ queryKey: ['staff-short-names'], queryFn: listStaffShortNames });
  const [edits, setEdits] = useState({});
  const [busy, setBusy] = useState('');
  const save = async person => {
    setBusy(person.id);
    try {
      await saveShortName(person.id, edits[person.id]);
      await query.refetch();
      setEdits(old => { const next = { ...old }; delete next[person.id]; return next; });
      notify?.(`Short name saved for ${person.name}.`);
    } catch (error) { notify?.(/already used|duplicate/i.test(error.message) ? 'Another staff member already has that short name.' : error.message, 'error'); }
    finally { setBusy(''); }
  };
  const staff = query.data || [];
  return <section className="ins-panel">
    <h2 className="ins-title"><UserRound size={16} /> Staff short names</h2>
    <p className="ins-hint">Made from the initials of the full name (Ngwe Phyo = NP, Aung Min Thu = AMT). Each one is unique; a clash gets a number (NP2). Clear a box and save to make it again from the initials.</p>
    {query.isError && <p className="ins-error">{query.error?.message}</p>}
    {staff.length > 0 && <div className="ins-table-wrap"><table className="ins-table">
      <thead><tr><th>Staff member</th><th>Employee ID</th><th>Designation</th><th>Short name</th><th /></tr></thead>
      <tbody>{staff.map(person => {
        const value = edits[person.id] ?? person.short_name ?? '';
        return <tr key={person.id}>
          <td data-label="Staff"><b>{person.name}</b></td>
          <td data-label="Employee ID">{person.employee_id || '—'}</td>
          <td data-label="Designation">{person.designation || '—'}</td>
          <td data-label="Short name"><input className="hr-short" value={value} maxLength={6} onChange={e => setEdits(old => ({ ...old, [person.id]: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') }))} /></td>
          <td><button className="ins-btn" disabled={busy === person.id || edits[person.id] === undefined} onClick={() => save(person)}>Save</button></td>
        </tr>;
      })}</tbody>
    </table></div>}
  </section>;
}
