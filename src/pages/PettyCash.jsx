import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Check, CircleDollarSign, FileDown, HandCoins, History, Plus, ReceiptText, Undo2, Wallet, X } from 'lucide-react';
import {
  apiRequest, cancelPettyCash, cancelPettyCashClaim, closePettyCash, issuePettyCash, listBanks, listPettyCash, listPettyCashClaims,
  listStaffShortNames, myStaffRecord, repayPettyCashClaims, reviewPettyCashClaim, settingLists, submitPettyCashClaim,
} from '../api/client.js';
import { confirmDialog, promptDialog } from '../components/AskDialog.jsx';
import { PhotoPicker, PhotoStrip } from '../components/Photos.jsx';
import { isAdminRole, isFinanceRole } from '../lib/roles.js';
import { listOrDefaults } from '../lib/dropdownLists.js';
import { pettyCashBookSheet } from '../lib/financeSheets.js';
import { lookupLabel, lookupRecords } from '../lib/records.js';
import '../insights.css';
import '../hr.css';
import '../operations.css';

// Petty cash
//  1. Admin / Finance give a staff member petty cash (e.g. 3,000,000) for a purpose or a job.
//  2. The staff member spends it and claims each expense with the voucher (e.g. 500,000):
//     in hand 2,500,000 while the claim waits.
//  3. Admin / Finance approve (or reject with a reason), then repay the approved claims:
//     the staff member has 3,000,000 again.
//  4. Sign-off: all claims decided, approved-but-unpaid claims are settled, and the staff
//     member returns the money they hold (approved amount less the unpaid approved claims).
// Every step goes to the cash book (given, repaid, returned).

const PURPOSES = ['Job expense', 'Office expense', 'Salary expense', 'Other'];
const today = () => new Date().toLocaleDateString('en-CA');
const money = value => `MMK ${Math.round(Number(value) || 0).toLocaleString('en-US')}`;
const fmt = value => (value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const PILL = { Open: 'hr-pill wait', Closed: 'hr-pill ok', Cancelled: 'hr-pill off', Submitted: 'hr-pill wait', Approved: 'hr-pill ok', Repaid: 'hr-pill ok', Rejected: 'hr-pill off' };
const CLAIM_WORDS = { Submitted: 'Waiting for check', Approved: 'Approved, to repay', Repaid: 'Repaid', Rejected: 'Rejected' };
const exportSheets = async (filename, sheets) => { const { downloadXlsx } = await import('../excel.js'); downloadXlsx(filename, sheets); };
const needsUpdate = error => (/petty_cash|schema cache/i.test(error?.message || '') ? 'Petty cash needs the latest database update.' : error?.message);

function useJobs() {
  return useQuery({ queryKey: ['form-lookups', ['jobs']], queryFn: async () => ({ jobs: await apiRequest('/jobs?limit=100') }), staleTime: 60_000, select: data => lookupRecords('jobs', data.jobs) });
}

export default function PettyCash({ user, notify }) {
  const finance = isFinanceRole(user?.role);
  const admin = isAdminRole(user?.role);
  const [tab, setTab] = useState(finance ? 'floats' : 'mine');
  const floats = useQuery({ queryKey: ['petty-cash'], queryFn: listPettyCash });
  const claims = useQuery({ queryKey: ['petty-cash-claims'], queryFn: listPettyCashClaims });
  const me = useQuery({ queryKey: ['my-staff-record'], queryFn: myStaffRecord, staleTime: 10 * 60_000 });
  const myId = me.data?.id;
  const waiting = (claims.data || []).filter(claim => claim.status === 'Submitted' && (admin || claim.staff_id !== myId)).length;
  const toRepay = (claims.data || []).filter(claim => claim.status === 'Approved').length;
  const tabs = [
    ...(finance ? [['floats', 'All petty cash', Wallet], ['check', 'Check & repay claims', ReceiptText]] : []),
    ['mine', 'My petty cash', CircleDollarSign],
  ];
  const error = floats.error || claims.error;
  return <div className="ins-root">
    <div className="page-heading ins-heading">
      <div><div className="eyebrow">MONEY</div><h1>Petty cash</h1>
        <p>{finance ? 'Give petty cash, check the claims with their vouchers, repay them and sign off when the work is done.' : 'Claim what you spend from your petty cash with the voucher. Approved claims are repaid to you; at sign-off you return the petty cash.'}</p></div>
      {finance && <Link className="secondary-button" to="/historical-records/petty-cash"><History size={15} />Add historical records</Link>}
    </div>
    <div className="cb-toggle hr-tabs" role="tablist">
      {tabs.map(([key, label, Icon]) => <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}><Icon size={14} />{label}
        {key === 'check' && waiting + toRepay > 0 && <span className="hr-badge" title="Claims to check or repay">{waiting + toRepay}</span>}</button>)}
    </div>
    {error && <section className="ins-panel"><p className="ins-error">{needsUpdate(error)}</p></section>}
    {tab === 'floats' && finance && <Floats floats={floats.data || []} claims={claims.data || []} notify={notify} />}
    {tab === 'check' && finance && <CheckClaims claims={claims.data || []} myId={myId} admin={admin} notify={notify} />}
    {tab === 'mine' && <Mine floats={(floats.data || []).filter(item => !finance || item.staff_id === myId)} claims={(claims.data || []).filter(item => !finance || item.staff_id === myId)} notify={notify} />}
  </div>;
}

function useRefresh() {
  const client = useQueryClient();
  return () => Promise.all([client.invalidateQueries({ queryKey: ['petty-cash'] }), client.invalidateQueries({ queryKey: ['petty-cash-claims'] })]);
}

function Tiles({ floats }) {
  const open = floats.filter(item => item.status === 'Open');
  const sum = key => open.reduce((total, item) => total + Number(item[key] || 0), 0);
  return <section className="ins-tiles">
    <div className="ins-tile"><span><Wallet size={15} />Petty cash out now</span><b>{money(sum('approved_amount'))}</b><small>{open.length} open</small></div>
    <div className="ins-tile"><span>Still in staff hands</span><b>{money(sum('in_hand'))}</b><small>Not yet claimed</small></div>
    <div className="ins-tile"><span>Claims waiting / to repay</span><b>{money(sum('submitted') + sum('approved_unpaid'))}</b><small>{money(sum('submitted'))} waiting · {money(sum('approved_unpaid'))} to repay</small></div>
    <div className="ins-tile"><span>To return at sign-off</span><b>{money(sum('to_return'))}</b><small>Approved amount less unpaid approved claims</small></div>
  </section>;
}

function Floats({ floats, claims, notify }) {
  const refresh = useRefresh();
  const staff = useQuery({ queryKey: ['staff-short-names'], queryFn: listStaffShortNames });
  const banks = useQuery({ queryKey: ['banks'], queryFn: listBanks });
  const lists = useQuery({ queryKey: ['setting-lists', ['payment_methods']], queryFn: () => settingLists(['payment_methods']) });
  const jobs = useJobs();
  const blank = { staff_id: '', job_id: '', purpose: '', approved_amount: '', issue_date: today(), method: 'Cash', bank_id: '', reference: '' };
  const [form, setForm] = useState(null);
  const [closing, setClosing] = useState(null);
  const [status, setStatus] = useState('Open');
  const [open, setOpen] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key, value) => setForm(old => ({ ...old, [key]: value }));
  const methods = listOrDefaults('payment_methods', lists.data?.payment_methods);
  const activeBanks = (banks.data || []).filter(bank => bank.is_active);
  const rows = floats.filter(item => !status || item.status === status);

  const give = async event => {
    event.preventDefault();
    const person = (staff.data || []).find(item => item.id === form.staff_id);
    if (!await confirmDialog(`Give ${person?.name || 'this staff member'} petty cash of ${money(form.approved_amount)}?\n\nIt goes out of the cash book now.`, { title: 'Give petty cash', confirmLabel: 'Give petty cash' })) return;
    setBusy(true);
    try { const row = await issuePettyCash(form); await refresh(); notify?.(`Petty cash ${row.number || ''} given to ${person?.name || 'the staff member'}.`); setForm(null); }
    catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(false); }
  };
  const signOff = async event => {
    event.preventDefault();
    setBusy(true);
    try {
      await closePettyCash(closing.id, { returned_amount: closing.returned_amount, date: closing.date, method: closing.method, note: closing.note });
      await refresh(); notify?.(`${closing.number} signed off. ${money(closing.returned_amount)} returned to the company.`); setClosing(null);
    } catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(false); }
  };
  const cancel = async item => {
    const reason = await promptDialog(`Cancel ${item.number}? Only petty cash without claims can be cancelled; the money goes back into the cash book. Why?`, { title: 'Cancel petty cash', confirmLabel: 'Cancel petty cash' });
    if (!reason) return;
    try { await cancelPettyCash(item.id, reason); await refresh(); notify?.(`${item.number} cancelled.`); }
    catch (error) { notify?.(error.message, 'error'); }
  };
  const EXCEL = [['number', 'No.'], ['staff_name', 'Staff'], ['issue_date', 'Issue date', 'date'], ['purpose', 'Purpose'], ['job_number', 'Job order'], ['approved_amount', 'Approved', 'number'],
    ['submitted', 'Waiting', 'number'], ['approved_unpaid', 'To repay', 'number'], ['repaid', 'Repaid', 'number'], ['in_hand', 'In hand', 'number'], ['to_return', 'To return', 'number'], ['status', 'Status'], ['returned_amount', 'Returned', 'number']];
  const excel = () => exportSheets(`TSG-petty-cash-${today()}`, [pettyCashBookSheet(rows, claims.filter(claim => rows.some(row => row.id === claim.petty_cash_id)), '', undefined, status || 'All'), {
    name: 'Petty cash', title: `Petty cash · ${status || 'All'}`,
    columns: EXCEL.map(([, header, type]) => ({ header, ...(type ? { type } : { width: 18 }) })),
    rows: rows.map(row => EXCEL.map(([key, , type]) => (type === 'number' ? Number(row[key]) || 0 : row[key] ?? ''))),
    totals: { label: 'Total', columns: [5, 6, 7, 8, 9, 10, 12] },
  }]);

  return <>
    <Tiles floats={floats} />
    <section className="ins-panel">
      <div className="ins-filters">
        <label>Status<select value={status} onChange={e => setStatus(e.target.value)}><option value="">All</option><option>Open</option><option>Closed</option><option>Cancelled</option></select></label>
        <span className="ins-grow" />
        <button className="secondary-button" disabled={!rows.length} onClick={excel}><FileDown size={15} />Excel</button>
        <button className="primary-button" onClick={() => setForm(blank)}><Plus size={15} />Give petty cash</button>
      </div>
      {form && <form className="hr-form" onSubmit={give}>
        <label className="hr-field">Staff name<select required value={form.staff_id} onChange={e => set('staff_id', e.target.value)}><option value="">Choose</option>{(staff.data || []).filter(item => !/inactive/i.test(item.status || '')).map(item => <option key={item.id} value={item.id}>{item.name}{item.designation ? ` · ${item.designation}` : ''}</option>)}</select></label>
        <label className="hr-field">Approved amount<input type="number" min="1" required value={form.approved_amount} onChange={e => set('approved_amount', e.target.value)} placeholder="e.g. 3000000" /></label>
        <label className="hr-field">Issue date<input type="date" required value={form.issue_date} onChange={e => set('issue_date', e.target.value)} /></label>
        <label className="hr-field">Job order (optional)<select value={form.job_id} onChange={e => set('job_id', e.target.value)}><option value="">— Not for one job —</option>{(jobs.data || []).map(job => <option key={job.id} value={job.id}>{lookupLabel('jobs', job)}</option>)}</select></label>
        <label className="hr-field hr-wide">Purpose<input required maxLength={300} value={form.purpose} onChange={e => set('purpose', e.target.value)} placeholder="e.g. Site work at Thilawa for December" /></label>
        <label className="hr-field">Paid by<select value={form.method} onChange={e => set('method', e.target.value)}>{methods.map(item => <option key={item}>{item}</option>)}</select></label>
        {form.method !== 'Cash' && <label className="hr-field">Bank<select value={form.bank_id} onChange={e => set('bank_id', e.target.value)}><option value="">— None —</option>{activeBanks.map(bank => <option key={bank.id} value={bank.id}>{bank.name}</option>)}</select></label>}
        {form.method !== 'Cash' && <label className="hr-field">Reference<input value={form.reference} onChange={e => set('reference', e.target.value)} placeholder="Transfer ID" /></label>}
        <div className="hr-wide hr-form-actions"><button type="button" className="secondary-button" onClick={() => setForm(null)}>Close</button><button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Give petty cash'}</button></div>
      </form>}
      {closing && <form className="hr-form" onSubmit={signOff}>
        <p className="hr-wide ins-hint" style={{ margin: 0 }}><b>Sign off {closing.number}</b> ({closing.staff_name}). Approved {money(closing.approved_amount)}, approved claims not yet repaid {money(closing.approved_unpaid)} (settled now).
          The staff member should return <b>{money(closing.to_return)}</b>.</p>
        <label className="hr-field">Amount returned<input type="number" min="0" max={closing.to_return} required value={closing.returned_amount} onChange={e => setClosing({ ...closing, returned_amount: e.target.value })} /></label>
        <label className="hr-field">Date<input type="date" required value={closing.date} onChange={e => setClosing({ ...closing, date: e.target.value })} /></label>
        <label className="hr-field">Returned by<select value={closing.method} onChange={e => setClosing({ ...closing, method: e.target.value })}>{methods.map(item => <option key={item}>{item}</option>)}</select></label>
        <label className="hr-field hr-wide">Note{Number(closing.returned_amount) < Number(closing.to_return) ? ' (required: less than expected)' : ' (optional)'}<input value={closing.note} onChange={e => setClosing({ ...closing, note: e.target.value })} /></label>
        <div className="hr-wide hr-form-actions"><button type="button" className="secondary-button" onClick={() => setClosing(null)}>Back</button><button className="primary-button" disabled={busy}><Check size={15} />{busy ? 'Saving…' : 'Sign off'}</button></div>
      </form>}
      {!rows.length && <p className="ins-empty" style={{ marginTop: 12 }}>No petty cash{status ? ` (${status.toLowerCase()})` : ''}.</p>}
      {rows.length > 0 && <div className="ins-table-wrap" style={{ marginTop: 12 }}><table className="ins-table">
        <thead><tr><th>No.</th><th>Staff</th><th>Issued</th><th>Purpose</th><th className="num">Approved</th><th className="num">In hand</th><th className="num">Waiting</th><th className="num">To repay</th><th className="num">To return</th><th>Status</th><th /></tr></thead>
        <tbody>{rows.map(item => <FloatRow key={item.id} item={item} claims={claims} expanded={open === item.id} onToggle={() => setOpen(open === item.id ? '' : item.id)}
          onSignOff={() => setClosing({ ...item, returned_amount: String(Number(item.to_return) || 0), date: today(), method: 'Cash', note: '' })} onCancel={() => cancel(item)} />)}</tbody>
      </table></div>}
    </section>
  </>;
}

function FloatRow({ item, claims, expanded, onToggle, onSignOff, onCancel }) {
  const mine = claims.filter(claim => claim.petty_cash_id === item.id);
  return <>
    <tr className={item.status === 'Cancelled' ? 'hr-muted' : ''}>
      <td data-label="No."><button type="button" className="ops-link" onClick={onToggle}><b>{item.number}</b></button>{item.import_batch && <span className="ins-tag" title="Entered as a historical record">{item.is_opening ? 'Opening balance' : 'Historical'}</span>}<small>{mine.length} claim(s)</small></td>
      <td data-label="Staff">{item.staff_name || '—'}</td>
      <td data-label="Issued">{fmt(item.issue_date)}</td>
      <td data-label="Purpose">{item.purpose}{item.job_number && <small>{item.job_number}</small>}</td>
      <td data-label="Approved" className="num">{money(item.approved_amount)}</td>
      <td data-label="In hand" className="num"><b>{money(item.in_hand)}</b></td>
      <td data-label="Waiting" className="num">{money(item.submitted)}</td>
      <td data-label="To repay" className="num">{money(item.approved_unpaid)}</td>
      <td data-label="To return" className="num">{item.status === 'Closed' ? <small>returned {money(item.returned_amount)}</small> : money(item.to_return)}</td>
      <td data-label="Status"><span className={PILL[item.status] || 'hr-pill'}>{item.status}</span></td>
      <td><div className="ins-actions">
        {item.status === 'Open' && <button className="ins-btn primary" disabled={Number(item.waiting) > 0} title={Number(item.waiting) > 0 ? 'Check the waiting claims first' : ''} onClick={onSignOff}><Check size={14} />Sign off</button>}
        {item.status === 'Open' && !Number(item.claims) && <button className="ins-btn" onClick={onCancel}><Ban size={14} />Cancel</button>}
      </div></td>
    </tr>
    {expanded && <tr className="ops-subrow"><td colSpan={11}><ClaimList claims={mine} /></td></tr>}
  </>;
}

function ClaimList({ claims, actions }) {
  if (!claims.length) return <p className="ins-empty">No claims yet.</p>;
  return <div className="ops-claims">
    {claims.map(claim => <article key={claim.id} className="ops-claim">
      <div className="ops-claim-head">
        <b>{claim.number}</b>{claim.import_batch && <span className="ins-tag" title="Entered as a historical record">Historical</span>}<span>{fmt(claim.claim_date)}</span><b className="ops-claim-amount">{money(claim.amount)}</b>
        <span className={PILL[claim.status] || 'hr-pill'}>{CLAIM_WORDS[claim.status] || claim.status}</span>
      </div>
      <div className="ops-claim-line">{claim.job_purpose}{claim.purpose_other ? `: ${claim.purpose_other}` : ''} · {claim.expense_type}{claim.job_number ? ` · ${claim.job_number}` : ''}{claim.staff_name ? ` · ${claim.staff_name}` : ''}</div>
      {claim.description && <div className="ops-claim-line">{claim.description}</div>}
      {claim.review_note && <div className="ops-claim-line"><i>{claim.status === 'Rejected' ? 'Reason' : 'Note'}:</i> {claim.review_note}</div>}
      {claim.status === 'Repaid' && <div className="ops-claim-line">{claim.settled_on_close ? 'Settled at sign-off' : `Repaid ${fmt(claim.repaid_on)} · ${[claim.repaid_method, claim.repaid_bank_name].filter(Boolean).join(' · ')}`}</div>}
      <PhotoStrip urls={claim.vouchers || []} label={`${claim.number} voucher`} />
      {actions?.(claim)}
    </article>)}
  </div>;
}

function CheckClaims({ claims, myId, admin, notify }) {
  const refresh = useRefresh();
  const banks = useQuery({ queryKey: ['banks'], queryFn: listBanks });
  const lists = useQuery({ queryKey: ['setting-lists', ['payment_methods']], queryFn: () => settingLists(['payment_methods']) });
  const [picked, setPicked] = useState([]);
  const [repay, setRepay] = useState({ date: today(), method: 'Cash', bank_id: '', reference: '' });
  const [busy, setBusy] = useState('');
  const waiting = claims.filter(claim => claim.status === 'Submitted');
  const approved = claims.filter(claim => claim.status === 'Approved');
  const pickedTotal = approved.filter(claim => picked.includes(claim.id)).reduce((sum, claim) => sum + Number(claim.amount), 0);

  const review = async (claim, approve) => {
    const note = approve ? '' : await promptDialog(`Reject ${claim.number} (${money(claim.amount)})? The staff member is told the reason and the money counts as still in their hands.`, { title: 'Reject claim', confirmLabel: 'Reject' });
    if (!approve && !note) return;
    setBusy(claim.id);
    try { await reviewPettyCashClaim(claim.id, approve, note); await refresh(); notify?.(`${claim.number} ${approve ? 'approved. Repay it below.' : 'rejected.'}`); }
    catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(''); }
  };
  const pay = async () => {
    if (!picked.length) return;
    if (!await confirmDialog(`Repay ${picked.length} claim(s), ${money(pickedTotal)} in total?\n\nThe money goes out of the cash book and the staff member's petty cash is topped up again.`, { title: 'Repay claims', confirmLabel: 'Repay' })) return;
    setBusy('repay');
    try { await repayPettyCashClaims(picked, repay); await refresh(); notify?.(`${picked.length} claim(s) repaid: ${money(pickedTotal)}.`); setPicked([]); }
    catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(''); }
  };

  return <>
    <section className="ins-panel">
      <h2 className="ins-title"><ReceiptText size={16} /> Waiting for your check ({waiting.length})</h2>
      <p className="ins-hint">Look at the voucher, then approve or reject.{admin ? ' As the administrator you can also check your own claims.' : ' Your own claims are checked by the administrator.'}</p>
      <ClaimList claims={waiting} actions={claim => {
        const own = !admin && claim.staff_id === myId;
        return <div className="ins-actions">
          <button className="ins-btn primary" disabled={busy === claim.id || own} title={own ? 'Your own claim: the administrator checks it' : ''} onClick={() => review(claim, true)}><Check size={14} />{busy === claim.id ? 'Saving…' : 'Approve'}</button>
          <button className="ins-btn" disabled={busy === claim.id || own} title={own ? 'Your own claim: the administrator checks it' : ''} onClick={() => review(claim, false)}><X size={14} />Reject</button>
          {own && <small className="ins-hint" style={{ margin: 0, alignSelf: 'center' }}>Your own claim: the administrator checks it.</small>}
        </div>;
      }} />
    </section>
    <section className="ins-panel">
      <h2 className="ins-title"><HandCoins size={16} /> Approved, to repay ({approved.length})</h2>
      {approved.length > 0 && <>
        <div className="ops-pick-list">
          <label className="ins-check"><input type="checkbox" checked={picked.length === approved.length} onChange={e => setPicked(e.target.checked ? approved.map(claim => claim.id) : [])} />Choose all</label>
          {approved.map(claim => <label key={claim.id} className="ins-check ops-pick">
            <input type="checkbox" checked={picked.includes(claim.id)} onChange={e => setPicked(old => (e.target.checked ? [...old, claim.id] : old.filter(id => id !== claim.id)))} />
            <span><b>{claim.number}</b> · {claim.staff_name} · {claim.petty_cash_number} · {claim.expense_type}</span><b>{money(claim.amount)}</b>
          </label>)}
        </div>
        <div className="hr-form">
          <label className="hr-field">Repay date<input type="date" value={repay.date} onChange={e => setRepay({ ...repay, date: e.target.value })} /></label>
          <label className="hr-field">Paid by<select value={repay.method} onChange={e => setRepay({ ...repay, method: e.target.value })}>{listOrDefaults('payment_methods', lists.data?.payment_methods).map(item => <option key={item}>{item}</option>)}</select></label>
          {repay.method !== 'Cash' && <label className="hr-field">Bank<select value={repay.bank_id} onChange={e => setRepay({ ...repay, bank_id: e.target.value })}><option value="">— None —</option>{(banks.data || []).filter(bank => bank.is_active).map(bank => <option key={bank.id} value={bank.id}>{bank.name}</option>)}</select></label>}
          {repay.method !== 'Cash' && <label className="hr-field">Reference<input value={repay.reference} onChange={e => setRepay({ ...repay, reference: e.target.value })} /></label>}
          <div className="hr-wide hr-form-actions"><button className="primary-button" disabled={!picked.length || busy === 'repay'} onClick={pay}><HandCoins size={15} />Repay {picked.length ? `${picked.length} · ${money(pickedTotal)}` : ''}</button></div>
        </div>
      </>}
      {!approved.length && <p className="ins-empty">Nothing to repay.</p>}
    </section>
  </>;
}

function Mine({ floats, claims, notify }) {
  const refresh = useRefresh();
  const jobs = useJobs();
  const lists = useQuery({ queryKey: ['setting-lists', ['petty_cash_expense_types']], queryFn: () => settingLists(['petty_cash_expense_types']) });
  const types = listOrDefaults('petty_cash_expense_types', lists.data?.petty_cash_expense_types);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (key, value) => setForm(old => ({ ...old, [key]: value }));
  const openFloats = floats.filter(item => item.status === 'Open');

  const start = item => setForm({ petty_cash_id: item.id, float: item, claim_date: today(), amount: '', job_purpose: item.job_id ? 'Job expense' : '', purpose_other: '', job_id: item.job_id || '', expense_type: '', description: '', vouchers: [] });
  const submit = async event => {
    event.preventDefault();
    if (!form.vouchers.length) { notify?.('Attach the voucher or receipt as proof.', 'error'); return; }
    setBusy(true);
    try {
      const payload = { ...form };
      delete payload.float;
      const row = await submitPettyCashClaim(payload);
      await refresh();
      notify?.(`Claim ${row.number || ''} sent: ${money(form.amount)}. The admin checks the voucher and repays you.`);
      setForm(null);
    } catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(false); }
  };
  const withdraw = async claim => {
    if (!await confirmDialog(`Withdraw ${claim.number} (${money(claim.amount)})?`, { title: 'Withdraw claim', confirmLabel: 'Withdraw', tone: 'danger' })) return;
    try { await cancelPettyCashClaim(claim.id); await refresh(); notify?.(`${claim.number} withdrawn.`); }
    catch (error) { notify?.(error.message, 'error'); }
  };

  return <>
    {!floats.length && <section className="ins-panel"><p className="ins-empty">You have no petty cash. The admin or finance gives it to you.</p></section>}
    {openFloats.map(item => <section key={item.id} className="ins-panel ops-float">
      <div className="ops-float-head">
        <div><b>{item.number}</b> · {item.purpose}{item.job_number ? ` · ${item.job_number}` : ''}<small>Given {fmt(item.issue_date)}</small></div>
        <button className="primary-button" onClick={() => start(item)} disabled={!(Number(item.in_hand) > 0)}><Plus size={15} />Claim an expense</button>
      </div>
      <div className="ops-float-numbers">
        <span>Approved<b>{money(item.approved_amount)}</b></span>
        <span>In your hand<b>{money(item.in_hand)}</b></span>
        <span>Waiting for check<b>{money(item.submitted)}</b></span>
        <span>Approved, to be repaid<b>{money(item.approved_unpaid)}</b></span>
        <span>To return at sign-off<b>{money(item.to_return)}</b></span>
      </div>
      {form?.petty_cash_id === item.id && <form className="hr-form" onSubmit={submit}>
        <label className="hr-field">Claim date<input type="date" required max={today()} value={form.claim_date} onChange={e => set('claim_date', e.target.value)} /></label>
        <label className="hr-field">Amount<input type="number" min="1" max={item.in_hand} required value={form.amount} onChange={e => set('amount', e.target.value)} /><small>At most {money(item.in_hand)}</small></label>
        <label className="hr-field">Job purpose<select required value={form.job_purpose} onChange={e => set('job_purpose', e.target.value)}><option value="">Choose</option>{PURPOSES.map(item2 => <option key={item2}>{item2}</option>)}</select></label>
        {form.job_purpose === 'Other' && <label className="hr-field">Other purpose<input required maxLength={120} value={form.purpose_other} onChange={e => set('purpose_other', e.target.value)} placeholder="What was it for?" /></label>}
        {form.job_purpose === 'Job expense' && <label className="hr-field">Job order<select required value={form.job_id} onChange={e => set('job_id', e.target.value)}><option value="">Choose</option>{(jobs.data || []).map(job => <option key={job.id} value={job.id}>{lookupLabel('jobs', job)}</option>)}</select></label>}
        <label className="hr-field">Expense type<select required value={form.expense_type} onChange={e => set('expense_type', e.target.value)}><option value="">Choose</option>{types.map(type => <option key={type}>{type}</option>)}</select></label>
        <label className="hr-field hr-wide">Details<input maxLength={300} value={form.description} onChange={e => set('description', e.target.value)} placeholder="e.g. Fuel filter and oil for the generator" /></label>
        <div className="hr-field hr-wide">Voucher / receipt (required)<PhotoPicker urls={form.vouchers} onChange={urls => set('vouchers', urls)} label="Vouchers" accept="image/*,.pdf" max={6} notify={notify} camera /></div>
        <div className="hr-wide hr-form-actions"><button type="button" className="secondary-button" onClick={() => setForm(null)}>Close</button><button className="primary-button" disabled={busy}>{busy ? 'Sending…' : 'Send claim'}</button></div>
      </form>}
      <ClaimList claims={claims.filter(claim => claim.petty_cash_id === item.id)} actions={claim => claim.status === 'Submitted' && <div className="ins-actions"><button className="ins-btn" onClick={() => withdraw(claim)}><Undo2 size={14} />Withdraw</button></div>} />
    </section>)}
    {floats.some(item => item.status !== 'Open') && <section className="ins-panel">
      <h2 className="ins-title">Signed off</h2>
      <ul className="ops-history">{floats.filter(item => item.status !== 'Open').map(item => <li key={item.id}>
        <b>{item.number}</b> · {item.purpose} · {money(item.approved_amount)} · <span className={PILL[item.status]}>{item.status}</span>{item.status === 'Closed' && ` · returned ${money(item.returned_amount)} on ${fmt(item.returned_on)}`}
      </li>)}</ul>
    </section>}
  </>;
}
