import { useState } from 'react';
import { Check, ChevronDown, ChevronUp, History, Plus, Wrench } from 'lucide-react';

// Machines on the customer, quotation and job order forms.
//  - MachineRows: the customer form lists the machines (type, model, serial number).
//  - MachinePick: the quotation picks one of the customer's machines.
//  - MachineCards: the job order shows every machine of the customer with its
//    details and service history, and one is chosen for this job.
// FormField adds data-field / data-missing and the problem text: they are
// passed through as `rest` and `children`.

const emptyMachine = () => ({ machine_type: '', model: '', serial_no: '' });
const dateText = value => (value ? String(value).slice(0, 10) : '');
export const machineLabel = machine => [machine.code, machine.machine_type || machine.name, machine.model, machine.serial_no && `SN ${machine.serial_no}`]
  .filter(Boolean).join(' · ');

export function MachineRows({ field, value, onChange, children, ...rest }) {
  const rows = Array.isArray(value) ? value : [];
  const shown = rows.map((row, index) => ({ row, index })).filter(({ row }) => !row.remove);
  const update = (index, patch) => onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  // A saved machine is marked for removal (a machine with job orders is kept as Retired); a new row just goes.
  const remove = index => onChange(rows[index]?.id ? rows.map((row, i) => (i === index ? { ...row, remove: true } : row)) : rows.filter((_, i) => i !== index));
  const types = field.machineTypes || [];
  return (
    <div className="line-items-field machine-rows-field" {...rest}>
      <div className="line-items-title"><span className="field-label">{field.label}</span></div>
      <small className="machine-rows-hint">Type, model and serial number of each machine. Job orders for this customer let you pick one of them.</small>
      {shown.length === 0 && <p className="machine-empty">No machines yet. Press “Add machine”.</p>}
      {shown.map(({ row, index }, position) => (
        <div className="machine-row" key={row.id || `new-${index}`}>
          <span className="machine-row-no">{row.code || `#${position + 1}`}</span>
          <input aria-label="Machine type" list={types.length ? `${field.key}-types` : undefined} value={row.machine_type || ''} placeholder="Type, e.g. Generator"
            onChange={e => update(index, { machine_type: e.target.value })} />
          <input aria-label="Model" value={row.model || ''} placeholder="Model, e.g. Cummins C150D5"
            onChange={e => update(index, { model: e.target.value })} />
          <input aria-label="Serial number" value={row.serial_no || ''} placeholder="Serial number"
            onChange={e => update(index, { serial_no: e.target.value })} />
          <button type="button" className="row-action-danger" onClick={() => remove(index)}>Remove</button>
        </div>
      ))}
      <button type="button" className="secondary-button add-line-item" onClick={() => onChange([...rows, emptyMachine()])}>
        <Plus size={13} />Add machine
      </button>
      {types.length > 0 && <datalist id={`${field.key}-types`}>{types.map(type => <option key={type} value={type} />)}</datalist>}
      {children}
    </div>
  );
}

export function MachinePick({ field, value, onChange, machines, children, ...rest }) {
  const list = Array.isArray(machines) ? machines : null;
  return (
    <label className="form-field" {...rest}>
      <span className="field-label">{field.label}{field.required && <b aria-hidden="true">*</b>}</span>
      <select value={value || ''} onChange={e => onChange(e.target.value)} disabled={!list}>
        <option value="">{field.loading ? 'Loading machines…' : !list ? 'Choose the customer first' : list.length ? 'Choose the machine' : 'This customer has no machines yet'}</option>
        {(list || []).map(machine => <option key={machine.id} value={machine.id}>{machineLabel(machine)}</option>)}
      </select>
      {children}
    </label>
  );
}

function HistoryList({ history }) {
  if (!history?.length) return <p className="machine-history-empty">No service history yet.</p>;
  return (
    <ol className="machine-history">
      {history.map(item => (
        <li key={item.job_id}>
          <div className="machine-history-head"><b>{item.number || 'Job'}</b><span>{dateText(item.date)}</span><span className="machine-history-status">{item.status}</span></div>
          <div>{item.title}{item.team_leader ? ` · Team leader: ${item.team_leader}` : ''}</div>
          {item.findings && <div><i>Found:</i> {item.findings}</div>}
          {item.work_done && <div><i>Done:</i> {item.work_done}</div>}
        </li>
      ))}
    </ol>
  );
}

export function MachineCards({ field, value, onChange, machines, children, ...rest }) {
  const [openHistory, setOpenHistory] = useState('');
  const list = Array.isArray(machines) ? machines : null;
  return (
    <div className="form-field wide-field machine-cards-field" {...rest}>
      <span className="field-label">{field.label}{field.required && <b aria-hidden="true">*</b>}</span>
      {field.loading && <p className="machine-empty">Loading the customer's machines…</p>}
      {!list && !field.loading && <p className="machine-empty">Choose the customer first. Their machines and service history show here.</p>}
      {list && !list.length && <p className="machine-empty">This customer has no machines yet. Add them in Customers → Edit → Machines.</p>}
      {list && list.length > 0 && (
        <div className="machine-cards" role="radiogroup" aria-label={field.label}>
          {list.map(machine => {
            const chosen = String(value || '') === String(machine.id);
            const history = machine.history || [];
            const last = history[0];
            return (
              <div key={machine.id} className={`machine-card${chosen ? ' is-chosen' : ''}`}>
                <button type="button" role="radio" aria-checked={chosen} className="machine-card-main" onClick={() => onChange(chosen ? '' : machine.id)}>
                  <span className="machine-card-top">
                    <span className="machine-card-icon">{chosen ? <Check size={16} /> : <Wrench size={16} />}</span>
                    <b>{machine.machine_type || machine.name || 'Machine'}</b>
                    <span className="machine-card-code">{machine.code}</span>
                  </span>
                  <span className="machine-card-details">
                    <span>Model <b>{machine.model || '—'}</b></span>
                    <span>Serial no. <b>{machine.serial_no || '—'}</b></span>
                    {machine.brand && <span>Brand <b>{machine.brand}</b></span>}
                    {machine.capacity != null && <span>Capacity <b>{machine.capacity} {machine.capacity_unit || ''}</b></span>}
                    {machine.meter_hours != null && <span>Meter hours <b>{machine.meter_hours}</b></span>}
                    {machine.status && <span>Status <b>{machine.status}</b></span>}
                    {machine.next_service_date && <span>Next service <b>{dateText(machine.next_service_date)}</b></span>}
                    <span>Last service <b>{last ? `${dateText(last.date)} (${last.number})` : 'none'}</b></span>
                  </span>
                  <span className="machine-card-choose">{chosen ? 'Chosen for this job' : 'Choose this machine'}</span>
                </button>
                <button type="button" className="machine-history-toggle" aria-expanded={openHistory === machine.id}
                  onClick={() => setOpenHistory(old => (old === machine.id ? '' : machine.id))}>
                  <History size={14} />Service history ({history.length}){openHistory === machine.id ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
                {openHistory === machine.id && <HistoryList history={history} />}
              </div>
            );
          })}
        </div>
      )}
      {children}
    </div>
  );
}
