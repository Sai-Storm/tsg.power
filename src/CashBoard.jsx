import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowDownRight, ArrowUpRight, FileDown, Landmark, ReceiptText, Scale, Search, Wallet } from 'lucide-react';
import { apiRequest, listBanks, listPettyCash, listPettyCashClaims, masterCashBook } from './api/client.js';
import { downloadXlsx } from './excel.js';
import { cashBookSheets, masterDataSheets, pettyCashSheets, summarySheet } from './lib/financeSheets.js';
import './cashboard.css';

const pad = n => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const num = value => Number(value) || 0;
const money = value => `MMK ${Math.round(num(value)).toLocaleString('en-US')}`;
const plain = value => Math.round(num(value)).toLocaleString('en-US');
const monthLabel = key => { const [y, m] = key.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleString('en-US', { month: 'short', year: 'numeric' }); };
const longMonth = key => { const [y, m] = key.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' }); };
const shortDate = value => { if (!value) return '—'; const [y, m, d] = String(value).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' }); };

function withBalance(entries, opening) {
  let balance = num(opening);
  return entries.map(entry => { balance += num(entry.cash_in) - num(entry.cash_out); return { ...entry, balance }; });
}

function byJob(entries) {
  const map = new Map();
  for (const entry of entries) {
    if (!entry.job_number) continue;
    const row = map.get(entry.job_number) || { job: entry.job_number, cash_in: 0, cash_out: 0 };
    row.cash_in += num(entry.cash_in); row.cash_out += num(entry.cash_out);
    map.set(entry.job_number, row);
  }
  return [...map.values()].map(row => ({ ...row, net: row.cash_in - row.cash_out })).sort((a, b) => b.net - a.net);
}

const lastDay = key => `${key}-${pad(new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0).getDate())}`;

/** By month & bank: choose a month and a bank to see its money in and out ("Cash" = no bank). */
function ByMonthBank({ month: boardMonth, notify }) {
  const [month, setMonth] = useState(boardMonth);
  const [bank, setBank] = useState('');
  useEffect(() => { setMonth(boardMonth); }, [boardMonth]);
  const book = useQuery({ queryKey: ['master-cash-book', month], queryFn: () => masterCashBook(`${month}-01`, lastDay(month)), staleTime: 30_000 });
  const banks = useQuery({ queryKey: ['banks'], queryFn: listBanks, staleTime: 5 * 60_000 });
  const rows = book.data?.rows || [];
  const names = [...new Set(['Cash', ...(banks.data || []).map(item => item.name), ...rows.map(row => row.bank || 'Cash')])];
  const totals = names.map(name => {
    const lines = rows.filter(row => (row.bank || 'Cash') === name);
    const cashIn = lines.reduce((sum, row) => sum + num(row.debit), 0);
    const cashOut = lines.reduce((sum, row) => sum + num(row.credit), 0);
    return { name, count: lines.length, cashIn, cashOut, net: cashIn - cashOut };
  }).filter(row => row.count || !bank || row.name === bank);
  const shown = bank ? totals.filter(row => row.name === bank) : totals.filter(row => row.count);
  const lines = bank ? rows.filter(row => (row.bank || 'Cash') === bank) : [];
  const exportBank = () => {
    try {
      downloadXlsx(`TSG-by-month-bank-${month}${bank ? `-${bank}` : ''}`, [{
        name: 'By month & bank', title: `Cash in and out by bank · ${longMonth(month)}`,
        columns: [{ header: 'Bank', width: 24 }, { header: 'Entries', type: 'number', width: 9 }, { header: 'Cash in', type: 'number' }, { header: 'Cash out', type: 'number' }, { header: 'Net', type: 'number' }],
        rows: shown.map(row => [row.name, row.count, row.cashIn, row.cashOut, row.net]), totals: { label: 'Total', columns: [1, 2, 3, 4] },
      }, ...(bank ? [{
        name: bank.slice(0, 28), title: `${bank} · ${longMonth(month)}`,
        columns: [{ header: 'Date', type: 'date' }, { header: 'Reference', width: 17 }, { header: 'Type', width: 22 }, { header: 'Party', width: 24 }, { header: 'Job order', width: 15 }, { header: 'Method', width: 14 }, { header: 'Cash in', type: 'number' }, { header: 'Cash out', type: 'number' }],
        rows: lines.map(row => [row.date, row.reference || '', row.type || '', row.party || '', row.job_order || '', row.method || '', num(row.debit) || '', num(row.credit) || '']), totals: { label: 'Total', columns: [6, 7] },
      }] : [])]);
    } catch (error) { notify?.(error.message, 'error'); }
  };
  return <section className="panel cb-panel">
    <div className="panel-heading"><div><h2>By month &amp; bank</h2><p>Choose a month and a bank to see its money in and out. “Cash” is money without a bank.</p></div>
      <div className="cb-filters">
        <label className="cb-month"><span>Month</span><input type="month" value={month} onChange={event => event.target.value && setMonth(event.target.value)} aria-label="Choose the month" /></label>
        <label className="cb-month"><span>Bank</span><select value={bank} onChange={event => setBank(event.target.value)} aria-label="Bank"><option value="">All banks</option>{names.map(name => <option key={name}>{name}</option>)}</select></label>
        <button className="secondary-button" disabled={!shown.length} onClick={exportBank}><FileDown size={15} />Excel</button>
      </div>
    </div>
    {book.isError && <p className="cb-empty">{book.error?.message}</p>}
    <div className="table-scroll"><table className="data-table cb-table">
      <thead><tr><th>Bank</th><th className="num">Entries</th><th className="num">Cash in</th><th className="num">Cash out</th><th className="num">Net</th></tr></thead>
      <tbody>{shown.map(row => <tr key={row.name} className={bank === row.name ? 'selected' : ''} onClick={() => setBank(bank === row.name ? '' : row.name)}>
        <td><b>{row.name}</b></td><td className="num">{row.count}</td><td className={`num ${row.cashIn ? 'in' : 'muted'}`}>{plain(row.cashIn)}</td><td className={`num ${row.cashOut ? 'out' : 'muted'}`}>{plain(row.cashOut)}</td>
        <td className={`num ${row.net < 0 ? 'out' : 'in'}`}><b>{row.net < 0 ? '−' : ''}{plain(Math.abs(row.net))}</b></td></tr>)}
        {!shown.length && <tr><td colSpan={5} className="empty-state">{book.isLoading ? 'Loading…' : 'No money in or out this month.'}</td></tr>}</tbody>
    </table></div>
    {bank && <div className="table-scroll"><table className="data-table cb-table phone-cards">
      <thead><tr><th>Date</th><th>Reference</th><th>Type</th><th>Party</th><th>Job order</th><th>Method</th><th className="num">Cash in</th><th className="num">Cash out</th></tr></thead>
      <tbody>{lines.map((row, index) => <tr key={`${row.reference}-${index}`}><td data-label="Date">{shortDate(row.date)}</td><td data-label="Reference"><b>{row.reference || '—'}</b></td><td data-label="Type">{row.type}</td><td data-label="Party">{row.party || '—'}</td><td data-label="Job order">{row.job_order || '—'}</td><td data-label="Method">{row.method || '—'}</td>
        <td data-label="Cash in" className="num in">{num(row.debit) ? plain(row.debit) : ''}</td><td data-label="Cash out" className="num out">{num(row.credit) ? plain(row.credit) : ''}</td></tr>)}
        {!lines.length && <tr><td colSpan={8} className="empty-state">No entries for {bank} in {longMonth(month)}.</td></tr>}</tbody>
    </table></div>}
  </section>;
}

function aging(receivables) {
  const buckets = [['Not due', 0], ['1–30 days', 0], ['31–60 days', 0], ['61–90 days', 0], ['Over 90 days', 0]];
  for (const item of receivables) {
    const days = num(item.days_overdue); const index = days <= 0 ? 0 : days <= 30 ? 1 : days <= 60 ? 2 : days <= 90 ? 3 : 4;
    buckets[index][1] += num(item.outstanding);
  }
  return buckets;
}

export default function CashBoard({ notify }) {
  const [month, setMonth] = useState(thisMonth);
  const [flow, setFlow] = useState('all');
  const [search, setSearch] = useState('');
  const year = month.slice(0, 4);
  const [exporting, setExporting] = useState('');
  const query = useQuery({
    queryKey: ['cash-board', year],
    queryFn: () => apiRequest(`/cash-board?from=${year}-01-01&to=${year}-12-31`),
    staleTime: 30_000,
  });
  const data = query.data;

  const months = data?.months || [];
  const summary = months.find(item => item.month === month) || { opening: 0, income: 0, expense: 0, invoiced: 0, collected: 0, receivable: 0 };
  const closing = num(summary.opening) + num(summary.income) - num(summary.expense);
  const monthEntries = useMemo(() => withBalance((data?.ledger || []).filter(entry => String(entry.date).startsWith(month)), summary.opening), [data, month, summary.opening]);
  const visibleEntries = monthEntries.filter(entry => {
    if (flow === 'in' && !num(entry.cash_in)) return false;
    if (flow === 'out' && !num(entry.cash_out)) return false;
    const text = `${entry.reference} ${entry.category} ${entry.job_number || ''} ${entry.party || ''} ${entry.description || ''}`.toLowerCase();
    return text.includes(search.trim().toLowerCase());
  });
  const jobs = byJob(monthEntries);
  const receivables = data?.receivables || [];
  const agingBuckets = aging(receivables);
  const agingMax = Math.max(1, ...agingBuckets.map(([, value]) => num(value)));
  const yearIncome = months.reduce((sum, item) => sum + num(item.income), 0);
  const yearExpense = months.reduce((sum, item) => sum + num(item.expense), 0);

  const stats = [
    { label: 'Opening balance', value: summary.opening, icon: Landmark, tone: 'slate', note: `1 ${monthLabel(month)}` },
    { label: 'Cash in (income)', value: summary.income, icon: ArrowUpRight, tone: 'green', note: `${monthEntries.filter(e => num(e.cash_in)).length} receipts` },
    { label: 'Cash out (expense)', value: summary.expense, icon: ArrowDownRight, tone: 'red', note: `${monthEntries.filter(e => num(e.cash_out)).length} payments` },
    { label: 'Closing balance', value: closing, icon: Wallet, tone: 'blue', note: `Net ${num(summary.income) - num(summary.expense) >= 0 ? '+' : ''}${plain(num(summary.income) - num(summary.expense))}` },
    { label: 'Invoiced this month', value: summary.invoiced, icon: ReceiptText, tone: 'violet', note: `Collected ${plain(summary.collected)}` },
    { label: 'Receivable (AR)', value: summary.receivable, icon: Scale, tone: 'amber', note: 'Unpaid invoices at month end' },
  ];

  const exportExcel = async scope => {
    if (!data) return;
    const isMonth = scope === 'month';
    const label = isMonth ? longMonth(month) : `Year ${year}`;
    const monthRows = (isMonth ? months.filter(item => item.month === month) : months).map(item => [monthLabel(item.month), num(item.opening), num(item.income), num(item.expense), num(item.income) - num(item.expense), num(item.opening) + num(item.income) - num(item.expense), num(item.invoiced), num(item.collected), num(item.receivable)]);
    const subtitle = `TSG Power Engineering · ${label} · exported ${new Date().toLocaleString()}`;
    const from = isMonth ? `${month}-01` : `${year}-01-01`;
    const to = isMonth ? `${month}-${pad(new Date(Number(year), Number(month.slice(5, 7)), 0).getDate())}` : `${year}-12-31`;
    setExporting(scope);
    let master; let floats; let claims;
    try {
      [master, floats, claims] = await Promise.all([
        masterCashBook(from, to),
        listPettyCash().catch(() => []),
        listPettyCashClaims().catch(() => []),
      ]);
    } catch (error) { setExporting(''); notify?.(`Could not prepare the Excel file: ${error.message}`, 'error'); return; }
    setExporting('');
    const receivableTotal = receivables.reduce((sum, item) => sum + num(item.outstanding), 0);
    downloadXlsx(`TSG-cash-board-${isMonth ? month : year}`, [
      summarySheet({ book: master, label, subtitle, floats, claims, from, to, receivable: receivableTotal }),
      { name: 'Months', title: `Month by month · ${label}`, subtitle: 'Cash in and out as shown on the cash board.', columns: [{ header: 'Month', width: 12 }, { header: 'Opening', type: 'number' }, { header: 'Cash in', type: 'number' }, { header: 'Cash out', type: 'number' }, { header: 'Net', type: 'number' }, { header: 'Closing', type: 'number' }, { header: 'Invoiced', type: 'number' }, { header: 'Collected', type: 'number' }, { header: 'Receivable (AR)', type: 'number', width: 17 }], rows: monthRows, totals: { label: 'Total', columns: [2, 3, 4, 6, 7] } },
      ...(([masterSheet, ...analysis]) => [masterSheet, ...cashBookSheets(master, label, subtitle), ...analysis])(masterDataSheets(master, label)),
      ...pettyCashSheets(floats || [], claims || [], from, to, label),
      { name: 'Receivables', title: 'Accounts receivable (open invoices)', subtitle: `As of ${shortDate(data.to < new Date().toISOString().slice(0, 10) ? data.to : new Date().toISOString().slice(0, 10))}`, table: true, columns: [{ header: 'Invoice', width: 16 }, { header: 'Job order', width: 12 }, { header: 'Customer', width: 28 }, { header: 'Invoice date', type: 'date' }, { header: 'Due date', type: 'date' }, { header: 'Invoice amount', type: 'number' }, { header: 'Received', type: 'number' }, { header: 'Outstanding', type: 'number' }, { header: 'Days overdue', type: 'number', width: 13 }], rows: receivables.map(item => [item.number, item.job_number || '', item.customer || '', item.date, item.due_date, num(item.total), num(item.received), num(item.outstanding), num(item.days_overdue)]), totals: { label: 'Total', columns: [5, 6, 7] } },
    ]);
  };

  return <>
    <div className="page-heading module-heading">
      <div><div className="eyebrow">FINANCE</div><h1>Cash board</h1><p>Monthly opening and closing cash, income, expense and receivables.</p></div>
      <div className="heading-actions cb-actions">
        <label className="cb-month"><span>Month</span><input type="month" value={month} onChange={event => event.target.value && setMonth(event.target.value)} /></label>
        <button className="secondary-button" onClick={() => exportExcel('month')} disabled={!data || Boolean(exporting)}><FileDown size={15} />{exporting === 'month' ? 'Preparing…' : 'Excel · month'}</button>
        <button className="primary-button" onClick={() => exportExcel('year')} disabled={!data || Boolean(exporting)}><FileDown size={15} />{exporting === 'year' ? 'Preparing…' : `Excel · ${year}`}</button>
      </div>
    </div>

    {query.isLoading && <section className="panel cb-empty">Loading cash board…</section>}
    {query.isError && <section className="panel cb-empty">Could not load the cash board. {query.error?.message}</section>}

    {data && <>
      <div className="cb-stats">{stats.map(stat => <div key={stat.label} className={`panel cb-stat tone-${stat.tone}`}><span className="cb-stat-icon"><stat.icon size={18} /></span><div><small>{stat.label}</small><b>{money(stat.value)}</b><em>{stat.note}</em></div></div>)}</div>

      <section className="panel cb-panel">
        <div className="panel-heading"><div><h2>Monthly summary · {year}</h2><p>Click a month to see its cash book.</p></div><span className="cb-chip">Year: in {plain(yearIncome)} · out {plain(yearExpense)}</span></div>
        <div className="table-scroll"><table className="data-table cb-table clickable">
          <thead><tr><th>Month</th><th className="num">Opening</th><th className="num">Cash in</th><th className="num">Cash out</th><th className="num">Net</th><th className="num">Closing</th><th className="num">Invoiced</th><th className="num">Collected</th><th className="num">Receivable</th></tr></thead>
          <tbody>{months.map(item => { const net = num(item.income) - num(item.expense); return <tr key={item.month} className={item.month === month ? 'selected' : ''} onClick={() => setMonth(item.month)}>
            <td><b>{monthLabel(item.month)}</b></td><td className="num">{plain(item.opening)}</td><td className={`num ${num(item.income) ? 'in' : 'muted'}`}>{plain(item.income)}</td><td className={`num ${num(item.expense) ? 'out' : 'muted'}`}>{plain(item.expense)}</td><td className={`num ${net < 0 ? 'out' : net > 0 ? 'in' : 'muted'}`}>{net < 0 ? '−' : ''}{plain(Math.abs(net))}</td><td className="num"><b>{plain(num(item.opening) + net)}</b></td><td className={`num ${num(item.invoiced) ? '' : 'muted'}`}>{plain(item.invoiced)}</td><td className={`num ${num(item.collected) ? '' : 'muted'}`}>{plain(item.collected)}</td><td className={`num ${num(item.receivable) ? '' : 'muted'}`}>{plain(item.receivable)}</td>
          </tr>; })}</tbody>
        </table></div>
      </section>

      <ByMonthBank month={month} notify={notify} />

      <section className="panel cb-panel">
        <div className="panel-heading"><div><h2>Cash book · {longMonth(month)}</h2><p>Every receipt and payment with running balance, linked to job orders.</p></div>
          <div className="cb-filters">
            <div className="cb-toggle" role="tablist" aria-label="Filter cash flow">{[['all', 'All'], ['in', 'Cash in'], ['out', 'Cash out']].map(([key, label]) => <button key={key} role="tab" aria-selected={flow === key} className={flow === key ? 'active' : ''} onClick={() => setFlow(key)}>{label}</button>)}</div>
            <label className="cb-search"><Search size={14} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search reference, job, party" aria-label="Search cash book" /></label>
          </div>
        </div>
        <div className="table-scroll"><table className="data-table cb-table phone-cards">
          <thead><tr><th>Date</th><th>Reference</th><th>Category</th><th>Job order</th><th>Party</th><th>Description</th><th className="num">Cash in</th><th className="num">Cash out</th><th className="num">Balance</th></tr></thead>
          <tbody>
            <tr className="cb-fixed"><td>{shortDate(`${month}-01`)}</td><td colSpan={7}><b>Opening balance</b></td><td className="num"><b>{plain(summary.opening)}</b></td></tr>
            {visibleEntries.map((entry, index) => <tr key={`${entry.reference}-${index}`}><td data-label="Date">{shortDate(entry.date)}</td><td data-label="Reference"><b>{entry.reference}</b></td><td data-label="Category">{entry.category}</td><td data-label="Job order">{entry.job_number || '—'}</td><td data-label="Party">{entry.party || '—'}</td><td data-label="Description" className="cb-desc">{entry.description || '—'}</td><td data-label="Cash in" className="num in">{num(entry.cash_in) ? plain(entry.cash_in) : ''}</td><td data-label="Cash out" className="num out">{num(entry.cash_out) ? plain(entry.cash_out) : ''}</td><td data-label="Balance" className="num">{plain(entry.balance)}</td></tr>)}
            {!visibleEntries.length && <tr><td colSpan={9} className="empty-state">{monthEntries.length ? 'No entries match this filter.' : 'No cash movements this month.'}</td></tr>}
            <tr className="cb-fixed total"><td colSpan={6}><b>Closing balance</b></td><td data-label="Cash in" className="num in"><b>{plain(summary.income)}</b></td><td data-label="Cash out" className="num out"><b>{plain(summary.expense)}</b></td><td data-label="Balance" className="num"><b>{plain(closing)}</b></td></tr>
          </tbody>
        </table></div>
      </section>

      <div className="cb-grid">
        <section className="panel cb-panel">
          <div className="panel-heading"><div><h2>Receivables (AR)</h2><p>Open invoices by job order.</p></div><Link to="/income" className="text-link">Invoice &amp; income</Link></div>
          <div className="cb-aging cb-aging-bars" role="img" aria-label={agingBuckets.map(([label, value]) => `${label}: ${plain(value)}`).join(', ')}>
            {agingBuckets.map(([label, value], i) => <div key={label} className={`age-${i}`} title={`${label}: ${plain(value)}`}>
              <span className="age-bar"><span style={{ height: `${Math.max(num(value) > 0 ? 6 : 0, (num(value) / agingMax) * 100)}%` }} /></span>
              <b>{plain(value)}</b><small>{label}</small>
            </div>)}
          </div>
          <div className="table-scroll"><table className="data-table cb-table phone-cards">
            <thead><tr><th>Invoice</th><th>Job order</th><th>Customer</th><th>Due</th><th className="num">Invoice</th><th className="num">Received</th><th className="num">Outstanding</th></tr></thead>
            <tbody>{receivables.map(item => <tr key={item.number}><td data-label="Invoice"><b>{item.number}</b></td><td data-label="Job order">{item.job_number || '—'}</td><td data-label="Customer">{item.customer || '—'}</td><td data-label="Due" className={num(item.days_overdue) > 0 ? 'out' : ''}>{shortDate(item.due_date)}{num(item.days_overdue) > 0 ? ` · ${item.days_overdue}d late` : ''}</td><td data-label="Invoice amount" className="num">{plain(item.total)}</td><td data-label="Received" className="num in">{plain(item.received)}</td><td data-label="Outstanding" className="num"><b>{plain(item.outstanding)}</b></td></tr>)}
              {!receivables.length && <tr><td colSpan={7} className="empty-state">No outstanding invoices.</td></tr>}</tbody>
          </table></div>
        </section>
        <section className="panel cb-panel">
          <div className="panel-heading"><div><h2>By job order · {monthLabel(month)}</h2><p>Cash in and out linked to each job.</p></div></div>
          <div className="table-scroll"><table className="data-table cb-table">
            <thead><tr><th>Job order</th><th className="num">Income</th><th className="num">Expense</th><th className="num">Net</th></tr></thead>
            <tbody>{jobs.map(row => <tr key={row.job}><td><b>{row.job}</b></td><td className={`num ${row.cash_in ? 'in' : 'muted'}`}>{plain(row.cash_in)}</td><td className={`num ${row.cash_out ? 'out' : 'muted'}`}>{plain(row.cash_out)}</td><td className={`num ${row.net < 0 ? 'out' : 'in'}`}><b>{row.net < 0 ? '−' : ''}{plain(Math.abs(row.net))}</b></td></tr>)}
              {!jobs.length && <tr><td colSpan={4} className="empty-state">No job-linked cash this month.</td></tr>}</tbody>
          </table></div>
        </section>
      </div>

      <div className="module-note"><Landmark size={15} /><span>Starting cash balance {money(data.starting_balance)} comes from <Link to="/settings">Settings → Opening cash balance</Link>. Cash in = invoice receipts, posted receipts and petty cash returned. Cash out = paid expenses, petty cash given, petty cash claims repaid, staff loans and posted payments.</span></div>
    </>}
  </>;
}
