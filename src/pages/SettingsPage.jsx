import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Cake, FileText, Hash, Landmark, ListChecks, Mail, Play, Plus, RotateCcw, Save, SlidersHorizontal, Trash2, Volume2 } from 'lucide-react';
import { WELCOME_VOICE_DEFAULT, companyDetails, generalSettings, listBanks, saveBank, saveCompanyDetails, saveGeneralSettings, saveSettingValues, saveWelcomeVoiceSettings, settingValues, welcomeVoiceSettings } from '../api/client.js';
import { previewWelcome, rememberVoiceSetting } from '../lib/welcomeVoice.js';
import { letterheadPreview } from '../pdfTemplate.js';
import { COMPANY_DEFAULTS } from '../lib/company.js';
import { BirthdayCardSettings } from '../components/BirthdayCard.jsx';
import EmailSettings from '../components/EmailSettings.jsx';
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
  company: ['Company & lists', 'The letterhead and company details on every printed document, the default tax rate and the dropdown lists.'],
  numbering: ['Numbering & rules', 'Document prefixes, payment period, overtime and bonus rules, and dropdown lists.'],
  banks: ['Banks', 'Bank names staff choose from when they record cash, bank and customer receipts.'],
  birthday: ['Birthday card', 'The wishes, colours and layout of the card each staff member gets on their birthday.'],
  voice: ['Sign-in voice', 'The spoken greeting everyone hears right after they sign in.'],
  email: ['Email', 'Send every notification by email as well as in the app.'],
};

export default function SettingsPage({ user, notify }) {
  const [tab, setTab] = useState('company');
  return <>
    <div className="cb-toggle hr-tabs settings-tabs" role="tablist" aria-label="Settings sections">
      {[['company', 'Company & lists', Building2], ['numbering', 'Numbering & rules', SlidersHorizontal], ['banks', 'Banks', Landmark], ['birthday', 'Birthday card', Cake], ['voice', 'Sign-in voice', Volume2], ['email', 'Email', Mail]].map(([key, label, Icon]) =>
        <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}><Icon size={14} />{label}</button>)}
    </div>
    <div className="ins-root">
      <div className="page-heading ins-heading">
        <div><div className="eyebrow">SETTINGS</div><h1>{HEADINGS[tab][0]}</h1><p>{HEADINGS[tab][1]}</p></div>
      </div>
      {tab === 'company' && <><LetterheadSettings notify={notify} /><CompanySettings notify={notify} /></>}
      {tab === 'numbering' && <NumberingRules notify={notify} />}
      {tab === 'banks' && <Banks notify={notify} />}
      {tab === 'birthday' && <BirthdayCardSettings user={user} notify={notify} />}
      {tab === 'voice' && <WelcomeVoiceSettings notify={notify} />}
      {tab === 'email' && <EmailSettings notify={notify} />}
    </div>
  </>;
}

// Sign-in voice: on/off and the words it says, with a "Play" preview.
function WelcomeVoiceSettings({ notify }) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['welcome-voice'], queryFn: welcomeVoiceSettings });
  const [enabled, setEnabled] = useState(true);
  const [text, setText] = useState(WELCOME_VOICE_DEFAULT);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (query.data) { setEnabled(query.data.enabled); setText(query.data.text); } }, [query.data]);
  const save = async () => {
    setBusy(true);
    try {
      await saveWelcomeVoiceSettings({ enabled, text });
      rememberVoiceSetting({ enabled, text: text.trim() });
      await queryClient.invalidateQueries({ queryKey: ['welcome-voice'] });
      notify?.(enabled ? 'Sign-in voice is on.' : 'Sign-in voice is off.');
    } catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(false); }
  };
  if (query.isLoading) return <section className="ins-panel"><p className="ins-empty">Loading…</p></section>;
  if (query.isError) return <section className="ins-panel"><p className="ins-error">{query.error?.message}</p></section>;
  return <>
    <section className="ins-panel">
      <h2 className="ins-title"><Volume2 size={16} /> Greeting after sign-in</h2>
      <label className="voice-switch-row">
        <span><b>Play the greeting</b><small>{enabled ? 'Everyone hears it once, right after they sign in.' : 'Nobody hears a greeting when they sign in.'}</small></span>
        <button type="button" role="switch" aria-checked={enabled} aria-label="Play the greeting" className={`voice-switch${enabled ? ' on' : ''}`} onClick={() => setEnabled(value => !value)}><i /></button>
      </label>
      <div className="hr-grid">
        <label className="hr-field">What the voice says
          <input value={text} maxLength={200} onChange={event => setText(event.target.value)} placeholder={WELCOME_VOICE_DEFAULT} />
          <small>English works best: the device's own voice reads it out.</small>
        </label>
      </div>
      <div className="voice-actions">
        <button type="button" className="secondary-button" onClick={() => previewWelcome(text.trim() || WELCOME_VOICE_DEFAULT)}><Play size={15} />Play</button>
        <button type="button" className="secondary-button" onClick={() => setText(WELCOME_VOICE_DEFAULT)} disabled={text === WELCOME_VOICE_DEFAULT}><RotateCcw size={15} />Default words</button>
      </div>
    </section>
    <div className="hr-savebar settings-static"><button className="primary-button" disabled={busy} onClick={save}><Save size={15} />{busy ? 'Saving…' : 'Save'}</button></div>
  </>;
}

// Company & lists: a plain form instead of a table of raw settings.
const COMPANY_FIELDS = [
  ['tax_rate', 'Default tax rate (%)', 'number', '0'],
];
const COMPANY_LISTS = [
  ['machine_types', 'Machine types'],
  ['office_expense_types', 'Office expense types'],
];
const KNOWN = new Set([...COMPANY_FIELDS, ...COMPANY_LISTS].map(field => field[0]));
const LABELS = Object.fromEntries([...COMPANY_FIELDS, ...COMPANY_LISTS].map(([key, label]) => [key, label]));
const keyFrom = label => label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

// Letterhead and company details printed on every PDF, with a live preview.
const LETTERHEAD_FIELDS = [
  ['name', 'Company name (big letters)', 'TSG POWER'],
  ['subtitle', 'Second line', 'Engineering Co.,Ltd.'],
  ['phones', 'Phone numbers (separate with commas)', '09 420164696, 09 448001713'],
  ['email', 'Email', 'office@example.com'],
];
const toForm = company => ({ ...company, signatory: { ...company.signatory }, bankAccounts: company.bankAccounts.map(item => ({ ...item })) });

function LetterheadSettings({ notify }) {
  const query = useQuery({ queryKey: ['company-details'], queryFn: companyDetails });
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (query.data) setForm(toForm(query.data)); }, [query.data]);
  const set = (key, value) => setForm(old => ({ ...old, [key]: value }));
  const setSign = (key, value) => setForm(old => ({ ...old, signatory: { ...old.signatory, [key]: value } }));
  const setBank = (index, key, value) => setForm(old => ({ ...old, bankAccounts: old.bankAccounts.map((item, i) => (i === index ? { ...item, [key]: value } : item)) }));
  const preview = useMemo(() => (form ? letterheadPreview({ ...form, bankAccounts: form.bankAccounts.filter(item => item.bank || item.account) }) : ''), [form]);

  const save = async () => {
    setBusy(true);
    try { setForm(toForm(await saveCompanyDetails(form))); await query.refetch(); notify?.('Letterhead and bank accounts saved. Every PDF uses them from now on.'); }
    catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(false); }
  };

  if (query.isError) return <section className="ins-panel"><p className="ins-error">{query.error?.message}</p></section>;
  if (!form) return <section className="ins-panel"><p className="ins-empty">Loading…</p></section>;
  return <div className="letterhead-settings">
    <section className="ins-panel">
      <h2 className="ins-title"><Building2 size={16} /> Letterhead &amp; company details</h2>
      <p className="ins-hint">Printed at the top of every PDF: invoices, quotations, job orders, service reports, statements and list exports. Leave a line empty to leave it off.</p>
      <div className="hr-grid">
        {LETTERHEAD_FIELDS.map(([key, label, placeholder]) => <label key={key} className="hr-field">{label}
          <input type={key === 'email' ? 'email' : 'text'} value={form[key] ?? ''} placeholder={placeholder} onChange={e => set(key, e.target.value)} />
        </label>)}
        <label className="hr-field settings-wide">Address<textarea rows={2} value={form.address ?? ''} placeholder="Street, quarter, township, city" onChange={e => set('address', e.target.value)} /></label>
        <label className="hr-field settings-wide">Company legal name (page footers and ID cards)<input value={form.legalName ?? ''} placeholder={COMPANY_DEFAULTS.legalName} onChange={e => set('legalName', e.target.value)} /></label>
        <label className="hr-field">Signed by (invoices and quotations)<input value={form.signatory.name ?? ''} placeholder="Name" onChange={e => setSign('name', e.target.value)} /></label>
        <label className="hr-field">Signatory's position<input value={form.signatory.title ?? ''} placeholder="e.g. Service Manager" onChange={e => setSign('title', e.target.value)} /></label>
      </div>
      <h2 className="ins-title"><Landmark size={16} /> Bank accounts printed on PDFs</h2>
      <p className="ins-hint">Shown as “Banking Payment” at the bottom of every invoice, quotation and customer statement. Press Save letterhead after a change.</p>
      <div className="letterhead-banks">
        {form.bankAccounts.map((item, index) => <div key={index} className="letterhead-bank" data-no-float>
          <input aria-label="Bank" placeholder="Bank, e.g. KBZ" value={item.bank} onChange={e => setBank(index, 'bank', e.target.value)} />
          <input aria-label="Type" placeholder="Type, e.g. Special" value={item.type} onChange={e => setBank(index, 'type', e.target.value)} />
          <input aria-label="Account number" placeholder="Account number" value={item.account} onChange={e => setBank(index, 'account', e.target.value)} />
          <input aria-label="Account name" placeholder="Account name" value={item.name} onChange={e => setBank(index, 'name', e.target.value)} />
          <button type="button" className="ins-btn" aria-label="Remove this bank account" title="Remove" onClick={() => set('bankAccounts', form.bankAccounts.filter((_, i) => i !== index))}><Trash2 size={14} /></button>
        </div>)}
        {!form.bankAccounts.length && <p className="ins-hint">No bank accounts: documents are printed without bank details.</p>}
        <button type="button" className="secondary-button letterhead-add" onClick={() => set('bankAccounts', [...form.bankAccounts, { bank: '', type: '', account: '', name: '' }])}><Plus size={15} />Add bank account</button>
      </div>
      <div className="hr-savebar">
        <button type="button" className="secondary-button" onClick={() => setForm(toForm(COMPANY_DEFAULTS))}><RotateCcw size={15} />Back to the original</button>
        <button className="primary-button" disabled={busy} onClick={save}><Save size={15} />{busy ? 'Saving…' : 'Save letterhead'}</button>
      </div>
    </section>
    <section className="ins-panel letterhead-preview">
      <h2 className="ins-title"><FileText size={16} /> Preview</h2>
      <iframe title="Letterhead preview" srcDoc={preview} sandbox="" />
    </section>
  </div>;
}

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
    if ('tax_rate' in changed && changed.tax_rate !== '' && !(Number(changed.tax_rate) >= 0)) { notify?.('The tax rate must be 0 or more.', 'error'); return; }
    setBusy(true);
    const labels = { ...LABELS, ...Object.fromEntries(rows.map(row => [row.key, row.setting])) };
    try { await saveGeneralSettings(changed, labels); await query.refetch(); notify?.('Settings saved.'); }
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
      <h2 className="ins-title"><ListChecks size={16} /> Tax</h2>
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
    <div className="hr-savebar settings-static">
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
    <p className="ins-hint">Staff pick from the active banks when they record cash, bank and customer receipts. A deactivated bank stays on old records. These are not printed: the bank accounts on PDFs are in Company &amp; lists.</p>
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
