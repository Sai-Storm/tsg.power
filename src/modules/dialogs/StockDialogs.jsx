import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { assetCheckOut, assetCheckouts, assetReturn, inventoryAdjust, inventoryReceive, stockChoices, stockMovements } from '../../api/client.js';
import { formatMoney } from '../../lib/records.js';
import { FieldProblem, MissingSummary, useMissingFields } from '../../components/MissingFields.jsx';

// Dialogs for fixed-asset check-out / return and inventory receive / count / history.
// Each one talks to the database itself, then calls onDone(message) so the list refreshes.

// Today in the user's own time zone (toISOString alone would give the UTC date).
const today = () => { const now = new Date(); return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };
const num = value => Number(value ?? 0);
const qty = value => num(value).toLocaleString('en-US', { maximumFractionDigits: 2 });
const day = value => (value ? String(value).slice(0, 10) : '—');

function Modal({ eyebrow, title, onClose, children, footer, wide, guide }) {
  return <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <section className={`modal${wide ? ' stock-modal-wide' : ''}`} ref={guide?.root} role="dialog" aria-label={title}>
      <div className="modal-header">
        <div><div className="eyebrow">{eyebrow}</div><h2>{title}</h2></div>
        <button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={18} /></button>
      </div>
      {children}
      {guide && <MissingSummary missing={guide} />}
      {footer && <div className="modal-footer">{footer}</div>}
    </section>
  </div>;
}

// One problem string per dialog -> the "what is left to fill in" helper.
// The save button stays clickable; pressing it shows and jumps to the field.
function useGuide(problem, key, label) {
  return useMissingFields(problem ? [{ key, label, message: problem }] : []);
}
const Say = ({ guide, field }) => <FieldProblem message={guide.problemFor(field)} />;

function useSubmit(onDone) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (work, message) => {
    setBusy(true); setError('');
    try { await work(); onDone(message); } catch (err) { setError(err.message || String(err)); } finally { setBusy(false); }
  };
  return { busy, error, run };
}

const useChoices = () => useQuery({ queryKey: ['stock-choices'], queryFn: stockChoices, staleTime: 60_000 });

function Counts({ items }) {
  return <div className="stock-counts wide-field">
    {items.map(([label, value, tone]) => <div key={label} className={tone ? `stock-count-${tone}` : ''}><span>{label}</span><strong>{value}</strong></div>)}
  </div>;
}

// ---------------------------------------------------------------------------
// Fixed assets
export function AssetCheckOutDialog({ dialog, onClose, onDone }) {
  const asset = dialog.row?._record || {};
  const available = num(asset.available);
  const choices = useChoices();
  const [quantity, setQuantity] = useState('1');
  const [staffId, setStaffId] = useState(asset.assigned_to || '');
  const [jobId, setJobId] = useState('');
  const [date, setDate] = useState(today());
  const [due, setDue] = useState('');
  const [note, setNote] = useState('');
  const { busy, error, run } = useSubmit(onDone);
  const amount = num(quantity);
  const problem = amount <= 0 ? 'Enter how many to check out.'
    : amount > available ? `Only ${qty(available)} available.`
      : !staffId && !jobId ? 'Choose who takes them or the job order they are for.'
        : due && due < date ? 'The due-back date is before the check-out date.' : '';
  const problemField = amount <= 0 || amount > available ? ['quantity', 'Quantity'] : !staffId && !jobId ? ['staff', 'Given to (staff) or job order'] : ['due', 'Due back'];
  const guide = useGuide(problem, ...problemField);
  const submit = () => run(() => assetCheckOut({ assetId: asset.id, quantity: amount, staffId, jobId, due, note, date }), `${qty(amount)} × ${asset.name || dialog.row?.[0]} checked out. ${qty(available - amount)} still available.`);

  return <Modal guide={guide} eyebrow={`FIXED ASSET · ${asset.number || dialog.row?.[1] || ''}`} title={`Check out ${asset.name || dialog.row?.[0] || ''}`} onClose={onClose}
    footer={<><button className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={busy} onClick={() => guide.check() && submit()}>{busy ? 'Saving…' : 'Check out'}</button></>}>
    <div className="record-fields special-fields">
      <Counts items={[['Owned', qty(asset.quantity)], ['In use', qty(asset.in_use)], ['Available', qty(available), 'ok'], ['After this', qty(Math.max(available - amount, 0))]]} />
      <label {...guide.attrs('quantity')}>Quantity<input type="number" min="1" step="1" max={available} value={quantity} onChange={event => setQuantity(event.target.value)} /><Say guide={guide} field="quantity" /></label>
      <label>Check-out date<input type="date" value={date} onChange={event => setDate(event.target.value)} /></label>
      <label {...guide.attrs('staff')}>Given to (staff)
        <select value={staffId} onChange={event => setStaffId(event.target.value)}>
          <option value="">{choices.isLoading ? 'Loading…' : 'Nobody / store'}</option>
          {(choices.data?.staff || []).map(person => <option key={person.id} value={person.id}>{person.name}{person.employee_id ? ` · ${person.employee_id}` : ''}</option>)}
        </select>
        <Say guide={guide} field="staff" />
      </label>
      <label>For job order
        <select value={jobId} onChange={event => setJobId(event.target.value)}>
          <option value="">{choices.isLoading ? 'Loading…' : 'No job order'}</option>
          {(choices.data?.jobs || []).map(job => <option key={job.id} value={job.id}>{job.number} · {job.title}{job.customer_name ? ` (${job.customer_name})` : ''}</option>)}
        </select>
      </label>
      <label {...guide.attrs('due')}>Due back<input type="date" value={due} min={date} onChange={event => setDue(event.target.value)} /><Say guide={guide} field="due" /></label>
      <label className="wide-field">Note<textarea rows={2} value={note} onChange={event => setNote(event.target.value)} placeholder="Optional, e.g. site name or condition when given" /></label>
      {choices.isError && <p className="form-error wide-field">Could not load staff and jobs: {choices.error?.message}</p>}
      {error && <p className="form-error wide-field">{error}</p>}
      {!guide.shown && problem && amount > available && <p className="form-error wide-field">{problem}</p>}
    </div>
  </Modal>;
}

export function AssetReturnDialog({ dialog, onClose, onDone }) {
  const asset = dialog.row?._record || {};
  const open = useQuery({ queryKey: ['asset-checkouts', asset.id, 'open'], queryFn: () => assetCheckouts(asset.id, { openOnly: true }) });
  const rows = open.data || [];
  const [checkoutId, setCheckoutId] = useState('');
  const selected = rows.find(row => row.id === checkoutId) || (rows.length === 1 ? rows[0] : null);
  const out = num(selected?.still_out);
  const [returned, setReturned] = useState('');
  const [lost, setLost] = useState('0');
  const [condition, setCondition] = useState('Good');
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const { busy, error, run } = useSubmit(onDone);
  const back = returned === '' ? out : num(returned);
  const missing = num(lost);
  const problem = !selected ? 'Choose which check-out is coming back.'
    : back + missing <= 0 ? 'Enter how many came back.'
      : back + missing > out ? `Only ${qty(out)} are still out.` : '';
  const guide = useGuide(problem, selected ? 'returned' : 'checkout', selected ? 'Quantity returned' : 'Checked out to');
  const submit = () => run(() => assetReturn({ checkoutId: selected.id, returned: back, lost: missing, condition, note, date }),
    `${qty(back)} returned${missing ? `, ${qty(missing)} written off as lost` : ''}. ${qty(num(asset.available) + back)} now available.`);

  return <Modal guide={guide} eyebrow={`FIXED ASSET · ${asset.number || dialog.row?.[1] || ''}`} title={`Return ${asset.name || dialog.row?.[0] || ''}`} onClose={onClose}
    footer={<><button className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={busy} onClick={() => guide.check() && submit()}>{busy ? 'Saving…' : 'Record return'}</button></>}>
    <div className="record-fields special-fields">
      <Counts items={[['Owned', qty(asset.quantity)], ['In use', qty(asset.in_use), 'warn'], ['Available', qty(asset.available), 'ok'], ['After this', qty(num(asset.available) + (problem ? 0 : back))]]} />
      <label className="wide-field" {...guide.attrs('checkout')}>Checked out to
        <select value={selected?.id || ''} onChange={event => { setCheckoutId(event.target.value); setReturned(''); setLost('0'); }}>
          <option value="">{open.isLoading ? 'Loading…' : rows.length ? 'Choose' : 'Nothing is checked out'}</option>
          {rows.map(row => <option key={row.id} value={row.id}>{[row.staff_name, row.job_order].filter(Boolean).join(' · ') || 'Store'} · {qty(row.still_out)} out since {day(row.checked_out_on)}{row.overdue ? ' · OVERDUE' : ''}</option>)}
        </select>
        <Say guide={guide} field="checkout" />
      </label>
      <label {...guide.attrs('returned')}>Quantity returned<input type="number" min="0" step="1" max={out} value={returned === '' ? String(out || '') : returned} onChange={event => setReturned(event.target.value)} /><Say guide={guide} field="returned" /></label>
      <label>Lost or damaged beyond repair<input type="number" min="0" step="1" value={lost} onChange={event => setLost(event.target.value)} /></label>
      <label>Condition
        <select value={condition} onChange={event => setCondition(event.target.value)}>
          {['Good', 'Needs cleaning', 'Needs repair', 'Damaged'].map(option => <option key={option}>{option}</option>)}
        </select>
      </label>
      <label>Return date<input type="date" value={date} onChange={event => setDate(event.target.value)} /></label>
      <label className="wide-field">Note<textarea rows={2} value={note} onChange={event => setNote(event.target.value)} placeholder="Optional" /></label>
      {missing > 0 && !problem && <p className="stock-hint wide-field">Lost units are removed from the quantity owned ({qty(asset.quantity)} → {qty(num(asset.quantity) - missing)}).</p>}
      {selected && back + missing < out && !problem && <p className="stock-hint wide-field">{qty(out - back - missing)} will still be out after this.</p>}
      {open.isError && <p className="form-error wide-field">{open.error?.message}</p>}
      {error && <p className="form-error wide-field">{error}</p>}
      {!guide.shown && problem && selected && <p className="form-error wide-field">{problem}</p>}
    </div>
  </Modal>;
}

export function AssetHistoryDialog({ dialog, onClose }) {
  const asset = dialog.row?._record || {};
  const history = useQuery({ queryKey: ['asset-checkouts', asset.id, 'all'], queryFn: () => assetCheckouts(asset.id) });
  return <Modal wide eyebrow={`FIXED ASSET · ${asset.number || ''}`} title={`${asset.name || dialog.row?.[0] || ''} — check-out history`} onClose={onClose}
    footer={<button className="secondary-button" onClick={onClose}>Close</button>}>
    <div className="record-fields special-fields">
      <Counts items={[['Owned', qty(asset.quantity)], ['In use', qty(asset.in_use), 'warn'], ['Available', qty(asset.available), 'ok']]} />
    </div>
    <HistoryTable loading={history.isLoading} error={history.error} rows={history.data} empty="This asset has never been checked out."
      columns={[
        ['Out on', row => day(row.checked_out_on)], ['Given to', row => row.staff_name || '—'], ['Job order', row => row.job_order || '—'],
        ['Qty', row => qty(row.quantity)], ['Returned', row => qty(row.returned_quantity)], ['Lost', row => qty(row.lost_quantity)],
        ['Still out', row => qty(row.still_out)], ['Due back', row => <span className={row.overdue ? 'stock-overdue' : ''}>{day(row.due_back)}</span>],
        ['Status', row => `${row.status}${row.returned_on ? ` · ${day(row.returned_on)}` : ''}`], ['Note', row => [row.note, row.return_condition, row.return_note].filter(Boolean).join(' · ') || ''],
      ]} />
  </Modal>;
}

// ---------------------------------------------------------------------------
// Inventory and suppliers
export function InventoryReceiveDialog({ dialog, onClose, onDone }) {
  const fromSupplier = dialog.source === 'supplier';
  const record = dialog.row?._record || {};
  const choices = useChoices();
  const items = choices.data?.items || [];
  const [itemId, setItemId] = useState(fromSupplier ? '' : record.id || '');
  const item = items.find(entry => entry.id === itemId) || (!fromSupplier && record.id === itemId ? record : null);
  const [quantity, setQuantity] = useState('');
  const [unitCost, setUnitCost] = useState(fromSupplier ? '' : String(record.cost_price ?? ''));
  const [supplierId, setSupplierId] = useState(fromSupplier ? record.id : record.supplier_id || '');
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const { busy, error, run } = useSubmit(onDone);
  const onHand = num(item?.qty_on_hand);
  const oldCost = num(item?.cost_price);
  const amount = num(quantity);
  const price = unitCost === '' ? oldCost : num(unitCost);
  const average = onHand + amount > 0 ? (Math.max(onHand, 0) * oldCost + amount * price) / (Math.max(onHand, 0) + amount) : price;
  const problem = !itemId ? 'Choose the item.' : amount <= 0 ? 'Enter the quantity received.' : price < 0 ? 'The price cannot be negative.' : '';
  const guide = useGuide(problem, ...(!itemId ? ['item', 'Item'] : amount <= 0 ? ['quantity', 'Quantity received'] : ['price', 'Unit price']));
  const pickItem = id => {
    setItemId(id);
    const chosen = items.find(entry => entry.id === id);
    if (chosen && unitCost === '') setUnitCost(String(chosen.cost_price ?? ''));
  };
  const submit = () => run(() => inventoryReceive({ itemId, quantity: amount, unitCost: price, supplierId, note, date }),
    `${qty(amount)} ${item?.unit || ''} of ${item?.name || 'the item'} received. ${qty(onHand + amount)} now on hand.`);

  return <Modal guide={guide} eyebrow={fromSupplier ? `SUPPLIER · ${record.name || dialog.row?.[0] || ''}` : `INVENTORY · ${record.sku || ''}`} title={fromSupplier ? 'Record a purchase' : `Receive ${record.name || dialog.row?.[0] || ''}`} onClose={onClose}
    footer={<><button className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={busy} onClick={() => guide.check() && submit()}>{busy ? 'Saving…' : 'Add to stock'}</button></>}>
    <div className="record-fields special-fields">
      {fromSupplier && <label className="wide-field" {...guide.attrs('item')}>Item
        <select value={itemId} onChange={event => pickItem(event.target.value)}>
          <option value="">{choices.isLoading ? 'Loading…' : 'Choose item'}</option>
          {items.map(entry => <option key={entry.id} value={entry.id}>{entry.name}{entry.sku ? ` · ${entry.sku}` : ''} · {qty(entry.qty_on_hand)} {entry.unit || ''} on hand</option>)}
        </select>
        <Say guide={guide} field="item" />
      </label>}
      <label {...guide.attrs('quantity')}>Quantity received<input type="number" min="0.01" step="any" value={quantity} onChange={event => setQuantity(event.target.value)} autoFocus /><Say guide={guide} field="quantity" /></label>
      <label {...guide.attrs('price')}>Unit price (MMK)<input type="number" min="0" step="any" value={unitCost} onChange={event => setUnitCost(event.target.value)} /><Say guide={guide} field="price" /></label>
      <label>Supplier
        <select value={supplierId || ''} onChange={event => setSupplierId(event.target.value)}>
          <option value="">No supplier</option>
          {(choices.data?.suppliers || []).map(supplier => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
        </select>
      </label>
      <label>Received on<input type="date" value={date} onChange={event => setDate(event.target.value)} /></label>
      <label className="wide-field">Note<textarea rows={2} value={note} onChange={event => setNote(event.target.value)} placeholder="Optional, e.g. invoice or delivery note number" /></label>
      {item && <Counts items={[['On hand now', qty(onHand)], ['After receiving', qty(onHand + amount), 'ok'], ['Purchase total', formatMoney(amount * price)], ['New average price', formatMoney(Math.round(average * 100) / 100)]]} />}
      {choices.isError && <p className="form-error wide-field">{choices.error?.message}</p>}
      {error && <p className="form-error wide-field">{error}</p>}
    </div>
  </Modal>;
}

export function InventoryCountDialog({ dialog, onClose, onDone }) {
  const item = dialog.row?._record || {};
  const onHand = num(item.qty_on_hand);
  const [counted, setCounted] = useState(String(onHand));
  const [note, setNote] = useState('');
  const { busy, error, run } = useSubmit(onDone);
  const diff = num(counted) - onHand;
  const problem = counted === '' || num(counted) < 0 ? 'Enter the counted quantity.' : diff === 0 ? 'The count matches the stock on hand. Change it only if the shelf shows a different number.' : '';
  const guide = useGuide(problem, 'counted', 'Counted on the shelf');
  const submit = () => run(() => inventoryAdjust({ itemId: item.id, counted: num(counted), note }), `Stock for ${item.name} set to ${qty(counted)} (${diff > 0 ? '+' : ''}${qty(diff)}).`);
  return <Modal guide={guide} eyebrow={`INVENTORY · ${item.sku || ''}`} title={`Stock count — ${item.name || dialog.row?.[0] || ''}`} onClose={onClose}
    footer={<><button className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={busy} onClick={() => guide.check() && submit()}>{busy ? 'Saving…' : 'Save count'}</button></>}>
    <div className="record-fields special-fields">
      <label {...guide.attrs('counted')}>Counted on the shelf<input type="number" min="0" step="any" value={counted} onChange={event => setCounted(event.target.value)} autoFocus /><Say guide={guide} field="counted" /></label>
      <label className="wide-field">Reason<textarea rows={2} value={note} onChange={event => setNote(event.target.value)} placeholder="Optional, e.g. monthly count, damaged items removed" /></label>
      <Counts items={[['System says', `${qty(onHand)} ${item.unit || ''}`], ['Counted', `${qty(counted)} ${item.unit || ''}`], ['Difference', `${diff > 0 ? '+' : ''}${qty(diff)}`, diff < 0 ? 'warn' : diff > 0 ? 'ok' : '']]} />
      {!guide.shown && problem && counted !== '' && <p className="stock-hint wide-field">{problem}</p>}
      {error && <p className="form-error wide-field">{error}</p>}
    </div>
  </Modal>;
}

const MOVEMENT_LABEL = { in: 'Received', out: 'Removed', issue: 'Issued to job', return: 'Returned from job' };

export function StockHistoryDialog({ dialog, onClose }) {
  const record = dialog.row?._record || {};
  const bySupplier = dialog.source === 'supplier';
  const history = useQuery({ queryKey: ['stock-movements', bySupplier ? 'supplier' : 'item', record.id], queryFn: () => stockMovements(bySupplier ? { supplierId: record.id } : { itemId: record.id }) });
  const totals = useMemo(() => (history.data || []).reduce((sum, row) => ({ qty: sum.qty + num(row.quantity), value: sum.value + num(row.quantity) * num(row.unit_cost) }), { qty: 0, value: 0 }), [history.data]);
  const columns = bySupplier
    ? [['Date', row => day(row.date)], ['Item', row => `${row.item}${row.sku ? ` · ${row.sku}` : ''}`], ['Qty', row => `${qty(row.quantity)} ${row.unit || ''}`],
      ['Unit price', row => (row.unit_cost == null ? '—' : formatMoney(row.unit_cost))], ['Total', row => (row.unit_cost == null ? '—' : formatMoney(num(row.quantity) * num(row.unit_cost)))], ['Note', row => row.note || ''], ['By', row => row.recorded_by || '']]
    : [['Date', row => day(row.date)], ['Movement', row => MOVEMENT_LABEL[row.type] || row.type], ['Change', row => <span className={num(row.change) < 0 ? 'stock-minus' : 'stock-plus'}>{num(row.change) > 0 ? '+' : ''}{qty(row.change)}</span>],
      ['Job order', row => row.job_order || '—'], ['Supplier', row => row.supplier_name || '—'], ['Unit price', row => (row.unit_cost == null ? '—' : formatMoney(row.unit_cost))], ['Note', row => row.note || ''], ['By', row => row.recorded_by || '']];
  return <Modal wide eyebrow={bySupplier ? 'SUPPLIER' : `INVENTORY · ${record.sku || ''}`} title={`${record.name || dialog.row?.[0] || ''} — ${bySupplier ? 'purchase history' : 'stock history'}`} onClose={onClose}
    footer={<button className="secondary-button" onClick={onClose}>Close</button>}>
    <div className="record-fields special-fields">
      {bySupplier
        ? <Counts items={[['Purchases', qty(history.data?.length || 0)], ['Quantity bought', qty(totals.qty)], ['Purchase value', formatMoney(totals.value), 'ok']]} />
        : <Counts items={[['On hand', `${qty(record.qty_on_hand)} ${record.unit || ''}`, 'ok'], ['Issued to jobs', qty(record.issued)], ['Unit price', formatMoney(record.cost_price)]]} />}
    </div>
    <HistoryTable loading={history.isLoading} error={history.error} rows={history.data} columns={columns}
      empty={bySupplier ? 'No stock has been received from this supplier yet. Use “Record purchase”.' : 'No stock movements yet.'} />
  </Modal>;
}

function HistoryTable({ loading, error, rows, columns, empty }) {
  if (loading) return <p className="stock-hint stock-pad">Loading…</p>;
  if (error) return <p className="form-error stock-pad">{error.message}</p>;
  if (!rows?.length) return <p className="stock-hint stock-pad">{empty}</p>;
  return <div className="stock-history">
    <table className="data-table">
      <thead><tr>{columns.map(([label]) => <th key={label}>{label}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}>{columns.map(([label, cell]) => <td key={label}>{cell(row)}</td>)}</tr>)}</tbody>
    </table>
  </div>;
}
