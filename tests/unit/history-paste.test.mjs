// Pasting old Excel rows into Historical records: every template, old templates and untidy sheets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fillRows, parseGrid, parseTsv } from '../../src/lib/gridPaste.js';
import { HISTORY_FIELDS, missingColumns } from '../../src/lib/historyFields.js';
import { IMPORT_TARGETS, toIsoDate } from '../../src/lib/importSchemas.js';

const templateHeader = field => field.label;
const MODULES = { ...IMPORT_TARGETS, ...HISTORY_FIELDS };
const keep = (field, raw) => String(raw ?? '').trim();
const blank = () => ({ id: 'x' });
const isFilled = row => Object.keys(row).some(key => key !== 'id' && row[key]);
const parse = (module, lines, options = {}) => parseGrid(lines.map(line => line.join('\t')).join('\r\n'), MODULES[module].fields, { pasteFields: MODULES[module].pasteFields, ...options });
const rowsOf = (module, lines) => fillRows([], parse(module, lines), null, keep, blank, isFilled, MODULES[module].combine).filter(isFilled).map(row => Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'id')));
const keysOf = parsed => parsed.columns.map(field => field?.key ?? null);
const valueFor = field => ({ date: '15-Jan-2024', number: '1,500' }[field.type] || (field.options?.[0] ?? 'Some words'));

test('the blank Excel sheet of every module pastes back into the same columns', () => {
  for (const [module, { fields, needs }] of Object.entries(MODULES)) {
    const parsed = parse(module, [fields.map(templateHeader), fields.map(valueFor), fields.map(valueFor)]);
    assert.deepEqual(keysOf(parsed), fields.map(field => field.key), module);
    assert.equal(parsed.body.length, 2, module);
    assert.deepEqual(parsed.leftOut, [], module);
    assert.deepEqual(missingColumns(fields, needs, keysOf(parsed)), [], module);
    // The same rows without the column names, and with the columns turned around.
    assert.deepEqual(keysOf(parse(module, [fields.map(valueFor)])), fields.map(field => field.key), `${module} without names`);
    const back = [...fields].reverse();
    assert.deepEqual(keysOf(parse(module, [back.map(templateHeader), back.map(valueFor)])), back.map(field => field.key), `${module} turned around`);
  }
});

test('sheets filled in with the earlier templates still go into the right columns', () => {
  const old = {
    income: [['Date received *', 'Amount *', 'Received in cash', 'Received in bank', 'Received from', 'Income type', 'Payment method', 'Bank name', 'Receipt / reference number', 'Job order number', 'Description', 'Status'],
      ['date', 'amount', 'amount_cash', 'amount_bank', 'party', 'income_type', 'method', 'bank', 'reference', 'job', 'description', null]],
    expenses: [['Expense date *', 'Category', 'Amount *', 'Description', 'Paid to / supplier', 'Job order number', 'Staff member', 'Office expense type', 'Paid by', 'Currency', 'Status'],
      ['date', 'category', 'amount', 'description', 'paid_to', 'job', null, null, 'paid_by', null, null]],
    'cash-bank': [['Transaction date *', 'Type', 'Amount *', 'Cash in', 'Cash out', 'Received from / paid to', 'Cash / bank account', 'Payment method', 'Bank name', 'Reference type', 'Reference number', 'Job order number', 'Description', 'Status'],
      ['date', 'type', 'amount', 'cash_in', 'cash_out', 'party', null, 'method', 'bank', 'category', 'reference', 'job', 'description', null]],
    'petty-cash': [['Date *', 'What happened', 'Staff member *', 'Amount *', 'Given to staff', 'Returned by staff', 'Spent', 'Expense type', 'Payment method', 'Bank name', 'Voucher / reference number', 'Job order number', 'Description', 'Status'],
      ['date', 'entry', 'staff', 'amount', 'amount_given', 'amount_returned', 'amount_spent', 'expense_type', 'method', 'bank', 'voucher', 'job', 'description', null]],
  };
  for (const [module, [headers, keys]] of Object.entries(old)) {
    assert.deepEqual(keysOf(parse(module, [headers, headers.map(() => 'x')])), keys, module);
  }
});

test('amounts split over several columns become the right rows', () => {
  assert.deepEqual(rowsOf('income', [['Date', 'Customer', 'Cash', 'Bank', 'Bank Name'], ['2025-01-01', 'A', '100', '', ''], ['2025-01-02', 'B', '', '200', 'KBZ'], ['2025-01-03', 'C', '5', '7', '']]), [
    { method: 'Cash', date: '2025-01-01', party: 'A', amount: '100' },
    { method: 'Bank Transfer', date: '2025-01-02', party: 'B', bank: 'KBZ', amount: '200' },
    { method: 'Cash', date: '2025-01-03', party: 'C', amount: '5' },
    { method: 'Bank Transfer', date: '2025-01-03', party: 'C', amount: '7' },
  ]);
  assert.deepEqual(keysOf(parse('income', [['Date', 'Amount', 'Bank'], ['2025-01-01', '100', '0123456789012']])), ['date', 'amount', 'bank'], 'an account number is the bank');
  assert.deepEqual(rowsOf('petty-cash', [['Date', 'Staff', 'Given', 'Spent', 'Returned'], ['2025-01-01', 'Ko Aung', '100', '', ''], ['2025-01-02', 'Ko Aung', '', '60', ''], ['2025-01-03', 'Ko Aung', '', '', '40']]).map(row => [row.entry, row.amount]),
    [['Given', '100'], ['Spent', '60'], ['Returned', '40']]);
  assert.deepEqual(rowsOf('cash-bank', [['Date', 'Type', 'Amount'], ['2025-01-01', 'Receipt', '100'], ['2025-01-02', 'Payment', '60'], ['2025-01-03', 'Transfer', '5']]).map(row => [row.cash_in, row.cash_out]),
    [['100', undefined], [undefined, '60'], [undefined, undefined]], 'an unknown type is never guessed');
});

test('titles, line numbers, totals, repeated headings and balances do not become records', () => {
  const head = ['Sr', 'Date', 'Voucher No', 'Particulars', 'Customer / Payee', 'Cash In', 'Cash Out', 'Balance'];
  const parsed = parse('cash-bank', [['TSG POWER ENGINEERING'], ['Cash Book - January 2025'], [], head,
    ['1', '3-Jan-25', 'RV-001', 'Service', 'Sweety Home', '500,000', '', '1,500,000'], ['2', '5-Jan-25', 'PV-001', 'Diesel', 'Shell', '', '120,000', '1,380,000'],
    head, ['3', '6-Jan-25', 'PV-002', 'Lunch', 'Shop', '', '5,000', '1,375,000'], ['', '', '', 'Total', '', '500,000', '125,000', '']]);
  assert.deepEqual(keysOf(parsed), [null, 'date', 'reference', 'description', 'party', 'cash_in', 'cash_out', null]);
  assert.equal(parsed.body.length, 3);
  assert.equal(parsed.removed, 2);
  assert.deepEqual(parsed.leftOut, ['Sr', 'Balance']);
  assert.equal(keysOf(parse('income', [['No', 'Date', 'Amount'], ['1', '2025-01-01', '10'], ['2', '2025-01-02', '20']]))[0], null, 'No = 1, 2 is a line number');
  assert.equal(keysOf(parse('income', [['No', 'Date', 'Amount'], ['RV-9', '2025-01-01', '10'], ['RV-3', '2025-01-02', '20']]))[0], 'reference');
  assert.equal(parse('customers', [['Customer', 'Phone'], ['Total Energies', '09 1'], ['Total', '']]).body.length, 1, 'a customer called Total Energies stays');
});

test('two-row headings and cells with line breaks', () => {
  const parsed = parse('income', [['Date', 'Customer', 'Amount Received', '', 'Bank Name'], ['', '', 'Cash', 'Bank', ''], ['2024-03-15', 'Sweety Home', '300000', '', ''], ['2024-03-16', 'ACME', '', '750000', 'KBZ']]);
  assert.deepEqual(keysOf(parsed), ['date', 'party', 'amount_cash', 'amount_bank', 'bank']);
  assert.equal(parsed.body.length, 2);
  assert.deepEqual(parseTsv('a\t"line 1\nline ""2"""\tc\r\n5" pipe\t"x\ty\n'), [['a', 'line 1\nline "2"', 'c'], ['5" pipe', '"x', 'y']]);
});

test('a paste without names is only accepted when the values fit the columns', () => {
  const good = parse('income', [['2025-01-01', 'RV-1', 'Service income', '', 'ACME', 'Repair', 'Cash', '', '', '500']]);
  assert.equal(good.sure, true);
  const wrong = parse('income', [['ACME', '2025-01-01', '500'], ['Beta', '2025-01-02', '600']]);
  assert.equal(wrong.sure, false, 'a name under Date must be checked by a person');
  assert.equal(parse('income', [['2025-01-01', '500']], { startCol: 0, columns: { 0: 'date', 1: 'amount' } }).columns[1].key, 'amount', 'chosen by hand');
  assert.deepEqual(keysOf(parse('income', [['Amount'], ['100'], ['200']], { startCol: 9 })), ['amount']);
  assert.equal(parse('income', [HISTORY_FIELDS.income.fields.map(templateHeader)]).body.length, 0, 'column names alone are not a record');
});

test('dates with times, weekdays and month-first columns', () => {
  assert.equal(toIsoDate('15/01/2024 10:30'), '2024-01-15');
  assert.equal(toIsoDate('15-Jan-2024 12:00:00 AM'), '2024-01-15');
  assert.equal(toIsoDate('Mon, 15 Jan 2024'), '2024-01-15');
  assert.equal(toIsoDate('Monday 5'), null);
  const dates = values => parse('income', [['Date', 'Amount'], ...values.map(value => [value, '1'])]).body.map(line => toIsoDate(line[0]));
  assert.deepEqual(dates(['01/02/2024', '01/25/2024']), ['2024-01-02', '2024-01-25'], 'month first');
  assert.deepEqual(dates(['01/02/2024', '25/01/2024']), ['2024-02-01', '2024-01-25'], 'day first');
});

test('sheets filled in with the last templates (columns in the old order and names) still fit', () => {
  const last = {
    income: [['Date *', 'Received from', 'Income type', 'Amount *', 'Method', 'Bank', 'Reference', 'Job order', 'Description'], ['date', 'party', 'income_type', 'amount', 'method', 'bank', 'reference', 'job', 'description']],
    expenses: [['Date *', 'Category', 'Paid to', 'Amount *', 'Paid by', 'Job order', 'Reference', 'Description'], ['date', 'category', 'paid_to', 'amount', 'paid_by', 'job', 'reference', 'description']],
    'petty-cash': [['Date *', 'Staff member *', 'Entry', 'Expense type', 'Amount *', 'Job order', 'Voucher', 'Description'], ['date', 'staff', 'entry', 'expense_type', 'amount', 'job', 'voucher', 'description']],
    receivables: [['Customer (name or code) *', 'Old invoice number', 'Invoice date *', 'Due date', 'Amount still unpaid *', 'Original invoice amount', 'Job order number', 'Payment terms', 'Note'], ['customer_id', 'old_ref', 'date', 'due_date', 'total', 'original_amount', 'job_id', 'payment_terms', 'note']],
    jobs: [['Job order number', 'Job date *', 'Customer (name or code) *', 'Job title *', 'Machine (serial number or name)', 'Team leader (staff name)', 'Lead technician (staff name)'], ['number', 'job_date', 'customer_id', 'title', 'machine_id', 'team_leader', 'assigned_to']],
    'service-reports': [['Service report number', 'Job order number *', 'Service date *', 'Technician (staff name)'], ['number', 'job_id', 'service_date', 'technician']],
    inventory: [['Item code *', 'Item name *', 'Opening quantity'], ['sku', 'name', 'opening_qty']],
    'opening-stock': [['Item (code or name) *', 'Quantity *', 'Note'], ['item_id', 'quantity', 'note']],
  };
  for (const [module, [headers, keys]] of Object.entries(last)) assert.deepEqual(keysOf(parse(module, [headers, headers.map(() => 'x')])), keys, module);
});
