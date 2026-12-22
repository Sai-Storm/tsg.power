import { useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Archive, Check, CheckCircle2, Download, FileSpreadsheet, History, Landmark, PencilLine, Undo2, Upload, X } from 'lucide-react';
import {
  createArchivedDocument, createImportBatch, finishImportBatch, importExistingRows, importLookupIndex, importOpeningStock,
  importRecords, importUpdates, importedItemsBySku, listImportBatches, undoImport, uploadArchiveFile,
} from '../api/client.js';
import { confirmDialog } from '../components/AskDialog.jsx';
import { IMPORT_ORDER, IMPORT_TARGETS, LOOKUP_SOURCES, autoMap, fieldExample, fieldHelp, isJobLinked, normalizeKey, normalizeValue, recordKey } from '../lib/importSchemas.js';
import { guessHeaderRow, headerColumns, readSpreadsheet } from '../lib/sheetReader.js';
import { isAdminRole } from '../lib/roles.js';
import DocumentArchive from './dataImport/DocumentArchive.jsx';
import OpeningBalances from './dataImport/OpeningBalances.jsx';
import { MAX_FILE_MB, downloadTemplate, fileSize, shortDate } from './dataImport/shared.js';
import '../insights.css';
import '../dataimport.css';

// Import old data: Excel/CSV sheets become ERP records (each import can be
// undone), opening balances, and an archive of old documents.

const PREVIEW_LIMIT = 200;
// Money transactions are entered in Historical records (typed or pasted from
// Excel per module); the Excel import is for master data and opening figures.
const TRANSACTION_TARGETS = { income: 'income', 'cash-entries': 'cash-bank', expenses: 'expenses', 'petty-cash': 'petty-cash' };
const HISTORY_CARDS = [
  ['income', 'Income', 'Money received: customer payments and other income.'],
  ['cash-bank', 'Cash & bank', 'Every line of the old cash book, money in and out.'],
  ['expenses', 'Expenses', 'Old company expenses already paid.'],
  ['petty-cash', 'Petty cash', 'Opening balance, money given, spent and returned per staff member.'],
];
const display = value => (value == null || value === '' ? '' : String(value));
const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;

export default function DataImport({ user, notify }) {
  const isAdmin = isAdminRole(user?.role);
  // Opening balances can open the Excel import with a module already chosen.
  const { state } = useLocation();
  const [tab, setTab] = useState(state?.target ? 'excel' : 'history');
  const [preset, setPreset] = useState({ target: state?.target || null, n: 0 });
  const startImport = target => { setPreset(old => ({ target, n: old.n + 1 })); setTab('excel'); };
  const tabs = [['history', History, 'Historical records'], ['excel', FileSpreadsheet, 'Excel import'], ['opening', Landmark, 'Opening balances'], ['archive', Archive, 'Document archive']];
  return <div className="ins-root di-root">
    <div className="page-heading ins-heading">
      <div><div className="eyebrow">MANAGEMENT</div><h1>Import old data</h1><p>Enter old transactions as historical records, bring master data from old Excel sheets in 7 steps, set opening balances, and keep scanned PDFs of past documents in one private archive.</p></div>
    </div>
    <div className="di-tabs" role="tablist">
      {tabs.map(([key, Icon, label]) => <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}><Icon size={17} />{label}</button>)}
    </div>
    {tab === 'history' && <HistoryHub />}
    {tab === 'excel' && <ExcelImport key={preset.n} initialTarget={preset.target} isAdmin={isAdmin} notify={notify} />}
    {tab === 'opening' && <OpeningBalances isAdmin={isAdmin} notify={notify} onImport={startImport} />}
    {tab === 'archive' && <DocumentArchive isAdmin={isAdmin} notify={notify} />}
  </div>;
}

// Where old money transactions go: one editor per module.
function HistoryHub() {
  return <section className="ins-panel">
    <h2 className="ins-title">Historical records<small>Old income, cash book, expenses and petty cash. Choose the period, type the rows or paste them from Excel, review, then save. Saved rows show in search, the cash board and reports, marked as historical, and every change keeps a reason.</small></h2>
    <div className="di-hist-cards">
      {HISTORY_CARDS.map(([key, label, text]) => <Link key={key} className="di-card hist-card" to={`/historical-records/${key}`}><History size={20} /><b>{label}</b><small>{text}</small></Link>)}
    </div>
  </section>;
}

// ---------------------------------------------------------------------------
// Column matching, remembered per import target in this browser.

const MAPPING_STORE = 'tsg-import-mappings';
function learnedFor(target) {
  try { return JSON.parse(localStorage.getItem(MAPPING_STORE) || '{}')[target] || {}; } catch { return {}; }
}
function rememberMapping(target, headers, mapping) {
  try {
    const all = JSON.parse(localStorage.getItem(MAPPING_STORE) || '{}');
    const learned = { ...(all[target] || {}) };
    headers.forEach((header, column) => { const key = normalizeKey(header); if (key) learned[key] = mapping[column] || ''; });
    all[target] = learned;
    localStorage.setItem(MAPPING_STORE, JSON.stringify(all));
  } catch { /* storage unavailable: nothing to remember */ }
}

const headersFor = (sheetRows, header) => headerColumns(sheetRows, header).names;
const dataStart = (sheetRows, header) => headerColumns(sheetRows, header).start;

function buildMapping(sheetRows, header, target) {
  const headers = headersFor(sheetRows, header);
  const fields = IMPORT_TARGETS[target].fields;
  const start = dataStart(sheetRows, header);
  const mapping = autoMap(headers, fields, sheetRows.slice(start, start + 100));
  const learned = learnedFor(target);
  let remembered = 0;
  headers.forEach((header, column) => {
    const name = normalizeKey(header);
    if (!name || !(name in learned)) return;
    const key = learned[name];
    if (key && !fields.some(field => field.key === key)) return;
    for (const col of Object.keys(mapping)) if (mapping[col] === key) delete mapping[col];
    if (key) mapping[column] = key; else delete mapping[column];
    remembered += 1;
  });
  return { mapping, remembered };
}

// Rows that are not records: formula rows showing only 0 / - (blank rows at the
// bottom of old sheets), and Total / Subtotal / Grand total lines.
const BLANKISH = /^(0+(\.0+)?|-+|—|n\/?a|nil)$/i;
const TOTAL_LABEL = /^(grand\s*|sub\s*-?\s*)?totals?\b|^balance\s*(b\/?f|c\/?f|brought|carried)/i;
const isBlankish = cell => cell == null || String(cell).trim() === '' || BLANKISH.test(String(cell).trim());
function isFillerRow(row) {
  const filled = row.filter(cell => cell != null && cell !== '');
  if (filled.every(cell => BLANKISH.test(String(cell).trim()))) return true;
  return filled.slice(0, 3).some(cell => typeof cell === 'string' && TOTAL_LABEL.test(cell.trim()));
}

const emptyValue = value => value == null || value === '';
const sameValue = (a, b) => (typeof a === 'number' || typeof b === 'number'
  ? Number(a) === Number(b)
  : String(a ?? '').trim() === String(b ?? '').trim());

// Pick the most likely target from the file name, sheet name and headers.
function guessTarget(fileName, sheetName, headers, allowed) {
  const text = normalizeKey(`${fileName} ${sheetName}`);
  const byName = [
    ['receivables', /receivable|outstanding|debtor|aging|ageing|unpaid/], ['opening-stock', /opening stock|stock balance|stock count|stock take/],
    ['service-reports', /service report|service sheet|\bsr\b/], ['jobs', /job order|job register|\bjobs?\b|work order/],
    ['customers', /customer|client/], ['suppliers', /supplier|vendor/], ['machines', /machine|generator|equipment/],
    ['inventory', /inventory|stock|item|parts/], ['fixed-assets', /asset/], ['staff', /staff|employee|hr/],
    ['petty-cash', /petty/], ['income', /income|receipt|collection|sales|revenue/],
    ['expenses', /expense|voucher/], ['cash-entries', /cash|bank|transaction|ledger/],
  ].find(([key, pattern]) => allowed.includes(key) && pattern.test(text));
  if (byName) return byName[0];
  let best = allowed[0];
  let bestCount = 0;
  for (const key of allowed) {
    const count = Object.keys(autoMap(headers, IMPORT_TARGETS[key].fields)).length;
    if (count > bestCount) { best = key; bestCount = count; }
  }
  return best;
}

// In a workbook with many sheets (a summary first, the data later), open the
// sheet whose columns best match what can be imported; more rows breaks a tie.
function bestSheet(book, targets) {
  let best = Math.max(0, book.findIndex(sheet => sheet.rows.length > 1));
  let bestScore = -1;
  book.forEach((sheet, index) => {
    if (sheet.rows.length < 2) return;
    const header = guessHeaderRow(sheet.rows);
    const { names, start } = headerColumns(sheet.rows, header);
    const samples = sheet.rows.slice(start, start + 50);
    const matched = Math.max(0, ...targets.map(key => Object.keys(autoMap(names, IMPORT_TARGETS[key].fields, samples)).length));
    const score = matched * 1000 + Math.min(sheet.rows.length, 999);
    if (score > bestScore) { best = index; bestScore = score; }
  });
  return best;
}

// What to fill for one template, and the order to import in.
function FillGuide({ target }) {
  const schema = IMPORT_TARGETS[target];
  const required = schema.fields.filter(field => field.required);
  const order = IMPORT_ORDER.filter(([key]) => !TRANSACTION_TARGETS[key]);
  const step = order.findIndex(([key]) => key === target);
  return <details className="di-guide">
    <summary>What to fill for {schema.label.toLowerCase()}: {required.length ? `${required.map(field => field.label).join(', ')} required` : 'no column is required'}{isJobLinked(schema) ? ' · linked to job orders' : ''}</summary>
    {schema.note && <p className="ins-hint">{schema.note}</p>}
    <div className="ins-table-wrap"><table className="ins-table di-guide-table">
      <thead><tr><th>Column</th><th>Required?</th><th>What to write</th><th>Example</th></tr></thead>
      <tbody>{schema.fields.map(field => <tr key={field.key}>
        <td><b>{field.label}</b></td>
        <td>{field.required ? <span className="di-req">Required</span> : <span className="di-opt">Optional</span>}</td>
        <td>{fieldHelp(field)}{field.type === 'select' && <small className="di-guide-options">{field.options.join(' · ')}</small>}</td>
        <td>{fieldExample(field) || '—'}</td>
      </tr>)}</tbody>
    </table></div>
    <p className="ins-hint"><b>Import in this order</b> so names and job order numbers link up: {order.map(([key, label], index) => <span key={key} className={index === step ? 'di-guide-now' : ''}>{index + 1}. {label}{index < order.length - 1 ? ' → ' : ''}</span>)}. Then old money transactions in Historical records.</p>
  </details>;
}

// ---------------------------------------------------------------------------
// Excel import, in 7 steps

const STEPS = [
  ['Select Excel file', 'Upload .xlsx or .csv'],
  ['Select import module', 'Petty cash, Income, Expenses…'],
  ['Preview Excel data', 'The rows as they are in the file'],
  ['Map columns', 'Excel columns to ERP fields'],
  ['Validate records', 'Dates, amounts, duplicates, missing values'],
  ['Confirm import', 'Save the valid records'],
  ['Import report', 'Saved, failed and why'],
];

/** The 7 steps; done steps are ticked, and a step on this page can be clicked to go to it. */
function StepBar({ current, reachable }) {
  const go = index => document.getElementById(`di-step-${index + 1}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return <ol className="di-steps" aria-label="Import steps">
    {STEPS.map(([title, hint], index) => {
      const state = index < current ? 'done' : index === current ? 'current' : 'next';
      const canGo = reachable.includes(index);
      return <li key={title} className={`di-step ${state}`} aria-current={state === 'current' ? 'step' : undefined}>
        <button type="button" disabled={!canGo} onClick={() => go(index)}>
          <span className="di-step-no">{state === 'done' ? <Check size={14} /> : index + 1}</span>
          <span className="di-step-text"><b>{title}</b><small>{hint}</small></span>
        </button>
      </li>;
    })}
  </ol>;
}

const StepTitle = ({ n, children, extra }) => <h2 className="ins-title di-step-title"><span className="di-step-no">{n}</span>{children}{extra}</h2>;

function ExcelImport({ initialTarget, isAdmin, notify }) {
  const queryClient = useQueryClient();
  const inputRef = useRef(null);
  const allowedTargets = Object.keys(IMPORT_TARGETS).filter(key => !TRANSACTION_TARGETS[key] && (isAdmin || !IMPORT_TARGETS[key].adminOnly));
  const [file, setFile] = useState(null);
  const [sheets, setSheets] = useState([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [headerRow, setHeaderRow] = useState(0);
  const [target, setTarget] = useState(initialTarget && allowedTargets.includes(initialTarget) ? initialTarget : allowedTargets[0]);
  // Step 2 can be chosen before the file; empty = find it from the file.
  const [chosenTarget, setChosenTarget] = useState(initialTarget && allowedTargets.includes(initialTarget) ? initialTarget : '');
  const [show, setShow] = useState('all');
  const [mapping, setMapping] = useState({});
  const [remembered, setRemembered] = useState(0);
  const [existingMode, setExistingMode] = useState('skip');
  const [keepOriginal, setKeepOriginal] = useState(true);
  const [fallbackDate, setFallbackDate] = useState('');
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState('');
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);
  const [dragging, setDragging] = useState(false);

  const schema = IMPORT_TARGETS[target];
  const updatable = schema.unique?.length === 1;
  const rows = sheets[sheetIndex]?.rows || [];
  const headers = useMemo(() => headersFor(rows, headerRow).map((header, i) => header || `Column ${i + 1}`), [rows, headerRow]);
  const { dataRows, skippedRows } = useMemo(() => {
    const start = dataStart(rows, headerRow);
    const all = rows.slice(start).map((row, i) => ({ row: row || [], line: start + i + 1 })).filter(({ row }) => row.some(cell => cell != null && cell !== ''));
    const kept = all.filter(({ row }) => !isFillerRow(row));
    return { dataRows: kept, skippedRows: all.length - kept.length };
  }, [rows, headerRow]);

  const applyMapping = (sheetRows, header, nextTarget) => {
    const built = buildMapping(sheetRows, header, nextTarget);
    setMapping(built.mapping);
    setRemembered(built.remembered);
  };

  const lookupNames = [...new Set(schema.fields.filter(field => field.type === 'lookup' && Object.values(mapping).includes(field.key)).map(field => field.lookup))];
  const lookups = useQuery({
    queryKey: ['import-lookups', lookupNames.join(',')],
    queryFn: async () => Object.fromEntries(await Promise.all(lookupNames.map(async name => [name, await importLookupIndex(LOOKUP_SOURCES[name])]))),
    enabled: Boolean(file),
    staleTime: 60_000,
  });
  // Existing records: the unique fields, plus every stored field when they can be updated.
  const existingColumns = useMemo(() => [...new Set([
    ...(schema.unique || []),
    ...(updatable ? schema.fields.filter(field => !field.extra && !(target === 'staff' && field.key === 'salary')).map(field => field.key) : []),
  ])], [schema, updatable, target]);
  const existing = useQuery({
    queryKey: ['import-existing', target, existingColumns.join(',')],
    queryFn: () => importExistingRows(target, existingColumns),
    enabled: Boolean(file && schema.unique?.length),
    staleTime: 60_000,
  });
  const existingIndex = useMemo(() => {
    const index = new Map();
    for (const row of existing.data || []) { const key = recordKey(row, schema.unique); if (key && !index.has(key)) index.set(key, row); }
    return index;
  }, [existing.data, schema]);

  const loadFile = async picked => {
    if (!picked) return;
    setReadError(''); setResult(null); setProgress(null);
    if (picked.size > MAX_FILE_MB * 1048576) { setReadError(`This file is larger than ${MAX_FILE_MB} MB. Split it into smaller sheets.`); return; }
    setReading(true);
    try {
      const book = await readSpreadsheet(picked);
      const first = bestSheet(book, chosenTarget ? [chosenTarget] : allowedTargets);
      const header = guessHeaderRow(book[first].rows);
      const guessed = chosenTarget || guessTarget(picked.name, book[first].name, headersFor(book[first].rows, header), allowedTargets);
      setFile(picked); setSheets(book); setSheetIndex(first); setHeaderRow(header); setTarget(guessed);
      applyMapping(book[first].rows, header, guessed);
    } catch (error) {
      setReadError(error.message || 'This file could not be read.');
    } finally { setReading(false); }
  };

  const reset = () => { setFile(null); setSheets([]); setMapping({}); setResult(null); setProgress(null); setReadError(''); if (inputRef.current) inputRef.current.value = ''; };

  // Build and check every record, and decide what happens to it.
  const prepared = useMemo(() => {
    if (!file) return [];
    const seen = new Set();
    const columnOf = key => Object.keys(mapping).find(col => mapping[col] === key);
    // Split amount columns (Cash in / Cash out, Cash / Bank, Given / Spent…) stand in for Amount.
    const parts = schema.fields.filter(field => field.part && columnOf(field.key) != null);
    const byParts = parts.length > 0 && columnOf('amount') == null;
    const required = schema.fields.filter(field => field.required && columnOf(field.key) != null && !(byParts && field.key === 'amount'));
    const lastDate = {};
    const labelOf = key => schema.fields.find(field => field.key === key)?.label || key;
    return dataRows.map(({ row, line }) => {
      // A line without any of the required values is a heading, note or spacer line.
      if (required.length && required.every(field => isBlankish(row[Number(columnOf(field.key))]))
        && (!byParts || parts.every(field => isBlankish(row[Number(columnOf(field.key))])))) return { line, skip: true };
      const record = {};
      const fromSheet = new Set();
      const errors = [];
      const warnings = [];
      const unknown = {}; // strict choices the sheet had another word for: { key: [text, warning] }
      for (const field of schema.fields) {
        const column = columnOf(field.key);
        let raw = column != null ? row[Number(column)] : null;
        // Ledgers often write the date once for a group of lines: use the date above.
        if (field.type === 'date' && field.required && isBlankish(raw)) {
          if (column != null && lastDate[field.key]) {
            raw = lastDate[field.key];
            warnings.push(`${field.label} empty, used ${raw} from the row above`);
          } else if (fallbackDate) {
            raw = fallbackDate;
            if (column != null) warnings.push(`${field.label} empty, used ${fallbackDate}`);
          }
        }
        if (field.type === 'lookup') {
          if (raw == null || raw === '') { if (field.required) errors.push(`${field.label} is empty`); continue; }
          const id = lookups.data?.[field.lookup]?.get(normalizeKey(raw));
          if (id) { record[field.key] = id; fromSheet.add(field.key); }
          else if (lookups.data) (field.required ? errors : warnings).push(`${field.label}: "${raw}" was not found in the ERP${field.required ? '' : ', left empty'}`);
          continue;
        }
        const { value, warning, error } = normalizeValue(field, raw);
        if (error) errors.push(error);
        if (warning) warnings.push(warning);
        if (warning && field.type === 'select' && field.strict) unknown[field.key] = [String(raw).trim(), warning];
        if (field.type === 'date' && value) lastDate[field.key] = value;
        if (value != null && value !== '') fromSheet.add(field.key);
        const finalValue = value ?? field.default ?? null;
        if (finalValue != null && finalValue !== '') record[field.key] = finalValue;
        else if (field.required && !error && !(byParts && field.key === 'amount')) errors.push(`${field.label} is empty`);
      }
      if (byParts) {
        const filledParts = parts.filter(field => Number(record[field.key]) > 0);
        if (!filledParts.length) { if (!errors.some(text => parts.some(field => text.startsWith(field.label)))) errors.push(`No amount: ${parts.map(field => field.label).join(' and ')} are empty`); }
        else if (filledParts.length > 1) errors.push(`Both ${filledParts.map(field => field.label).join(' and ')} have an amount: put them on separate rows`);
        else {
          const [part] = filledParts;
          record.amount = Number(record[part.key]);
          // The column says what the money was (Receipt or Payment, Cash or Bank…) unless the sheet has its own column for it.
          for (const [key, value] of Object.entries(part.part)) {
            if (fromSheet.has(key) && !unknown[key]) continue;
            record[key] = value;
            // A Type column with its own words ("Customer receipt") keeps them as the reference type.
            if (unknown[key]) {
              warnings.splice(warnings.indexOf(unknown[key][1]), 1);
              if (key === 'type' && schema.fields.some(field => field.key === 'reference_type') && !fromSheet.has('reference_type')) record.reference_type = unknown[key][0];
            }
          }
        }
        for (const field of parts) delete record[field.key];
      }
      if (target === 'machines' && !record.name && !record.brand && !record.model && !record.serial_no) errors.push('Needs at least a machine name, manufacturer, model or serial number');

      let action = errors.length ? 'error' : 'create';
      let note = '';
      let patch = null;
      let before = null;
      let existingId = null;
      const key = errors.length ? '' : recordKey(record, schema.unique);
      if (key) {
        const found = existingIndex.get(key);
        if (seen.has(key)) { action = 'skip'; note = 'Repeated in this sheet'; }
        else if (found && (!updatable || existingMode === 'skip')) { action = 'skip'; note = 'Already in the ERP'; }
        else if (found) {
          patch = {};
          before = {};
          for (const field of schema.fields) {
            const k = field.key;
            if (field.extra || !fromSheet.has(k) || !(k in found) || (schema.unique || []).includes(k)) continue;
            const change = existingMode === 'fill' ? emptyValue(found[k]) : !sameValue(found[k], record[k]);
            if (change) { patch[k] = record[k]; before[k] = found[k] ?? null; }
          }
          existingId = found.id;
          if (Object.keys(patch).length) { action = 'update'; note = `Will update ${Object.keys(patch).map(labelOf).join(', ')}`; }
          else { action = 'skip'; note = 'Already in the ERP, nothing to change'; }
        }
        seen.add(key);
      }
      return { line, record, errors, warnings, action, note, patch, before, existingId };
    }).filter(row => !row.skip);
  }, [file, dataRows, mapping, schema, target, lookups.data, existingIndex, existingMode, updatable, fallbackDate]);

  const ignoredRows = skippedRows + Math.max(0, dataRows.length - prepared.length);
  const creates = prepared.filter(row => row.action === 'create');
  const updates = prepared.filter(row => row.action === 'update');
  const counts = {
    create: creates.length,
    update: updates.length,
    skip: prepared.filter(row => row.action === 'skip').length,
    errors: prepared.filter(row => row.action === 'error').length,
    warnings: prepared.filter(row => row.action !== 'error' && row.warnings.length).length,
  };
  const mappedFields = schema.fields.filter(field => Object.values(mapping).includes(field.key));
  // In the check table, split amount columns show as the one Amount they become, with what they mean.
  const partKeys = [...new Set(schema.fields.filter(field => field.part && Object.values(mapping).includes(field.key)).flatMap(field => Object.keys(field.part)))];
  const checkFields = partKeys.length && !Object.values(mapping).includes('amount')
    ? [...mappedFields.filter(field => !field.part && !partKeys.includes(field.key)),
      ...schema.fields.filter(field => field.key === 'amount' || partKeys.includes(field.key)).map(field => (field.key === 'movement' ? { ...field, label: 'What happened' } : field))]
    : mappedFields;
  const dateField = schema.fields.find(field => field.type === 'date' && field.required);
  const partsMapped = schema.fields.some(field => field.part && Object.values(mapping).includes(field.key));
  const missingRequired = schema.fields.filter(field => field.required && !field.default && !Object.values(mapping).includes(field.key) && !(field === dateField && fallbackDate) && !(field.key === 'amount' && partsMapped));
  const checking = lookups.isFetching || existing.isFetching;
  const work = counts.create + counts.update;

  const refreshAfterChange = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['module'] }),
    queryClient.invalidateQueries({ queryKey: ['import-existing'] }),
    queryClient.invalidateQueries({ queryKey: ['import-lookups'] }),
    queryClient.invalidateQueries({ queryKey: ['import-batches'] }),
    queryClient.invalidateQueries({ queryKey: ['archived-documents'] }),
    queryClient.invalidateQueries({ queryKey: ['receivables'] }),
    queryClient.invalidateQueries({ queryKey: ['low-stock'] }),
  ]);

  const runImport = async () => {
    if (!work) return;
    const lines = [
      counts.create && `${plural(counts.create, 'new record')} will be added to ${schema.label}.`,
      counts.update && `${plural(counts.update, 'existing record')} will be updated.`,
      counts.errors && `${plural(counts.errors, 'row')} with problems will be left out.`,
      counts.skip && `${plural(counts.skip, 'row')} will be skipped (already in the ERP or repeated).`,
      'You can undo the whole import afterwards.',
    ].filter(Boolean);
    if (!await confirmDialog(lines.join('\n'), { title: 'Import records', confirmLabel: 'Import' })) return;

    setProgress({ label: 'Starting', done: 0, total: work });
    let batchId;
    try {
      batchId = await createImportBatch({ target, file_name: file.name, sheet: sheets[sheetIndex]?.name, total_rows: prepared.length });
    } catch (error) { notify?.(error.message, 'error'); setProgress(null); return; }

    const failed = [];
    const updateLog = [];
    let imported = 0;
    let stockAdded = 0;
    try {
      if (target === 'opening-stock') {
        setProgress({ label: 'Adding stock', done: 0, total: creates.length });
        try {
          stockAdded = await importOpeningStock(batchId, creates.map(row => ({ item_id: row.record.item_id, quantity: row.record.quantity, note: row.record.note || 'Opening stock' })));
          imported = stockAdded;
        } catch (error) { creates.forEach(row => failed.push({ line: row.line, error: error.message })); }
      } else {
        const transform = schema.transform || (record => record);
        const failedCreates = await importRecords(target, creates.map(row => transform(row.record)), batchId, (done, total) => setProgress({ label: 'Adding', done, total }));
        failedCreates.forEach(({ index, error }) => failed.push({ line: creates[index].line, error }));
        imported = creates.length - failedCreates.length;

        if (updates.length) {
          const failedUpdates = await importUpdates(target, updates.map(row => ({ id: row.existingId, patch: row.patch })), (done, total) => setProgress({ label: 'Updating', done, total }));
          const bad = new Set(failedUpdates.map(item => item.index));
          failedUpdates.forEach(({ index, error }) => failed.push({ line: updates[index].line, error }));
          updates.forEach((row, index) => { if (!bad.has(index)) updateLog.push({ id: row.existingId, before: row.before }); });
        }

        if (target === 'inventory') {
          const failedIndex = new Set(failedCreates.map(item => item.index));
          const withQty = creates.filter((row, index) => !failedIndex.has(index) && Number(row.record.opening_qty) > 0);
          if (withQty.length) {
            setProgress({ label: 'Adding opening stock', done: 0, total: withQty.length });
            const ids = await importedItemsBySku(batchId);
            const items = withQty.map(row => ({ item_id: ids.get(normalizeKey(row.record.sku)), quantity: Number(row.record.opening_qty), note: 'Opening stock' })).filter(item => item.item_id);
            try { stockAdded = await importOpeningStock(batchId, items); }
            catch (error) { notify?.(`Items were added, but their opening quantities were not: ${error.message}`, 'error'); }
          }
        }
      }

      let archivedId = null;
      if (keepOriginal && (imported || updateLog.length)) {
        try {
          const path = await uploadArchiveFile(file);
          const doc = await createArchivedDocument({
            title: file.name.replace(/\.[^.]+$/, ''), category: 'Excel import', module: target, file_url: path, storage_bucket: 'archive', file_name: file.name,
            file_type: file.type || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', file_size: file.size, source: 'Excel import', import_batch: batchId,
            notes: `${schema.label}: ${imported} added${updateLog.length ? `, ${updateLog.length} updated` : ''}, from sheet "${sheets[sheetIndex]?.name}".`,
            import_summary: { sheet: sheets[sheetIndex]?.name, target, rows: prepared.length, imported, updated: updateLog.length, failed: failed.length },
          });
          archivedId = doc.id;
        } catch (error) { notify?.(`Records imported, but the original file could not be archived: ${error.message}`, 'info'); }
      }
      await finishImportBatch(batchId, { imported, updated: updateLog.length, failed: failed.length, updates: updateLog, archived_document_id: archivedId });
      if (imported || updateLog.length) rememberMapping(target, headers, mapping);

      const notImported = [
        ...prepared.filter(row => row.action === 'error').map(row => ({ line: row.line, error: row.errors.join('; ') })),
        ...prepared.filter(row => row.action === 'skip').map(row => ({ line: row.line, error: row.note, skipped: true })),
        ...failed,
      ].sort((a, b) => a.line - b.line);
      const skipped = notImported.filter(row => row.skipped).length;
      setResult({ batchId, imported, updated: updateLog.length, stockAdded, notImported, skipped, failed: notImported.length - skipped, archived: Boolean(archivedId), undone: false });
      notify?.(imported || updateLog.length
        ? `${schema.label}: ${imported} added${updateLog.length ? `, ${updateLog.length} updated` : ''}.`
        : 'Nothing was imported.', imported || updateLog.length ? 'success' : 'error');
    } catch (error) {
      notify?.(`The import stopped: ${error.message}. What was saved can be undone from Recent imports.`, 'error');
    } finally {
      setProgress(null);
      refreshAfterChange();
    }
  };

  const undo = async () => {
    if (!await confirmDialog('Undo this import?\n\nAdded records move to the recycle bin, updated records get their previous values back and opening stock is taken off.', { title: 'Undo import', confirmLabel: 'Undo import', tone: 'danger' })) return;
    try {
      const outcome = await undoImport(result.batchId);
      setResult(old => ({ ...old, undone: true }));
      notify?.(`Import undone: ${outcome?.removed ?? 0} removed, ${outcome?.restored ?? 0} restored.`);
      refreshAfterChange();
    } catch (error) { notify?.(error.message, 'error'); }
  };

  const downloadProblems = async () => {
    const { downloadXlsx } = await import('../excel.js');
    const byLine = new Map(dataRows.map(({ row, line }) => [line, row]));
    downloadXlsx(`${file.name.replace(/\.[^.]+$/, '')}-not-imported`, [{
      name: 'Not imported', title: `Rows not imported from ${file.name}`, subtitle: 'Fix these rows and import this file again.',
      columns: [{ header: 'Row', type: 'number', width: 8 }, { header: 'Reason', width: 50 }, ...headers.map(header => ({ header }))],
      rows: result.notImported.map(({ line, error, skipped }) => [line, skipped ? `Skipped: ${error}` : error, ...headers.map((_, i) => byLine.get(line)?.[i] ?? '')]),
    }]);
  };

  if (result) return <>
    <StepBar current={result.undone ? 7 : 6} reachable={[6]} />
    <section className="ins-panel" id="di-step-7">
    <StepTitle n={7} extra={<small>{file.name} → {schema.label}</small>}>{result.undone ? 'Import report · undone' : 'Import report'}</StepTitle>
    <div className="ins-tiles">
      <div className="ins-tile profit"><span>Saved</span><b>{result.imported.toLocaleString('en-US')}</b><small>{target === 'opening-stock' ? 'items given opening stock' : `new ${schema.label.toLowerCase()}`}</small></div>
      {result.updated > 0 && <div className="ins-tile profit"><span>Updated</span><b>{result.updated.toLocaleString('en-US')}</b><small>existing records</small></div>}
      {target === 'inventory' && result.stockAdded > 0 && <div className="ins-tile"><span>Opening stock</span><b>{result.stockAdded.toLocaleString('en-US')}</b><small>items with a quantity</small></div>}
      <div className={`ins-tile ${result.failed ? 'loss' : ''}`}><span>Failed</span><b>{result.failed.toLocaleString('en-US')}</b><small>problems in the row</small></div>
      <div className={`ins-tile ${result.skipped ? 'warn' : ''}`}><span>Skipped</span><b>{result.skipped.toLocaleString('en-US')}</b><small>already in the ERP or repeated</small></div>
    </div>
    {result.undone && <p className="ins-banner">Everything this import did has been reversed. Removed records are in the recycle bin.</p>}
    {!result.undone && result.archived && <p className="ins-banner">The original file is saved in the Document archive.</p>}
    {result.notImported.length > 0 && <div className="ins-table-wrap di-report" style={{ marginTop: 12 }}><table className="ins-table">
      <thead><tr><th>Excel row</th><th>Result</th><th>Error message</th></tr></thead>
      <tbody>{result.notImported.slice(0, PREVIEW_LIMIT).map(row => <tr key={`${row.line}-${row.error}`} className={row.skipped ? 'di-row-dup' : 'di-row-error'}>
        <td data-label="Excel row">{row.line}</td>
        <td data-label="Result"><span className={`di-msg di-msg-${row.skipped ? 'dup' : 'error'}`}><AlertTriangle size={14} />{row.skipped ? 'Skipped' : 'Failed'}</span></td>
        <td data-label="Error message">{row.error}</td>
      </tr>)}</tbody>
    </table></div>}
    {result.notImported.length > PREVIEW_LIMIT && <p className="ins-hint">Showing {PREVIEW_LIMIT} of {result.notImported.length.toLocaleString('en-US')}. The download has all of them.</p>}
    {!result.notImported.length && <p className="ins-banner">Every row was saved.</p>}
    <div className="ins-actions" style={{ marginTop: 16 }}>
      {result.notImported.length > 0 && <button className="ins-btn" onClick={downloadProblems}><Download size={16} />Download rows not imported</button>}
      {!result.undone && (result.imported > 0 || result.updated > 0) && <button className="ins-btn" onClick={undo}><Undo2 size={16} />Undo this import</button>}
      <button className="ins-btn primary" onClick={reset}><Upload size={16} />Import another file</button>
    </div>
  </section>
  </>;

  const templateTarget = chosenTarget || target;
  if (!file) return <>
    <StepBar current={0} reachable={[0, 1]} />
    <section className="ins-panel" id="di-step-1">
      <StepTitle n={1}>Select Excel file</StepTitle>
      <label className={`di-drop ${dragging ? 'dragging' : ''}`}
        onDragOver={event => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
        onDrop={event => { event.preventDefault(); setDragging(false); loadFile(event.dataTransfer.files?.[0]); }}>
        <input ref={inputRef} type="file" accept=".xlsx,.xlsm,.csv,.tsv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" onChange={event => loadFile(event.target.files?.[0])} />
        <Upload size={30} />
        <b>{reading ? 'Reading the file…' : chosenTarget ? `Choose the ${IMPORT_TARGETS[chosenTarget].label.toLowerCase()} file` : 'Choose an Excel file or drop it here'}</b>
        <small>.xlsx or .csv, up to {MAX_FILE_MB} MB. Columns are matched to ERP fields automatically; you check everything before it is saved, and you can undo the import later.</small>
      </label>
      {readError && <p className="ins-error">{readError}</p>}
      <p className="ins-hint">Dates like 31/01/2024, 31-Jan-2024 or Excel dates, and amounts like "MMK 1,250,000" are converted automatically. Customer, supplier, staff, job and item names are matched to records already in the ERP.</p>
    </section>
    <section className="ins-panel" id="di-step-2">
      <StepTitle n={2}>Select import module</StepTitle>
      <div className="ins-filters">
        <label data-no-float className="ins-grow">Import into
          <select value={chosenTarget} onChange={event => setChosenTarget(event.target.value)} aria-label="Import into">
            <option value="">Find it from the file</option>
            {allowedTargets.map(key => <option key={key} value={key}>{IMPORT_TARGETS[key].label}</option>)}
          </select>
        </label>
        <button className="ins-btn" onClick={() => downloadTemplate(templateTarget)}><Download size={16} />Download template{chosenTarget ? '' : ` (${IMPORT_TARGETS[templateTarget].label})`}</button>
      </div>
      <p className="ins-hint">You can also change the module after choosing the file. Not sure how to fill the sheet? Download the template.</p>
      <p className="ins-banner hist-redirect">Old income, cash book, expenses or petty cash? Use <b>Historical records</b>: {HISTORY_CARDS.map(([key, label], index) => <span key={key}>{index ? ' · ' : ''}<Link to={`/historical-records/${key}`}>{label}</Link></span>)}. Copy the rows in Excel and paste them there.</p>
      {chosenTarget && IMPORT_TARGETS[chosenTarget].note && <p className="ins-banner">{IMPORT_TARGETS[chosenTarget].note}</p>}
      <FillGuide target={templateTarget} />
    </section>
    <RecentImports isAdmin={isAdmin} notify={notify} onChanged={refreshAfterChange} />
  </>;

  const shownRows = prepared.filter(row => show === 'all'
    || (show === 'ready' && (row.action === 'create' || row.action === 'update'))
    || (show === 'problems' && row.action === 'error')
    || (show === 'skipped' && row.action === 'skip'));
  const preview = shownRows.slice(0, PREVIEW_LIMIT);
  const rawPreview = dataRows.slice(0, 15);
  const usedColumns = headers.map((_, i) => i).filter(i => rows.slice(headerRow, dataStart(rows, headerRow) + 60).some(row => row?.[i] != null && row[i] !== ''));
  const current = missingRequired.length ? 3 : work ? 5 : 4;
  return <>
    <StepBar current={current} reachable={[1, 2, 3, 4, 5]} />
    <section className="ins-panel" id="di-step-1">
      <StepTitle n={1} extra={<small>{fileSize(file.size)}{sheets.length > 1 ? ` · ${sheets.length} sheets` : ''}</small>}><FileSpreadsheet size={18} />{file.name}</StepTitle>
      <button className="ins-btn" onClick={reset}><X size={16} />Choose another file</button>
    </section>

    <section className="ins-panel" id="di-step-2">
      <StepTitle n={2}>Select import module</StepTitle>
      <div className="ins-filters">
        {sheets.length > 1 && <label>Sheet
          <select value={sheetIndex} onChange={event => { const i = Number(event.target.value); const header = guessHeaderRow(sheets[i].rows); setSheetIndex(i); setHeaderRow(header); applyMapping(sheets[i].rows, header, target); }}>
            {sheets.map((sheet, i) => <option key={sheet.name} value={i}>{sheet.name} ({sheet.rows.length} rows)</option>)}
          </select>
        </label>}
        <label>Header row
          <input type="number" min="1" max={Math.max(1, rows.length)} value={headerRow + 1} style={{ width: 100 }}
            onChange={event => { const header = Math.min(Math.max(0, Number(event.target.value) - 1), Math.max(0, rows.length - 1)); setHeaderRow(header); applyMapping(rows, header, target); }} />
        </label>
        <label className="ins-grow">Import into
          <select value={target} onChange={event => { setTarget(event.target.value); setChosenTarget(event.target.value); setExistingMode('skip'); setFallbackDate(''); applyMapping(rows, headerRow, event.target.value); }} aria-label="Import into">
            {allowedTargets.map(key => <option key={key} value={key}>{IMPORT_TARGETS[key].label}</option>)}
          </select>
        </label>
      </div>
      {schema.note && <p className="ins-banner">{schema.note}</p>}
    </section>

    <section className="ins-panel" id="di-step-3">
      <StepTitle n={3} extra={<small>{plural(dataRows.length, 'row')} under the header row{ignoredRows ? ` · ${ignoredRows} empty, heading or total row${ignoredRows === 1 ? '' : 's'} left out` : ''}</small>}>Preview Excel data</StepTitle>
      <div className="ins-table-wrap di-raw"><table className="ins-table">
        <thead><tr><th>Row</th>{usedColumns.map(i => <th key={i}>{headers[i]}</th>)}</tr></thead>
        <tbody>{rawPreview.map(({ row, line }) => <tr key={line}><td data-label="Row">{line}</td>{usedColumns.map(i => <td key={i} data-label={headers[i]}>{display(row[i])}</td>)}</tr>)}
          {!rawPreview.length && <tr><td colSpan={usedColumns.length + 1}>No rows under the header row. Check the sheet and the header row.</td></tr>}</tbody>
      </table></div>
      {dataRows.length > rawPreview.length && <p className="ins-hint">The first {rawPreview.length} rows, exactly as they are in the file. Step 5 checks every row.</p>}
    </section>

    <section className="ins-panel" id="di-step-4">
      <StepTitle n={4} extra={<small>{mappedFields.length} of {headers.length} columns matched{remembered ? ` · ${remembered} remembered from your last import` : ''}</small>}>Map columns</StepTitle>
      <p className="ins-hint">Each box is a column of your Excel sheet. Choose the ERP field it goes into, or “Don't import”.</p>
      <div className="di-map">
        {headers.map((header, column) => {
          const sample = dataRows.slice(0, 3).map(({ row }) => display(row[column])).filter(Boolean).join(' · ');
          return <label key={column} className={mapping[column] ? 'mapped' : ''}>
            <span className="di-map-head"><b>{header}</b><small>{sample || 'empty'}</small></span>
            <select value={mapping[column] || ''} onChange={event => setMapping(old => {
              const next = { ...old };
              for (const col of Object.keys(next)) if (next[col] === event.target.value) delete next[col];
              if (event.target.value) next[column] = event.target.value; else delete next[column];
              return next;
            })}>
              <option value="">— Don't import —</option>
              {schema.fields.map(field => <option key={field.key} value={field.key}>{field.label}{field.required ? ' *' : ''}</option>)}
            </select>
          </label>;
        })}
      </div>
      {dateField && <div className="ins-filters" style={{ marginTop: 12 }}>
        <label>{Object.values(mapping).includes(dateField.key) ? `${dateField.label} for rows that have none` : `${dateField.label} for every row (the sheet has no date column)`}
          <input type="date" value={fallbackDate} onChange={event => setFallbackDate(event.target.value)} />
        </label>
      </div>}
      {missingRequired.length > 0 && <p className="ins-error">Match a column to {missingRequired.map(field => field.label + (field.key === 'amount' && schema.fields.some(item => item.part) ? ` (or to ${schema.fields.filter(item => item.part).map(item => item.label).join(' / ')})` : '')).join(', ')}: {missingRequired.length === 1 ? 'it is' : 'they are'} required{missingRequired.includes(dateField) ? `, or enter a ${dateField.label.toLowerCase()} above to use for every row` : ''}.</p>}
      <p className="ins-hint">Fields marked * are required. Your column choices are remembered for the next file with the same headings.</p>
    </section>

    <section className="ins-panel" id="di-step-5">
      <StepTitle n={5} extra={checking && <small>checking against ERP records…</small>}>Validate records</StepTitle>
      <p className="ins-hint">Every row is checked: dates, amounts, required values, names that must exist in the ERP, and records that are already in the ERP or repeated in the sheet.</p>
      <div className="ins-tiles">
        <div className="ins-tile profit"><span>New records</span><b>{counts.create.toLocaleString('en-US')}</b><small>{counts.warnings ? `${counts.warnings} with notes` : 'all clean'}</small></div>
        {updatable && existingMode !== 'skip' && <div className="ins-tile profit"><span>Updates</span><b>{counts.update.toLocaleString('en-US')}</b><small>existing records</small></div>}
        <div className={`ins-tile ${counts.errors ? 'loss' : ''}`}><span>Problems</span><b>{counts.errors.toLocaleString('en-US')}</b><small>left out</small></div>
        {schema.unique?.length > 0 && <div className={`ins-tile ${counts.skip ? 'warn' : ''}`}><span>Skipped</span><b>{counts.skip.toLocaleString('en-US')}</b><small>already in the ERP or repeated</small></div>}
      </div>
      <div className="ins-filters di-show" style={{ marginTop: 12 }} role="group" aria-label="Show rows">
        {[['all', 'All rows', prepared.length], ['ready', 'Ready', counts.create + counts.update], ['problems', 'Problems', counts.errors], ['skipped', 'Skipped', counts.skip]].map(([key, label, n]) =>
          <button key={key} type="button" className={`ins-btn ${show === key ? 'primary' : ''}`} aria-pressed={show === key} onClick={() => setShow(key)}>{label} · {n.toLocaleString('en-US')}</button>)}
      </div>
      {mappedFields.length > 0 && <div className="ins-table-wrap di-preview" style={{ marginTop: 12 }}><table className="ins-table">
        <thead><tr><th>Row</th><th>Check</th>{checkFields.map(field => <th key={field.key}>{field.label}</th>)}</tr></thead>
        <tbody>{preview.map(row => {
          const state = row.action === 'error' ? 'error' : row.action === 'skip' ? 'dup' : row.action === 'update' ? 'update' : row.warnings.length ? 'warn' : 'ok';
          const messages = [
            ...row.errors.map(text => ['error', text]),
            ...(row.note ? [[row.action === 'update' ? 'update' : 'dup', row.note]] : []),
            ...row.warnings.map(text => ['warn', text]),
          ];
          return <tr key={row.line} className={`di-row-${state}`}>
            <td data-label="Row">{row.line}</td>
            <td data-label="Check" className="di-check">{state === 'ok'
              ? <span className="di-ok"><CheckCircle2 size={15} />Ready</span>
              : messages.map(([kind, text]) => <span key={text} className={`di-msg di-msg-${kind}`}>{kind === 'update' ? <PencilLine size={14} /> : <AlertTriangle size={14} />}{text}</span>)}</td>
            {checkFields.map(field => <td key={field.key} data-label={field.label}>{field.type === 'lookup' ? (row.record[field.key] ? '✓ matched' : '') : display(row.record[field.key])}</td>)}
          </tr>;
        })}</tbody>
      </table></div>}
      {mappedFields.length > 0 && !preview.length && <p className="ins-hint">No rows here.</p>}
      {shownRows.length > PREVIEW_LIMIT && <p className="ins-hint">Showing the first {PREVIEW_LIMIT} of {shownRows.length.toLocaleString('en-US')} rows. Every row is checked.</p>}
      {(lookups.isError || existing.isError) && <p className="ins-error">{(lookups.error || existing.error)?.message}</p>}
    </section>

    <section className="ins-panel" id="di-step-6">
      <StepTitle n={6}>Confirm import</StepTitle>
      <p className="ins-hint">{work
        ? `${[counts.create && `${plural(counts.create, 'new record')} will be saved into ${schema.label}`, counts.update && `${plural(counts.update, 'existing record')} updated`].filter(Boolean).join(', ')}.${counts.errors ? ` ${plural(counts.errors, 'row')} with problems will be left out.` : ''}${counts.skip ? ` ${plural(counts.skip, 'row')} will be skipped.` : ''} You can undo the whole import afterwards.`
        : missingRequired.length ? 'Finish step 4 first.' : 'There is nothing valid to save yet. Check the problems in step 5.'}</p>

      <div className="ins-filters" style={{ marginTop: 12 }}>
        {updatable && <label>When a record already exists
          <select value={existingMode} onChange={event => setExistingMode(event.target.value)}>
            <option value="skip">Skip it</option>
            <option value="fill">Fill in its empty fields</option>
            <option value="overwrite">Replace with the sheet's values</option>
          </select>
        </label>}
        <label className="ins-check"><input type="checkbox" checked={keepOriginal} onChange={event => setKeepOriginal(event.target.checked)} />Keep the original file in the Document archive</label>
      </div>
      {updatable && existingMode !== 'skip' && <p className="ins-hint">Existing records are matched by {schema.fields.find(field => field.key === schema.unique[0])?.label.toLowerCase()}. Only columns you matched are changed; undo puts the old values back.</p>}
      <div className="ins-actions" style={{ marginTop: 16 }}>
        <button className="ins-btn primary" disabled={!work || missingRequired.length > 0 || checking || Boolean(progress)} onClick={runImport}>
          <Upload size={16} />{progress ? `${progress.label} ${progress.done} / ${progress.total}…` : [counts.create && `Add ${plural(counts.create, 'record')}`, counts.update && `update ${counts.update}`].filter(Boolean).join(', ') || 'Nothing to import'}
        </button>
      </div>
      {progress && <div className="di-progress" role="progressbar" aria-valuenow={progress.done} aria-valuemax={progress.total}><span style={{ width: `${(progress.done / Math.max(progress.total, 1)) * 100}%` }} /></div>}
    </section>
  </>;
}

// ---------------------------------------------------------------------------
// Recent imports, each one undoable

function RecentImports({ isAdmin, notify, onChanged }) {
  const batches = useQuery({ queryKey: ['import-batches'], queryFn: listImportBatches, staleTime: 20_000 });
  const [busy, setBusy] = useState('');
  const list = batches.data || [];
  if (batches.isError) return <section className="ins-panel"><h2 className="ins-title"><History size={18} />Recent imports</h2><p className="ins-error">{/import_batches/.test(batches.error?.message || '') ? 'The import tables are missing. Run the newest files in supabase/migrations, then reload.' : batches.error?.message}</p></section>;
  if (!list.length) return null;

  const undo = async batch => {
    if (!await confirmDialog(`Undo the import of ${batch.file_name || 'this file'}?\n\nAdded records move to the recycle bin, updated records get their previous values back and opening stock is taken off.`, { title: 'Undo import', confirmLabel: 'Undo import', tone: 'danger' })) return;
    setBusy(batch.id);
    try {
      const outcome = await undoImport(batch.id);
      notify?.(`Import undone: ${outcome?.removed ?? 0} removed, ${outcome?.restored ?? 0} restored.`);
      await onChanged();
    } catch (error) { notify?.(error.message, 'error'); } finally { setBusy(''); }
  };

  return <section className="ins-panel">
    <h2 className="ins-title"><History size={18} />Recent imports</h2>
    <div className="ins-table-wrap"><table className="ins-table">
      <thead><tr><th>File</th><th>Imported into</th><th className="num">Added</th><th className="num">Updated</th><th>When</th><th>Status</th><th /></tr></thead>
      <tbody>{list.map(batch => {
        const schema = IMPORT_TARGETS[batch.target];
        const canUndo = batch.status !== 'Undone' && (batch.status === 'Running' || batch.imported > 0 || batch.updated > 0) && (isAdmin || !schema?.adminOnly);
        return <tr key={batch.id}>
          <td data-label="File"><b>{batch.file_name || '—'}</b>{batch.sheet && <small>sheet {batch.sheet}</small>}</td>
          <td data-label="Imported into">{schema?.label || batch.target}</td>
          <td data-label="Added" className="num">{batch.imported}</td>
          <td data-label="Updated" className="num">{batch.updated}</td>
          <td data-label="When">{shortDate(batch.created_at)}<small>{batch.by?.name || ''}</small></td>
          <td data-label="Status"><span className={`ins-tag ${batch.status === 'Undone' ? 'di-tag-undone' : ''}`}>{batch.status === 'Running' ? 'Interrupted' : batch.status}</span>{batch.undone_at && <small>{shortDate(batch.undone_at)}</small>}</td>
          <td data-label="">{canUndo && <button className="ins-btn" disabled={busy === batch.id} onClick={() => undo(batch)}><Undo2 size={15} />{busy === batch.id ? 'Undoing…' : 'Undo'}</button>}</td>
        </tr>;
      })}</tbody>
    </table></div>
    <p className="ins-hint">Undo is refused once later work uses the imported records, for example a job order for an imported customer.</p>
  </section>;
}
