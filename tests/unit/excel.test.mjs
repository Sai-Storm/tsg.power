// Excel: the workbook writer (src/excel.js) and the cash board sheets
// (master data + advance sheets) that go into "Excel · month" / "Excel · year".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzip, sheetNames, cells } from './helpers.mjs';
import { buildXlsx, guessColumnType } from '../../src/excel.js';
import { masterDataSheets, cashBookSheets, advanceMonthSheets, advanceYearSheets, advanceYearTotals, groupSum, isSettled } from '../../src/lib/financeSheets.js';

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

test('master data: running balance, opening row and totals', () => {
  const sheets = masterDataSheets(book, 'November 2026');
  assert.deepEqual(sheets.map(sheet => sheet.name), ['Master data', 'By type', 'By job type', 'By bank', 'By month'], 'no separate payment method sheet');
  assert.deepEqual(sheets[0].rows[2].slice(14), ['Income', '', '2026-11'], 'income / expense, job type and month for analysis');
  assert.deepEqual(sheets[3].rows.map(r => [r[0], r[4]]), [['Cash', -1300000], ['KBZ', 3000000]], 'by bank: empty bank = cash');
  const [master, byType] = sheets;
  assert.deepEqual(master.columns.map(c => c.header).slice(0, 3), ['Date', 'Reference no.', 'Transaction type']);
  assert.equal(master.rows.length, 4, 'opening row + 3 transactions');
  assert.equal(master.rows[0][2], 'Opening balance');
  assert.equal(master.rows[0][13], 2000000);
  assert.deepEqual(master.rows.slice(1).map(r => r[13]), [1000000, 4000000, 3700000], 'balance = opening + debit - credit');
  assert.equal(master.rows[2][7], 'KBZ', 'bank name');
  assert.equal(master.rows[2][9], 'Nyein Phyo', 'team leader');
  assert.equal(master.rows[2][10], 'Part payment', 'remarks');
  assert.match(master.subtitle, /Opening 2,000,000 · Closing 3,700,000/);
  assert.deepEqual(master.totals.columns, [11, 12]);
  const advanceRow = byType.rows.find(r => r[0] === 'Staff advance');
  assert.deepEqual(advanceRow, ['Staff advance', 1, 0, 1000000, -1000000]);
  assert.equal(master.rows[2][6], 'Bank Transfer', 'payment method is a column');
});

test('income, expense and cash book carry the payment method and bank on every line', () => {
  const [income, expense, cash] = cashBookSheets(book, 'November 2026', 'sub');
  assert.deepEqual(income.columns.map(c => c.header).slice(6, 10), ['Payment method', 'Bank', 'Bank / slip ref.', 'Amount']);
  assert.deepEqual(income.rows, [['2026-11-10', 'OR-TA-Nov-001', 'Invoice payment', '', 'ACME', 'TI-TA-Nov-001', 'Bank Transfer', 'KBZ', 'SLIP-77', 3000000]]);
  assert.deepEqual(expense.rows.map(r => [r[1], r[6], r[9]]), [['ADV-NP-Nov-001', 'Cash', 1000000], ['ADV-NP-Nov-001', 'Cash', 300000]]);
  assert.equal(cash.rows[0][11], 2000000, 'opening balance');
  assert.deepEqual(cash.rows.slice(1).map(r => r[11]), [1000000, 4000000, 3700000]);
  assert.match(cash.subtitle, /Opening balance 2,000,000 · Closing balance 3,700,000/);
  const [noMethod] = cashBookSheets({ opening: 0, rows: [{ date: '2026-11-01', debit: 5 }] }, 'x');
  assert.equal(noMethod.rows[0][6], 'Not recorded');
});

test('master data with no transactions keeps the opening balance', () => {
  const [master] = masterDataSheets({ from: '2026-12-01', opening: 500, rows: [] }, 'December 2026');
  assert.equal(master.rows.length, 1);
  assert.match(master.subtitle, /Closing 500/);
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

test('full month workbook (master data + advance sheet) writes and reads back', async () => {
  const sheets = [...cashBookSheets(book, 'November 2026'), ...masterDataSheets(book, 'November 2026'), ...advanceMonthSheets(advances.slice(0, 2), 'November 2026')];
  const files = await unzip(buildXlsx(sheets));
  assert.deepEqual(sheetNames(files), ['Income', 'Expense', 'Cash book', 'Master data', 'By type', 'By job type', 'By bank', 'By month', 'Advance sheet']);
  const income = cells(files['xl/worksheets/sheet1.xml']);
  assert.equal(income.G3, 'Payment method', 'header row (title, blank row, header)');
  assert.equal(income.G4, 'Bank Transfer');
  assert.equal(income['J5:value'], 3000000);
  const master = cells(files['xl/worksheets/sheet4.xml']);
  assert.equal(master.A4, 'Date');
  assert.equal(master.N5, 2000000, 'opening balance');
  assert.equal(master.N8, 3700000, 'closing balance');
  assert.equal(master.L9, '=SUM(L5:L8)');
  assert.equal(master['L9:value'], 3000000);
  assert.equal(master['M9:value'], 1300000);
  const advance = cells(files['xl/worksheets/sheet9.xml']);
  assert.equal(advance.D5, 'Cash', 'payment method column');
  assert.equal(advance['G7:value'], 1500000, 'advance amount total');
  assert.equal(advance['M7:value'], 300000, 'remaining balance total');
});
