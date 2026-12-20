// PDF: the printable document template (src/pdfTemplate.js), the salary slip
// lines (src/lib/salarySlip.js) and the full documents from src/lib/print.js,
// rendered into a fake browser window and checked as HTML.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fakeBrowser } from './helpers.mjs';
import * as pdf from '../../src/pdfTemplate.js';
import { salarySlipLines } from '../../src/lib/salarySlip.js';
// Imported after helpers.mjs has stubbed the React dialog that print.js uses.
const { printRecordDocument, printReport } = await import('../../src/lib/print.js');

const text = html => html.replace(/<style>.*?<\/style>/s, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');

beforeEach(() => { globalThis.__alerts.length = 0; });

test('escaping and formatting helpers', () => {
  assert.equal(pdf.esc('<b>"A" & \'B\'</b>'), '&lt;b&gt;&quot;A&quot; &amp; &#39;B&#39;&lt;/b&gt;');
  assert.equal(pdf.escLines('a\nb'), 'a<br>b');
  assert.equal(pdf.amount('MMK 1,234,567.5'), '1,234,567.5');
  assert.equal(pdf.formatDate('2026-11-05'), '05-Nov-26');
  assert.equal(pdf.formatDate(''), '');
  assert.equal(pdf.formatDate('not a date'), 'not a date');
});

test('kv skips empty values unless keep is set', () => {
  const html = pdf.kv([['Name', 'Ko Ko', { strong: true }], ['Empty', ''], ['Kept', '', { keep: true }]]);
  assert.match(html, /Name/);
  assert.doesNotMatch(html, /Empty/);
  assert.match(html, /Kept/);
});

test('itemsTable numbers rows and formats totals', () => {
  const html = pdf.itemsTable([{ description: 'Generator <service>', qty: 2, unit: 'pcs', unit_price: 1500, amount: 3000 }], [['Total', 3000, 'total']]);
  assert.match(html, /<td class="idx">1<\/td>/);
  assert.match(html, /Generator &lt;service&gt;/);
  assert.match(html, /<td class="num">1,500<\/td><td class="num">3,000<\/td>/);
  assert.match(html, /<tr class="total">.*Total.*3,000/);
});

test('gridTable right-aligns number columns and shows an empty message', () => {
  const html = pdf.gridTable(['Name', 'Amount'], [['A', '1,000'], ['B', 'MMK 2,000']]);
  assert.match(html, /<th class="num">Amount<\/th>/);
  assert.match(pdf.gridTable(['A'], [], 'Nothing here'), /Nothing here/);
});

test('salary slip lines: OT bonus, other bonus, loan and other deductions', () => {
  const slip = salarySlipLines({ basic_salary: 500000, ot_hours: 7, ot_bonus: 14000, allowances: 20000, loan_deduction: 50000, deductions: 4000 });
  assert.deepEqual(slip.lines.map(l => [l.description, l.amount]), [
    ['Basic Salary', 500000],
    ['OT Bonus (7 h)', 14000],
    ['Other Bonus / Allowances', 20000],
    ['Less: Staff Loan Deduction', -50000],
    ['Less: Other Deductions', -4000],
  ]);
  assert.equal(slip.net, 480000, 'net = basic + OT + bonus - loan - deductions (same as the database)');
  assert.equal(slip.matches, true);
  assert.equal(salarySlipLines({ basic_salary: 'MMK 300,000', net_pay_value: 300000 }).lines.length, 1, 'zero lines are left out');
  assert.equal(salarySlipLines({ basic_salary: 100, deductions: 500 }).net, 0, 'net never goes negative');
  const stored = salarySlipLines({ basic_salary: 100, net_pay_value: 90 });
  assert.equal(stored.net, 90, 'the stored net pay wins');
  assert.equal(stored.matches, false, 'and a mismatch is reported');
});

test('openDocument writes a full page and prints it', async () => {
  const opened = fakeBrowser();
  pdf.openDocument({ title: 'Doc <1>', body: '<p>Body</p>', landscape: true });
  const [win] = opened;
  assert.match(win.html, /^<!doctype html>/);
  assert.match(win.html, /<title>Doc &lt;1&gt;<\/title>/);
  assert.match(win.html, /size:A4 landscape/);
  assert.match(win.html, /https:\/\/erp\.example\.test\/tsg-mark\.png/, 'letterhead logo');
  assert.match(win.html, /TSG POWER/);
  assert.match(win.html, /<p>Body<\/p>/);
  await new Promise(resolve => setTimeout(resolve, 350));
  assert.equal(win.printed, 1, 'the print dialog opens');
});

test('openDocument asks to allow pop-ups when blocked', () => {
  fakeBrowser({ blockPopups: true });
  assert.throws(() => pdf.openDocument({ title: 'x', body: '' }), /Allow pop-ups/);
});

test('salary slip PDF shows OT bonus, loan deduction and net pay', async () => {
  const opened = fakeBrowser();
  const record = {
    staff_name: 'Nyein Phyo', salary_month: '2026-11', voucher_no: 'SAL-NP-Nov-001', paid_on: '2026-11-30', payment_method: 'Bank Transfer',
    basic_salary: 500000, ot_hours: 7, ot_bonus: 14000, allowances: 20000, loan_deduction: 50000, deductions: 4000, net_pay_value: 480000,
  };
  await printRecordDocument('salary', Object.assign(['SAL-NP-Nov-001', 'Nyein Phyo', '2026-11', 'MMK 480,000'], { _record: record }), ['Voucher', 'Staff', 'Month', 'Net pay']);
  assert.equal(globalThis.__alerts.length, 0, globalThis.__alerts.join());
  const page = text(opened[0].html);
  assert.match(page, /SALARY SLIP/);
  assert.match(page, /Nyein Phyo/);
  assert.match(page, /November 2026/);
  assert.match(page, /SAL-NP-Nov-001/);
  assert.match(page, /Basic Salary 500,000/);
  assert.match(page, /OT Bonus \(7 h\) 14,000/);
  assert.match(page, /Other Bonus \/ Allowances 20,000/);
  assert.match(page, /Less: Staff Loan Deduction -50,000/);
  assert.match(page, /Less: Other Deductions -4,000/);
  assert.match(page, /Net Pay 480,000/);
});

test('invoice PDF uses the invoice number, dates and amounts', async () => {
  const opened = fakeBrowser();
  const record = {
    invoice_number: 'TI-TA-Nov-001', customer_name: 'ACME Co.', invoice_date: '2026-11-05', due_date: '2026-11-19',
    job_number: 'TSG-NP-Nov-001', total: 3000000, amount: 3000000,
  };
  await printRecordDocument('invoices', Object.assign(['TI-TA-Nov-001', 'ACME Co.'], { _record: record }), ['Invoice', 'Customer']);
  assert.equal(globalThis.__alerts.length, 0, globalThis.__alerts.join());
  const page = text(opened[0].html);
  assert.match(page, /TI-TA-Nov-001/);
  assert.match(page, /ACME Co\./);
  assert.match(page, /05-Nov-26/);
});

test('table report PDF lists rows with formatted dates', async () => {
  const opened = fakeBrowser();
  await printReport('leave_report', ['Staff', 'From', 'Days'], [['Staff One', '2026-11-03', '2'], ['Nyein Phyo', '2026-11-10', '1']], []);
  const page = text(opened[0].html);
  assert.match(page, /LEAVE REPORT/);
  assert.match(page, /Records: 2/);
  assert.match(page, /Staff One 03-Nov-26 2/);
});

test('blocked pop-up shows a message instead of crashing', async () => {
  fakeBrowser({ blockPopups: true });
  await printRecordDocument('salary', Object.assign([], { _record: { basic_salary: 1 } }), []);
  assert.match(globalThis.__alerts[0], /Allow pop-ups/);
});

test('bank accounts print on invoices and quotations, always the latest saved ones', async () => {
  const { COMPANY_DEFAULTS, applyCompany, setCompanyLoader } = await import('../../src/lib/company.js');
  const print = async module => {
    const opened = fakeBrowser();
    await printRecordDocument(module, Object.assign(['N-1', 'ACME'], { _record: { total: 100 } }), ['No', 'Customer']);
    return opened[0] && text(opened[0].html);
  };
  const account = number => ({ ...COMPANY_DEFAULTS, bankAccounts: [{ bank: 'KBZ', type: 'Special', account: number, name: 'TSG' }] });
  let saved = '111';
  let online = true;
  setCompanyLoader(async () => { if (!online) throw new Error('offline'); return applyCompany(account(saved)); });
  assert.match(await print('invoices'), /Banking Payment.*111/);
  saved = '222';   // changed on another computer
  for (const module of ['invoices', 'income', 'quotations']) assert.match(await print(module), /Banking Payment.*222/, module);
  online = false;
  assert.match(await print('invoices'), /222/, 'without a connection the last details read are used');
  setCompanyLoader(async () => { throw new Error('offline'); });
  globalThis.__alerts.length = 0;
  assert.equal(await print('invoices'), undefined, 'never prints the built-in accounts');
  assert.match(globalThis.__alerts[0], /bank details/);
  setCompanyLoader(null);
  applyCompany(COMPANY_DEFAULTS);
});
