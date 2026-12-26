import { memo, useState } from 'react';
import { ArrowLeft, ArrowRight, Columns3, Link2, Plus, RotateCcw, Search, X } from 'lucide-react';
import { toIsoDate } from '../../lib/importSchemas.js';
import { confirmDialog } from '../../components/AskDialog.jsx';
import { filled } from '../dataImport/shared.js';
import { isLinked } from './TableMaker.jsx';

const PAGE = 100;   // rows on screen at a time
const isWide = field => field.wide || (field.type === 'text' && /description|scope|work|findings|note|address/i.test(field.key));
const listOf = field => (field.type === 'lookup' ? `hist-lk-${field.lookup}` : field.list ? `hist-${field.list}` : undefined);

// Enter goes to the same column of the next row (Shift+Enter: the row above).
function enterMoves(event) {
  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
  const cell = event.currentTarget;
  const row = cell.closest('tr');
  const next = event.shiftKey ? row.previousElementSibling : row.nextElementSibling;
  // After the browser has taken the chosen suggestion.
  if (next) setTimeout(() => next.querySelector(`[data-key="${CSS.escape(cell.dataset.key)}"]`)?.focus(), 0);
}

const Row = memo(function Row({ row, no, columns, marks, bad, endLabel, endText, endClass, onCell, onRemove }) {
  const linked = Object.fromEntries(marks.split('\n').filter(Boolean).map(item => item.split('\t')));
  return <tr data-row={no - 1} className={bad ? 'di-row-error' : ''}>
    <td className="hist-no"><span>Row </span>{no}</td>
    {columns.map(field => {
      const value = row[field.key] ?? '';
      const common = { value, 'data-key': field.key, 'aria-label': `${field.label} row ${no}`, onChange: event => onCell(row.id, field.key, event.target.value) };
      const link = linked[field.key];
      return <td key={field.key} data-label={field.label + (field.required ? ' *' : '')} className={isWide(field) ? 'wide' : ''}>
        {field.options
          ? <select {...common}><option value="">{field.default ? `— (${field.default})` : '—'}</option>{field.options.map(option => <option key={option}>{option}</option>)}{value && !field.options.includes(value) && <option>{value}</option>}</select>
          : <input {...common} type={field.type === 'date' && (!value || toIsoDate(value) === value) ? 'date' : 'text'}
            inputMode={field.type === 'number' ? 'decimal' : undefined} list={listOf(field)} autoComplete="off"
            className={[field.type === 'number' && 'num', link === 'linked' && 'hist-linked', link === 'missing' && 'hist-missing'].filter(Boolean).join(' ') || undefined}
            title={link === 'linked' ? 'Linked to the record in the ERP' : link === 'missing' ? 'Not found in the ERP' : undefined} onKeyDown={enterMoves} />}
      </td>;
    })}
    <td className="hist-end" data-label={endLabel}>{endText && <span className={endClass}>{endText}</span>}</td>
    <td className="hist-del-cell"><button type="button" className="ins-btn hist-del" aria-label={`Delete row ${no}`} title="Delete row" onClick={() => onRemove(row.id)}><X size={14} /></button></td>
  </tr>;
});

/**
 * The table to fill in by hand.
 * marks(index) → { column: 'linked' | 'missing' }, bad(index) → true for a row with a problem,
 * end = { label, text(index), className(index) }: the column the ERP fills in itself.
 */
export default function EntryTable({ table, marks, bad, end, onColumns }) {
  const { columns, rows, setCell, addRows, removeRow, reset } = table;
  const [page, setPage] = useState(0);
  const pages = Math.ceil(rows.length / PAGE);
  const at = Math.min(page, pages - 1);
  const first = at * PAGE;
  const wrong = rows.map((_, index) => index).filter(bad);
  const [seen, setSeen] = useState(-1);
  const show = index => {
    setPage(Math.floor(index / PAGE)); setSeen(index);
    setTimeout(() => { const line = document.querySelector(`.hist-grid tr[data-row="${index}"]`); line?.scrollIntoView({ block: 'center' }); line?.querySelector('input,select')?.focus({ preventScroll: true }); }, 60);
  };
  const add = count => { addRows(count); setPage(Math.floor((rows.length + count - 1) / PAGE)); };
  const pager = pages > 1 && <div className="hist-pager">
    <button type="button" className="ins-btn" disabled={at === 0} aria-label="Earlier rows" onClick={() => setPage(at - 1)}><ArrowLeft size={15} /></button>
    <b>Rows {first + 1}–{Math.min(first + PAGE, rows.length)} of {rows.length.toLocaleString('en-US')}</b>
    <button type="button" className="ins-btn" disabled={at === pages - 1} aria-label="Later rows" onClick={() => setPage(at + 1)}><ArrowRight size={15} /></button>
  </div>;
  const restart = async () => {
    if (rows.some(filled) && !await confirmDialog('Clear this table?\n\nEverything typed in it is removed. Records that are already saved stay.', { title: 'Start again', confirmLabel: 'Clear table', tone: 'danger' })) return;
    reset();
  };
  return <>
    <div className="ins-actions hist-tools">
      <button type="button" className="ins-btn" onClick={onColumns}><Columns3 size={15} />Change columns</button>
      <button type="button" className="ins-btn" onClick={restart}><RotateCcw size={15} />Start again</button>
      {wrong.length > 0 && <button type="button" className="ins-btn" onClick={() => show(wrong.find(index => index > seen) ?? wrong[0])}><Search size={15} />Next row to fix ({wrong.length})</button>}
    </div>
    {pager}
    {columns.some(isLinked) && <p className="ins-hint hist-legend"><span className="ok" />Linked <span className="no" />Not found: choose a name from the list</p>}
    <div className="ins-table-wrap hist-grid-wrap" data-no-float>
      <table className="ins-table hist-grid" style={{ '--hist-columns': columns.length }}>
        <thead><tr><th>#</th>{columns.map(field => <th key={field.key} title={field.help} className={isWide(field) ? 'wide' : ''}>{field.label}{field.required && <span className="hist-req">*</span>}{isLinked(field) && <Link2 size={12} className="hist-link-icon" aria-label="links to another module" />}</th>)}<th>{end.label}</th><th /></tr></thead>
        <tbody>{rows.slice(first, first + PAGE).map((row, i) => { const index = first + i; return <Row key={row.id} row={row} no={index + 1} columns={columns}
          marks={Object.entries(marks(index)).map(item => item.join('\t')).join('\n')} bad={bad(index)}
          endLabel={end.label} endText={end.text(index)} endClass={end.className?.(index)} onCell={setCell} onRemove={removeRow} />; })}</tbody>
      </table>
    </div>
    {pager}
    <div className="ins-actions hist-tools">
      <button type="button" className="ins-btn" onClick={() => add(1)}><Plus size={15} />Add row</button>
      <button type="button" className="ins-btn" onClick={() => add(10)}><Plus size={15} />Add 10 rows</button>
    </div>
  </>;
}
