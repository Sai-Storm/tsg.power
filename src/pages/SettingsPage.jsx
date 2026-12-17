import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Cake, Hash, Landmark, Save, SlidersHorizontal } from 'lucide-react';
import { listBanks, saveBank, saveSettingValues, settingValues } from '../api/client.js';
import ModulePage from '../modules/ModulePage.jsx';
import { BirthdayCardSettings } from '../components/BirthdayCard.jsx';
import '../insights.css';
import '../hr.css';

// Settings: company details and lists (the general settings list), numbering
// and business rules, banks, and the birthday card. Admin only (the database refuses anyone else).

const month = () => new Date().toLocaleString('en-US', { month: 'short' });
const example = prefix => `${String(prefix || '').replace(/-+$/, '')}-NP-${month()}-001`;
// Every document number is PREFIX-SHORT NAME-Month-NNN.
const PREFIXES = [
  ['job_order_prefix', 'Job order', 'TSG'], ['quotation_prefix', 'Quotation', 'QT'], ['invoice_prefix', 'Invoice', 'INV'],
  ['receipt_prefix', 'Official receipt', 'OR'], ['expense_prefix', 'Expense reference', 'EV'], ['advance_prefix', 'Advance reference', 'ADV'],
  ['claim_prefix', 'Expense claim', 'CLM'], ['cash_prefix', 'Cash / bank voucher (payment reference)', 'CASH'],
  ['service_report_prefix', 'Service report', 'SR'], ['material_request_prefix', 'Material request', 'MR'],
  ['loan_prefix', 'Staff loan', 'LN'], ['leave_prefix', 'Leave', 'LV'], ['overtime_prefix', 'Overtime', 'OT'],
];
const RULES = [
  ['default_due_days', 'Default payment period (days after invoice date)', 'number'],
  ['advance_settlement_days', 'Advance settlement period (days after request date)', 'number'],
  ['overtime_submit_days', 'Staff can register overtime up to this many days back', 'number'],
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

const HEADINGS = {
  numbering: ['Numbering & rules', 'Document prefixes, payment period, overtime and bonus rules, and dropdown lists.'],
  banks: ['Banks', 'Bank names staff choose from when they record cash, bank and customer receipts.'],
  birthday: ['Birthday card', 'The wishes, colours and layout of the card each staff member gets on their birthday.'],
};

export default function SettingsPage({ user, notify }) {
  const [tab, setTab] = useState('company');
  return <>
    <div className="cb-toggle hr-tabs settings-tabs" role="tablist" aria-label="Settings sections">
      {[['company', 'Company & lists', Building2], ['numbering', 'Numbering & rules', SlidersHorizontal], ['banks', 'Banks', Landmark], ['birthday', 'Birthday card', Cake]].map(([key, label, Icon]) =>
        <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}><Icon size={14} />{label}</button>)}
    </div>
    {tab === 'company' && <ModulePage user={user} notify={notify} />}
    {tab !== 'company' && <div className="ins-root">
      <div className="page-heading ins-heading">
        <div><div className="eyebrow">SETTINGS</div><h1>{HEADINGS[tab][0]}</h1><p>{HEADINGS[tab][1]}</p></div>
      </div>
      {tab === 'numbering' && <NumberingRules notify={notify} />}
      {tab === 'banks' && <Banks notify={notify} />}
      {tab === 'birthday' && <BirthdayCardSettings user={user} notify={notify} />}
    </div>}
  </>;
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
      <p className="ins-hint">Every number is <b>PREFIX-SHORT NAME-Month-001</b>. The short name is the one entered when the account was created (change it in Staff management):
        the staff member the document belongs to (advance, claim, loan, leave, overtime, an employee's expense), otherwise the person who creates it. Each staff member has their own sequence per month.
        Numbers are created automatically, never repeat and are never reused after a delete. A new prefix only affects new documents.</p>
      <div className="hr-grid">
        {PREFIXES.map(([key, label, fallback]) => <label key={key} className="hr-field">{label}
          <input value={values[key] ?? ''} placeholder={fallback} onChange={e => set(key, e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))} maxLength={10} />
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
