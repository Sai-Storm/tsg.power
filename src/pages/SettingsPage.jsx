import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Cake, FileText, Hash, Landmark, ListChecks, ListOrdered, Mail, PartyPopper, Play, Plus, QrCode, RotateCcw, Save, SlidersHorizontal, Trash2, Volume2, X } from 'lucide-react';
import { WELCOME_VOICE_DEFAULT, companyDetails, generalSettings, saveCompanyDetails, saveGeneralSettings, saveSettingValues, saveWelcomeVoiceSettings, settingValues, welcomeVoiceSettings } from '../api/client.js';
import { previewWelcome, rememberVoiceSetting } from '../lib/welcomeVoice.js';
import { letterheadPreview } from '../pdfTemplate.js';
import { COMPANY_DEFAULTS } from '../lib/company.js';
import { BirthdayCardSettings } from '../components/BirthdayCard.jsx';
import EmailSettings from '../components/EmailSettings.jsx';
import DropdownListSettings from '../components/DropdownListSettings.jsx';
import { CelebrationSettings } from '../components/Celebrations.jsx';
import '../insights.css';
import '../hr.css';

// Settings: company details and lists (the general settings list), numbering
// and business rules, and the birthday card. Admin only (the database refuses anyone else).

const month = () => new Date().toLocaleString('en-US', { month: 'short' });
const example = prefix => `${String(prefix || '').replace(/-+$/, '')}-NP-${month()}-001`;
// Every document number is PREFIX-SHORT NAME-Month-NNN.
const PREFIXES = [
  ['job_order_prefix', 'Job order', 'TSG'], ['quotation_prefix', 'Quotation', 'QT'], ['invoice_prefix', 'Invoice', 'INV'],
  ['receipt_prefix', 'Official receipt', 'OR'], ['expense_prefix', 'Expense reference', 'EV'], ['advance_prefix', 'Advance reference', 'ADV'],
  ['claim_prefix', 'Expense claim', 'CLM'], ['cash_prefix', 'Cash / bank voucher (payment reference)', 'CASH'],
  ['service_report_prefix', 'Service report', 'SR'], ['material_request_prefix', 'Material request', 'MR'],
  ['loan_prefix', 'Staff loan', 'LN'], ['leave_prefix', 'Leave', 'LV'], ['overtime_prefix', 'Overtime', 'OT'],
  ['petty_cash_prefix', 'Petty cash', 'PC'], ['petty_cash_claim_prefix', 'Petty cash claim', 'PCC'],
];
const RULES = [
  ['default_due_days', 'Default payment period (days after invoice date)', 'number'],
  ['advance_settlement_days', 'Advance settlement period (days after request date)', 'number'],
  ['overtime_submit_days', 'Staff can register overtime up to this many days back', 'number'],
  ['ot_rate_per_hour', 'Overtime rate per hour (MMK)', 'number'],
  ['attendance_bonus_amount', 'Monthly attendance bonus (MMK, 0 = off)', 'number'],
  ['attendance_bonus_max_leave_days', 'Attendance bonus: most counted leave days in the month', 'number'],
];
// The other dropdown lists are in Settings > Dropdown lists.
const LISTS = [
  ['bonus_counted_leave_types', 'Leave types that count against the attendance bonus'],
];
const KEYS = [...PREFIXES.map(p => p[0]), ...RULES.map(r => r[0]), ...LISTS.map(l => l[0])];

const HEADINGS = {
  company: ['Company', 'The letterhead and company details on every printed document and the default tax rate.'],
  numbering: ['Numbering & rules', 'Document prefixes, payment period, overtime and bonus rules.'],
  lists: ['Dropdown lists', 'Add, change, delete and reorder the choices in every dropdown of the forms.'],
  celebrations: ['Celebration cards', 'Send a card to everyone for Christmas, New Year, the company anniversary and other events.'],
  birthday: ['Birthday card', 'The wishes, colours and layout of the card each staff member gets on their birthday.'],
  voice: ['Sign-in voice', 'The spoken greeting everyone hears right after they sign in.'],
  email: ['Email', 'Send every notification by email as well as in the app.'],
};

export default function SettingsPage({ user, notify }) {
  const [tab, setTab] = useState('company');
  return <>
    <div className="cb-toggle hr-tabs settings-tabs" role="tablist" aria-label="Settings sections">
      {[['company', 'Company', Building2], ['numbering', 'Numbering & rules', SlidersHorizontal], ['lists', 'Dropdown lists', ListOrdered], ['birthday', 'Birthday card', Cake], ['celebrations', 'Celebration cards', PartyPopper], ['voice', 'Sign-in voice', Volume2], ['email', 'Email', Mail]].map(([key, label, Icon]) =>
        <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}><Icon size={14} />{label}</button>)}
    </div>
    <div className="ins-root">
      <div className="page-heading ins-heading">
        <div><div className="eyebrow">SETTINGS</div><h1>{HEADINGS[tab][0]}</h1><p>{HEADINGS[tab][1]}</p></div>
      </div>
      {tab === 'company' && <><LetterheadSettings notify={notify} /><CompanySettings notify={notify} /></>}
      {tab === 'numbering' && <NumberingRules notify={notify} />}
      {tab === 'lists' && <DropdownListSettings notify={notify} />}
      {tab === 'celebrations' && <CelebrationSettings notify={notify} />}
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
const KNOWN = new Set(COMPANY_FIELDS.map(field => field[0]));
const LABELS = Object.fromEntries(COMPANY_FIELDS.map(([key, label]) => [key, label]));
const keyFrom = label => label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

// Letterhead and company details printed on every PDF, with a live preview.
const LETTERHEAD_FIELDS = [
  ['name', 'Company name (big letters)', 'TSG POWER'],
  ['subtitle', 'Second line', 'Engineering Co.,Ltd.'],
  ['phones', 'Phone numbers (separate with commas)', '09 420164696, 09 448001713'],
  ['email', 'Email', 'office@example.com'],
];
// A bank's payment QR code: read the picture and keep it as a PNG inside the
// setting. Big photos are scaled down to 800 px (plenty for a printed QR code).
const QR_MAX = 800;
function readQrPicture(file) {
  return new Promise((resolve, reject) => {
    if (!file) { reject(new Error('Choose a picture.')); return; }
    if (!/^image\/(png|jpe?g|webp|gif)$/i.test(file.type)) { reject(new Error('Choose a PNG or JPG picture of the QR code.')); return; }
    if (file.size > 8 * 1024 * 1024) { reject(new Error('The QR picture is larger than 8 MB.')); return; }
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const scale = Math.min(1, QR_MAX / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/png'));
    };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This picture could not be read.')); };
    image.src = url;
  });
}

const toForm = company => ({ ...company, signatory: { ...company.signatory }, bankAccounts: company.bankAccounts.map(item => ({ ...item })) });

function LetterheadSettings({ notify }) {
  const query = useQuery({ queryKey: ['company-details'], queryFn: companyDetails });
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (query.data) setForm(toForm(query.data)); }, [query.data]);
  const set = (key, value) => setForm(old => ({ ...old, [key]: value }));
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
      </div>
      <h2 className="ins-title"><Landmark size={16} /> Bank accounts printed on PDFs</h2>
      <p className="ins-hint">Shown as “Banking Payment” at the bottom of every invoice, quotation and customer statement. Upload a bank’s payment QR code (KBZPay, AYA Pay…) and it is printed under the bank details so the customer can scan and pay. Staff also choose from these banks when they record a bank payment. Press Save letterhead after a change.</p>
      <div className="letterhead-banks">
        {form.bankAccounts.map((item, index) => <div key={index} className="letterhead-bank" data-no-float>
          <input aria-label="Bank" placeholder="Bank, e.g. KBZ" value={item.bank} onChange={e => setBank(index, 'bank', e.target.value)} />
          <input aria-label="Type" placeholder="Type, e.g. Special" value={item.type} onChange={e => setBank(index, 'type', e.target.value)} />
          <input aria-label="Account number" placeholder="Account number" value={item.account} onChange={e => setBank(index, 'account', e.target.value)} />
          <input aria-label="Account name" placeholder="Account name" value={item.name} onChange={e => setBank(index, 'name', e.target.value)} />
          <button type="button" className="ins-btn" aria-label="Remove this bank account" title="Remove" onClick={() => set('bankAccounts', form.bankAccounts.filter((_, i) => i !== index))}><Trash2 size={14} /></button>
          <span className="letterhead-qr">
            {item.qr && <img src={item.qr} alt={`QR code ${item.bank || ''}`} />}
            <label className="ins-btn file-pick" title={item.qr ? 'Change the payment QR code' : 'Upload the payment QR code (printed on invoices)'}>
              <QrCode size={14} />{item.qr ? 'Change QR' : 'Upload QR'}
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" aria-label={`QR code for ${item.bank || 'this bank'}`}
                onChange={async e => { const file = e.target.files?.[0]; e.target.value = ''; try { setBank(index, 'qr', await readQrPicture(file)); } catch (error) { notify?.(error.message, 'error'); } }} />
            </label>
            {item.qr && <button type="button" className="ins-btn danger" aria-label="Remove the QR code" title="Remove the QR code" onClick={() => setBank(index, 'qr', '')}><X size={14} /></button>}
          </span>
        </div>)}
        {!form.bankAccounts.length && <p className="ins-hint">No bank accounts: documents are printed without bank details.</p>}
        <button type="button" className="secondary-button letterhead-add" onClick={() => set('bankAccounts', [...form.bankAccounts, { bank: '', type: '', account: '', name: '', qr: '' }])}><Plus size={15} />Add bank account</button>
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
      <h2 className="ins-title">Attendance bonus (one leave type per line)</h2>
      <div className="hr-grid">
        {LISTS.map(([key, label]) => <label key={key} className="hr-field">{label}
          <textarea rows={6} value={values[key] ?? ''} onChange={e => set(key, e.target.value)} />
        </label>)}
      </div>
    </section>
    <div className="hr-savebar"><button className="primary-button" disabled={busy} onClick={save}><Save size={15} />{busy ? 'Saving…' : 'Save settings'}</button></div>
  </>;
}
