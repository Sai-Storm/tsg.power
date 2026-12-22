// Excel import: what to fill (templates), job order links, and the new targets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IMPORT_ORDER, IMPORT_TARGETS, LOOKUP_SOURCES, autoMap, fieldHelp, isJobLinked, templateGuide, templateHeader } from '../../src/lib/importSchemas.js';

test('every import target explains every column', () => {
  for (const [key, schema] of Object.entries(IMPORT_TARGETS)) {
    const guide = templateGuide(schema);
    assert.equal(guide.length, schema.fields.length, key);
    for (const [column, required, help] of guide) {
      assert.ok(column && help, `${key}: ${column} has help`);
      assert.match(required, /^(Required|Optional)$/);
    }
  }
});

test('required columns are marked and still map back when the template is filled in', () => {
  for (const [key, schema] of Object.entries(IMPORT_TARGETS)) {
    const headers = schema.fields.map(templateHeader);
    assert.ok(schema.fields.filter(field => field.required).every(field => templateHeader(field).endsWith(' *')), key);
    const mapping = autoMap(headers, schema.fields);
    assert.equal(Object.keys(mapping).length, schema.fields.length, `${key}: every template column maps to its field`);
    headers.forEach((_, column) => assert.equal(mapping[column], schema.fields[column].key, `${key}: ${headers[column]}`));
  }
});

test('lookups explain what they must match and every lookup has a source', () => {
  for (const schema of Object.values(IMPORT_TARGETS)) for (const field of schema.fields.filter(item => item.type === 'lookup')) {
    assert.ok(LOOKUP_SOURCES[field.lookup], field.lookup);
    assert.match(fieldHelp(field), /Must match .* already in the ERP/);
  }
});

test('job orders, service reports and money records link to job orders', () => {
  assert.ok(IMPORT_TARGETS.jobs.adminOnly && IMPORT_TARGETS['service-reports'].adminOnly);
  assert.deepEqual(IMPORT_TARGETS.jobs.unique, ['number']);
  for (const key of ['service-reports', 'expenses', 'cash-entries', 'receivables']) assert.ok(isJobLinked(IMPORT_TARGETS[key]), key);
  assert.equal(IMPORT_TARGETS['service-reports'].fields.find(field => field.key === 'job_id').required, true);
  const report = IMPORT_TARGETS['service-reports'].transform({ job_id: 'j1', technician: 's1', work_done: 'x' });
  assert.deepEqual(report, { job_id: 'j1', work_done: 'x', technicians: ['s1'] });
});

test('the import order puts what others link to first', () => {
  const order = IMPORT_ORDER.map(([key]) => key);
  assert.ok(order.indexOf('customers') < order.indexOf('jobs'));
  assert.ok(order.indexOf('machines') < order.indexOf('jobs'));
  for (const key of ['service-reports', 'expenses', 'cash-entries', 'receivables']) assert.ok(order.indexOf('jobs') < order.indexOf(key), key);
  for (const key of order) assert.ok(IMPORT_TARGETS[key], key);
});

test('old job sheets with their own headings map to job order fields', () => {
  const mapping = autoMap(['JO No', 'Date', 'Customer Name', 'Job Title', 'Serial No', 'Engineer', 'Amount', 'Remarks'], IMPORT_TARGETS.jobs.fields);
  assert.deepEqual(Object.values(mapping).sort(), ['assigned_to', 'customer_id', 'job_amount', 'job_date', 'machine_id', 'note', 'number', 'title'].sort());
});

test('old income becomes a cash / bank receipt', () => {
  const income = IMPORT_TARGETS.income;
  assert.equal(income.resource, 'cash-entries');
  assert.ok(isJobLinked(income));
  assert.deepEqual(income.fields.filter(field => field.required).map(field => field.key), ['date', 'amount']);
  assert.deepEqual(income.transform({ date: '2025-01-05', amount: 500, counterparty: 'ACME', reference_type: 'Customer receipt', bank_id: 'b1' }),
    { date: '2025-01-05', amount: 500, counterparty: 'ACME', reference_type: 'Customer receipt', bank_id: 'b1', type: 'Receipt', account: 'Bank' });
  const samples = [['2025-01-01', 'ACME', 100, 'KBZ', 'R1'], ['2025-01-02', 'Beta', 200, 'AYA', 'R2']];
  const map = autoMap(['Date', 'Customer', 'Amount Received', 'Bank', 'Receipt No'], income.fields, samples);
  assert.deepEqual(map, { 0: 'date', 1: 'counterparty', 2: 'amount', 3: 'bank_id', 4: 'source_id' }, 'a Bank column of names is the bank');
  const amounts = autoMap(['Date', 'Customer', 'Cash', 'Bank', 'Bank Name'], income.fields, [['2025-01-01', 'A', 100, null, null], ['2025-01-02', 'B', null, 200, 'KBZ']]);
  assert.deepEqual(amounts, { 0: 'date', 1: 'counterparty', 2: 'amount_cash', 3: 'amount_bank', 4: 'bank_id' }, 'a Bank column of amounts is money received in the bank');
});

test('old petty cash: given, returned and spent keep their meaning on the cash board', () => {
  const pc = IMPORT_TARGETS['petty-cash'];
  assert.equal(pc.resource, 'cash-entries');
  const row = { date: '2025-02-01', counterparty: 'Ko Aung', amount: 100 };
  assert.deepEqual(pc.transform({ ...row, movement: 'Given to staff' }), { ...row, type: 'Payment', reference_type: 'Petty cash given (old data)', account: 'Cash' });
  assert.deepEqual(pc.transform({ ...row, movement: 'Returned by staff' }), { ...row, type: 'Receipt', reference_type: 'Petty cash returned (old data)', account: 'Cash' });
  assert.equal(pc.transform({ ...row, movement: 'Spent (voucher repaid)', expense_type: 'Fuel' }).reference_type, 'Petty cash · Fuel');
  assert.equal(pc.transform({ ...row, movement: 'Spent (voucher repaid)' }).reference_type, 'Petty cash · Other');
  assert.ok(!('movement' in pc.transform({ ...row, movement: 'Given to staff' })), 'helper columns are not saved');
});

test('cash books with Cash in and Cash out columns', () => {
  const fields = IMPORT_TARGETS['cash-entries'].fields;
  const map = autoMap(['Sr', 'Date', 'Voucher No', 'Particulars', 'Customer / Payee', 'Cash In', 'Cash Out', 'Balance'], fields,
    [[1, '2025-01-03', 'RV-001', 'Service', 'Sweety Home', 500000, null, 1500000], [2, '2025-01-05', 'PV-001', 'Diesel', 'Shell', null, 120000, 1380000]]);
  assert.equal(map[5], 'cash_in');
  assert.equal(map[6], 'cash_out');
  assert.equal(map[1], 'date');
  assert.equal(map[2], 'source_id');
  assert.equal(map[3], 'description');
  assert.equal(map[4], 'counterparty');
  assert.ok(!Object.values(map).includes('amount'), 'no single amount column');
  assert.deepEqual(fields.find(field => field.key === 'cash_in').part, { type: 'Receipt' });
  assert.deepEqual(fields.find(field => field.key === 'cash_out').part, { type: 'Payment' });
});

test('a column of words is never an amount', () => {
  const fields = IMPORT_TARGETS['petty-cash'].fields;
  const map = autoMap(['Date', 'Staff', 'Spent on', 'Amount'], fields, [['2025-01-01', 'Ko Aung', 'Fuel', 5000], ['2025-01-02', 'Ma Hla', 'Lunch', 2000]]);
  assert.equal(map[2], 'expense_type');
  assert.equal(map[3], 'amount');
});

test('sheet reader: a merged title is not the header, two-row headings join up', async () => {
  const { guessHeaderRow, headerColumns } = await import('../../src/lib/sheetReader.js');
  const T = 'TSG POWER ENGINEERING';
  const book = [[T, T, T, T, T, T], ['Cash Book - January 2025', 'Cash Book - January 2025', 'Cash Book - January 2025', 'Cash Book - January 2025', 'Cash Book - January 2025', 'Cash Book - January 2025'], [],
    ['Date', 'Voucher No', 'Particulars', 'Cash In', 'Cash Out', 'Balance'], [null, null, 'Opening balance', null, null, 1000000], ['2025-01-03', 'RV-1', 'Service', 500000, null, 1500000]];
  assert.equal(guessHeaderRow(book), 3);
  assert.deepEqual(headerColumns(book, 3), { names: ['Date', 'Voucher No', 'Particulars', 'Cash In', 'Cash Out', 'Balance'], start: 4, depth: 1 });
  const twoRows = [[], [null, 'Date', 'Invoice', 'Customer', 'Amount Received', 'Amount Received', 'Bank Name'], [null, 'Date', 'Invoice', 'Customer', 'Cash', 'Bank', 'Bank Name'],
    [null, '2024-03-15', 'INV-101', 'Sweety Home', 300000, null, null], [null, '2024-03-16', 'INV-102', 'ACME', null, 750000, 'KBZ']];
  assert.equal(guessHeaderRow(twoRows), 1, 'starts at the group heading');
  const { names, start } = headerColumns(twoRows, 1);
  assert.deepEqual(names, ['', 'Date', 'Invoice', 'Customer', 'Amount Received Cash', 'Amount Received Bank', 'Bank Name']);
  assert.equal(start, 3, 'data starts under the second heading row');
  const plain = [['Date', 'Staff', 'Amount'], ['2025-01-01', 'Ko Aung', 100]];
  assert.deepEqual(headerColumns(plain, guessHeaderRow(plain)), { names: ['Date', 'Staff', 'Amount'], start: 1, depth: 1 });
});
