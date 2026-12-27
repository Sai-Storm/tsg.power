import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Save, Undo2 } from 'lucide-react';
import {
  createImportBatch, finishImportBatch, historicalBatchRows, historicalBatches, importExistingRows, importLookupIndex, importOpeningStock,
  importRecords, importedItemsBySku, lookupNames, undoImport,
} from '../../api/client.js';
import { confirmDialog } from '../../components/AskDialog.jsx';
import { LOOKUP_SOURCES, normalizeKey, recordKey } from '../../lib/importSchemas.js';
import { workedOutColumns } from '../../lib/exportColumns.js';
import { withOwnColumns } from '../../lib/oldTable.js';
import { entryCounts, prepareEntryRows } from '../../lib/recordEntry.js';
import { filled, shortDate, today } from '../dataImport/shared.js';
import EntryTable from './EntryTable.jsx';
import TableMaker from './TableMaker.jsx';
import useOldTable from './useOldTable.js';

// Historical records for job orders, customers, machines, staff, stock…:
// rows typed into a table the person makes are stored in their own module, and
// names in linking columns (customer, machine, staff, job order, supplier, item) are
// matched to the records already in the ERP.

const StepTitle = ({ n, children, extra }) => <h2 className="ins-title di-step-title"><span className="di-step-no">{n}</span>{children}{extra}</h2>;
const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
const EMPTY_FORM = { asOf: '', note: '' };

const refreshKeys = ['module', 'historical-batches', 'historical-audit', 'import-lookups', 'lookup-names', 'import-existing', 'import-batches', 'receivables', 'low-stock'];

export default function RecordsEditor({ module, config, userId, notify, onSaved }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const schema = config.schema;
  const fields = schema.fields;
  const table = useOldTable(module, schema, userId, EMPTY_FORM);
  const { rows, layout, form, setForm } = table;
  const { asOf, note } = form;
  const [choosing, setChoosing] = useState(false);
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
    rows: used.map(({ row, index }) => ({ line: index + 1, values: withOwnColumns(row, layout, fields) })),
    lookups: lookupKeys.length ? (lookupIndex.data || {}) : {}, existing: existingIndex,
  }), [schema, fields, layout, module, asOf, used, lookupKeys.length, lookupIndex.data, existingIndex]);
  const byIndex = Object.fromEntries(prepared.map(row => [row.line - 1, row]));
  const counts = entryCounts(prepared);
  const checking = lookupIndex.isFetching || existing.isFetching;
  const loadError = lookupIndex.error || existing.error;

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
      table.reset(rows.filter((row, index) => failedLines.has(index + 1)));
      if (!failed.length) setForm(EMPTY_FORM);
      notify?.(failed.length ? `${saved} saved, ${failed.length} could not be saved: see the table.` : `${saved} historical record(s) saved into ${config.label}.`, failed.length ? 'error' : 'success');
      await Promise.all(refreshKeys.map(key => queryClient.invalidateQueries({ queryKey: [key] })));
      if (!failed.length) onSaved?.();
    } catch (error) {
      notify?.(`Saving stopped: ${error.message}. What was saved can be undone from Saved records.`, 'error');
    } finally { setProgress(null); }
  };

  const STATUS = { error: ['Fix', 'hist-st-error'], skip: ['Skip', 'hist-st-skip'], create: ['Ready', 'hist-st-ready'] };
  const problemRows = prepared.filter(row => row.action === 'error' || row.action === 'skip' || row.warnings.length);

  return <>
    <section className="ins-panel" id="hist-step-1">
      <StepTitle n={1}>Historical date</StepTitle>
      <div className="hist-period" data-no-float>
        <label>As of (optional)<input type="date" max={today()} value={asOf} aria-label="Historical date" onChange={e => setForm(old => ({ ...old, asOf: e.target.value }))} /></label>
        <label className="hist-note">Note (optional)<input value={note} placeholder="e.g. From the 2024 job register" aria-label="Note" onChange={e => setForm(old => ({ ...old, note: e.target.value }))} /></label>
      </div>
    </section>

    <section className="ins-panel" id="hist-step-2">
      <StepTitle n={2} extra={table.created && <small>{used.length} of {rows.length} row(s) filled</small>}>{table.created ? 'Fill in your table' : 'Make your table'}</StepTitle>
      {lookupKeys.map((name, i) => <datalist key={name} id={`hist-lk-${name}`}>{(names[i]?.data || []).slice(0, 2000).map(value => <option key={value} value={value} />)}</datalist>)}
      {(!table.created || choosing) && <TableMaker key={String(table.created)} fields={fields} oneOf={schema.oneOf} worked={workedOutColumns(module)} note={schema.note} table={table} onDone={() => setChoosing(false)} />}
      {table.created && !choosing && <EntryTable table={table} marks={index => (lookupIndex.data && byIndex[index]?.links) || {}} bad={index => byIndex[index]?.action === 'error'} onColumns={() => setChoosing(true)}
        end={{ label: 'Check', text: index => STATUS[byIndex[index]?.action]?.[0], className: index => `ins-tag ${STATUS[byIndex[index]?.action]?.[1]}` }} />}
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
    ...config.schema.fields.filter(field => field.type !== 'lookup' && !field.extra && !(module === 'staff' && field.key === 'salary')).slice(0, 6)];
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
