// Sheets for the cash board Excel workbooks (month and year): master data of
// every cash / bank transaction, and the staff advance sheet. Pure functions
// (no network), so they can be unit tested; the figures come from the
// database functions master_cash_book() and advance_report().

const num = value => Number(value) || 0;
const monthLabel = key => { const [y, m] = key.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' }); };
export const isSettled = row => String(row.status || '').toLowerCase() === 'settled' || Boolean(row.settled_at);

export function groupSum(rows, keyOf, fields) {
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

/** Master data: one row per transaction with running balance, plus pivots. */
export function masterDataSheets(book, label) {
  let balance = num(book?.opening);
  const rows = (book?.rows || []).map(row => { balance += num(row.debit) - num(row.credit); return { ...row, balance }; });
  const columns = [
    { header: 'Date', type: 'date' }, { header: 'Reference no.', width: 17 }, { header: 'Transaction type', width: 22 },
    { header: 'Description', width: 34 }, { header: 'Customer / staff', width: 24 }, { header: 'Job order', width: 16 },
    { header: 'Payment method', width: 15 }, { header: 'Bank', width: 16 }, { header: 'Bank / slip ref.', width: 16 },
    { header: 'Team leader', width: 18 }, { header: 'Remarks', width: 24 },
    { header: 'Debit (cash in)', type: 'number', width: 15 }, { header: 'Credit (cash out)', type: 'number', width: 15 },
    { header: 'Balance', type: 'number', width: 15 },
    // For analysis (filter / pivot): income or expense, the job type and the month.
    { header: 'Income / expense', width: 15 }, { header: 'Job type', width: 18 }, { header: 'Month', width: 10 },
  ];
  const line = row => [row.date, row.reference || '', row.type || '', row.description || '', row.party || '', row.job_order || '',
    row.method || '', row.bank || '', row.bank_reference || '', row.team_leader || '', row.remarks || '', num(row.debit) || '', num(row.credit) || '', row.balance,
    num(row.debit) ? 'Income' : 'Expense', row.job_type || '', String(row.date || '').slice(0, 7)];
  const pivot = keyOf => groupSum(rows, keyOf, ['debit', 'credit']).sort((a, b) => String(a.key).localeCompare(String(b.key)))
    .map(g => [g.key || '—', g.count, g.debit, g.credit, g.debit - g.credit]);
  const pivotColumns = first => [{ header: first, width: 26 }, { header: 'Entries', type: 'number', width: 9 }, { header: 'Debit (cash in)', type: 'number' }, { header: 'Credit (cash out)', type: 'number' }, { header: 'Net', type: 'number' }];
  const subtitle = `Opening ${Math.round(num(book?.opening)).toLocaleString('en-US')} · Closing ${Math.round(balance).toLocaleString('en-US')} · use the filter arrows to analyse`;
  return [
    { name: 'Master data', title: `Cash & bank master data · ${label}`, subtitle, columns,
      rows: [[book?.from || '', '', 'Opening balance', '', '', '', '', '', '', '', '', '', '', num(book?.opening), '', '', ''], ...rows.map(line)],
      totals: { label: 'Total', columns: [11, 12] } },
    { name: 'By type', title: `By transaction type · ${label}`, columns: pivotColumns('Transaction type'), rows: pivot(r => r.type), totals: { label: 'Total', columns: [1, 2, 3, 4] } },
    { name: 'By job type', title: `Income & expense by job type · ${label}`, columns: pivotColumns('Job type'), rows: pivot(r => r.job_type || (r.job_order ? 'Job (no type)' : 'Not for a job')), totals: { label: 'Total', columns: [1, 2, 3, 4] } },
    { name: 'By bank', title: `Income & expense by bank · ${label}`, columns: pivotColumns('Bank (empty = cash)'), rows: pivot(r => r.bank || 'Cash'), totals: { label: 'Total', columns: [1, 2, 3, 4] } },
    { name: 'By month', title: `Income & expense by month · ${label}`, columns: pivotColumns('Month'), rows: pivot(r => String(r.date || '').slice(0, 7)), totals: { label: 'Total', columns: [1, 2, 3, 4] } },
  ];
}

/**
 * Income, Expense and Cash book sheets from the master cash book, with the
 * payment method and bank as columns on every line (no separate method sheet).
 */
export function cashBookSheets(book, label, subtitle = '') {
  const rows = book?.rows || [];
  const opening = num(book?.opening);
  const base = [{ header: 'Date', type: 'date' }, { header: 'Reference', width: 17 }, { header: 'Type', width: 22 }, { header: 'Job order', width: 15 },
    { header: 'Party', width: 24 }, { header: 'Description', width: 32 }, { header: 'Payment method', width: 15 }, { header: 'Bank', width: 15 }, { header: 'Bank / slip ref.', width: 15 }];
  const line = row => [row.date, row.reference || '', row.type || '', row.job_order || '', row.party || '', row.description || '', row.method || 'Not recorded', row.bank || '', row.bank_reference || ''];
  const income = rows.filter(row => num(row.debit));
  const expense = rows.filter(row => num(row.credit));
  let balance = opening;
  const book_ = rows.map(row => { balance += num(row.debit) - num(row.credit); return [...line(row), num(row.debit) || '', num(row.credit) || '', balance]; });
  const plain = value => Math.round(value).toLocaleString('en-US');
  return [
    { name: 'Income', title: `Income · ${label}`, subtitle, columns: [...base, { header: 'Amount', type: 'number' }], rows: income.map(row => [...line(row), num(row.debit)]), totals: { label: 'Total income', columns: [9] } },
    { name: 'Expense', title: `Expense · ${label}`, subtitle, columns: [...base, { header: 'Amount', type: 'number' }], rows: expense.map(row => [...line(row), num(row.credit)]), totals: { label: 'Total expense', columns: [9] } },
    { name: 'Cash book', title: `Cash book · ${label}`, subtitle: `Opening balance ${plain(opening)} · Closing balance ${plain(balance)}`,
      columns: [...base, { header: 'Cash in', type: 'number' }, { header: 'Cash out', type: 'number' }, { header: 'Balance', type: 'number' }],
      rows: [['', '', 'Opening balance', '', '', '', '', '', '', '', '', opening], ...book_], totals: { label: 'Total', columns: [9, 10] } },
  ];
}

export const ADVANCE_NOTE = 'Remaining balance = advance - approved expenses - returned + extra paid. Above 0: staff still return money; below 0: the company still owes the staff member.';
const advanceColumns = [
  { header: 'Staff name', width: 22 }, { header: 'Advance ref.', width: 17 }, { header: 'Advance date', type: 'date' },
  { header: 'Payment method', width: 15 }, { header: 'Job order', width: 16 }, { header: 'Purpose', width: 28 }, { header: 'Advance amount', type: 'number' },
  { header: 'Expenses submitted', type: 'number' }, { header: 'Expenses approved', type: 'number' },
  { header: 'Returned by staff', type: 'number' }, { header: 'Extra payable by company', type: 'number', width: 17 },
  { header: 'Extra paid by company', type: 'number', width: 16 }, { header: 'Remaining balance', type: 'number', width: 16 },
  { header: 'Settlement status', width: 18 },
];
export const advanceLine = row => [row.staff || '', row.number, row.date, row.payment_method || 'Not recorded', row.job_order || '', row.purpose || '', num(row.amount),
  num(row.submitted), num(row.approved), num(row.returned), num(row.company_pays), num(row.reimbursed), num(row.balance),
  isSettled(row) ? 'Settled' : row.status];

/** Month workbook: one advance sheet. */
export function advanceMonthSheets(rows, label) {
  return [{ name: 'Advance sheet', title: `Advance sheet · ${label}`, subtitle: ADVANCE_NOTE, columns: advanceColumns, rows: rows.map(advanceLine), totals: { label: 'Total', columns: [6, 7, 8, 9, 10, 11, 12] } }];
}

/** Year totals (also used by the tests). */
export function advanceYearTotals(rows) {
  const list = rows.map(row => ({ ...row, outstanding: isSettled(row) ? 0 : num(row.balance) }));
  const sum = field => list.reduce((s, r) => s + num(r[field]), 0);
  const settled = list.filter(isSettled);
  return {
    list,
    given: { count: list.length, amount: sum('amount') },
    settled: { count: settled.length, amount: settled.reduce((s, r) => s + num(r.amount), 0) },
    outstanding: { count: list.filter(r => r.outstanding > 0).length, amount: list.reduce((s, r) => s + Math.max(r.outstanding, 0), 0) },
    owedToStaff: { count: list.filter(r => r.outstanding < 0).length, amount: list.reduce((s, r) => s + Math.max(-r.outstanding, 0), 0) },
    returned: { count: list.filter(r => num(r.returned)).length, amount: sum('returned') },
    reimbursed: { count: list.filter(r => num(r.reimbursed)).length, amount: sum('reimbursed') },
    approved: { count: list.length, amount: sum('approved') },
  };
}

/** Year workbook: summary, per staff per month, and every advance. */
export function advanceYearSheets(rows, year) {
  const t = advanceYearTotals(rows);
  const money = [{ header: 'Advances given', type: 'number' }, { header: 'Approved expenses', type: 'number' }, { header: 'Returned', type: 'number' }, { header: 'Extra reimbursed', type: 'number' }, { header: 'Outstanding', type: 'number' }];
  const byStaffMonth = groupSum(t.list.map(r => ({ ...r, month: String(r.date).slice(0, 7) })), r => `${r.staff || '—'}|${r.month}`, ['amount', 'approved', 'returned', 'reimbursed', 'outstanding'])
    .sort((a, b) => a.key.localeCompare(b.key))
    .map(g => { const [staff, month] = g.key.split('|'); return [staff, monthLabel(month), g.count, g.amount, g.approved, g.returned, g.reimbursed, g.outstanding]; });
  return [
    { name: 'Advance summary', title: `Staff advances · ${year}`, subtitle: ADVANCE_NOTE, columns: [{ header: 'Item', width: 38 }, { header: 'Count', type: 'number', width: 9 }, { header: 'Amount', type: 'number', width: 18 }],
      rows: [
        ['Total advances given', t.given.count, t.given.amount],
        ['Total advances settled', t.settled.count, t.settled.amount],
        ['Total outstanding advances (staff still return)', t.outstanding.count, t.outstanding.amount],
        ['Company still owes staff', t.owedToStaff.count, t.owedToStaff.amount],
        ['Total returned amounts', t.returned.count, t.returned.amount],
        ['Total additional reimbursements', t.reimbursed.count, t.reimbursed.amount],
        ['Total approved expenses', t.approved.count, t.approved.amount],
      ] },
    { name: 'Advances by staff', title: `Monthly advance summary per staff member · ${year}`, columns: [{ header: 'Staff name', width: 22 }, { header: 'Month', width: 15 }, { header: 'Advances', type: 'number', width: 10 }, ...money], rows: byStaffMonth, totals: { label: 'Total', columns: [2, 3, 4, 5, 6, 7] } },
    { name: 'Advance sheet', title: `All staff advances · ${year}`, subtitle: ADVANCE_NOTE, columns: advanceColumns, rows: rows.map(advanceLine), totals: { label: 'Total', columns: [6, 7, 8, 9, 10, 11, 12] } },
  ];
}
