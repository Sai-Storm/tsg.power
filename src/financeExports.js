// Cash book master data and advance sheets as Excel workbooks. The figures
// come straight from the database (master_cash_book, advance_report), so they
// match the cash board and the advance screens. Every sheet has filters, a
// frozen header row and SUM formulas for its totals.
import { advanceReport, masterCashBook } from './api/client.js';
import { downloadXlsx } from './excel.js';

const num = value => Number(value) || 0;
const pad = n => String(n).padStart(2, '0');
const monthLabel = key => { const [y, m] = key.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' }); };
const lastDay = month => { const [y, m] = month.split('-').map(Number); return `${month}-${pad(new Date(y, m, 0).getDate())}`; };
const stamp = () => `TSG Power Engineering · exported ${new Date().toLocaleString()}`;
const isSettled = row => String(row.status || '').toLowerCase() === 'settled' || Boolean(row.settled_at);

function groupSum(rows, keyOf, fields) {
  const map = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    const entry = map.get(key) || { key, count: 0, ...Object.fromEntries(fields.map(f => [f, 0])) };
    entry.count += 1;
    for (const f of fields) entry[f] += num(row[f]);
    map.set(key, entry);
  }
  return [...map.values()];
}

/** Cash Book master data for a date range. */
export async function exportMasterCashBook(from, to) {
  const book = await masterCashBook(from, to);
  let balance = num(book.opening);
  const rows = (book.rows || []).map(row => { balance += num(row.debit) - num(row.credit); return { ...row, balance }; });
  const label = `${from} to ${to}`;
  const columns = [
    { header: 'Date', type: 'date' }, { header: 'Reference no.', width: 17 }, { header: 'Transaction type', width: 22 },
    { header: 'Description', width: 34 }, { header: 'Customer / staff', width: 24 }, { header: 'Job order', width: 16 },
    { header: 'Payment method', width: 15 }, { header: 'Bank', width: 16 }, { header: 'Bank / slip ref.', width: 16 },
    { header: 'Team leader', width: 18 }, { header: 'Remarks', width: 24 },
    { header: 'Debit (cash in)', type: 'number', width: 15 }, { header: 'Credit (cash out)', type: 'number', width: 15 },
  ];
  const line = row => [row.date, row.reference || '', row.type || '', row.description || '', row.party || '', row.job_order || '',
    row.method || '', row.bank || '', row.bank_reference || '', row.team_leader || '', row.remarks || '', num(row.debit) || '', num(row.credit) || ''];
  const totalDebit = rows.reduce((s, r) => s + num(r.debit), 0);
  const totalCredit = rows.reduce((s, r) => s + num(r.credit), 0);
  const summary = (title, key) => groupSum(rows, key, ['debit', 'credit']).sort((a, b) => String(a.key).localeCompare(String(b.key)))
    .map(g => [g.key || '—', g.count, g.debit, g.credit, g.debit - g.credit]);
  const summaryColumns = first => [{ header: first, width: 26 }, { header: 'Entries', type: 'number', width: 9 }, { header: 'Debit (cash in)', type: 'number' }, { header: 'Credit (cash out)', type: 'number' }, { header: 'Net', type: 'number' }];

  downloadXlsx(`TSG-cash-book-master-${from}-to-${to}`, [
    { name: 'Cash book', title: `Cash book master data · ${label}`, subtitle: `Opening ${Math.round(num(book.opening)).toLocaleString('en-US')} · Closing ${Math.round(balance).toLocaleString('en-US')} · ${stamp()}`,
      columns: [...columns, { header: 'Balance', type: 'number', width: 15 }],
      rows: [[from, '', 'Opening balance', '', '', '', '', '', '', '', '', '', '', num(book.opening)], ...rows.map(row => [...line(row), row.balance])],
      totals: { label: 'Total', columns: [11, 12] } },
    { name: 'Receipts', title: `Money in · ${label}`, subtitle: stamp(), columns, rows: rows.filter(r => num(r.debit)).map(line), totals: { label: 'Total received', columns: [11] } },
    { name: 'Payments', title: `Money out · ${label}`, subtitle: stamp(), columns, rows: rows.filter(r => num(r.credit)).map(line), totals: { label: 'Total paid', columns: [12] } },
    { name: 'By type', title: `By transaction type · ${label}`, subtitle: stamp(), columns: summaryColumns('Transaction type'), rows: summary('type', r => r.type), totals: { label: 'Total', columns: [1, 2, 3, 4] } },
    { name: 'By method & bank', title: `By payment method and bank · ${label}`, subtitle: stamp(), columns: summaryColumns('Method · bank'), rows: summary('method', r => [r.method || 'Not recorded', r.bank].filter(Boolean).join(' · ')), totals: { label: 'Total', columns: [1, 2, 3, 4] } },
    { name: 'By job order', title: `By job order · ${label}`, subtitle: stamp(), columns: summaryColumns('Job order'), rows: summary('job', r => r.job_order || 'No job order'), totals: { label: 'Total', columns: [1, 2, 3, 4] } },
    { name: 'Check', title: 'Totals check', subtitle: 'Opening + debit - credit = closing', columns: [{ header: 'Item', width: 24 }, { header: 'Amount', type: 'number', width: 18 }],
      rows: [['Opening balance', num(book.opening)], ['Total debit (cash in)', totalDebit], ['Total credit (cash out)', totalCredit], ['Closing balance', num(book.opening) + totalDebit - totalCredit]] },
  ]);
  return { rows: rows.length };
}

const advanceColumns = [
  { header: 'Staff name', width: 22 }, { header: 'Advance ref.', width: 16 }, { header: 'Advance date', type: 'date' },
  { header: 'Job order', width: 16 }, { header: 'Purpose', width: 28 }, { header: 'Advance amount', type: 'number' },
  { header: 'Expenses submitted', type: 'number' }, { header: 'Expenses approved', type: 'number' },
  { header: 'Returned by staff', type: 'number' }, { header: 'Extra payable by company', type: 'number', width: 17 },
  { header: 'Extra paid by company', type: 'number', width: 16 }, { header: 'Remaining balance', type: 'number', width: 16 },
  { header: 'Settlement status', width: 18 },
];
const advanceLine = row => [row.staff || '', row.number, row.date, row.job_order || '', row.purpose || '', num(row.amount),
  num(row.submitted), num(row.approved), num(row.returned), num(row.company_pays), num(row.reimbursed), num(row.balance),
  isSettled(row) ? 'Settled' : row.status];
const advanceNote = 'Remaining balance = advance - approved expenses - returned + extra paid. Above 0: staff still return money; below 0: the company still owes the staff member.';

/** Advance sheet for one month (YYYY-MM). */
export async function exportAdvanceMonth(month) {
  const rows = await advanceReport(`${month}-01`, lastDay(month));
  downloadXlsx(`TSG-advances-${month}`, [
    { name: 'Advances', title: `Advance sheet · ${monthLabel(month)}`, subtitle: `${advanceNote} ${stamp()}`, columns: advanceColumns, rows: rows.map(advanceLine), totals: { label: 'Total', columns: [5, 6, 7, 8, 9, 10, 11] } },
  ]);
  return { rows: rows.length };
}

/** Consolidated advance report for a year, with monthly summaries per staff member. */
export async function exportAdvanceYear(year) {
  const rows = await advanceReport(`${year}-01-01`, `${year}-12-31`);
  const withMonth = rows.map(row => ({ ...row, month: String(row.date).slice(0, 7), outstanding: isSettled(row) ? 0 : num(row.balance) }));
  const byStaffMonth = groupSum(withMonth, row => `${row.staff || '—'}|${row.month}`, ['amount', 'approved', 'returned', 'reimbursed', 'outstanding'])
    .sort((a, b) => a.key.localeCompare(b.key))
    .map(g => { const [staff, month] = g.key.split('|'); return [staff, monthLabel(month), g.count, g.amount, g.approved, g.returned, g.reimbursed, g.outstanding]; });
  const byStaff = groupSum(withMonth, row => row.staff || '—', ['amount', 'approved', 'returned', 'reimbursed', 'outstanding'])
    .sort((a, b) => a.key.localeCompare(b.key))
    .map(g => [g.key, g.count, g.amount, g.approved, g.returned, g.reimbursed, g.outstanding]);
  const settled = withMonth.filter(isSettled);
  const total = field => withMonth.reduce((s, r) => s + num(r[field]), 0);
  const money = [{ header: 'Advances given', type: 'number' }, { header: 'Approved expenses', type: 'number' }, { header: 'Returned', type: 'number' }, { header: 'Extra reimbursed', type: 'number' }, { header: 'Outstanding', type: 'number' }];

  downloadXlsx(`TSG-advances-${year}`, [
    { name: 'Year summary', title: `Advance summary · ${year}`, subtitle: stamp(), columns: [{ header: 'Item', width: 34 }, { header: 'Count', type: 'number', width: 9 }, { header: 'Amount', type: 'number', width: 18 }],
      rows: [
        ['Total advances given', withMonth.length, total('amount')],
        ['Total advances settled', settled.length, settled.reduce((s, r) => s + num(r.amount), 0)],
        ['Total outstanding advances (still to return)', withMonth.filter(r => r.outstanding > 0).length, withMonth.reduce((s, r) => s + Math.max(r.outstanding, 0), 0)],
        ['Company still owes staff', withMonth.filter(r => r.outstanding < 0).length, withMonth.reduce((s, r) => s + Math.max(-r.outstanding, 0), 0)],
        ['Total returned amounts', withMonth.filter(r => num(r.returned)).length, total('returned')],
        ['Total additional reimbursements', withMonth.filter(r => num(r.reimbursed)).length, total('reimbursed')],
        ['Total approved expenses', withMonth.length, total('approved')],
      ] },
    { name: 'By staff & month', title: `Monthly summary per staff member · ${year}`, subtitle: advanceNote, columns: [{ header: 'Staff name', width: 22 }, { header: 'Month', width: 15 }, { header: 'Advances', type: 'number', width: 10 }, ...money], rows: byStaffMonth, totals: { label: 'Total', columns: [2, 3, 4, 5, 6, 7] } },
    { name: 'By staff', title: `Per staff member · ${year}`, subtitle: advanceNote, columns: [{ header: 'Staff name', width: 22 }, { header: 'Advances', type: 'number', width: 10 }, ...money], rows: byStaff, totals: { label: 'Total', columns: [1, 2, 3, 4, 5, 6] } },
    { name: 'All advances', title: `All advance transactions · ${year}`, subtitle: `${advanceNote} ${stamp()}`, columns: advanceColumns, rows: rows.map(advanceLine), totals: { label: 'Total', columns: [5, 6, 7, 8, 9, 10, 11] } },
  ]);
  return { rows: rows.length };
}
