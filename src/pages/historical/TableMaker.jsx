import { useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Link2, Plus, RotateCcw, Table2, X } from 'lucide-react';
import { MAX_ROWS, addOwnColumn, layoutColumns, moveColumn, ownTarget, rowCount, startLayout } from '../../lib/oldTable.js';
import ExcelTable from './ExcelTable.jsx';
import { confirmDialog } from '../../components/AskDialog.jsx';

export const isLinked = field => field.type === 'lookup' || ['jobs', 'staff', 'banks'].includes(field.list);

// "Make your table": from an Excel sheet, or by hand: how many rows, which columns, and in which order.
export default function TableMaker({ fields, oneOf, worked, note, table, onDone, onFilled }) {
  const editing = table.created;
  const [count, setCount] = useState(() => (window.matchMedia?.('(max-width:720px)').matches ? '3' : '10'));
  const [layout, setLayout] = useState(table.layout);
  const [own, setOwn] = useState('');
  const [excel, setExcel] = useState(false);   // an Excel file is open: only its columns are shown
  const columns = layoutColumns(layout, fields);
  const more = fields.filter(field => !layout.includes(field.key));
  const target = ownTarget(fields);
  const sameAsExcel = startLayout(fields).every((key, i) => layout[i] === key);
  const needsOne = oneOf && !oneOf.some(key => layout.includes(key));

  const addOwn = () => { setLayout(old => addOwnColumn(old, fields, own)); setOwn(''); };
  const finish = async () => {
    const lost = table.columns.filter(column => !layout.includes(column.key) && table.rows.some(row => String(row[column.key] ?? '').trim()));
    if (lost.length && !await confirmDialog(`Remove ${lost.map(column => column.label).join(', ')}?\n\nWhat you typed in ${lost.length === 1 ? 'this column' : 'these columns'} is removed too.`, { title: 'Remove columns', confirmLabel: 'Remove', tone: 'danger' })) return;
    table.apply(layout, rowCount(count));
    onDone?.();
  };

  return <div className="hist-maker" data-no-float>
    {note && <p className="ins-hint">{note}</p>}
    {!editing && <><ExcelTable fields={fields} oneOf={oneOf} worked={worked} onOpen={setExcel} onCreate={({ layout: next, rows }) => { table.fill(next, rows); onFilled?.(rows); onDone?.(); }} />
      {!excel && <p className="hist-maker-or">or make it by hand</p>}</>}
    {!excel && <>{!editing && <label className="hist-maker-rows">Number of rows
      <input type="number" inputMode="numeric" min="1" max={MAX_ROWS} value={count} aria-label="Number of rows" onChange={event => setCount(event.target.value)} onBlur={() => setCount(String(rowCount(count)))} />
      <small>Up to {MAX_ROWS}. You can add more later.</small></label>}
    <h3>Your columns, in this order</h3>
    {sameAsExcel
      ? <p className="ins-hint">These are the columns of the ERP&apos;s own Excel file. Remove the ones you do not need.</p>
      : <div className="ins-actions"><button type="button" className="ins-btn" onClick={() => setLayout(old => [...startLayout(fields), ...old.filter(key => !fields.some(field => field.key === key))])}><RotateCcw size={15} />Same columns as the ERP Excel</button></div>}
    <ol className="hist-maker-list">{columns.map((column, i) => <li key={column.key}>
      <button type="button" className="hist-maker-move" disabled={i === 0} aria-label={`Move ${column.label} earlier`} onClick={() => setLayout(old => moveColumn(old, i, -1))}><ArrowLeft size={16} /></button>
      <span title={column.help}>{column.label}{column.required && <i className="hist-req">*</i>}{isLinked(column) && <Link2 size={13} className="hist-link-icon" aria-label="links to another module" />}</span>
      <button type="button" className="hist-maker-move" disabled={i === columns.length - 1} aria-label={`Move ${column.label} later`} onClick={() => setLayout(old => moveColumn(old, i, 1))}><ArrowRight size={16} /></button>
      {!column.required && <button type="button" className="hist-maker-move" aria-label={`Remove column ${column.label}`} onClick={() => setLayout(old => old.filter(key => key !== column.key))}><X size={16} /></button>}
    </li>)}</ol>
    {more.length > 0 && <><h3>Add a column</h3>
      <div className="hist-maker-more">{more.map(field => <button key={field.key} type="button" title={field.help} aria-label={`Add column ${field.label}`} onClick={() => setLayout(old => [...old, field.key])}><Plus size={15} />{field.label}{isLinked(field) && <Link2 size={13} className="hist-link-icon" />}</button>)}
        {more.length > 1 && <button type="button" className="all" onClick={() => setLayout(old => [...old, ...more.map(field => field.key)])}>Add all</button>}</div></>}
    {target && <div className="hist-maker-own">
      <label>Your own column<input value={own} maxLength={40} placeholder="e.g. Truck no." aria-label="Name of your own column" onChange={event => setOwn(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); addOwn(); } }} /></label>
      <button type="button" className="ins-btn" disabled={!own.trim()} onClick={addOwn}><Plus size={15} />Add</button>
      <small>Saved inside {target.label}.</small>
    </div>}
    <p className="ins-hint"><b className="hist-req">*</b> must be filled in. <Link2 size={13} className="hist-inline-icon" /> links to a record in the ERP.</p>
    {needsOne && <p className="ins-error">Add at least one of: {oneOf.map(key => fields.find(field => field.key === key).label).join(', ')}.</p>}
    <div className="ins-actions">
      <button type="button" className="ins-btn primary" disabled={needsOne} onClick={finish}>{editing ? <><Check size={15} />Use these columns</> : <><Table2 size={15} />Create table</>}</button>
      {editing && <button type="button" className="ins-btn" onClick={onDone}>Cancel</button>}
    </div></>}
  </div>;
}
