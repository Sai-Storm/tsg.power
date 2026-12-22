import { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ClipboardPaste, Columns3, Download, Link2, Plus, Save, Undo2, X } from 'lucide-react';
import {
  createImportBatch, finishImportBatch, historicalBatchRows, historicalBatches, importExistingRows, importLookupIndex, importOpeningStock,
  importRecords, importedItemsBySku, lookupNames, undoImport,
} from '../../api/client.js';
import { confirmDialog } from '../../components/AskDialog.jsx';
import { LOOKUP_SOURCES, normalizeKey, recordKey, toIsoDate, toNumber } from '../../lib/importSchemas.js';
import { fillRows, parseGrid } from '../../lib/gridPaste.js';
import { entryCounts, prepareEntryRows } from '../../lib/recordEntry.js';
import { downloadTemplate, shortDate } from '../dataImport/shared.js';

// Historical records for job orders, customers, machines, staff, stock…:
// rows typed or pasted from Excel are stored in their own module, and names in
// linking columns (customer, machine, staff, job order, supplier, item) are
// matched to the records already in the ERP.

const blankRow = () => ({ id: Math.random().toString(36).slice(2) });
const filled = row => Object.entries(row).some(([key, value]) => key !== 'id' && String(value ?? '').trim());
const today = () => new Date().toISOString().slice(0, 10);
const StepTitle = ({ n, children, extra }) => <h2 className="ins-title di-step-title"><span className="di-step-no">{n}</span>{children}{extra}</h2>;
const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
const DEFAULT_COLUMNS = 8;

function cellValue(field, raw) {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  if (field.type === 'date') return toIsoDate(text) || text;
  if (field.type === 'number') { const n = toNumber(text); return n == null ? text : String(n); }
  if (field.type === 'select') return field.options.find(option => normalizeKey(option) === normalizeKey(text)) || text;
  return text;
}

const refreshKeys = ['module', 'historical-batches', 'historical-audit', 'import-lookups', 'lookup-names', 'import-existing', 'import-batches', 'receivables', 'low-stock'];

export default function RecordsEditor({ module, config, notify, onSaved }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const schema = config.schema;
  const fields = schema.fields;
  const [asOf, setAsOf] = useState('');
  const [note, setNote] = useState('');
  // Rows sent from a stored Excel file (Import old data → Excel files) arrive already pasted.
  const { state } = useLocation();
  const [rows, setRows] = useState(() => {
    const blank = Array.from({ length: 5 }, blankRow);
    return state?.paste ? fillRows(blank, parseGrid(state.paste, fields), 0, cellValue, blankRow, filled) : blank;
  });
  const [allColumns, setAllColumns] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [progress, setProgress] = useState(null);
  const [failures, setFailures] = useState([]);

  // Linking: every module a column points to, as name → id, and its names for the drop-downs.
  const lookupKeys = [...new Set(fields.filter(field => field.type === 'lookup').map(field => field.lookup))];
  const lookupIndex = useQuery({
    queryKey: ['import-lookups', lookupKeys.join(',')],
    queryFn: async () => Object.fromEntries(await Promise.all(lookupKeys.map(async name => [name, await importLookupIndex(LOOKUP_SOURCES[name])]))),
    enabled: lookupKeys.length > 0, staleTime: 60_000,
  });
  const names = useQueries({ queries: lookupKeys.map(name => ({ queryKey: ['lookup-names', name], queryFn: () => lookupNames(name), staleTime: 60_000 })) });
  const existing = useQuery({
    queryKey: ['import-existing', module, (schema.unique || []).join(',')],
    queryFn: () => importExistingRows(module, schema.unique),
    enabled: Boolean(schema.unique?.length), staleTime: 60_000,
  });
  const existingIndex = useMemo(() => {
    const index = new Map();
    for (const row of existing.data || []) { const key = recordKey(row, schema.unique); if (key && !index.has(key)) index.set(key, row); }
    return index;
  }, [existing.data, schema]);

  const used = rows.map((row, index) => ({ row, index })).filter(item => filled(item.row));
  const prepared = useMemo(() => prepareEntryRows({
    schema, target: module, asOf,
    rows: used.map(({ row, index }) => ({ line: index + 1, values: row })),
    lookups: lookupKeys.length ? (lookupIndex.data || {}) : {}, existing: existingIndex,
  }), [schema, module, asOf, used, lookupKeys.length, lookupIndex.data, existingIndex]);
  const byIndex = Object.fromEntries(prepared.map(row => [row.line - 1, row]));
  const counts = entryCounts(prepared);
  const checking = lookupIndex.isFetching || existing.isFetching;
  const loadError = lookupIndex.error || existing.error;

  const shown = fields.filter((field, i) => allColumns || i < DEFAULT_COLUMNS || field.required || used.some(({ row }) => String(row[field.key] ?? '').trim()));
  const hidden = fields.length - shown.length;

  const setCell = (index, key, value) => setRows(old => old.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
  const addRows = count => setRows(old => [...old, ...Array.from({ length: count }, blankRow)]);
  const removeRow = index => setRows(old => (old.length > 1 ? old.filter((_, i) => i !== index) : [blankRow()]));
  const pasteGrid = (text, startRow = null, startCol = 0) => {
    // Pasting into a cell starts at that column of the columns on screen.
    const parsed = parseGrid(text, startRow == null ? fields : shown, startCol);
    if (!parsed.body.length) return 0;
    setRows(old => fillRows(old, parsed, startRow, cellValue, blankRow, filled));
    return parsed.body.length;
  };
  const onCellPaste = (index, column) => event => {
    const text = event.clipboardData?.getData('text/plain') || '';
    if (!/[\t\n]/.test(text.trim())) return;
    event.preventDefault();
    const parsed = parseGrid(text, fields, 0);
    // A copied header row matches columns by name; plain cells fill from this cell.
    const count = parsed.header ? (setRows(old => fillRows(old, parsed, index, cellValue, blankRow, filled)), parsed.body.length) : pasteGrid(text, index, column);
    notify?.(`${count} row(s) pasted.`);
  };
  const pasteFromBox = () => {
    const count = pasteGrid(pasteText);
    if (count) { notify?.(`${count} row(s) added from Excel.`); setPasteText(''); setPasteOpen(false); }
  };

  const save = async () => {
    const creates = prepared.filter(row => row.action === 'create');
    if (!creates.length || counts.errors || loadError) return;
    const text = [
      `${plural(creates.length, 'record')} will be saved into ${config.label}.`,
      counts.skip && `${plural(counts.skip, 'row')} already in the ERP or repeated will be skipped.`,
      counts.linked && `${plural(counts.linked, 'link')} to other modules will be made.`,
      'The whole save can be undone from Saved records.',
    ].filter(Boolean).join('\n');
    if (!await confirmDialog(text, { title: 'Save historical records', confirmLabel: 'Save historical records' })) return;
    setProgress({ done: 0, total: creates.length });
    let batchId;
    try {
      batchId = await createImportBatch({ target: module, file_name: 'Historical records', total_rows: prepared.length, source: 'Historical entry', period_from: asOf || null, period_to: asOf || null, note: note.trim() || null });
    } catch (error) { notify?.(error.message, 'error'); setProgress(null); return; }
    const failed = [];
    let saved = 0;
    try {
      if (module === 'opening-stock') {
        try { saved = await importOpeningStock(batchId, creates.map(row => ({ item_id: row.record.item_id, quantity: row.record.quantity, note: row.record.note || 'Opening stock' }))); }
        catch (error) { creates.forEach(row => failed.push({ line: row.line, error: error.message })); }
      } else {
        const transform = schema.transform || (record => record);
        const bad = await importRecords(module, creates.map(row => transform(row.record)), batchId, (done, total) => setProgress({ done, total }));
        bad.forEach(({ index, error }) => failed.push({ line: creates[index].line, error }));
        saved = creates.length - bad.length;
        if (module === 'inventory') {
          const badIndex = new Set(bad.map(item => item.index));
          const withQty = creates.filter((row, index) => !badIndex.has(index) && Number(row.record.opening_qty) > 0);
          if (withQty.length) {
            const ids = await importedItemsBySku(batchId);
            const items = withQty.map(row => ({ item_id: ids.get(normalizeKey(row.record.sku)), quantity: Number(row.record.opening_qty), note: 'Opening stock' })).filter(item => item.item_id);
            try { await importOpeningStock(batchId, items); } catch (error) { notify?.(`Items were saved, but their opening quantities were not: ${error.message}`, 'error'); }
          }
        }
      }
      await finishImportBatch(batchId, { imported: saved, failed: failed.length });
      // Rows that could not be saved stay in the table with the reason.
      const failedLines = new Set(failed.map(item => item.line));
      setFailures(failed);
      setRows(old => {
        const keep = old.filter((row, index) => failedLines.has(index + 1));
        return [...keep, ...Array.from({ length: Math.max(1, 5 - keep.length) }, blankRow)];
      });
      notify?.(failed.length ? `${saved} saved, ${failed.length} could not be saved: see the table.` : `${saved} historical record(s) saved into ${config.label}.`, failed.length ? 'error' : 'success');
      await Promise.all(refreshKeys.map(key => queryClient.invalidateQueries({ queryKey: [key] })));
      if (!failed.length) onSaved?.();
    } catch (error) {
      notify?.(`Saving stopped: ${error.message}. What was saved can be undone from Saved records.`, 'error');
    } finally { setProgress(null); }
  };

  const status = row => {
    if (!row) return null;
    if (row.action === 'error') return <span className="ins-tag hist-st-error">Fix</span>;
    if (row.action === 'skip') return <span className="ins-tag hist-st-skip" title={row.note}>Skip</span>;
    return <span className="ins-tag hist-st-ready">Ready</span>;
  };
  const problemRows = prepared.filter(row => row.action === 'error' || row.action === 'skip' || row.warnings.length);

  return <>
    <section className="ins-panel" id="hist-step-1">
      <StepTitle n={1}>Historical date</StepTitle>
      <div className="hist-period" data-no-float>
        <label>As of (optional)<input type="date" max={today()} value={asOf} aria-label="Historical date" onChange={e => setAsOf(e.target.value)} /></label>
        <label className="hist-note">Note (optional)<input value={note} placeholder="e.g. From the 2024 job register" aria-label="Note" onChange={e => setNote(e.target.value)} /></label>
        <p className="ins-hint">{fields.some(field => field.type === 'date' && field.required) ? 'Used for rows with no date. ' : ''}Saved with the records so you can find this save later.</p>
      </div>
    </section>

    <section className="ins-panel" id="hist-step-2">
      <StepTitle n={2} extra={<small>{used.length} row(s)</small>}>Enter the old records</StepTitle>
      {state?.from && <p className="ins-banner">Rows from {state.from}. Check them below: columns were matched by their names.</p>}
      <p className="ins-hint">Type in the table, or copy cells in Excel and paste them into any cell (Ctrl+V). If you copy the header row too, the columns are matched by name. {lookupKeys.length > 0 && <><Link2 size={14} className="hist-inline-icon" /> Columns that name another record (customer, machine, staff, job order…) are linked to it automatically: green when found.</>}</p>
      <div className="ins-actions hist-tools">
        <button className="ins-btn" onClick={() => setPasteOpen(open => !open)}><ClipboardPaste size={15} />Paste from Excel</button>
        <button className="ins-btn" onClick={() => addRows(1)}><Plus size={15} />Add row</button>
        <button className="ins-btn" onClick={() => addRows(10)}><Plus size={15} />Add 10 rows</button>
        {(hidden > 0 || allColumns) && <button className="ins-btn" onClick={() => setAllColumns(all => !all)}><Columns3 size={15} />{allColumns ? 'Fewer columns' : `All columns (+${hidden})`}</button>}
        <button className="ins-btn" onClick={() => downloadTemplate(module)}><Download size={15} />Blank Excel sheet</button>
      </div>
      {pasteOpen && <div className="hist-paste" data-no-float>
        <textarea rows={6} value={pasteText} aria-label="Rows copied from Excel" placeholder={`Paste rows copied from Excel here, with their header row.\nColumns: ${fields.map(field => field.label).join(' · ')}`} onChange={e => setPasteText(e.target.value)} />
        <div className="ins-actions"><button className="ins-btn primary" disabled={!pasteText.trim()} onClick={pasteFromBox}><ClipboardPaste size={15} />Add these rows</button><button className="ins-btn" onClick={() => setPasteOpen(false)}>Close</button></div>
      </div>}
      {lookupKeys.map((name, i) => <datalist key={name} id={`hist-lk-${name}`}>{(names[i]?.data || []).slice(0, 2000).map(value => <option key={value} value={value} />)}</datalist>)}
      <div className="ins-table-wrap hist-grid-wrap" data-no-float>
        <table className="ins-table hist-grid">
          <thead><tr><th>#</th>{shown.map(field => <th key={field.key} className={field.type === 'text' && /description|scope|work|findings|note|address/i.test(field.key) ? 'wide' : ''}>
            {field.label}{field.required && <span className="hist-req">*</span>}{field.type === 'lookup' && <Link2 size={12} className="hist-link-icon" aria-label="links to another module" />}</th>)}<th>Status</th><th /></tr></thead>
          <tbody>{rows.map((row, index) => {
            const checked = byIndex[index];
            return <tr key={row.id} className={checked?.action === 'error' ? 'di-row-error' : ''}>
              <td className="hist-no">{index + 1}</td>
              {shown.map((field, column) => {
                const value = row[field.key] || '';
                const link = checked?.links[field.key];
                const label = `${field.label} row ${index + 1}`;
                return <td key={field.key} className={field.type === 'text' && /description|scope|work|findings|note|address/i.test(field.key) ? 'wide' : ''}>
                  {field.type === 'select'
                    ? <select value={value} aria-label={label} onChange={e => setCell(index, field.key, e.target.value)} onPaste={onCellPaste(index, column)}>
                      <option value="">{field.default ? `— (${field.default})` : '—'}</option>{field.options.map(option => <option key={option}>{option}</option>)}
                      {value && !field.options.includes(value) && <option>{value}</option>}
                    </select>
                    : <input value={value} aria-label={label}
                      type={field.type === 'date' && (!value || toIsoDate(value) === value) ? 'date' : 'text'}
                      inputMode={field.type === 'number' ? 'decimal' : undefined}
                      list={field.type === 'lookup' ? `hist-lk-${field.lookup}` : undefined}
                      className={[field.type === 'number' ? 'num' : '', link === 'linked' ? 'hist-linked' : link === 'missing' ? 'hist-missing' : ''].join(' ').trim() || undefined}
                      title={link === 'linked' ? 'Linked to the record in the ERP' : link === 'missing' ? 'Not found in the ERP' : undefined}
                      onChange={e => setCell(index, field.key, e.target.value)} onPaste={onCellPaste(index, column)} />}
                </td>;
              })}
              <td>{status(checked)}</td>
              <td><button className="ins-btn hist-del" aria-label={`Delete row ${index + 1}`} title="Delete row" onClick={() => removeRow(index)}><X size={14} /></button></td>
            </tr>;
          })}</tbody>
        </table>
      </div>
    </section>

    <section className="ins-panel" id="hist-step-3">
      <StepTitle n={3}>Review the records</StepTitle>
      <div className="ins-tiles hist-tiles">
        <div className="ins-tile"><small>Rows</small><b>{used.length}</b></div>
        <div className="ins-tile"><small>Ready to save</small><b>{counts.create}</b></div>
        <div className="ins-tile"><small>Duplicates skipped</small><b>{counts.skip}</b></div>
        <div className="ins-tile"><small>To fix</small><b>{counts.errors}</b></div>
        {lookupKeys.length > 0 && <div className="ins-tile"><small>Links to other modules</small><b>{counts.linked}</b></div>}
      </div>
      {checking && <p className="ins-hint">Checking against the ERP…</p>}
      {loadError && <p className="ins-error">The ERP could not be checked: {loadError.message}. Reload this page and try again. Nothing has been saved.</p>}
      {failures.length > 0 && <ul className="hist-list">{failures.map(item => <li key={item.line}>Could not save a row: {item.error}</li>)}</ul>}
      {!checking && used.length > 0 && !problemRows.length && <p className="ins-banner hist-ok"><Check size={16} />All {used.length} row(s) are ready. No duplicates found.</p>}
      {problemRows.length > 0 && <ul className="hist-list">{problemRows.slice(0, 40).map(row => <li key={row.line}>Row {row.line}: {[...row.errors, row.note, ...row.warnings].filter(Boolean).join('; ')}</li>)}</ul>}
      {counts.errors > 0 && <p className="ins-error">Fix the rows marked "Fix" first. Nothing is saved until every row is right.</p>}
    </section>

    <section className="ins-panel" id="hist-step-4">
      <StepTitle n={4}>Save historical records</StepTitle>
      {progress && <p className="ins-hint">Saving {progress.done} of {progress.total}…</p>}
      <div className="ins-actions">
        <button className="ins-btn primary" disabled={!counts.create || counts.errors > 0 || checking || Boolean(loadError) || Boolean(progress)} onClick={save}><Save size={15} />{progress ? 'Saving…' : 'Save historical records'}</button>
        <button className="ins-btn" onClick={() => navigate(config.back)}>Cancel</button>
      </div>
    </section>
  </>;
}

// Saves of one module, each with its records and an undo.
export function RecordsSaved({ module, config, notify }) {
  const queryClient = useQueryClient();
  const batches = useQuery({ queryKey: ['historical-batches', module], queryFn: () => historicalBatches(module) });
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState('');
  const undo = async batch => {
    if (!await confirmDialog(`Undo the historical records saved on ${shortDate(batch.created_at)}?\n\nThe ${batch.imported ?? ''} record(s) of this save move to the recycle bin.`, { title: 'Undo this save', confirmLabel: 'Undo', tone: 'danger' })) return;
    setBusy(batch.id);
    try {
      const outcome = await undoImport(batch.id);
      notify?.(`Save undone: ${outcome?.removed ?? 0} removed.`);
      await Promise.all(refreshKeys.map(key => queryClient.invalidateQueries({ queryKey: [key] })));
    } catch (error) { notify?.(error.message, 'error'); } finally { setBusy(''); }
  };
  if (batches.isLoading) return <section className="ins-panel"><p className="ins-empty">Loading…</p></section>;
  if (batches.error) return <section className="ins-panel"><p className="ins-error">{batches.error.message}</p></section>;
  if (!batches.data?.length) return <section className="ins-panel"><p className="ins-empty">No historical records saved for {config.label} yet.</p></section>;
  return <>
    <p className="ins-hint hist-saved-hint">Saved records are normal records of {config.backLabel}: search, edit or delete them there. Every change to them is kept in the change history.</p>
    {batches.data.map(batch => {
      const undone = batch.status === 'Undone';
      return <section key={batch.id} className="ins-panel hist-batch">
        <h2 className="ins-title">Saved {shortDate(batch.created_at)}
          <small>{batch.imported ?? 0} record(s){batch.by?.name ? ` · by ${batch.by.name}` : ''}{batch.period_from ? ` · as of ${shortDate(batch.period_from)}` : ''}{batch.note ? ` · ${batch.note}` : ''}</small>
          {undone ? <span className="ins-tag di-tag-undone">Undone</span> : <>
            {module !== 'opening-stock' && <button className="ins-btn" onClick={() => setOpen(open === batch.id ? null : batch.id)}>{open === batch.id ? 'Hide records' : 'Show records'}</button>}
            <Link className="ins-btn" to={config.back}>Open {config.backLabel}</Link>
            <button className="ins-btn" disabled={busy === batch.id} onClick={() => undo(batch)}><Undo2 size={14} />Undo this save</button>
          </>}
        </h2>
        {open === batch.id && !undone && <BatchRows module={module} config={config} batchId={batch.id} />}
      </section>;
    })}
  </>;
}

function BatchRows({ module, config, batchId }) {
  const rows = useQuery({ queryKey: ['historical-batches', module, batchId], queryFn: () => historicalBatchRows(module, batchId) });
  const columns = [...(config.schema.fields.some(field => field.key === 'number') ? [] : [{ key: 'number', label: 'No.' }]),
    ...config.schema.fields.filter(field => field.type !== 'lookup' && !field.extra).slice(0, 6)];
  if (rows.isLoading) return <p className="ins-empty">Loading…</p>;
  if (rows.error) return <p className="ins-error">{rows.error.message}</p>;
  if (!rows.data?.length) return <p className="ins-empty">All records of this save were deleted.</p>;
  return <div className="ins-table-wrap"><table className="ins-table hist-saved">
    <thead><tr>{columns.map(column => <th key={column.key}>{column.label}</th>)}</tr></thead>
    <tbody>{rows.data.map(row => <tr key={row.id}>{columns.map((column, i) => <td key={column.key} data-label={column.label}>
      {column.type === 'date' ? shortDate(row[column.key]) : String(row[column.key] ?? '—')}{i === 0 && <span className="ins-tag hist-tag">Historical</span>}
    </td>)}</tr>)}</tbody>
  </table></div>;
}
