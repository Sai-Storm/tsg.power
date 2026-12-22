import { useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, ClipboardPaste, History, ListChecks, PencilLine, Plus, Save, Search, Trash2, Undo2, X } from 'lucide-react';
import {
  deleteHistoricalRecord, historicalAudit, historicalChoices, historicalRecords, saveHistoricalRecords, undoImport, updateHistoricalRecord,
} from '../api/client.js';
import { confirmDialog, promptDialog } from '../components/AskDialog.jsx';
import { IMPORT_TARGETS, toIsoDate, toNumber } from '../lib/importSchemas.js';
import { fillRows, parseGrid } from '../lib/gridPaste.js';
import { isAdminRole } from '../lib/roles.js';
import RecordsEditor, { RecordsSaved } from './historical/RecordsEditor.jsx';
import { money, shortDate } from './dataImport/shared.js';
import '../insights.css';
import '../dataimport.css';
import '../historical.css';

// Historical records: old transactions of one module (income, cash & bank,
// expenses, petty cash) typed or pasted from Excel for a past period, checked
// by the server and saved as one batch that can be undone. Every later change
// or delete needs a reason and is kept in the change history.

const METHODS = ['Cash', 'Bank Transfer', 'Mobile Banking', 'Cheque', 'Other'];
const EXPENSE_CATEGORIES = ['Travel', 'Fuel', 'Meals', 'Accommodation', 'Materials', 'Job', 'Office', 'Other'];
const ENTRIES = ['Opening balance', 'Given', 'Spent', 'Returned'];

const f = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });
const DATE = f('date', 'Date', 'date', { required: true, synonyms: ['txn date', 'voucher date', 'day'] });
const JOB = f('job', 'Job order', 'text', { list: 'jobs', synonyms: ['job', 'job no', 'job number', 'jo'] });
const DESCRIPTION = f('description', 'Description', 'text', { wide: true, synonyms: ['details', 'particulars', 'narration', 'remarks', 'note', 'purpose'] });

export const HISTORY_MODULES = {
  income: {
    label: 'Income', back: '/income', backLabel: 'Invoice & income',
    help: 'Money received in the old books: payments from customers and other income.',
    fields: [DATE, f('party', 'Received from', 'text', { synonyms: ['customer', 'payer', 'from', 'party', 'name'] }),
      f('income_type', 'Income type', 'text', { list: 'income-types', synonyms: ['type', 'category', 'head', 'account'] }),
      f('amount', 'Amount', 'number', { required: true, synonyms: ['amount mmk', 'received', 'value', 'total'] }),
      f('method', 'Method', 'text', { list: 'methods', synonyms: ['payment method', 'mode', 'paid by'] }),
      f('bank', 'Bank', 'text', { list: 'banks', synonyms: ['bank account', 'account'] }),
      f('reference', 'Reference', 'text', { synonyms: ['ref', 'receipt no', 'voucher', 'invoice no', 'no'] }), JOB, DESCRIPTION],
  },
  'cash-bank': {
    label: 'Cash & bank', back: '/cash-claims', backLabel: 'Expenses & cash',
    help: 'Every line of the old cash book: money in and money out of cash and bank.',
    fields: [DATE, f('party', 'Party', 'text', { synonyms: ['name', 'paid to', 'received from', 'customer', 'supplier'] }),
      f('category', 'Category', 'text', { list: 'cash-categories', synonyms: ['type', 'head', 'account'] }),
      f('cash_in', 'Cash in', 'number', { synonyms: ['in', 'receipt', 'received', 'debit', 'dr'] }),
      f('cash_out', 'Cash out', 'number', { synonyms: ['out', 'payment', 'paid', 'credit', 'cr'] }),
      f('method', 'Method', 'text', { list: 'methods', synonyms: ['payment method', 'mode'] }),
      f('bank', 'Bank', 'text', { list: 'banks', synonyms: ['bank account'] }),
      f('reference', 'Reference', 'text', { synonyms: ['ref', 'voucher', 'no'] }), JOB, DESCRIPTION],
  },
  expenses: {
    label: 'Expenses', back: '/cash-claims', backLabel: 'Expenses & cash',
    help: 'Old company expenses that were already paid.',
    fields: [DATE, f('category', 'Category', 'text', { list: 'expense-categories', synonyms: ['type', 'expense type', 'head', 'account'] }),
      f('paid_to', 'Paid to', 'text', { synonyms: ['supplier', 'vendor', 'payee', 'party', 'name'] }),
      f('amount', 'Amount', 'number', { required: true, synonyms: ['amount mmk', 'paid', 'value', 'total', 'expense'] }),
      f('paid_by', 'Paid by', 'text', { list: 'paid-by', synonyms: ['payment source', 'source', 'method'] }),
      JOB, f('reference', 'Reference', 'text', { synonyms: ['ref', 'voucher', 'bill no', 'no'] }), DESCRIPTION],
  },
  'petty-cash': {
    label: 'Petty cash', back: '/petty-cash', backLabel: 'Petty cash',
    help: 'Petty cash held by staff: the opening balance, money given, what they spent and what they returned.',
    fields: [DATE, f('staff', 'Staff member', 'text', { required: true, list: 'staff', synonyms: ['staff', 'employee', 'name', 'holder'] }),
      f('entry', 'Entry', 'entry', { required: true, synonyms: ['type', 'entry type', 'kind'] }),
      f('expense_type', 'Expense type', 'text', { list: 'expense-categories', synonyms: ['category', 'head'] }),
      f('amount', 'Amount', 'number', { required: true, synonyms: ['amount mmk', 'value', 'total'] }), JOB,
      f('voucher', 'Voucher', 'text', { synonyms: ['voucher no', 'ref', 'reference', 'bill no'] }), DESCRIPTION],
  },
};
// The other modules use the field lists of importSchemas.js and are saved in the browser.
const SCHEMA_MODULES = {
  receivables: ['Unpaid invoices', '/receivables', 'Receivables', 'Invoices customers still owe from the old books. Each row links to its customer and job order.'],
  jobs: ['Job orders', '/jobs', 'Job orders', 'Old job orders with their old numbers. Each row links to its customer, machine and staff by name.'],
  'service-reports': ['Service reports', '/service-reports', 'Service reports', 'Old service reports. Each row links to its job order by number and to the technician by name.'],
  machines: ['Machines', '/machines', 'Machines', 'Customer machines. Each row links to its customer by name.'],
  customers: ['Customers', '/customers', 'Customers', 'Customers from the old books.'],
  suppliers: ['Suppliers', '/suppliers', 'Suppliers', 'Suppliers from the old books.'],
  staff: ['Staff', '/staff', 'Staff management', 'Staff members from the old records.'],
  inventory: ['Inventory items', '/inventory', 'Inventory', 'Stock items with their opening quantity. Each row links to its supplier by name.'],
  'opening-stock': ['Opening stock', '/inventory', 'Inventory', 'Opening quantities for items already in the ERP, linked by item code or name.'],
  'fixed-assets': ['Fixed assets', '/fixed-assets', 'Fixed assets', 'Company assets. Each row links to its supplier and custodian by name.'],
};
for (const [key, [label, back, backLabel, help]] of Object.entries(SCHEMA_MODULES)) {
  HISTORY_MODULES[key] = { label, back, backLabel, help, schema: IMPORT_TARGETS[key], adminOnly: Boolean(IMPORT_TARGETS[key].adminOnly) };
}
export const MODULE_GROUPS = [
  ['Money', ['income', 'cash-bank', 'expenses', 'petty-cash', 'receivables']],
  ['Work', ['jobs', 'service-reports', 'machines']],
  ['People & partners', ['customers', 'suppliers', 'staff']],
  ['Stock & assets', ['inventory', 'opening-stock', 'fixed-assets']],
];
export const canUseModule = (key, admin) => Boolean(HISTORY_MODULES[key]) && (admin || !HISTORY_MODULES[key].adminOnly);
const PETTY_EDITABLE = ['description', 'expense_type', 'job'];

const blankRow = () => ({ id: Math.random().toString(36).slice(2) });
const filled = row => Object.entries(row).some(([key, value]) => key !== 'id' && String(value ?? '').trim());
const today = () => new Date().toISOString().slice(0, 10);
const monthBounds = month => {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const end = last > today() ? today() : last;
  return [`${month}-01`, end];
};
const entryOf = value => {
  const text = String(value || '').trim().toLowerCase();
  if (!text) return '';
  if (/^open/.test(text)) return 'Opening balance';
  if (/^(give|given|issue|advance)/.test(text)) return 'Given';
  if (/^(spen|spent|expense|claim|used)/.test(text)) return 'Spent';
  if (/^(ret|refund|back)/.test(text)) return 'Returned';
  return String(value).trim();
};

// One pasted cell → the value the grid keeps.
function cellValue(field, raw) {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  if (field.type === 'date') return toIsoDate(text) || text;
  if (field.type === 'number') { const n = toNumber(text); return n == null ? text : String(Math.abs(n)); }
  if (field.type === 'entry') return entryOf(text);
  return text;
}

// Rows the server gets: only filled rows, numbers as numbers.
function toPayloadRow(fields, row) {
  const out = {};
  for (const field of fields) {
    const value = String(row[field.key] ?? '').trim();
    if (!value) continue;
    out[field.key] = field.type === 'number' ? (toNumber(value) ?? value) : field.type === 'date' ? (toIsoDate(value) || value) : value;
  }
  return out;
}

// Running balance, worked out in date order.
function runningBalance(module, rows, opening) {
  const order = rows.map((row, index) => ({ row, index })).filter(item => filled(item.row))
    .sort((a, b) => String(toIsoDate(a.row.date) || '9999').localeCompare(String(toIsoDate(b.row.date) || '9999')) || a.index - b.index);
  const result = {};
  if (module === 'petty-cash') {
    const held = {};
    for (const { row, index } of order) {
      const who = String(row.staff || '').trim().toLowerCase();
      const amount = toNumber(row.amount) || 0;
      const entry = entryOf(row.entry) || 'Spent';
      if (entry === 'Opening balance' || entry === 'Given') held[who] = (held[who] || 0) + amount;
      else if (entry === 'Returned') held[who] = 0;
      else held[who] = (held[who] || 0) - amount;
      result[index] = held[who];
    }
    return { byRow: result, closing: Object.values(held).reduce((sum, value) => sum + value, 0) };
  }
  let balance = Number(opening) || 0;
  for (const { row, index } of order) {
    if (module === 'cash-bank') balance += (toNumber(row.cash_in) || 0) - (toNumber(row.cash_out) || 0);
    else if (module === 'income') balance += toNumber(row.amount) || 0;
    else balance -= toNumber(row.amount) || 0;
    result[index] = balance;
  }
  return { byRow: result, closing: balance };
}

// Quick checks in the browser; the server checks everything again.
function localProblems(module, row, period) {
  const problems = [];
  const date = toIsoDate(row.date);
  if (!date) problems.push('Date is missing or not a date');
  else if (period.from && period.to && (date < period.from || date > period.to)) problems.push('Date is outside the period');
  if (module === 'cash-bank') {
    const cin = toNumber(row.cash_in) || 0; const cout = toNumber(row.cash_out) || 0;
    if (cin > 0 && cout > 0) problems.push('Cash in and Cash out both have an amount');
    if (cin <= 0 && cout <= 0) problems.push('Cash in or Cash out is needed');
  } else if (!(toNumber(row.amount) > 0)) problems.push('Amount must be more than 0');
  if (module === 'petty-cash') {
    if (!String(row.staff || '').trim()) problems.push('Staff member is missing');
    if (row.entry && !ENTRIES.includes(entryOf(row.entry))) problems.push('Entry must be Opening balance, Given, Spent or Returned');
  }
  return problems;
}

export default function HistoricalRecords({ user, notify }) {
  const { module } = useParams();
  const admin = isAdminRole(user?.role);
  const config = HISTORY_MODULES[module];
  const [view, setView] = useState('add');
  const choices = useQuery({ queryKey: ['historical-choices'], queryFn: historicalChoices, staleTime: 5 * 60_000, enabled: Boolean(config && !config.schema) });
  if (!config || !canUseModule(module, admin)) return <Navigate to="/historical-records/income" replace />;
  return <div className="ins-root hist-root">
    <div className="page-heading ins-heading">
      <div><div className="eyebrow">OLD DATA</div><h1>Historical records · {config.label}</h1>
        <p>{config.help} {config.schema ? 'Type the rows or paste them from Excel, check them, then save. They are stored in this module and linked to the records they name.' : 'Choose the period, type the rows or paste them from Excel, check them, then save. They then show in search, the cash board and reports, marked as historical.'}</p></div>
      <Link className="secondary-button" to={config.back}><ArrowLeft size={15} />Back to {config.backLabel}</Link>
    </div>
    <nav className="hist-modules" aria-label="Module">
      {MODULE_GROUPS.map(([group, keys]) => <div key={group} className="hist-group"><span>{group}</span>
        {keys.filter(key => canUseModule(key, admin)).map(key => <Link key={key} to={`/historical-records/${key}`} className={key === module ? 'active' : ''} aria-current={key === module ? 'page' : undefined}>{HISTORY_MODULES[key].label}</Link>)}
      </div>)}
    </nav>
    <div className="di-tabs" role="tablist">
      {[['add', Plus, 'Add historical records'], ['saved', ListChecks, 'Saved records'], ['history', History, 'Change history']].map(([key, Icon, label]) =>
        <button key={key} role="tab" aria-selected={view === key} className={view === key ? 'active' : ''} onClick={() => setView(key)}><Icon size={17} />{label}</button>)}
    </div>
    <Lists choices={choices.data} />
    {view === 'add' && (config.schema
      ? <RecordsEditor key={module} module={module} config={config} notify={notify} onSaved={() => setView('saved')} />
      : <Editor key={module} module={module} config={config} notify={notify} onSaved={() => setView('saved')} />)}
    {view === 'saved' && (config.schema
      ? <RecordsSaved key={module} module={module} config={config} notify={notify} />
      : <Saved key={module} module={module} config={config} notify={notify} />)}
    {view === 'history' && <AuditHistory key={module} module={module} />}
  </div>;
}

function Lists({ choices }) {
  const lists = {
    jobs: choices?.jobs || [], staff: choices?.staff || [], banks: choices?.banks || [], methods: METHODS,
    'expense-categories': EXPENSE_CATEGORIES, 'paid-by': ['Company cash', 'Company card', 'Employee'],
    'income-types': ['Customer payment', 'Service income', 'Other income'], 'cash-categories': ['Customer payment', 'Other income', 'Cash payment', 'Bank deposit', 'Bank withdrawal'],
  };
  return <>{Object.entries(lists).map(([id, values]) => <datalist key={id} id={`hist-${id}`}>{values.map(value => <option key={value} value={value} />)}</datalist>)}</>;
}

const StepTitle = ({ n, children, extra }) => <h2 className="ins-title di-step-title"><span className="di-step-no">{n}</span>{children}{extra}</h2>;

function Editor({ module, config, notify, onSaved }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const fields = config.fields;
  const petty = module === 'petty-cash';
  const [period, setPeriod] = useState({ from: '', to: '' });
  const [opening, setOpening] = useState('');
  const [note, setNote] = useState('');
  const { state } = useLocation();
  const [rows, setRows] = useState(() => {
    const blank = Array.from({ length: 5 }, blankRow);
    return state?.paste ? fillRows(blank, parseGrid(state.paste, fields), 0, cellValue, blankRow, filled) : blank;
  });
  const [review, setReview] = useState(null);
  const [busy, setBusy] = useState('');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');

  const used = rows.map((row, index) => ({ row, index })).filter(item => filled(item.row));
  const pettyOpening = petty ? used.filter(({ row }) => entryOf(row.entry) === 'Opening balance').reduce((sum, { row }) => sum + (toNumber(row.amount) || 0), 0) : 0;
  const openingValue = petty ? pettyOpening : (toNumber(opening) || 0);
  const balance = useMemo(() => runningBalance(module, rows, openingValue), [module, rows, openingValue]);
  const payload = useMemo(() => ({
    period_from: period.from, period_to: period.to, opening_balance: petty ? pettyOpening : (toNumber(opening) ?? null), note,
    rows: used.map(({ row }) => toPayloadRow(fields, row)),
  }), [period, opening, note, used, fields, petty, pettyOpening]);
  const signature = JSON.stringify(payload);
  const reviewed = review && review.signature === signature;
  const serverIssues = reviewed ? review.issues : [];
  const issuesByIndex = {};
  serverIssues.forEach(issue => { const target = used[issue.row - 1]; if (target) (issuesByIndex[target.index] ||= []).push(issue.error); });
  const local = Object.fromEntries(used.map(({ row, index }) => [index, localProblems(module, row, period)]).filter(([, list]) => list.length));
  const totals = useMemo(() => {
    const sum = key => used.reduce((total, { row }) => total + (toNumber(row[key]) || 0), 0);
    if (module === 'cash-bank') return [['Cash in', sum('cash_in')], ['Cash out', sum('cash_out')]];
    if (petty) {
      const by = entry => used.filter(({ row }) => (entryOf(row.entry) || 'Spent') === entry).reduce((total, { row }) => total + (toNumber(row.amount) || 0), 0);
      return [['Given', by('Given')], ['Spent', by('Spent')], ['Returned', by('Returned')]];
    }
    return [[module === 'income' ? 'Received' : 'Spent', sum('amount')]];
  }, [used, module, petty]);

  const setCell = (index, key, value) => setRows(old => old.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
  const addRows = (count = 1) => setRows(old => [...old, ...Array.from({ length: count }, blankRow)]);
  const removeRow = index => setRows(old => (old.length > 1 ? old.filter((_, i) => i !== index) : [blankRow()]));

  // Excel copies cells as tab-separated lines. A first line of column names is matched to the fields.
  const pasteGrid = (text, startRow = null, startCol = 0) => {
    const parsed = parseGrid(text, fields, startCol);
    if (!parsed.body.length) return 0;
    setRows(old => fillRows(old, parsed, startRow, cellValue, blankRow, filled));
    return parsed.body.length;
  };
  const onCellPaste = (index, column) => event => {
    const text = event.clipboardData?.getData('text/plain') || '';
    if (!/[\t\n]/.test(text.trim())) return;
    event.preventDefault();
    const count = pasteGrid(text, index, column);
    notify?.(`${count} row(s) pasted.`);
  };
  const pasteFromBox = () => {
    const count = pasteGrid(pasteText);
    if (count) { notify?.(`${count} row(s) added from Excel.`); setPasteText(''); setPasteOpen(false); }
  };

  const check = async () => {
    if (!period.from || !period.to) { notify?.('Choose the period first (step 1).', 'error'); return; }
    if (!used.length) { notify?.('Add at least one row.', 'error'); return; }
    setBusy('check');
    try {
      const result = await saveHistoricalRecords(module, payload, true);
      setReview({ signature, issues: result?.issues || [], ok: Boolean(result?.ok) });
      setTimeout(() => document.getElementById('hist-step-4')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    } catch (error) { notify?.(error.message, 'error'); } finally { setBusy(''); }
  };

  const save = async () => {
    if (!reviewed || !review.ok) return;
    if (!await confirmDialog(`Save ${used.length} historical record(s) for ${shortDate(period.from)} – ${shortDate(period.to)} into ${config.label}?\n\nThey are marked as historical and the whole save can be undone from Saved records.`, { title: 'Save historical records', confirmLabel: 'Save historical records' })) return;
    setBusy('save');
    try {
      const result = await saveHistoricalRecords(module, payload, false);
      if (!result?.ok) { setReview({ signature, issues: result?.issues || [], ok: false }); notify?.('Some rows need fixing first.', 'error'); return; }
      notify?.(`${result.saved} historical record(s) saved.`);
      await Promise.all(['historical-records', 'historical-audit', 'cash-board', 'petty-cash', 'petty-cash-claims', 'import-batches', 'module'].map(key => queryClient.invalidateQueries({ queryKey: [key] })));
      setRows(Array.from({ length: 5 }, blankRow)); setReview(null); setNote('');
      onSaved?.();
    } catch (error) { notify?.(error.message, 'error'); } finally { setBusy(''); }
  };

  const balanceLabel = petty ? 'Staff holds' : module === 'income' ? 'Running total' : 'Balance';
  return <>
    <section className="ins-panel" id="hist-step-1">
      <StepTitle n={1}>Historical period</StepTitle>
      <div className="hist-period" data-no-float>
        <label>Month<input type="month" max={today().slice(0, 7)} aria-label="Month of the records" onChange={e => { if (!e.target.value) return; const [from, to] = monthBounds(e.target.value); setPeriod({ from, to }); }} /></label>
        <span className="hist-or">or</span>
        <label>From<input type="date" max={today()} value={period.from} aria-label="Period from" onChange={e => setPeriod(old => ({ ...old, from: e.target.value }))} /></label>
        <label>To<input type="date" max={today()} value={period.to} aria-label="Period to" onChange={e => setPeriod(old => ({ ...old, to: e.target.value }))} /></label>
        <label className="hist-note">Note (optional)<input value={note} placeholder="e.g. From the 2024 cash book" aria-label="Note" onChange={e => setNote(e.target.value)} /></label>
      </div>
      {period.from && period.to && period.to < period.from && <p className="ins-error">The end date is before the start date.</p>}
    </section>

    <section className="ins-panel" id="hist-step-2">
      <StepTitle n={2}>Opening balance</StepTitle>
      {petty
        ? <p className="ins-hint">For petty cash, add a row with Entry <b>Opening balance</b> for each staff member who already held money on {period.from ? shortDate(period.from) : 'the first day'}. Total opening balance: <b>{money(pettyOpening)}</b>.</p>
        : <div className="hist-period" data-no-float>
          <label>{module === 'income' ? 'Income before this period (optional)' : 'Cash and bank balance at the start (optional)'}
            <input inputMode="decimal" value={opening} placeholder="0" aria-label="Opening balance" onChange={e => setOpening(e.target.value)} /></label>
          <p className="ins-hint">From your old book on {period.from ? shortDate(period.from) : 'the first day of the period'}. It starts the running {module === 'income' ? 'total' : 'balance'} below and is saved with the records.</p>
        </div>}
    </section>

    <section className="ins-panel" id="hist-step-3">
      <StepTitle n={3} extra={<small>{used.length} row(s)</small>}>Enter the old transactions</StepTitle>
      {state?.from && <p className="ins-banner">Rows from {state.from}. Check them below: columns were matched by their names.</p>}
      <p className="ins-hint">Type in the table, or copy cells in Excel and paste them into any cell (Ctrl+V). If you copy the header row too, the columns are matched by name.</p>
      <div className="ins-actions hist-tools">
        <button className="ins-btn" onClick={() => setPasteOpen(open => !open)}><ClipboardPaste size={15} />Paste from Excel</button>
        <button className="ins-btn" onClick={() => addRows(1)}><Plus size={15} />Add row</button>
        <button className="ins-btn" onClick={() => addRows(10)}><Plus size={15} />Add 10 rows</button>
      </div>
      {pasteOpen && <div className="hist-paste" data-no-float>
        <textarea rows={6} value={pasteText} aria-label="Rows copied from Excel" placeholder={`Paste rows copied from Excel here.\nColumns: ${fields.map(field => field.label).join(' · ')}`} onChange={e => setPasteText(e.target.value)} />
        <div className="ins-actions"><button className="ins-btn primary" disabled={!pasteText.trim()} onClick={pasteFromBox}><ClipboardPaste size={15} />Add these rows</button><button className="ins-btn" onClick={() => setPasteOpen(false)}>Close</button></div>
      </div>}
      <div className="ins-table-wrap hist-grid-wrap" data-no-float>
        <table className="ins-table hist-grid">
          <thead><tr><th>#</th>{fields.map(field => <th key={field.key} className={field.wide ? 'wide' : ''}>{field.label}{field.required && <span className="hist-req">*</span>}</th>)}<th className="num">{balanceLabel}</th><th /></tr></thead>
          <tbody>{rows.map((row, index) => {
            const problems = [...(local[index] || []), ...(issuesByIndex[index] || [])];
            return <tr key={row.id} className={problems.length ? 'di-row-error' : ''}>
              <td className="hist-no">{index + 1}</td>
              {fields.map((field, column) => <td key={field.key} className={field.wide ? 'wide' : ''}>
                {field.type === 'entry'
                  ? <select value={row.entry || ''} aria-label={`${field.label} row ${index + 1}`} onChange={e => setCell(index, 'entry', e.target.value)} onPaste={onCellPaste(index, column)}>
                    <option value="">—</option>{ENTRIES.map(entry => <option key={entry}>{entry}</option>)}
                    {row.entry && !ENTRIES.includes(row.entry) && <option>{row.entry}</option>}
                  </select>
                  : <input value={row[field.key] || ''} type={field.type === 'date' && (!row.date || toIsoDate(row.date) === row.date) ? 'date' : 'text'}
                    inputMode={field.type === 'number' ? 'decimal' : undefined} list={field.list ? `hist-${field.list}` : undefined}
                    className={field.type === 'number' ? 'num' : ''} aria-label={`${field.label} row ${index + 1}`}
                    onChange={e => setCell(index, field.key, e.target.value)} onPaste={onCellPaste(index, column)} />}
              </td>)}
              <td className="num hist-balance">{index in balance.byRow ? money(balance.byRow[index]) : ''}</td>
              <td><button className="ins-btn hist-del" aria-label={`Delete row ${index + 1}`} title="Delete row" onClick={() => removeRow(index)}><X size={14} /></button></td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      {Object.keys(local).length > 0 && <ul className="hist-list hist-local">{Object.entries(local).slice(0, 8).map(([index, list]) => <li key={index}>Row {Number(index) + 1}: {list.join('; ')}</li>)}</ul>}
      <div className="ins-actions hist-tools"><button className="ins-btn primary" disabled={busy === 'check' || !used.length} onClick={check}><Search size={15} />{busy === 'check' ? 'Checking…' : 'Review the records'}</button></div>
    </section>

    <section className="ins-panel" id="hist-step-4">
      <StepTitle n={4}>Review the records and opening balance</StepTitle>
      <div className="ins-tiles hist-tiles">
        <div className="ins-tile"><small>Period</small><b>{period.from && period.to ? `${shortDate(period.from)} – ${shortDate(period.to)}` : '—'}</b></div>
        <div className="ins-tile"><small>Rows</small><b>{used.length}</b></div>
        <div className="ins-tile"><small>Opening balance</small><b>{money(openingValue)}</b></div>
        {totals.map(([label, value]) => <div key={label} className="ins-tile"><small>{label}</small><b>{money(value)}</b></div>)}
        <div className="ins-tile"><small>{petty ? 'Still held at the end' : module === 'income' ? 'Total at the end' : 'Closing balance'}</small><b>{money(balance.closing)}</b></div>
      </div>
      {!review && <p className="ins-hint">Press <b>Review the records</b> above. The ERP checks every row, the dates, job orders, staff, banks and duplicates before anything is saved.</p>}
      {review && !reviewed && <p className="ins-hint">The rows changed after the review. Review them again.</p>}
      {reviewed && review.ok && <p className="ins-banner hist-ok"><Check size={16} />All {used.length} row(s) are ready to save. No duplicates found.</p>}
      {reviewed && !review.ok && <div className="hist-issues"><p className="ins-error">{serverIssues.length} problem(s) to fix. Nothing is saved until every row is right.</p>
        <ul className="hist-list">{serverIssues.slice(0, 30).map((issue, i) => <li key={i}>Row {used[issue.row - 1] ? used[issue.row - 1].index + 1 : issue.row}: {issue.error}</li>)}</ul></div>}
    </section>

    <section className="ins-panel" id="hist-step-5">
      <StepTitle n={5}>Save historical records</StepTitle>
      <div className="ins-actions">
        <button className="ins-btn primary" disabled={!reviewed || !review.ok || busy === 'save'} onClick={save}><Save size={15} />{busy === 'save' ? 'Saving…' : 'Save historical records'}</button>
        <button className="ins-btn" onClick={() => navigate(config.back)}>Cancel</button>
      </div>
    </section>
  </>;
}

const displayValue = (field, value) => (value == null || value === '' ? '—' : field.type === 'number' ? money(value) : field.type === 'date' ? shortDate(value) : String(value));

function Saved({ module, config, notify }) {
  const queryClient = useQueryClient();
  const petty = module === 'petty-cash';
  const data = useQuery({ queryKey: ['historical-records', module], queryFn: () => historicalRecords(module) });
  const [editing, setEditing] = useState(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState('');
  const refresh = () => Promise.all(['historical-records', 'historical-audit', 'cash-board', 'petty-cash', 'petty-cash-claims', 'module'].map(key => queryClient.invalidateQueries({ queryKey: [key] })));
  const fields = config.fields;
  const shown = (data.data?.rows || []).filter(row => !search || Object.values(row).some(value => String(value ?? '').toLowerCase().includes(search.toLowerCase())));
  const canEdit = (row, field) => !petty || (row.kind !== 'return' && PETTY_EDITABLE.includes(field.key) && !(row.kind === 'float' && field.key === 'expense_type'));

  const saveEdit = async () => {
    const reason = await promptDialog('Why is this record changed? The reason is kept in the change history.', { title: `Change ${editing.number || 'record'}`, required: true, confirmLabel: 'Save change' });
    if (!reason) return;
    setBusy(editing.id);
    try {
      await updateHistoricalRecord(module, editing.id, toPayloadRow(fields, editing), reason);
      notify?.(`${editing.number || 'Record'} changed.`); setEditing(null); await refresh();
    } catch (error) { notify?.(error.message, 'error'); } finally { setBusy(''); }
  };
  const remove = async row => {
    const reason = await promptDialog(`Delete ${row.number || 'this record'}? It goes to the recycle bin. Write why it is deleted.`, { title: 'Delete historical record', required: true, confirmLabel: 'Delete', tone: 'danger' });
    if (!reason) return;
    setBusy(row.id);
    try { await deleteHistoricalRecord(module, row.id, reason); notify?.(`${row.number || 'Record'} deleted.`); await refresh(); } catch (error) { notify?.(error.message, 'error'); } finally { setBusy(''); }
  };
  const undo = async batch => {
    if (!await confirmDialog(`Undo the historical records saved on ${shortDate(batch.created_at)} for ${shortDate(batch.period_from)} – ${shortDate(batch.period_to)}?\n\nAll ${batch.saved ?? ''} record(s) of this save are removed.`, { title: 'Undo this save', confirmLabel: 'Undo', tone: 'danger' })) return;
    setBusy(batch.id);
    try { const outcome = await undoImport(batch.id); notify?.(`Save undone: ${outcome?.removed ?? 0} removed.`); await refresh(); } catch (error) { notify?.(error.message, 'error'); } finally { setBusy(''); }
  };

  if (data.isLoading) return <section className="ins-panel"><p className="ins-empty">Loading…</p></section>;
  if (data.error) return <section className="ins-panel"><p className="ins-error">{data.error.message}</p></section>;
  const batches = data.data?.batches || [];
  if (!batches.length) return <section className="ins-panel"><p className="ins-empty">No historical records saved for {config.label} yet.</p></section>;
  return <>{batches.map(batch => {
    const rows = shown.filter(row => row.batch === batch.id);
    const undone = batch.status === 'Undone';
    return <section key={batch.id} className="ins-panel hist-batch">
      <h2 className="ins-title">{shortDate(batch.period_from)} – {shortDate(batch.period_to)}
        <small>{batch.saved ?? 0} record(s) · saved {shortDate(batch.created_at)}{batch.by ? ` by ${batch.by}` : ''}{batch.opening_balance != null ? ` · opening ${money(batch.opening_balance)}` : ''}{batch.note ? ` · ${batch.note}` : ''}</small>
        {undone ? <span className="ins-tag di-tag-undone">Undone</span> : <button className="ins-btn" disabled={busy === batch.id} onClick={() => undo(batch)}><Undo2 size={14} />Undo this save</button>}
      </h2>
      {batch === batches[0] && <div className="ins-search hist-search" data-no-float><Search size={15} /><input value={search} placeholder="Search historical records…" aria-label="Search historical records" onChange={e => setSearch(e.target.value)} /></div>}
      {!undone && <div className="ins-table-wrap" data-no-float><table className="ins-table hist-saved">
        <thead><tr><th>No.</th>{fields.map(field => <th key={field.key} className={field.type === 'number' ? 'num' : ''}>{field.label}</th>)}<th /></tr></thead>
        <tbody>{rows.length ? rows.map(row => {
          const isEditing = editing?.id === row.id && editing?.kind === row.kind;
          return <tr key={`${row.kind || ''}${row.id}`}>
            <td data-label="No."><b>{row.number || '—'}</b><span className="ins-tag hist-tag">Historical</span></td>
            {fields.map(field => <td key={field.key} data-label={field.label} className={field.type === 'number' ? 'num' : ''}>
              {isEditing && canEdit(row, field)
                ? <input value={editing[field.key] ?? ''} type={field.type === 'date' ? 'date' : 'text'} list={field.list ? `hist-${field.list}` : undefined} aria-label={`Change ${field.label}`} onChange={e => setEditing(old => ({ ...old, [field.key]: e.target.value }))} />
                : displayValue(field, row[field.key])}
            </td>)}
            <td><div className="ins-actions">{isEditing
              ? <><button className="ins-btn primary" disabled={busy === row.id} onClick={saveEdit}><Check size={14} />Save</button><button className="ins-btn" onClick={() => setEditing(null)}>Cancel</button></>
              : <>{row.kind !== 'return' && <button className="ins-btn" onClick={() => setEditing({ ...row })}><PencilLine size={14} />Edit</button>}
                {!petty && <button className="ins-btn" disabled={busy === row.id} onClick={() => remove(row)}><Trash2 size={14} />Delete</button>}</>}</div></td>
          </tr>;
        }) : <tr><td colSpan={fields.length + 2} className="ins-empty">{search ? 'No match.' : 'All records of this save were deleted.'}</td></tr>}</tbody>
      </table></div>}
      {petty && !undone && <p className="ins-hint">Petty cash rows are linked (given, spent, returned). Only the description, expense type and job order can be changed. To change amounts or dates, undo this save and enter it again.</p>}
    </section>;
  })}</>;
}

const SKIP_KEYS = new Set(['updated_at', 'created_at', 'id', 'import_batch', 'search_text']);
function changes(before, after) {
  if (!before || !after) return '';
  return Object.keys(after).filter(key => !SKIP_KEYS.has(key) && JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .map(key => `${key.replace(/_/g, ' ')}: ${before[key] ?? '—'} → ${after[key] ?? '—'}`).join('; ');
}

function AuditHistory({ module }) {
  const data = useQuery({ queryKey: ['historical-audit', module], queryFn: () => historicalAudit(module) });
  if (data.isLoading) return <section className="ins-panel"><p className="ins-empty">Loading…</p></section>;
  if (data.error) return <section className="ins-panel"><p className="ins-error">{data.error.message}</p></section>;
  const rows = data.data || [];
  return <section className="ins-panel">
    <h2 className="ins-title">Change history<small>Every save, change and delete of historical records, with who did it and why.</small></h2>
    {!rows.length ? <p className="ins-empty">Nothing yet.</p> : <div className="ins-table-wrap"><table className="ins-table">
      <thead><tr><th>When</th><th>Action</th><th>Record</th><th>By</th><th>Reason</th><th>What changed</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>
        <td data-label="When">{new Date(row.changed_at).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
        <td data-label="Action"><span className={`ins-tag hist-act-${String(row.action).toLowerCase()}`}>{row.action}</span></td>
        <td data-label="Record">{row.number || '—'}<small className="hist-table">{String(row.table || '').replace(/_/g, ' ')}</small></td>
        <td data-label="By">{row.by || '—'}</td><td data-label="Reason">{row.reason || '—'}</td>
        <td data-label="What changed" className="hist-diff">{row.action === 'Changed' ? changes(row.before, row.after) || '—' : ''}</td>
      </tr>)}</tbody>
    </table></div>}
  </section>;
}
