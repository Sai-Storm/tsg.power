import { useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Archive, CheckCircle2, Download, ExternalLink, FileSpreadsheet, FileText, Search, Trash2, Upload, X } from 'lucide-react';
import {
  createArchivedDocument, deleteArchivedDocument, importExistingValues, importLookupIndex, importRecords,
  listArchivedDocuments, resolveAttachmentUrl, uploadArchiveFile,
} from '../api/client.js';
import { confirmDialog } from '../components/AskDialog.jsx';
import { IMPORT_TARGETS, LOOKUP_SOURCES, autoMap, normalizeKey, normalizeValue } from '../lib/importSchemas.js';
import { guessHeaderRow, readSpreadsheet } from '../lib/sheetReader.js';
import { isAdminRole } from '../lib/roles.js';
import '../insights.css';
import '../dataimport.css';

// Import old data: Excel/CSV sheets become ERP records; PDFs and the original
// sheets are kept in the document archive.

const PREVIEW_LIMIT = 200;
const MAX_FILE_MB = 25;
const CATEGORIES = ['Invoice', 'Receipt', 'Quotation', 'Contract', 'Service report', 'Bank statement', 'Ledger / accounts', 'Staff record', 'Excel import', 'Other'];
const MODULE_LABELS = { customers: 'Customers', suppliers: 'Suppliers', machines: 'Machines', inventory: 'Inventory', 'fixed-assets': 'Fixed assets', staff: 'Staff', expenses: 'Expenses', 'cash-entries': 'Cash / bank', jobs: 'Job orders', invoices: 'Invoices', quotations: 'Quotations', salary: 'Salary', other: 'General' };

const shortDate = value => (value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const fileSize = bytes => (bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((bytes || 0) / 1024))} KB`);
const display = value => (value == null || value === '' ? '' : String(value));

async function openFile(url) {
  const win = window.open('', '_blank');
  const resolved = await resolveAttachmentUrl(url);
  if (win) win.location.href = resolved; else window.location.href = resolved;
}

export default function DataImport({ user, notify }) {
  const [tab, setTab] = useState('excel');
  return <div className="ins-root di-root">
    <div className="page-heading ins-heading">
      <div><div className="eyebrow">MANAGEMENT</div><h1>Import old data</h1><p>Bring records from old Excel sheets into the ERP, and keep scanned PDFs of past documents in one archive.</p></div>
    </div>
    <div className="di-tabs" role="tablist">
      <button role="tab" aria-selected={tab === 'excel'} className={tab === 'excel' ? 'active' : ''} onClick={() => setTab('excel')}><FileSpreadsheet size={17} />Excel import</button>
      <button role="tab" aria-selected={tab === 'archive'} className={tab === 'archive' ? 'active' : ''} onClick={() => setTab('archive')}><Archive size={17} />Document archive</button>
    </div>
    {tab === 'excel' ? <ExcelImport notify={notify} /> : <DocumentArchive user={user} notify={notify} />}
  </div>;
}

// ---------------------------------------------------------------------------
// Excel import

function ExcelImport({ notify }) {
  const queryClient = useQueryClient();
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);
  const [sheets, setSheets] = useState([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [headerRow, setHeaderRow] = useState(0);
  const [target, setTarget] = useState('customers');
  const [mapping, setMapping] = useState({});
  const [skipExisting, setSkipExisting] = useState(true);
  const [keepOriginal, setKeepOriginal] = useState(true);
  const [fallbackDate, setFallbackDate] = useState('');
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState('');
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);
  const [dragging, setDragging] = useState(false);

  const schema = IMPORT_TARGETS[target];
  const rows = sheets[sheetIndex]?.rows || [];
  const headers = useMemo(() => {
    const row = rows[headerRow] || [];
    const width = Math.max(row.length, ...rows.slice(headerRow + 1, headerRow + 50).map(r => r?.length || 0));
    return Array.from({ length: width }, (_, i) => display(row[i]) || `Column ${i + 1}`);
  }, [rows, headerRow]);
  const { dataRows, skippedRows } = useMemo(() => {
    const all = rows.slice(headerRow + 1).map((row, i) => ({ row: row || [], line: headerRow + i + 2 })).filter(({ row }) => row.some(cell => cell != null && cell !== ''));
    const kept = all.filter(({ row }) => !isFillerRow(row));
    return { dataRows: kept, skippedRows: all.length - kept.length };
  }, [rows, headerRow]);

  const lookupNames = [...new Set(schema.fields.filter(field => field.type === 'lookup' && Object.values(mapping).includes(field.key)).map(field => field.lookup))];
  const lookups = useQuery({
    queryKey: ['import-lookups', lookupNames.join(',')],
    queryFn: async () => Object.fromEntries(await Promise.all(lookupNames.map(async name => [name, await importLookupIndex(LOOKUP_SOURCES[name])]))),
    enabled: Boolean(file),
    staleTime: 60_000,
  });
  const existing = useQuery({
    queryKey: ['import-existing', target, schema.unique],
    queryFn: () => importExistingValues(schema.resource, schema.unique),
    enabled: Boolean(file && schema.unique),
    staleTime: 60_000,
  });

  const remap = (sheetRows, header, nextTarget) => setMapping(autoMap(headersFor(sheetRows, header), IMPORT_TARGETS[nextTarget].fields, sheetRows.slice(header + 1, header + 101)));
  const headersFor = (sheetRows, header) => {
    const row = sheetRows[header] || [];
    const width = Math.max(row.length, ...sheetRows.slice(header + 1, header + 50).map(r => r?.length || 0));
    return Array.from({ length: width }, (_, i) => display(row[i]));
  };

  const loadFile = async picked => {
    if (!picked) return;
    setReadError(''); setResult(null); setProgress(null);
    if (picked.size > MAX_FILE_MB * 1048576) { setReadError(`This file is larger than ${MAX_FILE_MB} MB. Split it into smaller sheets.`); return; }
    setReading(true);
    try {
      const book = await readSpreadsheet(picked);
      const first = Math.max(0, book.findIndex(sheet => sheet.rows.length > 1));
      const header = guessHeaderRow(book[first].rows);
      const guessed = guessTarget(picked.name, book[first].name, headersFor(book[first].rows, header));
      setFile(picked); setSheets(book); setSheetIndex(first); setHeaderRow(header); setTarget(guessed);
      remap(book[first].rows, header, guessed);
    } catch (error) {
      setReadError(error.message || 'This file could not be read.');
    } finally { setReading(false); }
  };

  const reset = () => { setFile(null); setSheets([]); setMapping({}); setResult(null); setProgress(null); setReadError(''); if (inputRef.current) inputRef.current.value = ''; };

  // Build and check every record.
  const prepared = useMemo(() => {
    if (!file) return [];
    const seen = new Set();
    const uniqueField = schema.unique;
    const columnOf = key => Object.keys(mapping).find(col => mapping[col] === key);
    const required = schema.fields.filter(field => field.required && columnOf(field.key) != null);
    const lastDate = {};
    return dataRows.map(({ row, line }) => {
      // A line without any of the required values (no date and no amount, no
      // name…) is a heading, note or spacer line, not a record.
      if (required.length && required.every(field => isBlankish(row[Number(columnOf(field.key))]))) return { line, skip: true };
      const record = {};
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
          if (raw == null || raw === '') continue;
          const id = lookups.data?.[field.lookup]?.get(normalizeKey(raw));
          if (id) record[field.key] = id;
          else if (lookups.data) (field.required ? errors : warnings).push(`${field.label}: "${raw}" was not found in the ERP${field.required ? '' : ', left empty'}`);
          continue;
        }
        const { value, warning, error } = normalizeValue(field, raw);
        if (error) errors.push(error);
        if (warning) warnings.push(warning);
        if (field.type === 'date' && value) lastDate[field.key] = value;
        const finalValue = value ?? field.default ?? null;
        if (finalValue != null && finalValue !== '') record[field.key] = finalValue;
        else if (field.required && !error) errors.push(`${field.label} is empty`);
      }
      if (target === 'machines' && !record.name && !record.brand && !record.model && !record.serial_no) errors.push('Needs at least a machine name, manufacturer, model or serial number');
      let duplicate = '';
      const key = uniqueField ? normalizeKey(record[uniqueField]) : '';
      if (key) {
        if (existing.data?.has(key)) duplicate = 'Already in the ERP';
        else if (seen.has(key)) duplicate = 'Repeated in this sheet';
        seen.add(key);
      }
      return { line, record, errors, warnings, duplicate };
    }).filter(row => !row.skip);
  }, [file, dataRows, mapping, schema, target, lookups.data, existing.data, fallbackDate]);
  const ignoredRows = skippedRows + Math.max(0, dataRows.length - prepared.length);

  const toImport = prepared.filter(row => !row.errors.length && !(skipExisting && row.duplicate));
  const counts = {
    total: prepared.length,
    ready: toImport.length,
    errors: prepared.filter(row => row.errors.length).length,
    duplicates: prepared.filter(row => !row.errors.length && row.duplicate).length,
    warnings: prepared.filter(row => !row.errors.length && row.warnings.length).length,
  };
  const mappedFields = schema.fields.filter(field => Object.values(mapping).includes(field.key));
  const dateField = schema.fields.find(field => field.type === 'date' && field.required);
  const missingRequired = schema.fields.filter(field => field.required && !field.default && !Object.values(mapping).includes(field.key) && !(field === dateField && fallbackDate));
  const checking = lookups.isFetching || existing.isFetching;

  const runImport = async () => {
    if (!toImport.length) return;
    const ok = await confirmDialog(`Import ${toImport.length.toLocaleString('en-US')} record${toImport.length === 1 ? '' : 's'} into ${schema.label}?${counts.errors ? `\n\n${counts.errors} row${counts.errors === 1 ? '' : 's'} with problems will be left out.` : ''}${skipExisting && counts.duplicates ? `\n${counts.duplicates} duplicate${counts.duplicates === 1 ? '' : 's'} will be skipped.` : ''}`, { title: 'Import records', confirmLabel: 'Import' });
    if (!ok) return;
    setProgress({ done: 0, total: toImport.length });
    try {
      const failedRows = await importRecords(schema.resource, toImport.map(row => row.record), (done, total) => setProgress({ done, total }));
      const failed = failedRows.map(({ index, error }) => ({ line: toImport[index].line, error }));
      const imported = toImport.length - failed.length;
      const notImported = [
        ...prepared.filter(row => row.errors.length).map(row => ({ line: row.line, error: row.errors.join('; ') })),
        ...(skipExisting ? prepared.filter(row => !row.errors.length && row.duplicate).map(row => ({ line: row.line, error: `Skipped: ${row.duplicate}` })) : []),
        ...failed,
      ].sort((a, b) => a.line - b.line);
      let archived = false;
      if (keepOriginal && imported) {
        try {
          const url = await uploadArchiveFile(file);
          await createArchivedDocument({
            title: file.name.replace(/\.[^.]+$/, ''), category: 'Excel import', module: target, file_url: url, file_name: file.name,
            file_type: file.type || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', file_size: file.size, source: 'Excel import',
            notes: `${imported} ${schema.label.toLowerCase()} imported from sheet "${sheets[sheetIndex]?.name}".`,
            import_summary: { sheet: sheets[sheetIndex]?.name, target, rows: prepared.length, imported, not_imported: notImported.length },
          });
          archived = true;
          queryClient.invalidateQueries({ queryKey: ['archived-documents'] });
        } catch (error) { notify?.(`Records imported, but the original file could not be archived: ${error.message}`, 'info'); }
      }
      setResult({ imported, notImported, archived });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['module'] }),
        queryClient.invalidateQueries({ queryKey: ['import-existing'] }),
        queryClient.invalidateQueries({ queryKey: ['import-lookups'] }),
      ]);
      notify?.(imported ? `${imported.toLocaleString('en-US')} record${imported === 1 ? '' : 's'} imported into ${schema.label}.` : 'No records were imported.', imported ? 'success' : 'error');
    } catch (error) {
      notify?.(error.message, 'error');
    } finally { setProgress(null); }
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

  const downloadTemplate = async () => {
    const { downloadXlsx } = await import('../excel.js');
    const fields = schema.fields;
    downloadXlsx(`${target}-import-template`, [{
      name: schema.label,
      columns: fields.map(field => ({ header: field.label, type: field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text' })),
      rows: [fields.map(field => (field.type === 'select' ? field.default || field.options[0] : field.type === 'date' ? new Date().toISOString().slice(0, 10) : ''))],
    }]);
  };

  if (result) return <section className="ins-panel">
    <h2 className="ins-title"><CheckCircle2 size={18} />Import finished</h2>
    <div className="ins-tiles">
      <div className="ins-tile profit"><span>Imported</span><b>{result.imported.toLocaleString('en-US')}</b><small>new {schema.label.toLowerCase()}</small></div>
      <div className={`ins-tile ${result.notImported.length ? 'warn' : ''}`}><span>Not imported</span><b>{result.notImported.length.toLocaleString('en-US')}</b><small>problems or duplicates</small></div>
    </div>
    {result.archived && <p className="ins-banner">The original file is saved in the Document archive.</p>}
    {result.notImported.length > 0 && <div className="di-problems">
      <ul>{result.notImported.slice(0, 8).map(row => <li key={`${row.line}-${row.error}`}><b>Row {row.line}</b> {row.error}</li>)}</ul>
      {result.notImported.length > 8 && <p className="ins-hint">…and {result.notImported.length - 8} more in the download.</p>}
    </div>}
    <div className="ins-actions" style={{ marginTop: 16 }}>
      {result.notImported.length > 0 && <button className="ins-btn" onClick={downloadProblems}><Download size={16} />Download rows not imported</button>}
      <button className="ins-btn primary" onClick={reset}><Upload size={16} />Import another file</button>
    </div>
  </section>;

  if (!file) return <section className="ins-panel">
    <h2 className="ins-title"><FileSpreadsheet size={18} />Upload an Excel sheet</h2>
    <label className={`di-drop ${dragging ? 'dragging' : ''}`}
      onDragOver={event => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
      onDrop={event => { event.preventDefault(); setDragging(false); loadFile(event.dataTransfer.files?.[0]); }}>
      <input ref={inputRef} type="file" accept=".xlsx,.xlsm,.csv,.tsv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" onChange={event => loadFile(event.target.files?.[0])} />
      <Upload size={30} />
      <b>{reading ? 'Reading the file…' : 'Choose an Excel file or drop it here'}</b>
      <small>.xlsx or .csv, up to {MAX_FILE_MB} MB. Columns are matched to ERP fields automatically; you can check and change them before anything is saved.</small>
    </label>
    {readError && <p className="ins-error">{readError}</p>}
    <div className="di-help">
      <p><b>What can be imported:</b> {Object.values(IMPORT_TARGETS).map(t => t.label).join(', ')}.</p>
      <p>Dates like 31/01/2024, 31-Jan-2024 or Excel dates, and amounts like "MMK 1,250,000" are converted automatically. Customer, supplier, staff and job names are matched to records already in the ERP.</p>
      <div className="ins-filters">
        <label>Template for
          <select value={target} onChange={event => setTarget(event.target.value)}>{Object.entries(IMPORT_TARGETS).map(([key, t]) => <option key={key} value={key}>{t.label}</option>)}</select>
        </label>
        <button className="ins-btn" onClick={downloadTemplate}><Download size={16} />Download template</button>
      </div>
    </div>
  </section>;

  const preview = prepared.slice(0, PREVIEW_LIMIT);
  return <>
    <section className="ins-panel">
      <h2 className="ins-title"><FileSpreadsheet size={18} />{file.name} <small>{fileSize(file.size)} · {counts.total.toLocaleString('en-US')} rows to check{ignoredRows ? ` · ${ignoredRows} empty, heading or total row${ignoredRows === 1 ? '' : 's'} ignored` : ''}</small></h2>
      <div className="ins-filters">
        {sheets.length > 1 && <label>Sheet
          <select value={sheetIndex} onChange={event => { const i = Number(event.target.value); const header = guessHeaderRow(sheets[i].rows); setSheetIndex(i); setHeaderRow(header); remap(sheets[i].rows, header, target); }}>
            {sheets.map((sheet, i) => <option key={sheet.name} value={i}>{sheet.name} ({sheet.rows.length} rows)</option>)}
          </select>
        </label>}
        <label>Header row
          <input type="number" min="1" max={Math.max(1, rows.length)} value={headerRow + 1} style={{ width: 100 }}
            onChange={event => { const header = Math.min(Math.max(0, Number(event.target.value) - 1), Math.max(0, rows.length - 1)); setHeaderRow(header); remap(rows, header, target); }} />
        </label>
        <label className="ins-grow">Import into
          <select value={target} onChange={event => { setTarget(event.target.value); remap(rows, headerRow, event.target.value); }}>
            {Object.entries(IMPORT_TARGETS).map(([key, t]) => <option key={key} value={key}>{t.label}</option>)}
          </select>
        </label>
        <button className="ins-btn" onClick={reset}><X size={16} />Choose another file</button>
      </div>
      {schema.note && <p className="ins-banner">{schema.note}</p>}
    </section>

    <section className="ins-panel">
      <h2 className="ins-title">Match columns <small>{mappedFields.length} of {headers.length} columns matched</small></h2>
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
      <p className="ins-hint">Fields marked * are required. Fields left unmatched use their default value{schema.fields.some(field => field.default) ? ` (for example ${schema.fields.filter(field => field.default).slice(0, 2).map(field => `${field.label}: ${field.default}`).join(', ')})` : ''}.</p>
    </section>

    <section className="ins-panel">
      <h2 className="ins-title">Check before saving {checking && <small>checking against ERP records…</small>}</h2>
      <div className="ins-tiles">
        <div className="ins-tile profit"><span>Ready to import</span><b>{counts.ready.toLocaleString('en-US')}</b><small>{counts.warnings ? `${counts.warnings} with notes` : 'all clean'}</small></div>
        <div className={`ins-tile ${counts.errors ? 'loss' : ''}`}><span>Problems</span><b>{counts.errors.toLocaleString('en-US')}</b><small>left out</small></div>
        {schema.unique && <div className={`ins-tile ${counts.duplicates ? 'warn' : ''}`}><span>Already exist</span><b>{counts.duplicates.toLocaleString('en-US')}</b><small>same {schema.fields.find(field => field.key === schema.unique)?.label.toLowerCase()}</small></div>}
      </div>
      <div className="ins-filters" style={{ marginTop: 12 }}>
        {schema.unique && <label className="ins-check"><input type="checkbox" checked={skipExisting} onChange={event => setSkipExisting(event.target.checked)} />Skip records that already exist</label>}
        <label className="ins-check"><input type="checkbox" checked={keepOriginal} onChange={event => setKeepOriginal(event.target.checked)} />Keep the original file in the Document archive</label>
      </div>
      {mappedFields.length > 0 && <div className="ins-table-wrap di-preview" style={{ marginTop: 12 }}><table className="ins-table">
        <thead><tr><th>Row</th><th>Check</th>{mappedFields.map(field => <th key={field.key}>{field.label}</th>)}</tr></thead>
        <tbody>{preview.map(row => {
          const state = row.errors.length ? 'error' : row.duplicate ? 'dup' : row.warnings.length ? 'warn' : 'ok';
          return <tr key={row.line} className={`di-row-${state}`}>
            <td data-label="Row">{row.line}</td>
            <td data-label="Check" className="di-check">{state === 'ok' ? <span className="di-ok"><CheckCircle2 size={15} />Ready</span>
              : [...row.errors.map(text => ['error', text]), ...(row.duplicate ? [['dup', row.duplicate]] : []), ...row.warnings.map(text => ['warn', text])]
                .map(([kind, text]) => <span key={text} className={`di-msg di-msg-${kind}`}><AlertTriangle size={14} />{text}</span>)}</td>
            {mappedFields.map(field => <td key={field.key} data-label={field.label}>{field.type === 'lookup' ? (row.record[field.key] ? '✓ matched' : '') : display(row.record[field.key])}</td>)}
          </tr>;
        })}</tbody>
      </table></div>}
      {prepared.length > PREVIEW_LIMIT && <p className="ins-hint">Showing the first {PREVIEW_LIMIT} of {prepared.length.toLocaleString('en-US')} rows. Every row is checked.</p>}
      {(lookups.isError || existing.isError) && <p className="ins-error">{(lookups.error || existing.error)?.message}</p>}
      <div className="ins-actions" style={{ marginTop: 16 }}>
        <button className="ins-btn primary" disabled={!counts.ready || missingRequired.length > 0 || checking || Boolean(progress)} onClick={runImport}>
          <Upload size={16} />{progress ? `Importing ${progress.done} / ${progress.total}…` : `Import ${counts.ready.toLocaleString('en-US')} record${counts.ready === 1 ? '' : 's'}`}
        </button>
      </div>
      {progress && <div className="di-progress" role="progressbar" aria-valuenow={progress.done} aria-valuemax={progress.total}><span style={{ width: `${(progress.done / Math.max(progress.total, 1)) * 100}%` }} /></div>}
    </section>
  </>;
}

// Rows that are not records: formula rows showing only 0 / - (blank rows at the
// bottom of old sheets), and Total / Subtotal / Grand total lines.
const BLANKISH = /^(0+(\.0+)?|-+|—|n\/?a|nil)$/i;
const TOTAL_LABEL = /^(grand\s*|sub\s*-?\s*)?totals?\b|^balance\s*(b\/?f|c\/?f|brought|carried)/i;
const isBlankish = cell => cell == null || BLANKISH.test(String(cell).trim()) || String(cell).trim() === '';
function isFillerRow(row) {
  const filled = row.filter(cell => cell != null && cell !== '');
  if (filled.every(cell => BLANKISH.test(String(cell).trim()))) return true;
  return filled.slice(0, 3).some(cell => typeof cell === 'string' && TOTAL_LABEL.test(cell.trim()));
}

// Pick the most likely target from the file name, sheet name and headers.
function guessTarget(fileName, sheetName, headers) {
  const text = normalizeKey(`${fileName} ${sheetName}`);
  const byName = [
    ['customers', /customer|client/], ['suppliers', /supplier|vendor/], ['machines', /machine|generator|equipment/],
    ['inventory', /inventory|stock|item|parts/], ['fixed-assets', /asset/], ['staff', /staff|employee|hr/],
    ['expenses', /expense|voucher|petty/], ['cash-entries', /cash|bank|transaction|ledger/],
  ].find(([, pattern]) => pattern.test(text));
  if (byName) return byName[0];
  let best = 'customers';
  let bestCount = 0;
  for (const [key, schema] of Object.entries(IMPORT_TARGETS)) {
    const count = Object.keys(autoMap(headers, schema.fields)).length;
    if (count > bestCount) { best = key; bestCount = count; }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Document archive (PDFs and imported sheets)

function DocumentArchive({ user, notify }) {
  const queryClient = useQueryClient();
  const inputRef = useRef(null);
  const [files, setFiles] = useState([]);
  const [form, setForm] = useState({ title: '', category: 'Invoice', module: '', document_date: '', reference: '', notes: '' });
  const [saving, setSaving] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const docs = useQuery({ queryKey: ['archived-documents'], queryFn: listArchivedDocuments, staleTime: 20_000 });
  const isAdmin = isAdminRole(user?.role);

  const pick = list => {
    const picked = Array.from(list || []);
    const allowed = picked.filter(file => /\.(pdf|xlsx|xlsm|xls|csv)$/i.test(file.name) && file.size <= MAX_FILE_MB * 1048576);
    if (allowed.length < picked.length) notify?.(`Only PDF and Excel files up to ${MAX_FILE_MB} MB can be archived. ${picked.length - allowed.length} file${picked.length - allowed.length === 1 ? ' was' : 's were'} left out.`, 'info');
    setFiles(allowed);
    if (allowed.length === 1 && !form.title) setForm(old => ({ ...old, title: allowed[0].name.replace(/\.[^.]+$/, '') }));
  };
  const set = key => event => setForm(old => ({ ...old, [key]: event.target.value }));

  const save = async event => {
    event.preventDefault();
    if (!files.length) return;
    let done = 0;
    try {
      for (const file of files) {
        setSaving(`Uploading ${done + 1} of ${files.length}…`);
        const url = await uploadArchiveFile(file);
        await createArchivedDocument({
          ...form,
          title: files.length === 1 && form.title.trim() ? form.title.trim() : file.name.replace(/\.[^.]+$/, ''),
          module: form.module || null, document_date: form.document_date || null,
          file_url: url, file_name: file.name, file_type: file.type || null, file_size: file.size, source: 'Upload',
        });
        done += 1;
      }
      notify?.(`${done} document${done === 1 ? '' : 's'} saved to the archive.`);
      setFiles([]); setForm(old => ({ ...old, title: '', reference: '', notes: '' }));
      if (inputRef.current) inputRef.current.value = '';
    } catch (error) {
      notify?.(done ? `${done} saved, then: ${error.message}` : error.message, 'error');
    } finally {
      setSaving('');
      queryClient.invalidateQueries({ queryKey: ['archived-documents'] });
    }
  };

  const remove = async doc => {
    if (!await confirmDialog(`Remove "${doc.title}" from the archive?`, { title: 'Remove document', confirmLabel: 'Remove', tone: 'danger' })) return;
    try { await deleteArchivedDocument(doc.id); notify?.('Document removed.'); queryClient.invalidateQueries({ queryKey: ['archived-documents'] }); }
    catch (error) { notify?.(error.message, 'error'); }
  };

  const all = docs.data || [];
  const term = search.trim().toLowerCase();
  const shown = all.filter(doc => (!category || doc.category === category)
    && (!term || [doc.title, doc.reference, doc.notes, doc.file_name, MODULE_LABELS[doc.module]].some(value => String(value || '').toLowerCase().includes(term))));

  return <>
    <section className="ins-panel">
      <h2 className="ins-title"><FileText size={18} />Add old documents</h2>
      <form onSubmit={save}>
        <label className="di-drop small" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); pick(event.dataTransfer.files); }}>
          <input ref={inputRef} type="file" multiple accept=".pdf,.xlsx,.xlsm,.xls,.csv,application/pdf" onChange={event => pick(event.target.files)} />
          <Upload size={24} />
          <b>{files.length ? `${files.length} file${files.length === 1 ? '' : 's'} selected` : 'Choose PDF files or drop them here'}</b>
          <small>{files.length ? files.map(file => file.name).join(', ') : `Scanned invoices, receipts, contracts, statements… PDF or Excel, up to ${MAX_FILE_MB} MB each.`}</small>
        </label>
        <div className="di-form">
          {files.length <= 1 && <label>Title<input value={form.title} onChange={set('title')} placeholder="e.g. Invoice INV-2019-044" /></label>}
          <label>Category<select value={form.category} onChange={set('category')}>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></label>
          <label>Related to<select value={form.module} onChange={set('module')}><option value="">—</option>{Object.entries(MODULE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label>Document date<input type="date" value={form.document_date} onChange={set('document_date')} /></label>
          <label>Reference no.<input value={form.reference} onChange={set('reference')} placeholder="Invoice / voucher / contract no." /></label>
          <label className="wide">Notes<input value={form.notes} onChange={set('notes')} placeholder="Customer, period, anything that helps find it later" /></label>
        </div>
        <div className="ins-actions" style={{ marginTop: 14 }}>
          <button className="ins-btn primary" type="submit" disabled={!files.length || Boolean(saving)}><Archive size={16} />{saving || 'Save to archive'}</button>
        </div>
      </form>
    </section>

    <section className="ins-panel">
      <h2 className="ins-title"><Archive size={18} />Archive <small>{all.length.toLocaleString('en-US')} document{all.length === 1 ? '' : 's'}</small></h2>
      <div className="ins-filters">
        <label className="ins-grow">Search<span className="ins-search"><Search size={16} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Title, reference, notes…" /></span></label>
        <label>Category<select value={category} onChange={event => setCategory(event.target.value)}><option value="">All</option>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></label>
      </div>
      {docs.isError && <p className="ins-error">{/archived_documents/.test(docs.error?.message || '') ? 'The archive table is missing. Run the newest file in supabase/migrations, then reload.' : docs.error?.message}</p>}
      {!docs.isLoading && !docs.isError && !shown.length && <p className="ins-empty" style={{ marginTop: 12 }}>{all.length ? 'No documents match.' : 'No documents archived yet.'}</p>}
      {shown.length > 0 && <div className="ins-table-wrap" style={{ marginTop: 12 }}><table className="ins-table">
        <thead><tr><th>Document</th><th>Category</th><th>Related to</th><th>Date</th><th>Added</th><th /></tr></thead>
        <tbody>{shown.map(doc => <tr key={doc.id}>
          <td data-label="Document"><b>{doc.title}</b><small>{[doc.reference, doc.file_name, doc.file_size ? fileSize(doc.file_size) : ''].filter(Boolean).join(' · ')}</small>{doc.notes && <small>{doc.notes}</small>}</td>
          <td data-label="Category"><span className="ins-tag">{doc.category}</span></td>
          <td data-label="Related to">{MODULE_LABELS[doc.module] || '—'}</td>
          <td data-label="Date">{shortDate(doc.document_date)}</td>
          <td data-label="Added">{shortDate(doc.created_at)}<small>{doc.uploaded_by?.name || ''}</small></td>
          <td data-label=""><div className="ins-actions">
            <button className="ins-btn" onClick={() => openFile(doc.file_url)}><ExternalLink size={15} />Open</button>
            {isAdmin && <button className="ins-btn" onClick={() => remove(doc)} aria-label={`Remove ${doc.title}`} title="Remove"><Trash2 size={15} /></button>}
          </div></td>
        </tr>)}</tbody>
      </table></div>}
    </section>
  </>;
}
