import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarOff, Check, Clock3, Gift, HandCoins, Plus, X } from 'lucide-react';
import { applyBonus, bonusPreview, createLoan, decideHr, listBanks, listHr, listLoans, listStaffShortNames, settingLists, submitLeave, submitOvertime } from '../api/client.js';
import { confirmDialog, promptDialog } from '../components/AskDialog.jsx';
import { isAdminRole } from '../lib/roles.js';
import '../insights.css';
import '../hr.css';

// Leave and overtime: staff submit, the administrator approves or rejects.
// Bonus: approved OT x rate + attendance bonus, added to the month's salary.
// Staff loans: paid out of cash, repaid through salary deductions.

const pad = n => String(n).padStart(2, '0');
const today = () => new Date().toISOString().slice(0, 10);
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const money = value => `${Math.round(Number(value) || 0).toLocaleString('en-US')} MMK`;
const shortDate = value => (value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const STATUS_CLASS = { Pending: 'wait', Approved: 'ok', Rejected: 'bad', Cancelled: 'off' };

export default function LeaveOvertime({ user, notify }) {
  const admin = isAdminRole(user?.role);
  const [tab, setTab] = useState('leave');
  const tabs = [['leave', 'Leave', CalendarOff], ['overtime', 'Overtime', Clock3], ...(admin ? [['bonus', 'Bonus', Gift], ['loans', 'Staff loans', HandCoins]] : [])];
  return <div className="ins-root">
    <div className="page-heading ins-heading">
      <div><div className="eyebrow">HR</div><h1>Leave, overtime &amp; bonus</h1>
        <p>{admin ? 'Approve leave and overtime, calculate bonuses and record staff loans.' : 'Request leave and record overtime. Your manager approves them.'}</p></div>
    </div>
    <div className="cb-toggle hr-tabs" role="tablist">
      {tabs.map(([key, label, Icon]) => <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}><Icon size={14} />{label}</button>)}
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
  const [status, setStatus] = useState(admin ? 'Pending' : '');
  const [staffFilter, setStaffFilter] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState('');
  const range = month ? { from: `${month}-01`, to: `${month}-31` } : {};
  const query = useQuery({ queryKey: ['hr', kind, month], queryFn: () => listHr(kind, range) });
  const lists = useQuery({ queryKey: ['setting-lists', ['leave_types']], queryFn: () => settingLists(['leave_types']), enabled: isLeave });
  const staffQuery = useQuery({ queryKey: ['staff-short-names'], queryFn: listStaffShortNames, enabled: admin });
  const rows = (query.data || []).filter(row => (!status || row.status === status) && (!staffFilter || row.staff_id === staffFilter));

  const totals = useMemo(() => {
    const approved = (query.data || []).filter(row => row.status === 'Approved');
    return { approved: approved.reduce((sum, row) => sum + Number(isLeave ? row.days : row.hours), 0), pending: (query.data || []).filter(row => row.status === 'Pending').length };
  }, [query.data, isLeave]);

  const decide = async (row, decision) => {
    let note = null;
    if (decision === 'reject') {
      note = await promptDialog('Why is this rejected? The staff member will see the reason.', { title: 'Reject', confirmLabel: 'Reject' });
      if (!note) return;
    } else if (decision === 'cancel' && !await confirmDialog(`Cancel ${row.number}?`, { title: 'Cancel request', confirmLabel: 'Cancel request' })) return;
    setBusy(row.id);
    try {
      await decideHr(kind, row.id, decision, note);
      await client.invalidateQueries({ queryKey: ['hr', kind] });
      notify?.(`${row.number} ${decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'cancelled'}.`);
    } catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(''); }
  };

  return <>
    <section className="ins-tiles">
      <div className="ins-tile"><span>{isLeave ? <CalendarOff size={15} /> : <Clock3 size={15} />}Approved {isLeave ? 'leave days' : 'OT hours'}</span><b>{totals.approved.toLocaleString('en-US')}</b><small>{month ? `In ${month}` : 'All time'}</small></div>
      <div className={`ins-tile ${totals.pending ? 'warn' : ''}`}><span>Waiting for approval</span><b>{totals.pending}</b><small>Only approved {isLeave ? 'leave' : 'overtime'} counts for the bonus</small></div>
    </section>
    <section className="ins-panel">
      <div className="ins-filters">
        <label>Month<input type="month" value={month} onChange={e => setMonth(e.target.value)} /></label>
        <label>Status<select value={status} onChange={e => setStatus(e.target.value)}><option value="">All</option>{['Pending', 'Approved', 'Rejected', 'Cancelled'].map(s => <option key={s}>{s}</option>)}</select></label>
        {admin && <label>Staff<select value={staffFilter} onChange={e => setStaffFilter(e.target.value)}><option value="">Everyone</option>{(staffQuery.data || []).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
        <span className="ins-grow" />
        <button className="primary-button" onClick={() => setShowForm(v => !v)}><Plus size={15} />{isLeave ? 'Request leave' : 'Record overtime'}</button>
      </div>
      {showForm && <RequestForm kind={kind} admin={admin} staff={staffQuery.data || []} leaveTypes={lists.data?.leave_types || []} notify={notify}
        onDone={async () => { setShowForm(false); await client.invalidateQueries({ queryKey: ['hr', kind] }); }} />}
      {query.isError && <p className="ins-error">{query.error?.message}</p>}
      {!query.isLoading && !rows.length && <p className="ins-empty" style={{ marginTop: 12 }}>Nothing here.</p>}
      {rows.length > 0 && <div className="ins-table-wrap" style={{ marginTop: 12 }}><table className="ins-table">
        <thead><tr><th>Ref.</th>{admin && <th>Staff</th>}{isLeave ? <><th>Type</th><th>From</th><th>To</th><th className="num">Days</th></> : <><th>Date</th><th>Time</th><th className="num">Hours</th></>}<th>Reason</th><th>Status</th><th /></tr></thead>
        <tbody>{rows.map(row => <tr key={row.id}>
          <td data-label="Ref."><b>{row.number}</b></td>
          {admin && <td data-label="Staff">{row.staff?.name || '—'}</td>}
          {isLeave
            ? <><td data-label="Type">{row.leave_type}</td><td data-label="From">{shortDate(row.start_date)}</td><td data-label="To">{shortDate(row.end_date)}</td><td data-label="Days" className="num">{Number(row.days)}</td></>
            : <><td data-label="Date">{shortDate(row.ot_date)}</td><td data-label="Time">{String(row.start_time).slice(0, 5)}–{String(row.end_time).slice(0, 5)}</td><td data-label="Hours" className="num">{Number(row.hours)}</td></>}
          <td data-label="Reason">{row.reason || '—'}{row.decision_note && <small>Note: {row.decision_note}</small>}</td>
          <td data-label="Status"><span className={`hr-pill ${STATUS_CLASS[row.status] || ''}`}>{row.status}</span></td>
          <td><div className="ins-actions">
            {admin && row.status === 'Pending' && <button className="ins-btn" disabled={busy === row.id} onClick={() => decide(row, 'approve')}><Check size={14} />Approve</button>}
            {admin && (row.status === 'Pending' || row.status === 'Approved') && <button className="ins-btn" disabled={busy === row.id} onClick={() => decide(row, 'reject')}><X size={14} />Reject</button>}
            {!admin && row.status === 'Pending' && <button className="ins-btn" disabled={busy === row.id} onClick={() => decide(row, 'cancel')}>Cancel</button>}
          </div></td>
        </tr>)}</tbody>
      </table></div>}
    </section>
  </>;
}

function RequestForm({ kind, admin, staff, leaveTypes, notify, onDone }) {
  const isLeave = kind === 'leave';
  const [form, setForm] = useState(isLeave
    ? { staff_id: '', leave_type: '', start_date: today(), end_date: today(), days: '', reason: '' }
    : { staff_id: '', ot_date: today(), start_time: '17:00', end_time: '19:00', reason: '' });
  const [busy, setBusy] = useState(false);
  const set = (key, value) => setForm(old => ({ ...old, [key]: value }));
  const calendarDays = isLeave && form.start_date && form.end_date ? Math.round((new Date(form.end_date) - new Date(form.start_date)) / 86400000) + 1 : 0;
  const hours = !isLeave && form.start_time && form.end_time ? (() => {
    const [sh, sm] = form.start_time.split(':').map(Number); const [eh, em] = form.end_time.split(':').map(Number);
    let minutes = (eh * 60 + em) - (sh * 60 + sm); if (minutes <= 0) minutes += 1440; return Math.round(minutes / 15) / 4;
  })() : 0;

  const submit = async event => {
    event.preventDefault();
    setBusy(true);
    try {
      const payload = { ...form, staff_id: admin ? form.staff_id || null : null };
      const row = isLeave ? await submitLeave(payload) : await submitOvertime(payload);
      notify?.(`${row.number} sent for approval.`);
      await onDone();
    } catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(false); }
  };

  return <form className="hr-form" onSubmit={submit}>
    {admin && <label className="hr-field">For staff member<select value={form.staff_id} onChange={e => set('staff_id', e.target.value)}><option value="">Myself</option>{staff.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
    {isLeave ? <>
      <label className="hr-field">Leave type<select required value={form.leave_type} onChange={e => set('leave_type', e.target.value)}><option value="">Choose</option>{leaveTypes.map(t => <option key={t}>{t}</option>)}</select></label>
      <label className="hr-field">Start date<input type="date" required value={form.start_date} onChange={e => set('start_date', e.target.value)} /></label>
      <label className="hr-field">End date<input type="date" required min={form.start_date} value={form.end_date} onChange={e => set('end_date', e.target.value)} /></label>
      <label className="hr-field">Number of days<input type="number" min="0.5" step="0.5" max={calendarDays || undefined} value={form.days} placeholder={String(calendarDays || '')} onChange={e => set('days', e.target.value)} /><small>Leave empty for {calendarDays || 0} day(s); use 0.5 for half a day.</small></label>
    </> : <>
      <label className="hr-field">OT date<input type="date" required max={today()} value={form.ot_date} onChange={e => set('ot_date', e.target.value)} /></label>
      <label className="hr-field">Start time<input type="time" required value={form.start_time} onChange={e => set('start_time', e.target.value)} /></label>
      <label className="hr-field">End time<input type="time" required value={form.end_time} onChange={e => set('end_time', e.target.value)} /><small>Total {hours} hour(s){form.end_time <= form.start_time ? ', past midnight' : ''}.</small></label>
    </>}
    <label className="hr-field hr-wide">Reason<input required value={form.reason} onChange={e => set('reason', e.target.value)} placeholder={isLeave ? 'e.g. Family matter' : 'e.g. Generator repair at site, job TSG-NP-Nov-003'} /></label>
    <div className="hr-wide hr-form-actions"><button className="primary-button" disabled={busy}>{busy ? 'Sending…' : 'Send for approval'}</button></div>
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
      <button className="primary-button" disabled={busy || !picked.length} onClick={apply}><Gift size={15} />Add to salary ({picked.length})</button>
    </div>
    {data && <p className="ins-hint">OT rate {money(data.ot_rate)} per hour · attendance bonus {money(data.attendance_bonus)} when counted leave ({(data.counted_leave_types || []).join(', ') || 'none'}) is at most {Number(data.max_leave_days)} day(s). Change these in Banks &amp; numbering. Only approved overtime and leave count.</p>}
    {query.isError && <p className="ins-error">{query.error?.message}</p>}
    {rows.length > 0 && <div className="ins-table-wrap"><table className="ins-table">
      <thead><tr>
        <th><input type="checkbox" aria-label="Select all" checked={selectable.length > 0 && picked.length === selectable.length} onChange={e => setPicked(e.target.checked ? selectable.map(row => row.staff_id) : [])} /></th>
        <th>Staff</th><th className="num">Approved OT h</th><th className="num">Pending OT h</th><th className="num">OT bonus</th><th className="num">Leave days</th><th className="num">Attendance bonus</th><th className="num">Total</th><th>Salary</th>
      </tr></thead>
      <tbody>{rows.map(row => <tr key={row.staff_id} className={locked(row) ? 'hr-muted' : ''}>
        <td><input type="checkbox" disabled={locked(row) || !Number(row.total)} checked={picked.includes(row.staff_id)} onChange={e => setPicked(old => e.target.checked ? [...old, row.staff_id] : old.filter(id => id !== row.staff_id))} /></td>
        <td data-label="Staff"><b>{row.staff}</b><small>{row.short_name}</small></td>
        <td data-label="Approved OT" className="num">{Number(row.ot_hours)}</td>
        <td data-label="Pending OT" className="num">{Number(row.pending_ot) || '—'}</td>
        <td data-label="OT bonus" className="num">{money(row.ot_bonus)}</td>
        <td data-label="Leave days" className="num">{Number(row.leave_days)}{Number(row.counted_leave_days) ? ` (${Number(row.counted_leave_days)} counted)` : ''}</td>
        <td data-label="Attendance" className="num">{row.attendance_eligible ? money(row.attendance_bonus) : '—'}</td>
        <td data-label="Total" className="num"><b>{money(row.total)}</b></td>
        <td data-label="Salary">{row.salary_status ? `${row.salary_status}${Number(row.salary_ot_bonus) ? ` · OT ${money(row.salary_ot_bonus)}` : ''}` : 'Not prepared'}</td>
      </tr>)}</tbody>
      <tfoot><tr><td /><td><b>Total</b></td><td colSpan={5} /><td className="num"><b>{money(total)}</b></td><td /></tr></tfoot>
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
