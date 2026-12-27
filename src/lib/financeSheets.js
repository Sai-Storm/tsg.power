// Sheets for the cash board Excel workbooks (month and year): a summary, master
// data of every cash / bank transaction and petty cash. Pure functions (no
// network), so they can be unit tested; the figures come from the database
// function master_cash_book() and the petty cash lists.

import { historyColumn, historyColumns, historyRow } from './historyFields.js';
import { IMPORT_TARGETS } from './importSchemas.js';

const num = value => Number(value) || 0;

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
    { header: 'Reference', width: 17 }, { header: 'Type', width: 22 }, { header: 'Nature', width: 16 }, { header: 'Category', width: 20 },
    { header: 'Description', width: 34 }, { header: 'Party', width: 24 }, { header: 'Job order', width: 16 }, { header: 'Job type', width: 18 },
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
    { name: 'By month & bank', title: `By month & bank · ${label}`, table: true, pick: [0, 1],
      subtitle: 'Choose a month and a bank to see their money in and out. In Excel, use the filter buttons on Month and Bank. “Cash” is money without a bank.',
      columns: [{ header: 'Month', width: 9 }, { header: 'Bank', width: 18 }, { header: 'Date', type: 'date' }, { header: 'Reference', width: 17 },
        { header: 'Type', width: 22 }, { header: 'Nature', width: 16 }, { header: 'Category', width: 20 }, { header: 'Party', width: 24 },
        { header: 'Job order', width: 16 }, { header: 'Payment method', width: 15 }, { header: 'Bank / slip ref.', width: 16 }, { header: 'Description', width: 32 },
        { header: 'Cash in', type: 'number', width: 15 }, { header: 'Cash out', type: 'number', width: 15 }, { header: 'Net', type: 'number', width: 15 }],
      rows: rows.map((row, order) => ({ row, order, month: monthKey(row.date), bank: row.bank || 'Cash' }))
        .sort((x, y) => x.month.localeCompare(y.month) || x.bank.localeCompare(y.bank) || x.order - y.order)
        .map(({ row, month, bank }) => [month, bank, row.date, row.reference || '', row.type || '', row.nature, row.category, row.party || '', row.job_order || '',
          row.method || 'Not recorded', row.bank_reference || '', row.description || '', num(row.debit), num(row.credit), num(row.debit) - num(row.credit)]),
      totals: { label: 'Total', columns: [12, 13, 14] } },
  ];
}

/**
 * Income and Expense (profit and loss lines only, with the category) and the
 * Cash book (every line, with the running balance).
 */
export function cashBookSheets(book, label, subtitle = '') {
  const rows = bookLines(book);
  const opening = num(book?.opening);
  // The columns come from historyFields.js, so they are the same as the blank sheets for old data.
  const line = (module, row, extra) => historyRow(module, { date: row.date, reference: row.reference || '', category: row.category, income_type: row.category, job: row.job_order || '',
    party: row.party || '', paid_to: row.party || '', description: row.description || '', method: row.method || 'Not recorded', paid_by: row.method || 'Not recorded',
    bank: row.bank || '', bank_reference: row.bank_reference || '', ...extra });
  const income = rows.filter(row => row.nature === 'Income');
  const expense = rows.filter(row => row.nature === 'Expense');
  const closing = rows.length ? rows[rows.length - 1].balance : opening;
  const plain = value => Math.round(value).toLocaleString('en-US');
  const note = 'Petty cash given and returned, staff advances and loans are not income or expense: see the Cash book and Master data.';
  return [
    { name: 'Income', title: `Income · ${label}`, subtitle: subtitle ? `${subtitle} · ${note}` : note, table: true, columns: historyColumns('income'),
      rows: income.map(row => line('income', row, { amount: num(row.debit) - num(row.credit) })), totals: { label: 'Total income', columns: [historyColumn('income', 'amount')] } },
    { name: 'Expense', title: `Expense · ${label}`, subtitle: subtitle ? `${subtitle} · ${note}` : note, table: true, columns: historyColumns('expenses'),
      rows: expense.map(row => line('expenses', row, { amount: num(row.credit) - num(row.debit) })), totals: { label: 'Total expense', columns: [historyColumn('expenses', 'amount')] } },
    { name: 'Cash book', title: `Cash book · ${label}`, subtitle: `Opening balance ${plain(opening)} · Closing balance ${plain(closing)}`,
      columns: [...historyColumns('cash-bank'), { header: 'Balance', type: 'number' }, { header: 'Type', width: 22 }, { header: 'Nature', width: 16 }],
      rows: [[...historyRow('cash-bank', { description: 'Opening balance' }), opening, '', ''],
        ...rows.map(row => [...line('cash-bank', row, { cash_in: num(row.debit) || '', cash_out: num(row.credit) || '' }), row.balance, row.type || '', row.nature])],
      totals: { label: 'Total', columns: [historyColumn('cash-bank', 'cash_in'), historyColumn('cash-bank', 'cash_out')] } },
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

/**
 * Petty cash book: one line for each time money was given, spent or returned,
 * with the same columns as the blank sheet for old petty cash.
 */
export function pettyCashBookSheet(floats = [], claims = [], from = '', to = '9999-12-31', label = '') {
  const lines = [
    ...floats.filter(f => f.status !== 'Cancelled' && between(f.issue_date, from, to)).map(f => ({ order: 0, date: f.issue_date, voucher: (f.import_batch && f.reference) || f.number, entry: f.is_opening ? 'Opening balance' : 'Given',
      job: f.job_number, staff: f.staff_name, description: f.purpose, method: f.method, bank: f.bank_name, amount: num(f.approved_amount) })),
    ...claims.filter(c => SPENT.has(c.status) && between(c.claim_date, from, to)).map(c => ({ order: 1, date: c.claim_date, voucher: c.number, entry: 'Spent', expense_type: c.expense_type,
      job: c.job_number, staff: c.staff_name, description: c.description || c.purpose_other || c.job_purpose, amount: num(c.amount) })),
    ...floats.filter(f => f.status === 'Closed' && num(f.returned_amount) > 0 && between(f.returned_on, from, to)).map(f => ({ order: 2, date: f.returned_on, voucher: f.number, entry: 'Returned',
      job: f.job_number, staff: f.staff_name, description: f.close_note, method: f.return_method, amount: num(f.returned_amount) })),
  ].sort((x, y) => String(x.date).localeCompare(String(y.date)) || x.order - y.order);
  return { name: 'Petty cash book', title: `Petty cash book · ${label}`, table: true, subtitle: 'Every time petty cash was given, spent (approved claims) and returned. Same columns as the blank sheet for old petty cash.',
    columns: historyColumns('petty-cash'), rows: lines.map(line => historyRow('petty-cash', line)) };
}

// Columns of old invoices that are not known for this list of open invoices.
const RECEIVABLE_FIELDS = IMPORT_TARGETS.receivables.fields.filter(field => !['payment_terms', 'status', 'po_number', 'attention', 'note'].includes(field.key));
/** Open invoices, with the same columns as the blank sheet for old unpaid invoices. */
export function receivablesSheet(receivables = [], subtitle = '') {
  const value = { old_ref: 'number', job_id: 'job_number', customer_id: 'customer', date: 'date', due_date: 'due_date', original_amount: 'total', received: 'received', total: 'outstanding' };
  const at = key => RECEIVABLE_FIELDS.findIndex(field => field.key === key);
  return { name: 'Receivables', title: 'Accounts receivable (open invoices)', subtitle, table: true,
    columns: [...RECEIVABLE_FIELDS.map(field => ({ header: field.label, ...(field.type === 'number' || field.type === 'date' ? { type: field.type } : { width: field.key === 'customer_id' ? 28 : 16 }) })), { header: 'Days overdue', type: 'number', width: 13 }],
    rows: receivables.map(item => [...RECEIVABLE_FIELDS.map(field => (field.type === 'number' ? num(item[value[field.key]]) : item[value[field.key]] || '')), num(item.days_overdue)]),
    totals: { label: 'Total', columns: [at('original_amount'), at('received'), at('total')] } };
}

/** Petty cash book, petty cash, its claims, per staff member and spending by expense type. */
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
    pettyCashBookSheet(floats, claims, from, to, label),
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
      ...(nature('Staff advance') ? [['Staff advances (paid before petty cash)', '', nature('Staff advance'), 'Money paid out earlier, still in the cash book']] : []),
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
