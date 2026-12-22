import { useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Archive, CheckCircle2, Download, FileSpreadsheet, History, Landmark, PencilLine, Undo2, Upload, X } from 'lucide-react';
import {
  createArchivedDocument, createImportBatch, finishImportBatch, importExistingRows, importLookupIndex, importOpeningStock,
  importRecords, importUpdates, importedItemsBySku, listImportBatches, undoImport, uploadArchiveFile,
} from '../api/client.js';
import { confirmDialog } from '../components/AskDialog.jsx';
import { IMPORT_ORDER, IMPORT_TARGETS, LOOKUP_SOURCES, autoMap, fieldExample, fieldHelp, isJobLinked, normalizeKey, normalizeValue, recordKey } from '../lib/importSchemas.js';
import { guessHeaderRow, readSpreadsheet } from '../lib/sheetReader.js';
import { isAdminRole } from '../lib/roles.js';
import DocumentArchive from './dataImport/DocumentArchive.jsx';
import OpeningBalances from './dataImport/OpeningBalances.jsx';
import { MAX_FILE_MB, downloadTemplate, fileSize, shortDate } from './dataImport/shared.js';
import '../insights.css';
import '../dataimport.css';

// Import old data: Excel/CSV sheets become ERP records (each import can be
// undone), opening balances, and an archive of old documents.

const PREVIEW_LIMIT = 200;
const display = value => (value == null || value === '' ? '' : String(value));
const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;

export default function DataImport({ user, notify }) {
  const isAdmin = isAdminRole(user?.role);
  const [tab, setTab] = useState('excel');
  // "Import Excel" on the Cash board opens the cash / bank import directly.
  const { state } = useLocation();
  const [preset, setPreset] = useState({ target: state?.target || null, n: 0 });
  const startImport = target => { setPreset(old => ({ target, n: old.n + 1 })); setTab('excel'); };
  const tabs = [['excel', FileSpreadsheet, 'Excel import'], ['opening', Landmark, 'Opening balances'], ['archive', Archive, 'Document archive']];
  return <div className="ins-root di-root">
    <div className="page-heading ins-heading">
      <div><div className="eyebrow">MANAGEMENT</div><h1>Import old data</h1><p>Bring records from old Excel sheets into the ERP, set opening balances, and keep scanned PDFs of past documents in one private archive.</p></div>
    </div>
    <div className="di-tabs" role="tablist">
      {tabs.map(([key, Icon, label]) => <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}><Icon size={17} />{label}</button>)}
    </div>
    {tab === 'excel' && <ExcelImport key={preset.n} initialTarget={preset.target} isAdmin={isAdmin} notify={notify} />}
    {tab === 'opening' && <OpeningBalances isAdmin={isAdmin} notify={notify} onImport={startImport} />}
    {tab === 'archive' && <DocumentArchive isAdmin={isAdmin} notify={notify} />}
  </div>;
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

function headersFor(sheetRows, header) {
  const row = sheetRows[header] || [];
  const width = Math.max(row.length, ...sheetRows.slice(header + 1, header + 50).map(r => r?.length || 0));
  return Array.from({ length: width }, (_, i) => display(row[i]));
}

function buildMapping(sheetRows, header, target) {
  const headers = headersFor(sheetRows, header);
  const fields = IMPORT_TARGETS[target].fields;
  const mapping = autoMap(headers, fields, sheetRows.slice(header + 1, header + 101));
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
    ['expenses', /expense|voucher|petty/], ['cash-entries', /cash|bank|transaction|ledger/],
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

// What to fill for one template, and the order to import in.
function FillGuide({ target }) {
  const schema = IMPORT_TARGETS[target];
  const required = schema.fields.filter(field => field.required);
  const step = IMPORT_ORDER.findIndex(([key]) => key === target);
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
    <p className="ins-hint"><b>Import in this order</b> so names and job order numbers link up: {IMPORT_ORDER.map(([key, label], index) => <span key={key} className={index === step ? 'di-guide-now' : ''}>{index + 1}. {label}{index < IMPORT_ORDER.length - 1 ? ' → ' : ''}</span>)}</p>
  </details>;
}

// ---------------------------------------------------------------------------
// Excel import

function ExcelImport({ initialTarget, isAdmin, notify }) {
  const queryClient = useQueryClient();
  const inputRef = useRef(null);
  const allowedTargets = Object.keys(IMPORT_TARGETS).filter(key => isAdmin || !IMPORT_TARGETS[key].adminOnly);
  const [file, setFile] = useState(null);
  const [sheets, setSheets] = useState([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [headerRow, setHeaderRow] = useState(0);
  const [target, setTarget] = useState(initialTarget && allowedTargets.includes(initialTarget) ? initialTarget : allowedTargets[0]);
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
    const all = rows.slice(headerRow + 1).map((row, i) => ({ row: row || [], line: headerRow + i + 2 })).filter(({ row }) => row.some(cell => cell != null && cell !== ''));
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
      const first = Math.max(0, book.findIndex(sheet => sheet.rows.length > 1));
      const header = guessHeaderRow(book[first].rows);
      const guessed = initialTarget && allowedTargets.includes(initialTarget) ? initialTarget : guessTarget(picked.name, book[first].name, headersFor(book[first].rows, header), allowedTargets);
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
    const required = schema.fields.filter(field => field.required && columnOf(field.key) != null);
    const lastDate = {};
    const labelOf = key => schema.fields.find(field => field.key === key)?.label || key;
    return dataRows.map(({ row, line }) => {
      // A line without any of the required values is a heading, note or spacer line.
      if (required.length && required.every(field => isBlankish(row[Number(columnOf(field.key))]))) return { line, skip: true };
      const record = {};
      const fromSheet = new Set();
      const errors = [];
      const warnings = [];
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
        if (field.type === 'date' && value) lastDate[field.key] = value;
        if (value != null && value !== '') fromSheet.add(field.key);
        const finalValue = value ?? field.default ?? null;
        if (finalValue != null && finalValue !== '') record[field.key] = finalValue;
        else if (field.required && !error) errors.push(`${field.label} is empty`);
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
  const dateField = schema.fields.find(field => field.type === 'date' && field.required);
  const missingRequired = schema.fields.filter(field => field.required && !field.default && !Object.values(mapping).includes(field.key) && !(field === dateField && fallbackDate));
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
        ...prepared.filter(row => row.action === 'skip').map(row => ({ line: row.line, error: `Skipped: ${row.note}` })),
        ...failed,
      ].sort((a, b) => a.line - b.line);
      setResult({ batchId, imported, updated: updateLog.length, stockAdded, notImported, archived: Boolean(archivedId), undone: false });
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
      rows: result.notImported.map(({ line, error }) => [line, error, ...headers.map((_, i) => byLine.get(line)?.[i] ?? '')]),
    }]);
  };

  if (result) return <section className="ins-panel">
    <h2 className="ins-title"><CheckCircle2 size={18} />{result.undone ? 'Import undone' : 'Import finished'}</h2>
    <div className="ins-tiles">
      <div className="ins-tile profit"><span>Added</span><b>{result.imported.toLocaleString('en-US')}</b><small>{target === 'opening-stock' ? 'items given opening stock' : `new ${schema.label.toLowerCase()}`}</small></div>
      {result.updated > 0 && <div className="ins-tile profit"><span>Updated</span><b>{result.updated.toLocaleString('en-US')}</b><small>existing records</small></div>}
      {target === 'inventory' && result.stockAdded > 0 && <div className="ins-tile"><span>Opening stock</span><b>{result.stockAdded.toLocaleString('en-US')}</b><small>items with a quantity</small></div>}
      <div className={`ins-tile ${result.notImported.length ? 'warn' : ''}`}><span>Not imported</span><b>{result.notImported.length.toLocaleString('en-US')}</b><small>problems or skipped</small></div>
    </div>
    {result.undone && <p className="ins-banner">Everything this import did has been reversed. Removed records are in the recycle bin.</p>}
    {!result.undone && result.archived && <p className="ins-banner">The original file is saved in the Document archive.</p>}
    {result.notImported.length > 0 && <div className="di-problems">
      <ul>{result.notImported.slice(0, 8).map(row => <li key={`${row.line}-${row.error}`}><b>Row {row.line}</b> {row.error}</li>)}</ul>
      {result.notImported.length > 8 && <p className="ins-hint">…and {result.notImported.length - 8} more in the download.</p>}
    </div>}
    <div className="ins-actions" style={{ marginTop: 16 }}>
      {result.notImported.length > 0 && <button className="ins-btn" onClick={downloadProblems}><Download size={16} />Download rows not imported</button>}
      {!result.undone && (result.imported > 0 || result.updated > 0) && <button className="ins-btn" onClick={undo}><Undo2 size={16} />Undo this import</button>}
      <button className="ins-btn primary" onClick={reset}><Upload size={16} />Import another file</button>
    </div>
  </section>;

  if (!file) return <>
    <section className="ins-panel">
      <h2 className="ins-title"><FileSpreadsheet size={18} />Upload an Excel sheet</h2>
      <label className={`di-drop ${dragging ? 'dragging' : ''}`}
        onDragOver={event => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
        onDrop={event => { event.preventDefault(); setDragging(false); loadFile(event.dataTransfer.files?.[0]); }}>
        <input ref={inputRef} type="file" accept=".xlsx,.xlsm,.csv,.tsv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" onChange={event => loadFile(event.target.files?.[0])} />
        <Upload size={30} />
        <b>{reading ? 'Reading the file…' : initialTarget ? `Choose the ${IMPORT_TARGETS[initialTarget].label.toLowerCase()} sheet` : 'Choose an Excel file or drop it here'}</b>
        <small>.xlsx or .csv, up to {MAX_FILE_MB} MB. Columns are matched to ERP fields automatically; you check everything before it is saved, and you can undo the import later.</small>
      </label>
      {readError && <p className="ins-error">{readError}</p>}
      <div className="di-help">
        <p><b>What can be imported:</b> {allowedTargets.map(key => IMPORT_TARGETS[key].label).join(', ')}.</p>
        <p>Dates like 31/01/2024, 31-Jan-2024 or Excel dates, and amounts like "MMK 1,250,000" are converted automatically. Customer, supplier, staff, job and item names are matched to records already in the ERP.</p>
        <div className="ins-filters">
          <label data-no-float>Template for
            <select value={target} onChange={event => setTarget(event.target.value)}>{allowedTargets.map(key => <option key={key} value={key}>{IMPORT_TARGETS[key].label}</option>)}</select>
          </label>
          <button className="ins-btn" onClick={() => downloadTemplate(target)}><Download size={16} />Download template</button>
        </div>
        <FillGuide target={target} />
      </div>
    </section>
    <RecentImports isAdmin={isAdmin} notify={notify} onChanged={refreshAfterChange} />
  </>;

  const preview = prepared.slice(0, PREVIEW_LIMIT);
  return <>
    <section className="ins-panel">
      <h2 className="ins-title"><FileSpreadsheet size={18} />{file.name} <small>{fileSize(file.size)} · {plural(counts.create + counts.update + counts.skip + counts.errors, 'row')} to check{ignoredRows ? ` · ${ignoredRows} empty, heading or total row${ignoredRows === 1 ? '' : 's'} ignored` : ''}</small></h2>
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
          <select value={target} onChange={event => { setTarget(event.target.value); setExistingMode('skip'); setFallbackDate(''); applyMapping(rows, headerRow, event.target.value); }}>
            {allowedTargets.map(key => <option key={key} value={key}>{IMPORT_TARGETS[key].label}</option>)}
          </select>
        </label>
        <button className="ins-btn" onClick={reset}><X size={16} />Choose another file</button>
      </div>
      {schema.note && <p className="ins-banner">{schema.note}</p>}
    </section>

    <section className="ins-panel">
      <h2 className="ins-title">Match columns <small>{mappedFields.length} of {headers.length} columns matched{remembered ? ` · ${remembered} remembered from your last import` : ''}</small></h2>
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
      {missingRequired.length > 0 && <p className="ins-error">Match a column to {missingRequired.map(field => field.label).join(', ')}: {missingRequired.length === 1 ? 'it is' : 'they are'} required{missingRequired.includes(dateField) ? `, or enter a ${dateField.label.toLowerCase()} above to use for every row` : ''}.</p>}
      <p className="ins-hint">Fields marked * are required. Your column choices are remembered for the next file with the same headings.</p>
    </section>

    <section className="ins-panel">
      <h2 className="ins-title">Check before saving {checking && <small>checking against ERP records…</small>}</h2>
      <div className="ins-tiles">
        <div className="ins-tile profit"><span>New records</span><b>{counts.create.toLocaleString('en-US')}</b><small>{counts.warnings ? `${counts.warnings} with notes` : 'all clean'}</small></div>
        {updatable && existingMode !== 'skip' && <div className="ins-tile profit"><span>Updates</span><b>{counts.update.toLocaleString('en-US')}</b><small>existing records</small></div>}
        <div className={`ins-tile ${counts.errors ? 'loss' : ''}`}><span>Problems</span><b>{counts.errors.toLocaleString('en-US')}</b><small>left out</small></div>
        {schema.unique?.length > 0 && <div className={`ins-tile ${counts.skip ? 'warn' : ''}`}><span>Skipped</span><b>{counts.skip.toLocaleString('en-US')}</b><small>already in the ERP or repeated</small></div>}
      </div>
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
      {mappedFields.length > 0 && <div className="ins-table-wrap di-preview" style={{ marginTop: 12 }}><table className="ins-table">
        <thead><tr><th>Row</th><th>Check</th>{mappedFields.map(field => <th key={field.key}>{field.label}</th>)}</tr></thead>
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
            {mappedFields.map(field => <td key={field.key} data-label={field.label}>{field.type === 'lookup' ? (row.record[field.key] ? '✓ matched' : '') : display(row.record[field.key])}</td>)}
          </tr>;
        })}</tbody>
      </table></div>}
      {prepared.length > PREVIEW_LIMIT && <p className="ins-hint">Showing the first {PREVIEW_LIMIT} of {prepared.length.toLocaleString('en-US')} rows. Every row is checked.</p>}
      {(lookups.isError || existing.isError) && <p className="ins-error">{(lookups.error || existing.error)?.message}</p>}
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
