import { useQuery } from '@tanstack/react-query';
import { HandCoins, Wallet } from 'lucide-react';
import { mySalary } from '../api/client.js';
import '../insights.css';
import '../hr.css';

// Staff: their own salary, read only. The database returns only the signed-in
// person's records (my_salary), so nobody can see another employee's pay.

const money = value => `${Math.round(Number(value) || 0).toLocaleString('en-US')} MMK`;
const monthName = value => (/^\d{4}-\d{2}$/.test(value || '') ? new Date(`${value}-01T00:00:00`).toLocaleString('en-US', { month: 'long', year: 'numeric' }) : value || '—');
const shortDate = value => (value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

export default function MySalary() {
  const query = useQuery({ queryKey: ['my-salary'], queryFn: mySalary, staleTime: 60_000 });
  const data = query.data;
  const salaries = data?.salaries || [];
  const latest = salaries[0];
  return <div className="ins-root">
    <div className="page-heading ins-heading">
      <div><div className="eyebrow">MY ACCOUNT</div><h1>My salary</h1><p>Your monthly salary, bonuses, deductions and payments. Read only: ask the administrator if something looks wrong.</p></div>
    </div>
    {query.isLoading && <section className="ins-panel"><p className="ins-empty">Loading…</p></section>}
    {query.isError && <section className="ins-panel"><p className="ins-error">{query.error?.message}</p></section>}
    {data && !data.staff && <section className="ins-panel"><p className="ins-empty">Your account is not linked to a staff record yet. Ask the administrator.</p></section>}
    {data?.staff && <>
      <section className="ins-tiles">
        <div className="ins-tile"><span><Wallet size={15} />Latest net salary</span><b>{latest ? money(latest.net) : '—'}</b><small>{latest ? `${monthName(latest.month)} · ${latest.status}` : 'Nothing prepared yet'}</small></div>
        <div className={`ins-tile ${Number(data.loan_outstanding) > 0 ? 'warn' : ''}`}><span><HandCoins size={15} />Staff loan still owed</span><b>{money(data.loan_outstanding)}</b><small>{(data.loans || []).length} loan(s) in total</small></div>
      </section>
      <section className="ins-panel">
        <h2 className="ins-title">Salary history · {data.staff.name}{data.staff.employee_id ? ` (${data.staff.employee_id})` : ''}</h2>
        {!salaries.length && <p className="ins-empty">No salary records yet.</p>}
        {salaries.length > 0 && <div className="ins-table-wrap"><table className="ins-table">
          <thead><tr><th>Month</th><th className="num">Basic</th><th className="num">OT bonus</th><th className="num">Other bonus</th><th className="num">Loan deduction</th><th className="num">Other deductions</th><th className="num">Net salary</th><th>Status</th><th>Paid on</th></tr></thead>
          <tbody>{salaries.map(s => <tr key={s.id}>
            <td data-label="Month"><b>{monthName(s.month)}</b><small>{s.voucher}</small></td>
            <td data-label="Basic" className="num">{money(s.basic)}</td>
            <td data-label="OT bonus" className="num">{money(s.ot_bonus)}{Number(s.ot_hours) ? <small>{Number(s.ot_hours)} h</small> : null}</td>
            <td data-label="Other bonus" className="num">{money(s.other_bonus)}</td>
            <td data-label="Loan deduction" className="num">{Number(s.loan_deduction) ? `− ${money(s.loan_deduction)}` : '—'}</td>
            <td data-label="Deductions" className="num">{Number(s.deductions) ? `− ${money(s.deductions)}` : '—'}</td>
            <td data-label="Net" className="num"><b>{money(s.net)}</b></td>
            <td data-label="Status"><span className={`hr-pill ${String(s.status).toLowerCase() === 'paid' ? 'ok' : 'wait'}`}>{String(s.status).toLowerCase() === 'paid' ? 'Paid' : `Unpaid · ${s.status}`}</span></td>
            <td data-label="Paid on">{s.paid_on ? `${shortDate(s.paid_on)} · ${s.payment_method || ''}` : '—'}</td>
          </tr>)}</tbody>
        </table></div>}
        <p className="ins-hint">Net salary = basic + OT bonus + other bonus − loan deduction − other deductions.</p>
      </section>
      {(data.loans || []).length > 0 && <section className="ins-panel">
        <h2 className="ins-title">My staff loans</h2>
        <div className="ins-table-wrap"><table className="ins-table">
          <thead><tr><th>Loan</th><th>Date</th><th className="num">Amount</th><th>Reason</th></tr></thead>
          <tbody>{data.loans.map(l => <tr key={l.number}><td data-label="Loan"><b>{l.number}</b></td><td data-label="Date">{shortDate(l.date)}</td><td data-label="Amount" className="num">{money(l.amount)}</td><td data-label="Reason">{l.reason || '—'}</td></tr>)}</tbody>
        </table></div>
      </section>}
    </>}
  </div>;
}
