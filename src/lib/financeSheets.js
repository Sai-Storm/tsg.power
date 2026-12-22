// Sheets for the cash board Excel workbooks (month and year): a summary, master
// data of every cash / bank transaction, petty cash, and the old advance sheets. Pure functions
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

// What a cash book line means for the accounts. Cash in and cash out are not
// all income and expense: petty cash given to staff, staff advances and loans
// only move company money to a staff member (it comes back as receipts,
// vouchers or deductions), so they are kept apart from income and expense.
export const NATURES = ['Income', 'Expense', 'Petty cash float', 'Staff advance', 'Staff loan'];
export function classify(row) {
  const type = String(row?.type || '').trim();
  const after = type.includes(' · ') ? type.slice(type.indexOf(' · ') + 3).trim() : '';
  if (/^petty cash given/i.test(type)) return { nature: 'Petty cash float', category: 'Given to staff' };
  if (/^petty cash returned/i.test(type)) return { nature: 'Petty cash float', category: 'Returned by staff' };
  if (/^petty cash · /i.test(type)) return { nature: 'Expense', category: after || 'Petty cash' };
  if (/^expense · /i.test(type)) return { nature: 'Expense', category: after || 'Expense' };
  if (/advance/i.test(type)) return { nature: 'Staff advance', category: type };
  if (/loan/i.test(type)) return { nature: 'Staff loan', category: type };
  if (num(row?.debit)) return { nature: 'Income', category: type || 'Other income' };
  return { nature: 'Expense', category: type || 'Payment' };
}
const monthKey = date => String(date || '').slice(0, 7);
const yearOf = date => String(date || '').slice(0, 4);

/** Book rows with the running balance, nature and category added. */
export function bookLines(book) {
  let balance = num(book?.opening);
  return (book?.rows || []).map(row => {
    balance += num(row.debit) - num(row.credit);
    return { ...row, ...classify(row), balance };
  });
}

/**
 * Master data: one flat Excel table with every cash and bank line (no blank or
 * opening rows), ready for filters and PivotTables, plus ready-made summaries.
 */
export function masterDataSheets(book, label) {
  const rows = bookLines(book);
  const opening = num(book?.opening);
  const closing = rows.length ? rows[rows.length - 1].balance : opening;
  const columns = [
    { header: 'Date', type: 'date' }, { header: 'Year', width: 7 }, { header: 'Month', width: 9 },
    { header: 'Reference no.', width: 17 }, { header: 'Transaction type', width: 22 }, { header: 'Nature', width: 16 }, { header: 'Category', width: 20 },
    { header: 'Description', width: 34 }, { header: 'Customer / staff', width: 24 }, { header: 'Job order', width: 16 }, { header: 'Job type', width: 18 },
    { header: 'Team leader', width: 18 }, { header: 'Payment method', width: 15 }, { header: 'Bank', width: 16 }, { header: 'Bank / slip ref.', width: 16 },
    { header: 'Remarks', width: 24 }, { header: 'Cash in', type: 'number', width: 15 }, { header: 'Cash out', type: 'number', width: 15 },
    { header: 'Net', type: 'number', width: 15 }, { header: 'Balance', type: 'number', width: 15 },
  ];
  const line = row => [row.date, yearOf(row.date), monthKey(row.date), row.reference || '', row.type || '', row.nature, row.category,
    row.description || '', row.party || '', row.job_order || '', row.job_type || '', row.team_leader || '', row.method || 'Not recorded',
    row.bank || '', row.bank_reference || '', row.remarks || '', num(row.debit), num(row.credit), num(row.debit) - num(row.credit), row.balance];
  const plain = value => Math.round(value).toLocaleString('en-US');
  const flows = keyOf => groupSum(rows, keyOf, ['debit', 'credit']).sort((x, y) => String(x.key).localeCompare(String(y.key)))
    .map(g => [g.key || '—', g.count, g.debit, g.credit, g.debit - g.credit]);
  const flowColumns = first => [{ header: first, width: 26 }, { header: 'Entries', type: 'number', width: 9 }, { header: 'Cash in', type: 'number' }, { header: 'Cash out', type: 'number' }, { header: 'Net', type: 'number' }];
  // Profit views count income and expense only (no petty cash floats, advances or loans).
  const profit = rows.filter(row => row.nature === 'Income' || row.nature === 'Expense');
  const pnl = (keyOf, extra = () => []) => {
    const map = new Map();
    for (const row of profit) {
      const key = keyOf(row);
      const entry = map.get(key) || { key, row, count: 0, income: 0, expense: 0 };
      entry.count += 1;
      if (row.nature === 'Income') entry.income += num(row.debit) - num(row.credit);
      else entry.expense += num(row.credit) - num(row.debit);
      map.set(key, entry);
    }
    return [...map.values()].sort((x, y) => String(x.key).localeCompare(String(y.key)))
      .map(g => [g.key || '—', ...extra(g.row), g.count, g.income, g.expense, g.income - g.expense]);
  };
  const pnlColumns = (...first) => [...first, { header: 'Entries', type: 'number', width: 9 }, { header: 'Income', type: 'number' }, { header: 'Expense', type: 'number' }, { header: 'Profit', type: 'number' }];
  const byCategory = groupSum(rows, row => `${row.nature}|${row.category}`, ['debit', 'credit'])
    .sort((x, y) => NATURES.indexOf(x.key.split('|')[0]) - NATURES.indexOf(y.key.split('|')[0]) || x.key.localeCompare(y.key))
    .map(g => { const [nature, category] = g.key.split('|'); return [nature, category, g.count, g.debit, g.credit, g.debit - g.credit]; });
  const months = new Map();
  for (const row of rows) {
    const key = monthKey(row.date);
    const m = months.get(key) || { income: 0, expense: 0, in: 0, out: 0, close: 0 };
    if (row.nature === 'Income') m.income += num(row.debit) - num(row.credit);
    if (row.nature === 'Expense') m.expense += num(row.credit) - num(row.debit);
    m.in += num(row.debit); m.out += num(row.credit); m.close = row.balance;
    months.set(key, m);
  }
  return [
    { name: 'Master data', title: `Cash & bank master data · ${label}`, table: true,
      subtitle: `Opening ${plain(opening)} · Closing ${plain(closing)} · an Excel table: filter any column, or Insert > PivotTable to analyse`,
      columns, rows: rows.map(line), totals: { label: 'Total', columns: [16, 17, 18] } },
    { name: 'By category', title: `Cash in and out by nature and category · ${label}`, subtitle: 'Nature: Income and Expense are profit and loss; petty cash floats, staff advances and loans only move money to staff.',
      columns: [{ header: 'Nature', width: 16 }, { header: 'Category', width: 24 }, { header: 'Entries', type: 'number', width: 9 }, { header: 'Cash in', type: 'number' }, { header: 'Cash out', type: 'number' }, { header: 'Net', type: 'number' }],
      rows: byCategory, totals: { label: 'Total', columns: [2, 3, 4, 5] } },
    { name: 'By type', title: `By transaction type · ${label}`, columns: flowColumns('Transaction type'), rows: flows(r => r.type), totals: { label: 'Total', columns: [1, 2, 3, 4] } },
    { name: 'By job order', title: `Profit by job order · ${label}`, subtitle: 'Income less expense of each job order (petty cash floats, advances and loans left out).',
      columns: pnlColumns({ header: 'Job order', width: 18 }, { header: 'Job type', width: 18 }), rows: pnl(r => r.job_order || 'Not for a job', row => [row.job_order ? row.job_type || '' : '']), totals: { label: 'Total', columns: [2, 3, 4, 5] } },
    { name: 'By job type', title: `Profit by job type · ${label}`, columns: pnlColumns({ header: 'Job type', width: 22 }),
      rows: pnl(r => r.job_type || (r.job_order ? 'Job (no type)' : 'Not for a job')), totals: { label: 'Total', columns: [1, 2, 3, 4] } },
    { name: 'By bank', title: `Cash in and out by bank · ${label}`, columns: flowColumns('Bank (empty = cash)'), rows: flows(r => r.bank || 'Cash'), totals: { label: 'Total', columns: [1, 2, 3, 4] } },
    { name: 'By month', title: `By month · ${label}`, subtitle: 'Profit = income − expense. Net cash = all cash in − all cash out (includes petty cash floats, advances and loans).',
      columns: [{ header: 'Month', width: 10 }, { header: 'Income', type: 'number' }, { header: 'Expense', type: 'number' }, { header: 'Profit', type: 'number' },
        { header: 'Cash in', type: 'number' }, { header: 'Cash out', type: 'number' }, { header: 'Net cash', type: 'number' }, { header: 'Closing balance', type: 'number' }],
      rows: [...months.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([key, m]) => [key, m.income, m.expense, m.income - m.expense, m.in, m.out, m.in - m.out, m.close]),
      totals: { label: 'Total', columns: [1, 2, 3, 4, 5, 6] } },
  ];
}

/**
 * Income and Expense (profit and loss lines only, with the category) and the
 * Cash book (every line, with the running balance).
 */
export function cashBookSheets(book, label, subtitle = '') {
  const rows = bookLines(book);
  const opening = num(book?.opening);
  const base = [{ header: 'Date', type: 'date' }, { header: 'Reference', width: 17 }, { header: 'Type', width: 22 }, { header: 'Category', width: 20 }, { header: 'Job order', width: 15 },
    { header: 'Party', width: 24 }, { header: 'Description', width: 32 }, { header: 'Payment method', width: 15 }, { header: 'Bank', width: 15 }, { header: 'Bank / slip ref.', width: 15 }];
  const line = row => [row.date, row.reference || '', row.type || '', row.category, row.job_order || '', row.party || '', row.description || '', row.method || 'Not recorded', row.bank || '', row.bank_reference || ''];
  const income = rows.filter(row => row.nature === 'Income');
  const expense = rows.filter(row => row.nature === 'Expense');
  const closing = rows.length ? rows[rows.length - 1].balance : opening;
  const plain = value => Math.round(value).toLocaleString('en-US');
  const note = 'Petty cash given and returned, staff advances and loans are not income or expense: see the Cash book and Master data.';
  return [
    { name: 'Income', title: `Income · ${label}`, subtitle: subtitle ? `${subtitle} · ${note}` : note, table: true, columns: [...base, { header: 'Amount', type: 'number' }],
      rows: income.map(row => [...line(row), num(row.debit) - num(row.credit)]), totals: { label: 'Total income', columns: [10] } },
    { name: 'Expense', title: `Expense · ${label}`, subtitle: subtitle ? `${subtitle} · ${note}` : note, table: true, columns: [...base, { header: 'Amount', type: 'number' }],
      rows: expense.map(row => [...line(row), num(row.credit) - num(row.debit)]), totals: { label: 'Total expense', columns: [10] } },
    { name: 'Cash book', title: `Cash book · ${label}`, subtitle: `Opening balance ${plain(opening)} · Closing balance ${plain(closing)}`,
      columns: [...base, { header: 'Nature', width: 16 }, { header: 'Cash in', type: 'number' }, { header: 'Cash out', type: 'number' }, { header: 'Balance', type: 'number' }],
      rows: [['', '', 'Opening balance', '', '', '', '', '', '', '', '', '', '', opening], ...rows.map(row => [...line(row), row.nature, num(row.debit) || '', num(row.credit) || '', row.balance])],
      totals: { label: 'Total', columns: [11, 12] } },
  ];
}

// Petty cash -----------------------------------------------------------------------------
const between = (date, from, to) => Boolean(date) && String(date).slice(0, 10) >= from && String(date).slice(0, 10) <= to;
const SPENT = new Set(['Approved', 'Repaid']);

/** The floats and claims that belong to a period (open ones always count). */
export function pettyCashInPeriod(floats = [], claims = [], from, to) {
  const list = floats.filter(f => f.status !== 'Cancelled' && (between(f.issue_date, from, to) || between(f.returned_on, from, to)
    || (f.status === 'Open' && String(f.issue_date || '') <= to)));
  const ids = new Set(list.map(f => f.id));
  const claimList = claims.filter(c => between(c.claim_date, from, to) || between(c.repaid_on, from, to)
    || ((c.status === 'Submitted' || c.status === 'Approved') && ids.has(c.petty_cash_id)));
  return { floats: list, claims: claimList };
}

/** Key petty cash figures for a period (also used by the tests). */
export function pettyCashTotals(floats = [], claims = [], from, to) {
  const sum = (list, field) => list.reduce((total, item) => total + num(item[field]), 0);
  const open = floats.filter(f => f.status === 'Open');
  const given = floats.filter(f => between(f.issue_date, from, to));
  const returned = floats.filter(f => f.status === 'Closed' && between(f.returned_on, from, to));
  const repaid = claims.filter(c => c.status === 'Repaid' && !c.settled_on_close && between(c.repaid_on, from, to));
  const settled = claims.filter(c => c.status === 'Repaid' && c.settled_on_close && between(c.repaid_on, from, to));
  const spent = claims.filter(c => SPENT.has(c.status) && between(c.claim_date, from, to));
  const waiting = claims.filter(c => c.status === 'Submitted');
  const approved = claims.filter(c => c.status === 'Approved');
  return {
    given: { count: given.length, amount: sum(given, 'approved_amount') },
    returned: { count: returned.length, amount: sum(returned, 'returned_amount') },
    repaid: { count: repaid.length, amount: sum(repaid, 'amount') },
    settled: { count: settled.length, amount: sum(settled, 'amount') },
    spent: { count: spent.length, amount: sum(spent, 'amount') },
    waiting: { count: waiting.length, amount: sum(waiting, 'amount') },
    approved: { count: approved.length, amount: sum(approved, 'amount') },
    open: { count: open.length, amount: sum(open, 'approved_amount') },
    inHand: { count: open.length, amount: sum(open, 'in_hand') },
    toReturn: { count: open.length, amount: sum(open, 'to_return') },
  };
}

/** Petty cash, its claims, per staff member and spending by expense type. */
export function pettyCashSheets(floats = [], claims = [], from, to, label) {
  const scope = pettyCashInPeriod(floats, claims, from, to);
  const spentOf = f => num(f.submitted) + num(f.approved_unpaid) + num(f.repaid);
  const floatRows = scope.floats.map(f => [f.number, f.staff_name || '', f.issue_date, monthKey(f.issue_date), f.purpose || '', f.job_number || '',
    num(f.approved_amount), num(f.claims), num(f.waiting), num(f.submitted), num(f.approved_unpaid), num(f.repaid), spentOf(f),
    num(f.in_hand), num(f.to_return), num(f.returned_amount), f.returned_on || '', f.status || '', f.method || '', f.bank_name || '']);
  const claimRows = scope.claims.map(c => [c.number, c.claim_date, monthKey(c.claim_date), c.staff_name || '', c.petty_cash_number || '',
    c.job_purpose === 'Other' && c.purpose_other ? `Other: ${c.purpose_other}` : c.job_purpose || '', c.expense_type || '', c.job_number || '', c.job_type || '',
    c.description || '', num(c.amount), c.status || '', c.reviewed_by_name || '', c.repaid_on || '', c.repaid_method || '', c.repaid_bank_name || '',
    c.settled_on_close ? 'Yes' : 'No', Array.isArray(c.vouchers) ? c.vouchers.length : 0]);
  const staff = new Map();
  for (const f of scope.floats) {
    const s = staff.get(f.staff_name || '—') || { floats: 0, given: 0, spent: 0, waiting: 0, inHand: 0, toReturn: 0, returned: 0 };
    s.floats += 1; s.given += num(f.approved_amount); s.waiting += num(f.submitted); s.spent += num(f.approved_unpaid) + num(f.repaid);
    s.inHand += num(f.in_hand); s.toReturn += num(f.to_return); s.returned += num(f.returned_amount);
    staff.set(f.staff_name || '—', s);
  }
  const types = new Map();
  for (const c of scope.claims.filter(c => c.status !== 'Rejected')) {
    const key = `${c.expense_type || '—'}|${c.job_purpose || '—'}`;
    const t = types.get(key) || { count: 0, spent: 0, waiting: 0 };
    t.count += 1;
    if (SPENT.has(c.status)) t.spent += num(c.amount); else t.waiting += num(c.amount);
    types.set(key, t);
  }
  const money = header => ({ header, type: 'number' });
  return [
    { name: 'Petty cash', title: `Petty cash · ${label}`, table: true,
      subtitle: 'Given in the period, returned in the period, or still open. In hand = given − claimed and not yet repaid. To return = what the staff member hands back at sign-off.',
      columns: [{ header: 'Petty cash no.', width: 17 }, { header: 'Staff', width: 22 }, { header: 'Issue date', type: 'date' }, { header: 'Month', width: 9 },
        { header: 'Purpose', width: 28 }, { header: 'Job order', width: 16 }, money('Given'), { header: 'Claims', type: 'number', width: 8 }, { header: 'Waiting claims', type: 'number', width: 9 },
        money('Waiting amount'), money('Approved, to repay'), money('Repaid'), money('Claimed total'), money('In hand'), money('To return'), money('Returned'),
        { header: 'Returned on', type: 'date' }, { header: 'Status', width: 11 }, { header: 'Given by (method)', width: 15 }, { header: 'Bank', width: 15 }],
      rows: floatRows, totals: { label: 'Total', columns: [6, 9, 10, 11, 12, 13, 14, 15] } },
    { name: 'Petty cash claims', title: `Petty cash claims · ${label}`, table: true,
      subtitle: 'Claimed, repaid in the period, or still waiting. Settled at sign-off = deducted from the returned money instead of repaid in cash.',
      columns: [{ header: 'Claim no.', width: 17 }, { header: 'Claim date', type: 'date' }, { header: 'Month', width: 9 }, { header: 'Staff', width: 22 }, { header: 'Petty cash no.', width: 17 },
        { header: 'Job purpose', width: 18 }, { header: 'Expense type', width: 16 }, { header: 'Job order', width: 16 }, { header: 'Job type', width: 16 }, { header: 'Details', width: 30 },
        money('Amount'), { header: 'Status', width: 11 }, { header: 'Checked by', width: 16 }, { header: 'Repaid on', type: 'date' }, { header: 'Repaid by', width: 15 },
        { header: 'Bank', width: 15 }, { header: 'Settled at sign-off', width: 11 }, { header: 'Vouchers', type: 'number', width: 9 }],
      rows: claimRows, totals: { label: 'Total', columns: [10] } },
    { name: 'Petty cash by staff', title: `Petty cash per staff member · ${label}`,
      columns: [{ header: 'Staff', width: 24 }, { header: 'Petty cash', type: 'number', width: 10 }, money('Given'), money('Spent (approved)'), money('Waiting check'), money('In hand now'), money('To return now'), money('Returned')],
      rows: [...staff.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([name, s]) => [name, s.floats, s.given, s.spent, s.waiting, s.inHand, s.toReturn, s.returned]),
      totals: { label: 'Total', columns: [1, 2, 3, 4, 5, 6, 7] } },
    { name: 'Petty cash spending', title: `Petty cash spending by expense type · ${label}`,
      subtitle: 'What the petty cash was spent on (claims approved or repaid, also those settled at sign-off). Rejected claims are left out.',
      columns: [{ header: 'Expense type', width: 18 }, { header: 'Job purpose', width: 18 }, { header: 'Claims', type: 'number', width: 9 }, money('Spent (approved)'), money('Waiting check')],
      rows: [...types.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([key, t]) => { const [type, purpose] = key.split('|'); return [type, purpose, t.count, t.spent, t.waiting]; }),
      totals: { label: 'Total', columns: [2, 3, 4] } },
  ];
}

/** The first sheet: the key figures of the period in one place. */
export function summarySheet({ book, label, subtitle = '', floats = [], claims = [], from, to, receivable = 0 }) {
  const rows = bookLines(book);
  const opening = num(book?.opening);
  const sumOf = (list, field) => list.reduce((total, row) => total + num(row[field]), 0);
  const income = rows.filter(r => r.nature === 'Income');
  const expense = rows.filter(r => r.nature === 'Expense');
  const incomeTotal = sumOf(income, 'debit') - sumOf(income, 'credit');
  const expenseTotal = sumOf(expense, 'credit') - sumOf(expense, 'debit');
  const cashIn = sumOf(rows, 'debit');
  const cashOut = sumOf(rows, 'credit');
  const nature = name => { const list = rows.filter(r => r.nature === name); return sumOf(list, 'credit') - sumOf(list, 'debit'); };
  const p = pettyCashTotals(floats, claims, from, to);
  const head = text => [text, '', '', ''];
  return {
    name: 'Summary', title: `Cash board summary · ${label}`, subtitle,
    columns: [{ header: 'Item', width: 44 }, { header: 'Count', type: 'number', width: 9 }, { header: 'Amount (MMK)', type: 'number', width: 18 }, { header: 'Note', width: 60 }],
    rows: [
      head('CASH AND BANK'),
      ['Opening balance', '', opening, `On ${from}`],
      ['Cash in', rows.filter(r => num(r.debit)).length, cashIn, 'Every receipt (customers, other income, petty cash returned)'],
      ['Cash out', rows.filter(r => num(r.credit)).length, cashOut, 'Every payment (expenses, petty cash given and repaid, advances, loans)'],
      ['Closing balance', '', opening + cashIn - cashOut, `On ${to}`],
      head('PROFIT AND LOSS'),
      ['Income', income.length, incomeTotal, 'See the Income sheet'],
      ['Expense', expense.length, expenseTotal, 'See the Expense sheet (petty cash claims repaid in cash are included)'],
      ['Profit (income − expense)', '', incomeTotal - expenseTotal, ''],
      ['Petty cash spent, settled at sign-off', p.settled.count, p.settled.amount, 'Spent from petty cash and deducted at sign-off (not a separate cash line)'],
      head('MONEY MOVED TO STAFF (not income or expense)'),
      ['Petty cash given − returned', '', nature('Petty cash float'), `Given ${Math.round(p.given.amount).toLocaleString('en-US')} · returned ${Math.round(p.returned.amount).toLocaleString('en-US')}`],
      ['Staff advances (old)', '', nature('Staff advance'), 'Kept as history'],
      ['Staff loans', '', nature('Staff loan'), 'Paid back through salary deductions'],
      head('PETTY CASH'),
      ['Petty cash given in the period', p.given.count, p.given.amount, ''],
      ['Claims spent in the period (approved or repaid)', p.spent.count, p.spent.amount, 'See Petty cash spending'],
      ['Claims repaid in cash in the period', p.repaid.count, p.repaid.amount, ''],
      ['Returned at sign-off in the period', p.returned.count, p.returned.amount, ''],
      ['Claims waiting for check (now)', p.waiting.count, p.waiting.amount, ''],
      ['Claims approved, not yet repaid (now)', p.approved.count, p.approved.amount, ''],
      ['Open petty cash (now)', p.open.count, p.open.amount, 'Given and not signed off yet'],
      ['Money in staff hands (now)', p.inHand.count, p.inHand.amount, ''],
      ['To be returned at sign-off (now)', p.toReturn.count, p.toReturn.amount, ''],
      head('RECEIVABLES'),
      ['Unpaid invoices (now)', '', num(receivable), 'See the Receivables sheet'],
    ],
  };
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
