// Excel: the workbook writer (src/excel.js) and the cash board sheets
// (master data + advance sheets) that go into "Excel · month" / "Excel · year".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzip, sheetNames, cells } from './helpers.mjs';
import { buildXlsx, guessColumnType } from '../../src/excel.js';
import { masterDataSheets, cashBookSheets, advanceMonthSheets, advanceYearSheets, advanceYearTotals, groupSum, isSettled, classify, pettyCashInPeriod, pettyCashTotals, pettyCashSheets, summarySheet } from '../../src/lib/financeSheets.js';

const serial = iso => (Date.UTC(...iso.split('-').map((v, i) => (i === 1 ? v - 1 : +v))) - Date.UTC(1899, 11, 30)) / 86400000;

// Business example from the requirements: advance 1,000,000; fuel 500,000 +
// tip 500,000 + lunch 300,000 approved = 1,300,000; company pays 300,000 extra -> balance 0.
const advances = [
  { staff: 'Nyein Phyo', number: 'ADV-NP-Nov-001', date: '2026-11-03', payment_method: 'Cash', job_order: 'TSG-NP-Nov-001', purpose: 'Site visit', amount: 1000000,
    submitted: 1300000, approved: 1300000, returned: 0, company_pays: 300000, reimbursed: 300000, balance: 0, status: 'Settled' },
  { staff: 'Nyein Phyo', number: 'ADV-NP-Nov-002', date: '2026-11-20', job_order: '', purpose: 'Parts', amount: 500000,
    submitted: 200000, approved: 200000, returned: 0, company_pays: 0, reimbursed: 0, balance: 300000, status: 'Open' },
  { staff: 'Staff One', number: 'ADV-SO-Dec-001', date: '2026-12-01', job_order: 'TSG-SO-Dec-001', purpose: 'Fuel', amount: 100000,
    submitted: 150000, approved: 150000, returned: 0, company_pays: 50000, reimbursed: 0, balance: -50000, status: 'Open' },
];

const book = {
  from: '2026-11-01', to: '2026-11-30', opening: 2000000,
  rows: [
    { date: '2026-11-03', reference: 'ADV-NP-Nov-001', type: 'Staff advance', description: 'Site visit', party: 'Nyein Phyo', job_order: 'TSG-NP-Nov-001', method: 'Cash', debit: 0, credit: 1000000 },
    { date: '2026-11-10', reference: 'OR-TA-Nov-001', type: 'Invoice payment', description: 'TI-TA-Nov-001', party: 'ACME', method: 'Bank Transfer', bank: 'KBZ', bank_reference: 'SLIP-77', team_leader: 'Nyein Phyo', remarks: 'Part payment', debit: 3000000, credit: 0 },
    { date: '2026-11-25', reference: 'ADV-NP-Nov-001', type: 'Advance reimbursement', party: 'Nyein Phyo', method: 'Cash', debit: 0, credit: 300000 },
  ],
};

test('workbook is a valid ZIP with the expected parts and sheet names', async () => {
  const files = await unzip(buildXlsx([
    { name: 'Summary', columns: [{ header: 'A' }], rows: [['x']] },
    { name: 'Summary', columns: [{ header: 'A' }], rows: [] },
    { name: 'Bad/name:with*chars?[too long for excel sheet]', columns: [{ header: 'A' }], rows: [] },
  ]));
  for (const part of ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet3.xml']) {
    assert.ok(files[part], `missing ${part}`);
  }
  const names = sheetNames(files);
  assert.equal(names[0], 'Summary');
  assert.equal(names[1], 'Summary (2)', 'duplicate sheet names get a suffix');
  assert.ok(names[2].length <= 31 && !/[\\/?*[\]:]/.test(names[2]), 'sheet names follow Excel rules');
});

test('cells: numbers, dates, text, header, autofilter, frozen pane and SUM totals', async () => {
  const files = await unzip(buildXlsx([{
    name: 'Data', title: 'Report', subtitle: 'Sub',
    columns: [{ header: 'Name' }, { header: 'Date', type: 'date' }, { header: 'Amount', type: 'number' }, { header: 'Phone' }],
    rows: [['A & B <x>', '2026-11-01', 'MMK 1,500', '0912345'], ['C', '2026-11-30', 2500.5, '']],
    totals: { label: 'Total', columns: [2] },
  }]));
  const sheet = files['xl/worksheets/sheet1.xml'];
  const c = cells(sheet);
  assert.equal(c.A1, 'Report');
  assert.equal(c.A2, 'Sub');
  assert.equal(c.A4, 'Name', 'header row after title, subtitle and a blank row');
  assert.equal(c.A5, 'A & B <x>', 'text is escaped and read back unchanged');
  assert.equal(c.B5, serial('2026-11-01'), 'dates are Excel serial numbers');
  assert.equal(c.C5, 1500, '"MMK 1,500" becomes the number 1500');
  assert.equal(c.D5, '0912345', 'phone numbers stay text (leading zero kept)');
  assert.equal(c.C6, 2500.5);
  assert.equal(c.A7, 'Total');
  assert.equal(c.C7, '=SUM(C5:C6)');
  assert.equal(c['C7:value'], 4000.5, 'cached total so viewers without recalculation show it');
  assert.match(sheet, /<autoFilter ref="A4:D6"\/>/);
  assert.match(sheet, /ySplit="4" topLeftCell="A5"[^>]*state="frozen"/);
  assert.match(files['xl/workbook.xml'], /_xlnm\._FilterDatabase" localSheetId="0" hidden="1">'Data'!\$A\$4:\$D\$6/);
});

test('empty sheet has no autofilter and no totals row', async () => {
  const files = await unzip(buildXlsx([{ name: 'Empty', columns: [{ header: 'X', type: 'number' }], rows: [], totals: { columns: [0] } }]));
  assert.doesNotMatch(files['xl/worksheets/sheet1.xml'], /autoFilter|<f>/);
});

test('guessColumnType keeps identifiers as text', () => {
  assert.equal(guessColumnType('Invoice no.', ['00012', '00013']), 'text');
  assert.equal(guessColumnType('Phone', ['0912345']), 'text');
  assert.equal(guessColumnType('Invoice date', ['2026-11-01']), 'date');
});

test('master data: one flat table with nature, category, month and running balance', () => {
  const sheets = masterDataSheets(book, 'November 2026');
  assert.deepEqual(sheets.map(sheet => sheet.name), ['Master data', 'By category', 'By type', 'By job order', 'By job type', 'By bank', 'By month']);
  const [master, byCategory, byType] = sheets;
  assert.equal(master.table, true, 'an Excel table (filters, PivotTable source)');
  assert.equal(master.rows.length, 3, 'no opening row inside the data: it is in the subtitle');
  assert.deepEqual(master.columns.map(c => c.header).slice(0, 7), ['Date', 'Year', 'Month', 'Reference no.', 'Transaction type', 'Nature', 'Category']);
  assert.deepEqual(master.rows.map(r => r[19]), [1000000, 4000000, 3700000], 'balance = opening + cash in - cash out');
  assert.deepEqual(master.rows[1].slice(0, 7), ['2026-11-10', '2026', '2026-11', 'OR-TA-Nov-001', 'Invoice payment', 'Income', 'Invoice payment']);
  assert.deepEqual(master.rows[0].slice(5, 7), ['Staff advance', 'Staff advance'], 'an advance is not an expense');
  assert.equal(master.rows[1][13], 'KBZ', 'bank name');
  assert.equal(master.rows[1][11], 'Nyein Phyo', 'team leader');
  assert.equal(master.rows[1][15], 'Part payment', 'remarks');
  assert.deepEqual(master.rows[1].slice(16, 19), [3000000, 0, 3000000], 'cash in, cash out, net');
  assert.match(master.subtitle, /Opening 2,000,000 · Closing 3,700,000/);
  assert.deepEqual(master.totals.columns, [16, 17, 18]);
  assert.deepEqual(byCategory.rows, [['Income', 'Invoice payment', 1, 3000000, 0, 3000000], ['Staff advance', 'Advance reimbursement', 1, 0, 300000, -300000], ['Staff advance', 'Staff advance', 1, 0, 1000000, -1000000]]);
  assert.deepEqual(byType.rows.find(r => r[0] === 'Staff advance'), ['Staff advance', 1, 0, 1000000, -1000000]);
  assert.deepEqual(sheets[5].rows.map(r => [r[0], r[4]]), [['Cash', -1300000], ['KBZ', 3000000]], 'by bank: empty bank = cash');
  assert.deepEqual(sheets[6].rows, [['2026-11', 3000000, 0, 3000000, 3000000, 1300000, 1700000, 3700000]], 'profit leaves advances out; net cash does not');
});

test('nature and category: petty cash floats are not income or expense, claims are expenses', () => {
  assert.deepEqual(classify({ type: 'Petty cash given', credit: 3000000 }), { nature: 'Petty cash float', category: 'Given to staff' });
  assert.deepEqual(classify({ type: 'Petty cash returned', debit: 2500000 }), { nature: 'Petty cash float', category: 'Returned by staff' });
  assert.deepEqual(classify({ type: 'Petty cash · Parts', credit: 500000 }), { nature: 'Expense', category: 'Parts' });
  assert.deepEqual(classify({ type: 'Expense · Fuel', credit: 1 }), { nature: 'Expense', category: 'Fuel' });
  assert.deepEqual(classify({ type: 'Staff loan', credit: 1 }), { nature: 'Staff loan', category: 'Staff loan' });
  assert.deepEqual(classify({ type: 'Customer receipt', debit: 1 }), { nature: 'Income', category: 'Customer receipt' });
  assert.deepEqual(classify({ type: 'Cash payment', credit: 1 }), { nature: 'Expense', category: 'Cash payment' });
});

test('income and expense hold profit and loss lines; the cash book holds every line', () => {
  const [income, expense, cash] = cashBookSheets(book, 'November 2026', 'sub');
  assert.deepEqual(income.columns.map(c => c.header).slice(7, 11), ['Payment method', 'Bank', 'Bank / slip ref.', 'Amount']);
  assert.deepEqual(income.rows, [['2026-11-10', 'OR-TA-Nov-001', 'Invoice payment', 'Invoice payment', '', 'ACME', 'TI-TA-Nov-001', 'Bank Transfer', 'KBZ', 'SLIP-77', 3000000]]);
  assert.equal(expense.rows.length, 0, 'advances are money moved to staff, not expense');
  assert.equal(income.table && expense.table, true);
  assert.equal(cash.rows[0][13], 2000000, 'opening balance');
  assert.deepEqual(cash.rows.slice(1).map(r => [r[10], r[13]]), [['Staff advance', 1000000], ['Income', 4000000], ['Staff advance', 3700000]]);
  assert.match(cash.subtitle, /Opening balance 2,000,000 · Closing balance 3,700,000/);
  const [noMethod] = cashBookSheets({ opening: 0, rows: [{ date: '2026-11-01', type: 'Other income', debit: 5 }] }, 'x');
  assert.equal(noMethod.rows[0][7], 'Not recorded');
});

test('master data with no transactions keeps the opening balance', () => {
  const [master] = masterDataSheets({ from: '2026-12-01', opening: 500, rows: [] }, 'December 2026');
  assert.equal(master.rows.length, 0);
  assert.match(master.subtitle, /Opening 500 · Closing 500/);
});

// The petty cash example: 3,000,000 given; 500,000 claimed, approved and repaid;
// 200,000 claimed and settled at sign-off; 100,000 waiting on a second float.
const floats = [
  { id: 'p1', number: 'PC-1', staff_name: 'Ko Aung', issue_date: '2026-12-01', purpose: 'Site', job_number: 'TSG-1', approved_amount: 3000000, claims: 2, waiting: 0,
    submitted: 0, approved_unpaid: 0, repaid: 700000, in_hand: 0, to_return: 0, returned_amount: 2300000, returned_on: '2026-12-20', status: 'Closed', method: 'Cash' },
  { id: 'p2', number: 'PC-2', staff_name: 'Ko Aung', issue_date: '2026-12-10', purpose: 'Office', approved_amount: 1000000, claims: 1, waiting: 1,
    submitted: 100000, approved_unpaid: 0, repaid: 0, in_hand: 900000, to_return: 1000000, status: 'Open', method: 'Bank Transfer', bank_name: 'KBZ' },
  { id: 'p3', number: 'PC-0', staff_name: 'Old', issue_date: '2026-10-01', approved_amount: 50, status: 'Closed', returned_on: '2026-10-05', returned_amount: 50 },
];
const claims = [
  { number: 'PCC-1', petty_cash_id: 'p1', petty_cash_number: 'PC-1', staff_name: 'Ko Aung', claim_date: '2026-12-03', job_purpose: 'Job expense', expense_type: 'Parts', amount: 500000, status: 'Repaid', repaid_on: '2026-12-05', settled_on_close: false, vouchers: ['a.jpg'] },
  { number: 'PCC-2', petty_cash_id: 'p1', petty_cash_number: 'PC-1', staff_name: 'Ko Aung', claim_date: '2026-12-15', job_purpose: 'Other', purpose_other: 'Parking', expense_type: 'Tip money', amount: 200000, status: 'Repaid', repaid_on: '2026-12-20', settled_on_close: true, vouchers: [] },
  { number: 'PCC-3', petty_cash_id: 'p2', petty_cash_number: 'PC-2', staff_name: 'Ko Aung', claim_date: '2026-12-11', job_purpose: 'Office expense', expense_type: 'Parts', amount: 100000, status: 'Submitted' },
  { number: 'PCC-4', petty_cash_id: 'p2', staff_name: 'Ko Aung', claim_date: '2026-12-12', job_purpose: 'Office expense', expense_type: 'Repair', amount: 9, status: 'Rejected' },
];

test('petty cash figures for a period', () => {
  const t = pettyCashTotals(floats, claims, '2026-12-01', '2026-12-31');
  assert.deepEqual(t.given, { count: 2, amount: 4000000 });
  assert.deepEqual(t.returned, { count: 1, amount: 2300000 });
  assert.deepEqual(t.repaid, { count: 1, amount: 500000 }, 'repaid in cash');
  assert.deepEqual(t.settled, { count: 1, amount: 200000 }, 'settled at sign-off');
  assert.deepEqual(t.spent, { count: 2, amount: 700000 });
  assert.deepEqual(t.waiting, { count: 1, amount: 100000 });
  assert.deepEqual(t.inHand, { count: 1, amount: 900000 });
  assert.deepEqual(t.toReturn, { count: 1, amount: 1000000 });
  const scope = pettyCashInPeriod(floats, claims, '2026-12-01', '2026-12-31');
  assert.deepEqual(scope.floats.map(f => f.number), ['PC-1', 'PC-2'], 'October float left out');
});

test('petty cash sheets: floats, claims, per staff and spending by type', () => {
  const [pc, pcc, byStaff, spending] = pettyCashSheets(floats, claims, '2026-12-01', '2026-12-31', 'December 2026');
  assert.deepEqual([pc.name, pcc.name, byStaff.name, spending.name], ['Petty cash', 'Petty cash claims', 'Petty cash by staff', 'Petty cash spending']);
  assert.equal(pc.table && pcc.table, true);
  assert.deepEqual(pc.rows[0].slice(0, 7), ['PC-1', 'Ko Aung', '2026-12-01', '2026-12', 'Site', 'TSG-1', 3000000]);
  assert.equal(pc.rows[0][12], 700000, 'claimed total');
  assert.equal(pc.rows[1][13], 900000, 'in hand');
  assert.equal(pcc.rows.length, 4);
  assert.equal(pcc.rows[1][5], 'Other: Parking');
  assert.equal(pcc.rows[1][16], 'Yes', 'settled at sign-off');
  assert.deepEqual(byStaff.rows, [['Ko Aung', 2, 4000000, 700000, 100000, 900000, 1000000, 2300000]]);
  assert.deepEqual(spending.rows, [['Parts', 'Job expense', 1, 500000, 0], ['Parts', 'Office expense', 1, 0, 100000], ['Tip money', 'Other', 1, 200000, 0]], 'rejected claims left out');
});

test('summary sheet: cash, profit, money moved to staff and petty cash', () => {
  const pcBook = { from: '2026-12-01', to: '2026-12-31', opening: 10000000, rows: [
    { date: '2026-12-01', type: 'Petty cash given', debit: 0, credit: 3000000 },
    { date: '2026-12-02', type: 'Customer receipt', debit: 5000000, credit: 0 },
    { date: '2026-12-05', type: 'Petty cash · Parts', debit: 0, credit: 500000 },
    { date: '2026-12-20', type: 'Petty cash returned', debit: 2300000, credit: 0 },
  ] };
  const sheet = summarySheet({ book: pcBook, label: 'December 2026', floats, claims, from: '2026-12-01', to: '2026-12-31', receivable: 42 });
  const value = item => sheet.rows.find(r => r[0] === item)?.[2];
  assert.equal(sheet.name, 'Summary');
  assert.equal(value('Opening balance'), 10000000);
  assert.equal(value('Closing balance'), 13800000);
  assert.equal(value('Income'), 5000000);
  assert.equal(value('Expense'), 500000, 'the petty cash given is not an expense');
  assert.equal(value('Profit (income − expense)'), 4500000);
  assert.equal(value('Petty cash given − returned'), 700000);
  assert.equal(value('Petty cash spent, settled at sign-off'), 200000);
  assert.equal(value('Unpaid invoices (now)'), 42);
});

test('an Excel table: table part, structured totals that follow the filter, unique headers', async () => {
  const files = await unzip(buildXlsx([
    { name: 'Master data', title: 'T', table: true, columns: [{ header: 'Name' }, { header: 'Cash in', type: 'number' }, { header: 'Name' }], rows: [['a', 5, 'x'], ['b', 7, 'y']], totals: { label: 'Total', columns: [1] } },
    { name: 'Plain', columns: [{ header: 'A' }], rows: [['z']] },
    { name: 'Master-data!', table: true, columns: [{ header: 'A' }], rows: [['q']] },
  ]));
  const table = files['xl/tables/table1.xml'];
  assert.ok(table, 'table part');
  assert.match(table, /name="tblMasterdata" displayName="tblMasterdata" ref="A3:C6" totalsRowCount="1"/);
  assert.match(table, /<autoFilter ref="A3:C5"\/>/);
  assert.match(table, /name="Name" totalsRowLabel="Total"\/><tableColumn id="2" name="Cash in" totalsRowFunction="sum"\/><tableColumn id="3" name="Name 2"\/>/);
  assert.match(files['xl/tables/table2.xml'], /name="tblMasterdata2"/, 'table names are unique');
  assert.match(files['xl/worksheets/_rels/sheet1.xml.rels'], /Target="..\/tables\/table1.xml"/);
  assert.match(files['xl/worksheets/_rels/sheet3.xml.rels'], /Target="..\/tables\/table2.xml"/);
  assert.match(files['[Content_Types].xml'], /\/xl\/tables\/table1.xml" ContentType="application\/vnd.openxmlformats-officedocument.spreadsheetml.table\+xml"/);
  const sheet = files['xl/worksheets/sheet1.xml'];
  assert.match(sheet, /<tableParts count="1"><tablePart r:id="rId1"\/><\/tableParts>/);
  assert.doesNotMatch(sheet, /<autoFilter/, 'the table has its own filter');
  const c = cells(sheet);
  assert.equal(c.C3, 'Name 2', 'header cell matches the table column name');
  assert.equal(c.B6, '=SUBTOTAL(109,tblMasterdata[Cash in])');
  assert.equal(c['B6:value'], 12);
  assert.doesNotMatch(files['xl/workbook.xml'], /localSheetId="0" hidden="1"/, 'no sheet filter name for a table sheet');
  assert.match(files['xl/workbook.xml'], /_FilterDatabase" localSheetId="1"/, 'plain sheets keep their filter');
  assert.ok(!files['xl/worksheets/_rels/sheet2.xml.rels']);
});

test('advance totals follow the business rules', () => {
  assert.equal(isSettled({ status: 'Settled' }), true);
  assert.equal(isSettled({ status: 'Open', settled_at: '2026-11-30' }), true);
  const t = advanceYearTotals(advances);
  assert.deepEqual(t.given, { count: 3, amount: 1600000 });
  assert.deepEqual(t.settled, { count: 1, amount: 1000000 });
  assert.deepEqual(t.outstanding, { count: 1, amount: 300000 }, 'staff still return 300,000');
  assert.deepEqual(t.owedToStaff, { count: 1, amount: 50000 }, 'company still owes 50,000');
  assert.deepEqual(t.reimbursed, { count: 1, amount: 300000 });
  assert.equal(t.approved.amount, 1650000);
  // the worked example from the requirements ends at zero
  const example = advances[0];
  assert.equal(example.amount - example.approved - example.returned + example.reimbursed, 0);
});

test('advance month and year sheets', () => {
  const [month] = advanceMonthSheets(advances.slice(0, 2), 'November 2026');
  assert.equal(month.name, 'Advance sheet');
  assert.equal(month.columns[3].header, 'Payment method');
  assert.equal(month.rows[0][3], 'Cash');
  assert.equal(month.rows[1][3], 'Not recorded');
  assert.equal(month.rows[0][13], 'Settled');
  assert.equal(month.rows[1][12], 300000);
  const [summary, byStaff, all] = advanceYearSheets(advances, 2026);
  assert.deepEqual(summary.rows.map(r => r[0]).slice(0, 3), ['Total advances given', 'Total advances settled', 'Total outstanding advances (staff still return)']);
  assert.deepEqual(byStaff.rows.map(r => [r[0], r[1], r[2]]), [['Nyein Phyo', 'November 2026', 2], ['Staff One', 'December 2026', 1]]);
  assert.equal(byStaff.rows[0][7], 300000, 'outstanding ignores settled advances');
  assert.equal(all.rows.length, 3);
});

test('groupSum adds by key', () => {
  assert.deepEqual(groupSum([{ k: 'a', v: 1 }, { k: 'a', v: '2' }, { k: 'b', v: null }], r => r.k, ['v']),
    [{ key: 'a', count: 2, v: 3 }, { key: 'b', count: 1, v: 0 }]);
});

test('full month workbook (summary, master data, petty cash, old advances) writes and reads back', async () => {
  const [master, ...analysis] = masterDataSheets(book, 'November 2026');
  const sheets = [summarySheet({ book, label: 'November 2026', floats, claims, from: '2026-11-01', to: '2026-11-30' }), master, ...cashBookSheets(book, 'November 2026'), ...analysis,
    ...pettyCashSheets(floats, claims, '2026-11-01', '2026-11-30', 'November 2026'), ...advanceMonthSheets(advances.slice(0, 2), 'November 2026')];
  const files = await unzip(buildXlsx(sheets));
  assert.deepEqual(sheetNames(files), ['Summary', 'Master data', 'Income', 'Expense', 'Cash book', 'By category', 'By type', 'By job order', 'By job type', 'By bank', 'By month',
    'Petty cash', 'Petty cash claims', 'Petty cash by staff', 'Petty cash spending', 'Advance sheet']);
  const summary = cells(files['xl/worksheets/sheet1.xml']);
  assert.equal(summary.A3, 'Item');
  assert.equal(summary.A4, 'CASH AND BANK');
  const data = cells(files['xl/worksheets/sheet2.xml']);
  assert.equal(data.A4, 'Date');
  assert.equal(data.T5, 1000000, 'balance after the first line');
  assert.equal(data.T7, 3700000, 'closing balance');
  assert.equal(data.Q8, '=SUBTOTAL(109,tblMasterdata[Cash in])');
  assert.equal(data['Q8:value'], 3000000);
  assert.equal(data['R8:value'], 1300000);
  assert.ok(files['xl/tables/table1.xml'], 'master data is an Excel table');
  const income = cells(files['xl/worksheets/sheet3.xml']);
  assert.equal(income.H4, 'Payment method');
  assert.equal(income.H5, 'Bank Transfer');
  const advance = cells(files['xl/worksheets/sheet16.xml']);
  assert.equal(advance.D5, 'Cash', 'payment method column');
  assert.equal(advance['G7:value'], 1500000, 'advance amount total');
});
