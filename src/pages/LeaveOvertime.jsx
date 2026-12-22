import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarOff, Check, Clock3, FileDown, Gift, HandCoins, Plus, X } from 'lucide-react';
import { applyBonus, bonusPreview, confirmLeave, confirmOvertime, createLoan, listBanks, listHr, listLoans, listStaffShortNames, myTeam, recordLeave, recordOvertime, removeHr, settingLists, submitLeave, submitOvertime } from '../api/client.js';
import { confirmDialog, promptDialog } from '../components/AskDialog.jsx';
import { isAdminRole } from '../lib/roles.js';
import { listOrDefaults } from '../lib/dropdownLists.js';
import { bonusSheet, leaveSheet, loansSheet, otStatus, overtimeSheet } from '../lib/hrSheets.js';
import '../insights.css';
import '../hr.css';

// Leave and overtime: staff register it themselves; the admin confirms it
// (correcting overtime if needed) or refuses it. Only confirmed records count
// for the bonus and show on the team schedule. The admin can also record both
// directly, which counts straight away.
// Bonus: confirmed OT x rate + attendance bonus, added to the month's salary.
// Staff loans: paid out of cash, repaid through salary deductions.

const pad = n => String(n).padStart(2, '0');
const today = () => new Date().toISOString().slice(0, 10);
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const money = value => `${Math.round(Number(value) || 0).toLocaleString('en-US')} MMK`;
const shortDate = value => (value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const otHours = (start, end) => {
  if (!start || !end) return 0;
  const [sh, sm] = start.split(':').map(Number); const [eh, em] = end.split(':').map(Number);
  let minutes = (eh * 60 + em) - (sh * 60 + sm); if (minutes <= 0) minutes += 1440;
  return Math.round(minutes / 15) / 4;
};
const exportSheets = async (filename, sheets) => {
  const { downloadXlsx } = await import('../excel.js');
  downloadXlsx(filename, sheets);
};
const STATUS_PILL = { Pending: 'hr-pill wait', Recorded: 'hr-pill ok', Removed: 'hr-pill off' };

export default function LeaveOvertime({ user, notify }) {
  const admin = isAdminRole(user?.role);
  const [tab, setTab] = useState('leave');
  const countPending = rows => rows.filter(row => row.status === 'Pending').length;
  const waitingLeave = useQuery({ queryKey: ['hr', 'leave', 'pending-count'], queryFn: () => listHr('leave', {}), enabled: admin, select: countPending });
  const waitingOvertime = useQuery({ queryKey: ['hr', 'overtime', 'pending-count'], queryFn: () => listHr('overtime', {}), enabled: admin, select: countPending });
  const waiting = { leave: waitingLeave.data, overtime: waitingOvertime.data };
  const tabs = [['leave', 'Leave', CalendarOff], ['overtime', 'Overtime', Clock3], ...(admin ? [['bonus', 'Bonus', Gift], ['loans', 'Staff loans', HandCoins]] : [])];
  return <div className="ins-root">
    <div className="page-heading ins-heading">
      <div><div className="eyebrow">HR</div><h1>Leave, overtime &amp; bonus</h1>
        <p>{admin ? 'Confirm the leave and overtime staff register, calculate bonuses and record staff loans.' : 'Register your leave and overtime here. The admin confirms it.'}</p></div>
    </div>
    <div className="cb-toggle hr-tabs" role="tablist">
      {tabs.map(([key, label, Icon]) => <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}><Icon size={14} />{label}
        {waiting[key] > 0 && <span className="hr-badge" title="Waiting for your confirmation">{waiting[key]}</span>}</button>)}
    </div>
    {(tab === 'leave' || tab === 'overtime') && <Requests key={tab} kind={tab} admin={admin} notify={notify} />}
    {tab === 'bonus' && admin && <Bonus notify={notify} />}
    {tab === 'loans' && admin && <Loans notify={notify} />}
  </div>;
}

function Requests({ kind, admin, notify }) {
  const client = useQueryClient();
  const isLeave = kind === 'leave';
  const [month, setMonth] = useState('');
  const [staffFilter, setStaffFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showRemoved, setShowRemoved] = useState(false);
  const { state } = useLocation();
  const [showForm, setShowForm] = useState(Boolean(isLeave && !admin && state?.openCreate));   // "Register leave" on the dashboard
  const [confirming, setConfirming] = useState(null);
  const [busy, setBusy] = useState('');
  const range = month ? { from: `${month}-01`, to: `${month}-31` } : {};
  const query = useQuery({ queryKey: ['hr', kind, month, showRemoved], queryFn: () => listHr(kind, { ...range, removed: showRemoved }) });
  const lists = useQuery({ queryKey: ['setting-lists', ['leave_types']], queryFn: () => settingLists(['leave_types']), enabled: isLeave });
  const staffQuery = useQuery({ queryKey: ['staff-short-names'], queryFn: listStaffShortNames, enabled: admin });
  // Team leaders also register leave and overtime for the workers in their team.
  const teamQuery = useQuery({ queryKey: ['my-team'], queryFn: myTeam, enabled: !admin, staleTime: 5 * 60_000, retry: false });
  const team = admin ? [] : (teamQuery.data || []);
  const showStaff = admin || team.length > 0;
  const rows = (query.data || []).filter(row => (!staffFilter || row.staff_id === staffFilter) && (!statusFilter || row.status === statusFilter));
  const counted = rows.filter(row => row.status === 'Recorded');
  const waiting = rows.filter(row => row.status === 'Pending');
  const total = counted.reduce((sum, row) => sum + Number(isLeave ? row.days : row.hours), 0);
  const refresh = () => client.invalidateQueries({ queryKey: ['hr'] });
  const word = isLeave ? 'leave' : 'overtime';

  const remove = async row => {
    const own = !admin;
    const refusing = admin && row.status === 'Pending';
    const reason = own
      ? (await confirmDialog(`Cancel ${row.number}? The admin will no longer see it for confirmation.`, { title: `Cancel ${word}`, confirmLabel: `Cancel ${word}`, tone: 'danger' })) && 'Cancelled by the staff member'
      : await promptDialog(refusing
        ? `Do not confirm ${row.number}? The staff member is told the reason.`
        : `Remove ${row.number}? It stays in the history but no longer counts for the bonus or the team schedule. Why is it removed?`,
      { title: refusing ? `Do not confirm ${word}` : 'Remove record', confirmLabel: refusing ? 'Do not confirm' : 'Remove' });
    if (!reason) return;
    setBusy(row.id);
    try {
      await removeHr(kind, row.id, reason);
      await refresh();
      notify?.(`${row.number} ${own ? 'cancelled' : refusing ? 'not confirmed' : 'removed'}.`);
    } catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(''); }
  };

  const confirm = async () => {
    setBusy(confirming.id);
    try {
      const row = isLeave ? await confirmLeave(confirming.id, confirming.note)
        : await confirmOvertime(confirming.id, { start_time: confirming.start_time, end_time: confirming.end_time, note: confirming.note });
      await refresh();
      setConfirming(null);
      notify?.(isLeave ? `${row.number} confirmed and shown on the team schedule.` : `${row.number} confirmed: ${Number(row.hours)} h counts for the bonus.`);
    } catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(''); }
  };

  const exportExcel = () => {
    const label = [month || 'All months', staffFilter && (staffQuery.data || []).find(s => s.id === staffFilter)?.name].filter(Boolean).join(' · ');
    return exportSheets(`TSG-${kind}-${month || today()}`, [isLeave ? leaveSheet(rows, label) : overtimeSheet(rows, label)]);
  };

  return <>
    <section className="ins-tiles">
      <div className="ins-tile"><span>{isLeave ? <CalendarOff size={15} /> : <Clock3 size={15} />}{isLeave ? 'Confirmed leave days' : 'Confirmed OT hours'}</span><b>{total.toLocaleString('en-US')}</b><small>{month ? `In ${month}` : 'All time'}{staffFilter ? ' · one staff member' : ''}</small></div>
      <div className="ins-tile"><span>Confirmed records</span><b>{counted.length}</b><small>{isLeave ? 'Shown on the team schedule as away' : 'Counted in the bonus'}</small></div>
      <div className="ins-tile"><span>Waiting for confirmation</span><b>{waiting.length}</b><small>{waiting.reduce((sum, row) => sum + Number(isLeave ? row.days : row.hours), 0)} {isLeave ? 'day(s)' : 'h'} registered{admin ? ' · confirm or refuse below' : ''}</small></div>
    </section>
    <section className="ins-panel">
      {!admin && <p className="ins-hint" style={{ marginTop: 0 }}>{isLeave
        ? 'Register your leave here. The admin confirms it, then it shows on the team schedule. You can cancel it while it is waiting; after that, ask the admin.'
        : 'Register your overtime here. The admin confirms it (or corrects the time) before it counts for your bonus.'}
        {team.length > 0 && ` As a team leader you can also register it for the workers in your team (${team.map(member => member.name).join(', ')}).`}</p>}
      <div className="ins-filters">
        <label>Month<input type="month" value={month} onChange={e => setMonth(e.target.value)} /></label>
        {admin && <label>Staff<select value={staffFilter} onChange={e => setStaffFilter(e.target.value)}><option value="">Everyone</option>{(staffQuery.data || []).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
        <label>Status<select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}><option value="">All</option><option value="Pending">Waiting for confirmation</option><option value="Recorded">Confirmed</option>{showRemoved && <option value="Removed">Removed / not confirmed</option>}</select></label>
        <label className="ins-check"><input type="checkbox" checked={showRemoved} onChange={e => setShowRemoved(e.target.checked)} />Show removed</label>
        <span className="ins-grow" />
        {admin && <button className="secondary-button" disabled={!rows.length} onClick={exportExcel}><FileDown size={15} />Excel</button>}
        <button className="primary-button" onClick={() => setShowForm(v => !v)}><Plus size={15} />{admin ? 'Record' : 'Register'} {word}</button>
      </div>
      {showForm && <RecordForm kind={kind} self={!admin} staff={staffQuery.data || []} team={team} leaveTypes={listOrDefaults('leave_types', lists.data?.leave_types)} notify={notify}
        onDone={refresh} onClose={() => setShowForm(false)} />}
      {query.isError && <p className="ins-error">{query.error?.message}</p>}
      {!query.isLoading && !rows.length && <p className="ins-empty" style={{ marginTop: 12 }}>Nothing recorded.</p>}
      {rows.length > 0 && <div className="ins-table-wrap" style={{ marginTop: 12 }}><table className="ins-table">
        <thead><tr><th>Ref.</th>{showStaff && <th>Staff</th>}{isLeave ? <><th>Type</th><th>From</th><th>To</th><th className="num">Days</th></> : <><th>Date</th><th>Time</th><th className="num">Hours</th></>}<th>Status</th><th>Reason</th><th /></tr></thead>
        <tbody>{rows.map(row => {
          const editing = confirming?.id === row.id;
          return <tr key={row.id} className={row.status === 'Removed' ? 'hr-muted' : ''}>
            <td data-label="Ref."><b>{row.number}</b>{row.status === 'Removed' && <small>{row.removed_reason || 'Removed'}</small>}</td>
            {showStaff && <td data-label="Staff">{row.staff?.name || '—'}</td>}
            {isLeave
              ? <><td data-label="Type">{row.leave_type}</td><td data-label="From">{shortDate(row.start_date)}</td><td data-label="To">{shortDate(row.end_date)}</td><td data-label="Days" className="num">{Number(row.days)}</td></>
              : <>
                <td data-label="Date">{shortDate(row.ot_date)}</td>
                <td data-label="Time">{editing
                  ? <span className="hr-time-edit"><input type="time" aria-label="Start time" value={confirming.start_time} onChange={e => setConfirming({ ...confirming, start_time: e.target.value })} />–<input type="time" aria-label="End time" value={confirming.end_time} onChange={e => setConfirming({ ...confirming, end_time: e.target.value })} /></span>
                  : `${String(row.start_time).slice(0, 5)}–${String(row.end_time).slice(0, 5)}`}</td>
                <td data-label="Hours" className="num">{editing ? otHours(confirming.start_time, confirming.end_time) : Number(row.hours)}
                  {row.submitted_hours != null && Number(row.submitted_hours) !== Number(row.hours) && <small>registered {Number(row.submitted_hours)}</small>}</td>
              </>}
            <td data-label="Status"><span className={STATUS_PILL[row.status] || 'hr-pill'}>{otStatus(row)}</span>{row.decision_note && <small>{row.decision_note}</small>}</td>
            <td data-label="Reason">{editing
              ? <input className="hr-note" placeholder="Note to the staff member (optional)" value={confirming.note} onChange={e => setConfirming({ ...confirming, note: e.target.value })} />
              : row.reason || '—'}</td>
            <td><div className="ins-actions">
              {editing && <>
                <button className="ins-btn primary" disabled={busy === row.id} onClick={confirm}><Check size={14} />Confirm {isLeave ? `${Number(row.days)} day(s)` : `${otHours(confirming.start_time, confirming.end_time)} h`}</button>
                <button className="ins-btn" onClick={() => setConfirming(null)}>Back</button>
              </>}
              {!editing && admin && row.status === 'Pending' && <button className="ins-btn primary" disabled={busy === row.id} onClick={() => setConfirming({ id: row.id, start_time: String(row.start_time || '').slice(0, 5), end_time: String(row.end_time || '').slice(0, 5), note: '' })}><Check size={14} />Confirm</button>}
              {!editing && admin && row.status !== 'Removed' && <button className="ins-btn" disabled={busy === row.id} onClick={() => remove(row)}><X size={14} />{row.status === 'Pending' ? 'Do not confirm' : 'Remove'}</button>}
              {!admin && row.status === 'Pending' && <button className="ins-btn" disabled={busy === row.id} onClick={() => remove(row)}><X size={14} />Cancel</button>}
            </div></td>
          </tr>;
        })}</tbody>
      </table></div>}
    </section>
  </>;
}

function RecordForm({ kind, self, staff, team = [], leaveTypes, notify, onDone, onClose }) {
  const isLeave = kind === 'leave';
  const blank = isLeave
    ? { staff_id: '', leave_type: '', start_date: today(), end_date: today(), days: '', reason: '' }
    : { staff_id: '', ot_date: today(), start_time: '17:00', end_time: '19:00', reason: '' };
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const set = (key, value) => setForm(old => ({ ...old, [key]: value }));
  const calendarDays = isLeave && form.start_date && form.end_date ? Math.round((new Date(form.end_date) - new Date(form.start_date)) / 86400000) + 1 : 0;
  const hours = isLeave ? 0 : otHours(form.start_time, form.end_time);

  const submit = async event => {
    event.preventDefault();
    setBusy(true);
    try {
      // Staff: an empty "For" means themselves.
      const payload = self && !form.staff_id ? { ...form, staff_id: undefined } : form;
      const row = isLeave ? await (self ? submitLeave : recordLeave)(payload) : self ? await submitOvertime(payload) : await recordOvertime(payload);
      notify?.(isLeave ? (self ? `${row.number} registered: ${Number(row.days)} day(s), waiting for the admin to confirm.` : `${row.number} recorded and shown on the team schedule.`)
        : self ? `${row.number} registered: ${Number(row.hours)} h, waiting for the admin to confirm.` : `${row.number} recorded.`);
      setForm(old => ({ ...blank, staff_id: old.staff_id }));
      await onDone();
      if (self) { onClose(); return; }
    } catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(false); }
  };

  return <form className="hr-form" onSubmit={submit}>
    {self && team.length > 0 && <label className="hr-field">For<select value={form.staff_id} onChange={e => set('staff_id', e.target.value)}>
      <option value="">Myself</option>
      {team.map(member => <option key={member.id} value={member.id}>{member.name}{member.employee_id ? ` (${member.employee_id})` : ''} · my team</option>)}
    </select></label>}
    {!self && <label className="hr-field">Staff member<select required value={form.staff_id} onChange={e => set('staff_id', e.target.value)}><option value="">Choose</option>{staff.map(s => <option key={s.id} value={s.id}>{s.name}{s.short_name ? ` (${s.short_name})` : ''}</option>)}</select></label>}
    {isLeave ? <>
      <label className="hr-field">Leave type<select required value={form.leave_type} onChange={e => set('leave_type', e.target.value)}><option value="">Choose</option>{leaveTypes.map(t => <option key={t}>{t}</option>)}</select></label>
      <label className="hr-field">Start date<input type="date" required value={form.start_date} onChange={e => setForm(old => ({ ...old, start_date: e.target.value, end_date: old.end_date < e.target.value ? e.target.value : old.end_date }))} /></label>
      <label className="hr-field">End date<input type="date" required min={form.start_date} value={form.end_date} onChange={e => set('end_date', e.target.value)} /></label>
      <label className="hr-field">Number of days<input type="number" min="0.5" step="0.5" max={calendarDays || undefined} value={form.days} placeholder={String(calendarDays || '')} onChange={e => set('days', e.target.value)} /><small>Leave empty for {calendarDays || 0} day(s); 0.5 = half a day.</small></label>
    </> : <>
      <label className="hr-field">OT date<input type="date" required max={today()} value={form.ot_date} onChange={e => set('ot_date', e.target.value)} /></label>
      <label className="hr-field">Start time<input type="time" required value={form.start_time} onChange={e => set('start_time', e.target.value)} /></label>
      <label className="hr-field">End time<input type="time" required value={form.end_time} onChange={e => set('end_time', e.target.value)} /><small>Total {hours} hour(s){form.end_time <= form.start_time ? ', past midnight' : ''}.</small></label>
    </>}
    <label className="hr-field hr-wide">{isLeave ? (self ? 'Reason (optional)' : 'Reason') : self ? 'What was the overtime for?' : 'Reason'}<input maxLength={500} required={self && !isLeave} value={form.reason} onChange={e => set('reason', e.target.value)} placeholder={isLeave ? 'e.g. Family matter' : 'e.g. Generator repair at site, job TSG-NP-Dec-003'} /></label>
    <div className="hr-wide hr-form-actions"><button type="button" className="secondary-button" onClick={onClose}>Close</button><button className="primary-button" disabled={busy}>{busy ? 'Saving…' : self ? `Register ${isLeave ? 'leave' : 'overtime'}` : 'Save'}</button></div>
  </form>;
}

function Bonus({ notify }) {
  const [month, setMonth] = useState(thisMonth);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const query = useQuery({ queryKey: ['bonus', month], queryFn: () => bonusPreview(month), enabled: /^\d{4}-\d{2}$/.test(month) });
  const data = query.data;
  const rows = data?.rows || [];
  const locked = row => ['approved', 'paid'].includes(String(row.salary_status || '').toLowerCase());
  const selectable = rows.filter(row => !locked(row) && Number(row.total) > 0);
  const total = rows.reduce((sum, row) => sum + Number(row.total || 0), 0);

  const apply = async () => {
    if (!picked.length) return;
    if (!await confirmDialog(`Add the calculated bonus to the ${month} salary of ${picked.length} staff member(s)?\n\nA missing salary is created as a draft. You still approve and pay each salary yourself.`, { title: 'Apply bonus', confirmLabel: 'Apply' })) return;
    setBusy(true);
    try {
      const result = await applyBonus(month, picked);
      notify?.(`Bonus added to ${result.applied} salary record(s)${result.skipped ? `; ${result.skipped} already approved or paid were not changed` : ''}. Review them in Salary management.`);
      setPicked([]); await query.refetch();
    } catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(false); }
  };

  return <section className="ins-panel">
    <div className="ins-filters">
      <label>Month<input type="month" value={month} onChange={e => { setMonth(e.target.value); setPicked([]); }} /></label>
      <span className="ins-grow" />
      <button className="secondary-button" disabled={!rows.length} onClick={() => exportSheets(`TSG-bonus-${month}`, [bonusSheet(data, month)])}><FileDown size={15} />Excel</button>
      <button className="primary-button" disabled={busy || !picked.length} onClick={apply}><Gift size={15} />Add to salary ({picked.length})</button>
    </div>
    {data && <p className="ins-hint">OT rate {money(data.ot_rate)} per hour · attendance bonus {money(data.attendance_bonus)} when counted leave ({(data.counted_leave_types || []).join(', ') || 'none'}) is at most {Number(data.max_leave_days)} day(s). Change these in Settings → Numbering &amp; rules. Confirmed overtime and recorded leave count; overtime waiting for confirmation and removed records do not.</p>}
    {query.isError && <p className="ins-error">{query.error?.message}</p>}
    {rows.length > 0 && <div className="ins-table-wrap"><table className="ins-table">
      <thead><tr>
        <th><input type="checkbox" aria-label="Select all" checked={selectable.length > 0 && picked.length === selectable.length} onChange={e => setPicked(e.target.checked ? selectable.map(row => row.staff_id) : [])} /></th>
        <th>Staff</th><th className="num">OT hours</th><th className="num">OT bonus</th><th className="num">Leave days</th><th className="num">Attendance bonus</th><th className="num">Total</th><th>Salary</th>
      </tr></thead>
      <tbody>{rows.map(row => <tr key={row.staff_id} className={locked(row) ? 'hr-muted' : ''}>
        <td><input type="checkbox" disabled={locked(row) || !Number(row.total)} checked={picked.includes(row.staff_id)} onChange={e => setPicked(old => e.target.checked ? [...old, row.staff_id] : old.filter(id => id !== row.staff_id))} /></td>
        <td data-label="Staff"><b>{row.staff}</b><small>{row.short_name}</small></td>
        <td data-label="OT hours" className="num">{Number(row.ot_hours)}</td>
        <td data-label="OT bonus" className="num">{money(row.ot_bonus)}</td>
        <td data-label="Leave days" className="num">{Number(row.leave_days)}{Number(row.counted_leave_days) ? ` (${Number(row.counted_leave_days)} counted)` : ''}</td>
        <td data-label="Attendance" className="num">{row.attendance_eligible ? money(row.attendance_bonus) : '—'}</td>
        <td data-label="Total" className="num"><b>{money(row.total)}</b></td>
        <td data-label="Salary">{row.salary_status ? `${row.salary_status}${Number(row.salary_ot_bonus) ? ` · OT ${money(row.salary_ot_bonus)}` : ''}` : 'Not prepared'}</td>
      </tr>)}</tbody>
      <tfoot><tr><td /><td><b>Total</b></td><td colSpan={4} /><td className="num"><b>{money(total)}</b></td><td /></tr></tfoot>
    </table></div>}
  </section>;
}

function Loans({ notify }) {
  const client = useQueryClient();
  const loans = useQuery({ queryKey: ['staff-loans'], queryFn: listLoans });
  const staff = useQuery({ queryKey: ['staff-short-names'], queryFn: listStaffShortNames });
  const banks = useQuery({ queryKey: ['banks'], queryFn: listBanks });
  const lists = useQuery({ queryKey: ['setting-lists', ['payment_methods']], queryFn: () => settingLists(['payment_methods']) });
  const [form, setForm] = useState({ staff_id: '', date: today(), amount: '', reason: '', method: 'Cash', bank_id: '' });
  const [busy, setBusy] = useState(false);
  const set = (key, value) => setForm(old => ({ ...old, [key]: value }));
  const submit = async event => {
    event.preventDefault();
    const person = (staff.data || []).find(s => s.id === form.staff_id);
    if (!await confirmDialog(`Give ${person?.name || 'this staff member'} a loan of ${money(form.amount)}?\n\nIt is paid out of company cash and repaid through "Staff loan deduction" on their salary.`, { title: 'Staff loan', confirmLabel: 'Record loan' })) return;
    setBusy(true);
    try {
      const row = await createLoan(form);
      notify?.(`Loan ${row.number} recorded and posted to the cash book.`);
      setForm(old => ({ ...old, amount: '', reason: '' }));
      await client.invalidateQueries({ queryKey: ['staff-loans'] });
    } catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(false); }
  };
  return <section className="ins-panel">
    <form className="hr-form" onSubmit={submit}>
      <label className="hr-field">Staff member<select required value={form.staff_id} onChange={e => set('staff_id', e.target.value)}><option value="">Choose</option>{(staff.data || []).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <label className="hr-field">Date<input type="date" required value={form.date} onChange={e => set('date', e.target.value)} /></label>
      <label className="hr-field">Amount<input type="number" min="1" required value={form.amount} onChange={e => set('amount', e.target.value)} /></label>
      <label className="hr-field">Payment method<select value={form.method} onChange={e => set('method', e.target.value)}>{(lists.data?.payment_methods?.length ? lists.data.payment_methods : ['Cash']).map(m => <option key={m}>{m}</option>)}</select></label>
      <label className="hr-field">Bank<select value={form.bank_id} onChange={e => set('bank_id', e.target.value)}><option value="">— None —</option>{(banks.data || []).filter(b => b.is_active).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <label className="hr-field hr-wide">Reason<input value={form.reason} onChange={e => set('reason', e.target.value)} placeholder="e.g. Family emergency, repaid over 5 months" /></label>
      <div className="hr-wide hr-form-actions"><button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Record loan'}</button></div>
    </form>
    {loans.isError && <p className="ins-error">{loans.error?.message}</p>}
    {(loans.data || []).length > 0 && <div className="ins-filters" style={{ marginTop: 12 }}><span className="ins-grow" /><button type="button" className="secondary-button" onClick={() => exportSheets(`TSG-staff-loans-${today()}`, [loansSheet(loans.data)])}><FileDown size={15} />Excel</button></div>}
    {(loans.data || []).length > 0 && <div className="ins-table-wrap" style={{ marginTop: 12 }}><table className="ins-table">
      <thead><tr><th>Loan</th><th>Staff</th><th>Date</th><th className="num">Amount</th><th>Method</th><th>Reason</th></tr></thead>
      <tbody>{loans.data.map(loan => <tr key={loan.id}>
        <td data-label="Loan"><b>{loan.number}</b></td><td data-label="Staff">{loan.staff?.name || '—'}</td><td data-label="Date">{shortDate(loan.date)}</td>
        <td data-label="Amount" className="num">{money(loan.amount)}</td><td data-label="Method">{[loan.method, loan.bank?.name].filter(Boolean).join(' · ')}</td><td data-label="Reason">{loan.reason || '—'}</td>
      </tr>)}</tbody>
    </table></div>}
    <p className="ins-hint">Repayments: put the amount in "Staff loan deduction" on the staff member's salary. The database refuses a deduction larger than what is still owed. Staff see their loan balance on My salary.</p>
  </section>;
}
