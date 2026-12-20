// Leave / overtime / bonus / loan Excel sheets and the staff ID cards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzip, sheetNames, cells, fakeBrowser } from './helpers.mjs';
import { buildXlsx } from '../../src/excel.js';
import { bonusSheet, leaveSheet, loansSheet, otStatus, overtimeSheet } from '../../src/lib/hrSheets.js';
import { ID_CARD_SIZE, code39Svg, idCardHtml, idCardsDocument, idCardValidUntil, previewIdCards } from '../../src/lib/idCard.js';

const staff = { name: 'Staff One', short_name: 'SO' };
const overtime = [
  { number: 'OT-SO-Dec-001', staff, ot_date: '2026-12-10', start_time: '18:00:00', end_time: '21:00:00', hours: 3, submitted_hours: 3.5, reason: 'Repair', status: 'Recorded', decision_note: 'Left at 9 pm' },
  { number: 'OT-SO-Dec-002', staff, ot_date: '2026-12-11', start_time: '18:00:00', end_time: '20:00:00', hours: 2, submitted_hours: 2, reason: 'Waiting', status: 'Pending' },
  { number: 'OT-SO-Dec-003', staff, ot_date: '2026-12-12', start_time: '18:00:00', end_time: '19:00:00', hours: 1, submitted_hours: 1, reason: 'No', status: 'Removed', removed_reason: 'Not approved in advance' },
];

test('overtime sheet: only confirmed hours count', () => {
  const sheet = overtimeSheet(overtime, 'December 2026');
  assert.deepEqual(sheet.rows.map(r => [r[0], r[6], r[7], r[9]]), [
    ['OT-SO-Dec-001', 3.5, 3, 'Confirmed'],
    ['OT-SO-Dec-002', 2, 0, 'Waiting for confirmation'],
    ['OT-SO-Dec-003', 1, 0, 'Removed / not confirmed'],
  ]);
  assert.equal(sheet.rows[0][4], '18:00');
  assert.equal(sheet.rows[0][10], 'Left at 9 pm');
  assert.equal(sheet.rows[2][10], 'Not approved in advance');
  assert.equal(otStatus({ status: 'Pending' }), 'Waiting for confirmation');
});

test('leave sheet: only confirmed leave counts', () => {
  const sheet = leaveSheet([
    { number: 'LV-SO-Dec-001', staff, leave_type: 'Sick leave', start_date: '2026-12-01', end_date: '2026-12-02', days: '2.0', status: 'Recorded' },
    { number: 'LV-SO-Dec-002', staff, leave_type: 'Annual leave', start_date: '2026-12-05', end_date: '2026-12-05', days: '1.0', status: 'Removed', removed_reason: 'Wrong day' },
    { number: 'LV-SO-Dec-003', staff, leave_type: 'Annual leave', start_date: '2026-12-08', end_date: '2026-12-08', days: '1.0', status: 'Pending' },
  ], 'December 2026');
  assert.deepEqual(sheet.rows.map(r => r[6]), [2, 0, 0]);
  assert.deepEqual(sheet.rows.map(r => r[8]), ['Confirmed', 'Removed / not confirmed', 'Waiting for confirmation']);
  assert.equal(sheet.rows[1][9], 'Wrong day');
});

test('bonus and loan sheets', () => {
  const bonus = bonusSheet({ ot_rate: 2000, attendance_bonus: 30000, max_leave_days: 1, rows: [
    { staff: 'Staff One', short_name: 'SO', ot_hours: 7, ot_bonus: 14000, leave_days: 2, counted_leave_days: 2, attendance_eligible: false, attendance_bonus: 30000, total: 14000, salary_status: 'Draft' },
    { staff: 'Staff Two', short_name: 'ST', ot_hours: 0, ot_bonus: 0, leave_days: 0, counted_leave_days: 0, attendance_eligible: true, attendance_bonus: 30000, total: 30000 },
  ] }, '2026-12');
  assert.deepEqual(bonus.rows[0].slice(2), [7, 14000, 2, 2, 0, 14000, 'Draft'], 'no attendance bonus when not eligible');
  assert.equal(bonus.rows[1][8], 'Not prepared');
  assert.match(bonus.subtitle, /OT rate 2,000 per hour/);
  const loans = loansSheet([{ number: 'LN-SO-Dec-001', staff, date: '2026-12-02', amount: '100000', method: 'Bank Transfer', bank: { name: 'KBZ Bank' }, reason: 'Family' }]);
  assert.deepEqual(loans.rows[0], ['LN-SO-Dec-001', 'Staff One', '2026-12-02', 100000, 'Bank Transfer', 'KBZ Bank', 'Family']);
});

test('HR workbook writes and reads back with totals', async () => {
  const files = await unzip(buildXlsx([overtimeSheet(overtime, 'December 2026')]));
  assert.deepEqual(sheetNames(files), ['Overtime']);
  const c = cells(files['xl/worksheets/sheet1.xml']);
  assert.equal(c.H8, '=SUM(H5:H7)');
  assert.equal(c['H8:value'], 3, 'confirmed hours total');
  assert.equal(c['G8:value'], 6.5, 'registered hours total');
});

test('Code 39 barcode', () => {
  const svg = code39Svg('emp-001');
  assert.match(svg, /^<svg class="barcode"/);
  assert.match(svg, /aria-label="Barcode EMP-001"/);
  // start + 7 characters + stop = 9 characters x 5 bars
  assert.equal((svg.match(/<rect/g) || []).length, 9 * 5);
  assert.equal(code39Svg('A/B'), '', 'characters Code 39 cannot hold give no barcode');
  assert.equal(code39Svg(''), '');
});

test('ID card shows the official details and escapes text', () => {
  const html = idCardHtml({ name: 'Ko <Aung>', short_name: 'KA', employee_id: 'EMP-007', designation: 'Technician', phone: '09 111', blood_group: 'O+', emergency_contact: 'Daw Mya · 09 222', join_date: '2025-03-01' },
    { logoUrl: 'https://erp.example.test/tsg-mark.png', issued: '2026-12-16', validUntil: '2027-12-15' });
  for (const text of ['TSG POWER', 'STAFF ID CARD', 'Ko &lt;Aung&gt;', 'Technician', 'EMP-007', 'O+', 'Daw Mya · 09 222', '16-Dec-26', '15-Dec-27', '01-Mar-25', 'TSG Power Engineering Co.,Ltd.', 'ISSUED BY', 'If found please return to']) {
    assert.ok(html.includes(text), `missing ${text}`);
  }
  assert.match(html, /<svg class="barcode"/);
  assert.doesNotMatch(html, /Tin San|Service Manager/, 'no personal name on the card');
  assert.match(html, /class="photo">KA</, 'initials when there is no photo');
  assert.doesNotMatch(idCardHtml({ name: 'A' }), /Blood Group|Emergency Contact/, 'empty details are left out');
});

test('ID card document: one pair per staff member, default validity one year', () => {
  const doc = idCardsDocument([{ name: 'A One', employee_id: 'A1' }, { name: 'B Two', employee_id: 'B2', avatar: 'data:image/png;base64,AAAA' }], { issued: '2026-12-16' });
  assert.equal((doc.match(/class="pair"/g) || []).length, 2);
  assert.match(doc, /<title>Staff ID cards \(2\)<\/title>/);
  assert.match(doc, /15-Dec-27/);
  assert.match(doc, /<img src="data:image\/png;base64,AAAA"/);
  assert.deepEqual(ID_CARD_SIZE, { width: 85.6 * 2, height: 54 }, 'two credit-card halves');
  assert.match(doc, /width:171.2mm;height:54mm/);
  assert.equal(idCardValidUntil('2024-02-29'), '2025-02-28');
});

test('printing opens a window, and asks to allow pop-ups when blocked', () => {
  const opened = fakeBrowser();
  previewIdCards([{ name: 'A One', employee_id: 'A1' }], { issued: '2026-12-16' });
  assert.match(opened[0].html, /A One/);
  assert.match(opened[0].html, /https:\/\/erp\.example\.test\/tsg-mark\.png/);
  assert.throws(() => previewIdCards([]), /at least one/);
  fakeBrowser({ blockPopups: true });
  assert.throws(() => previewIdCards([{ name: 'A' }]), /Allow pop-ups/);
});

test('an issued card keeps the dates the admin set', () => {
  const doc = idCardsDocument([{ name: 'A One', employee_id: 'A1', issued_on: '2026-01-05', valid_until: '2026-07-04' }], { issued: '2026-12-16' });
  assert.match(doc, /05-Jan-26/);
  assert.match(doc, /04-Jul-26/);
  assert.doesNotMatch(doc, /16-Dec-26/);
});
