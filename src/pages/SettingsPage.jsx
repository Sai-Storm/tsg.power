import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Cake, Hash, Landmark, ListChecks, Plus, Save, SlidersHorizontal, Trash2 } from 'lucide-react';
import { generalSettings, listBanks, saveBank, saveGeneralSettings, saveSettingValues, settingValues } from '../api/client.js';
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
  company: ['Company & lists', 'Your company details, the default tax rate and the dropdown lists people pick from.'],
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
    <div className="ins-root">
      <div className="page-heading ins-heading">
        <div><div className="eyebrow">SETTINGS</div><h1>{HEADINGS[tab][0]}</h1><p>{HEADINGS[tab][1]}</p></div>
      </div>
      {tab === 'company' && <CompanySettings notify={notify} />}
      {tab === 'numbering' && <NumberingRules notify={notify} />}
      {tab === 'banks' && <Banks notify={notify} />}
      {tab === 'birthday' && <BirthdayCardSettings user={user} notify={notify} />}
    </div>
  </>;
}

// Company & lists: a plain form instead of a table of raw settings.
const COMPANY_FIELDS = [
  ['company_name', 'Company name', 'text', 'TSG Power Engineering Co., Ltd.'],
  ['company_phone', 'Phone', 'tel', 'e.g. 09 123 456 789'],
  ['company_email', 'Email', 'email', 'e.g. office@tsgpower.com'],
  ['tax_rate', 'Default tax rate (%)', 'number', '0'],
  ['company_address', 'Address', 'area', 'Street, township, city'],
];
const COMPANY_LISTS = [
  ['machine_types', 'Machine types'],
  ['office_expense_types', 'Office expense types'],
];
const KNOWN = new Set([...COMPANY_FIELDS, ...COMPANY_LISTS].map(field => field[0]));
const LABELS = Object.fromEntries([...COMPANY_FIELDS, ...COMPANY_LISTS].map(([key, label]) => [key, label]));
const keyFrom = label => label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

function CompanySettings({ notify }) {
  const query = useQuery({ queryKey: ['general-settings'], queryFn: generalSettings });
  const [values, setValues] = useState({});
  const [extra, setExtra] = useState({ label: '', value: '' });
  const [busy, setBusy] = useState(false);
  const rows = query.data || [];
  const saved = Object.fromEntries(rows.map(row => [row.key, row.value ?? '']));
  useEffect(() => { if (query.data) setValues(Object.fromEntries(query.data.map(row => [row.key, row.value ?? '']))); }, [query.data]);
  const set = (key, value) => setValues(old => ({ ...old, [key]: value }));
  const others = rows.filter(row => !KNOWN.has(row.key));
  const latest = rows.filter(row => row.updated).sort((a, b) => String(b.updated).localeCompare(String(a.updated)))[0];

  const save = async () => {
    const changed = Object.fromEntries(Object.entries(values).filter(([key, value]) => (saved[key] ?? '') !== value));
    if (!Object.keys(changed).length) { notify?.('Nothing changed.', 'info'); return; }
    if ('company_name' in changed && !String(changed.company_name).trim()) { notify?.('Enter the company name.', 'error'); return; }
    if ('tax_rate' in changed && changed.tax_rate !== '' && !(Number(changed.tax_rate) >= 0)) { notify?.('The tax rate must be 0 or more.', 'error'); return; }
    setBusy(true);
    const labels = { ...LABELS, ...Object.fromEntries(rows.map(row => [row.key, row.setting])) };
    try { await saveGeneralSettings(changed, labels); await query.refetch(); notify?.('Company settings saved.'); }
    catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(false); }
  };
  const addOther = async event => {
    event.preventDefault();
    const key = keyFrom(extra.label);
    if (!key) { notify?.('Enter a name for the setting.', 'error'); return; }
    if (rows.some(row => row.key === key) || KNOWN.has(key)) { notify?.('That setting already exists.', 'error'); return; }
    setBusy(true);
    try { await saveGeneralSettings({ [key]: extra.value }, { [key]: extra.label.trim() }); setExtra({ label: '', value: '' }); await query.refetch(); notify?.(`${extra.label.trim()} added.`); }
    catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(false); }
  };
  const clearOther = row => {
    set(row.key, '');
    notify?.(`${row.setting} will be cleared when you save.`, 'info');
  };

  if (query.isLoading) return <section className="ins-panel"><p className="ins-empty">Loading…</p></section>;
  if (query.isError) return <section className="ins-panel"><p className="ins-error">{query.error?.message}</p></section>;
  return <>
    <section className="ins-panel">
      <h2 className="ins-title"><Building2 size={16} /> Company details</h2>
      <div className="hr-grid">
        {COMPANY_FIELDS.map(([key, label, type, placeholder]) => <label key={key} className={`hr-field${type === 'area' ? ' settings-wide' : ''}`}>{label}
          {type === 'area'
            ? <textarea rows={3} value={values[key] ?? ''} placeholder={placeholder} onChange={e => set(key, e.target.value)} />
            : <input type={type} min={type === 'number' ? '0' : undefined} step={type === 'number' ? 'any' : undefined} value={values[key] ?? ''} placeholder={placeholder} onChange={e => set(key, e.target.value)} />}
        </label>)}
      </div>
    </section>
    <section className="ins-panel">
      <h2 className="ins-title"><ListChecks size={16} /> Dropdown lists</h2>
      <p className="ins-hint">Write one item per line. Payment methods, expense categories and leave types are under Numbering &amp; rules.</p>
      <div className="hr-grid">
        {COMPANY_LISTS.map(([key, label]) => {
          const count = String(values[key] ?? '').split(/\r?\n/).filter(line => line.trim()).length;
          return <label key={key} className="hr-field">{label}
            <textarea rows={6} value={values[key] ?? ''} onChange={e => set(key, e.target.value)} />
            <small>{count} {count === 1 ? 'item' : 'items'}</small>
          </label>;
        })}
      </div>
    </section>
    <section className="ins-panel">
      <h2 className="ins-title">Other settings</h2>
      {others.length > 0
        ? <div className="hr-grid">{others.map(row => <div key={row.key} className="settings-other">
          <label className="hr-field">{row.setting}<input value={values[row.key] ?? ''} onChange={e => set(row.key, e.target.value)} /></label>
          <button type="button" className="ins-btn" title="Clear this value" aria-label={`Clear ${row.setting}`} onClick={() => clearOther(row)}><Trash2 size={14} /></button>
        </div>)}</div>
        : <p className="ins-hint">None yet. Add one below if you need to keep another company detail.</p>}
      <form className="hr-inline" onSubmit={addOther}>
        <input value={extra.label} onChange={e => setExtra({ ...extra, label: e.target.value })} placeholder="Setting name, e.g. Bank account for invoices" maxLength={60} />
        <input value={extra.value} onChange={e => setExtra({ ...extra, value: e.target.value })} placeholder="Value" />
        <button className="secondary-button" disabled={busy}><Plus size={15} />Add</button>
      </form>
    </section>
    <div className="hr-savebar">
      {latest && <small className="settings-updated">Last saved {new Date(latest.updated).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}{latest.last_updated_by ? ` by ${latest.last_updated_by}` : ''}</small>}
      <button className="primary-button" disabled={busy} onClick={save}><Save size={15} />{busy ? 'Saving…' : 'Save settings'}</button>
    </div>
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
