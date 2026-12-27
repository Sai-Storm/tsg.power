// "Create table from Excel": the same columns, order and rows as the sheet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEAVE_OUT, buildTable, chooseTarget, firstTargets, missingFields, readTable } from '../../src/lib/excelTable.js';
import { LIST_COLUMNS, listColumns, workedOutColumns } from '../../src/lib/exportColumns.js';
import { HISTORY_FIELDS } from '../../src/lib/historyFields.js';
import { IMPORT_TARGETS } from '../../src/lib/importSchemas.js';
import { withOwnColumns } from '../../src/lib/oldTable.js';
import { prepareEntryRows } from '../../src/lib/recordEntry.js';

const income = HISTORY_FIELDS.income.fields;
const book = { rows: [
  ['TSG POWER ENGINEERING'], ['Income January 2024'], [],
  ['Sr', 'Date *', 'Customer', 'Truck no.', 'AMOUNT', 'Paid'],
  [1, '2024-01-05', 'ACME', '7K-1', 1250000, true], [2, '05/02/2024', 'ရွှေမြန်မာ', null, 0.1 + 0.2, null], [], [null, null, 'Total', null, 1250000.3, null]] };

test('same columns, same order, same rows; titles above and empty lines are not rows', () => {
  const table = readTable(book);
  assert.equal(table.header, 3);
  assert.deepEqual(table.columns.map(column => column.name), ['Sr', 'Date', 'Customer', 'Truck no.', 'AMOUNT', 'Paid']);
  assert.deepEqual(table.rows, [['1', '2024-01-05', 'ACME', '7K-1', '1250000', 'TRUE'], ['2', '05/02/2024', 'ရွှေမြန်မာ', '', '0.3', ''], ['', '', 'Total', '', '1250000.3', '']]);
});

test('only the same name connects by itself; the rest is kept as own columns', () => {
  const table = readTable(book);
  const targets = firstTargets(table.columns, income);
  assert.deepEqual(targets, ['own:Sr', 'date', 'own:Customer', 'own:Truck no.', 'amount', 'own:Paid']);
  const chosen = chooseTarget(chooseTarget(targets, table.columns, 2, 'party'), table.columns, 0, LEAVE_OUT);
  const { layout, rows } = buildTable(table, chosen, income);
  assert.deepEqual(layout, ['date', 'party', 'own:Truck no.', 'amount', 'own:Paid']);
  assert.deepEqual(rows[1], { date: '2024-02-05', party: 'ရွှေမြန်မာ', amount: '0.3' });
  assert.equal(withOwnColumns(rows[0], layout, income).description, 'Truck no.: 7K-1 · Paid: TRUE');
  // One ERP column holds one Excel column.
  assert.deepEqual(chooseTarget(targets, table.columns, 0, 'amount'), ['amount', 'date', 'own:Customer', 'own:Truck no.', 'own:AMOUNT', 'own:Paid']);
});

test('columns the ERP needs are asked for and added empty', () => {
  const table = readTable({ rows: [['Day', 'Money'], ['2024-01-05', 5]] });
  const targets = firstTargets(table.columns, income);
  assert.deepEqual(missingFields(targets, income).map(field => field.key), ['date', 'amount']);
  assert.deepEqual(buildTable(table, targets, income).layout, ['own:Day', 'own:Money', 'date', 'amount']);
  const { fields, oneOf } = HISTORY_FIELDS['cash-bank'];
  assert.deepEqual(missingFields(['date', 'cash_out'], fields, oneOf), []);
  assert.deepEqual(missingFields(['date'], fields, oneOf).map(field => field.key), ['cash_in', 'cash_out']);
});

test('repeated and missing column names, values of drop-downs', () => {
  const table = readTable({ rows: [['Date', 'Cash', 'Cash', null], ['2024-01-05', 1, 2, 'x']] });
  assert.deepEqual(table.columns.map(column => column.name), ['Date', 'Cash', 'Cash (2)', 'Column D']);
  const staff = IMPORT_TARGETS.staff.fields;
  const people = readTable({ rows: [['Full name', 'Status'], ['Ko Aung', 'ACTIVE'], ['Ma Mya', 'Left']] });
  assert.deepEqual(buildTable(people, firstTargets(people.columns, staff), staff).rows.map(row => row.status), ['Active', 'Left'], 'an unknown value is shown, not changed');
});

test('a merged amount is counted once; a merged date belongs to every row', () => {
  const copies = new Map([['2,0', 'down'], ['2,2', 'down'], ['3,1', 'across']]);
  const table = readTable({ rows: [['Date', 'Party', 'Amount'], ['2024-01-05', 'A', 900], ['2024-01-05', 'B', 900], ['Note', 'Note', null]], copies }, 0);
  assert.deepEqual(table.rows, [['2024-01-05', 'A', '900'], ['2024-01-05', 'B', ''], ['Note', '', '']]);
});

test('every Excel list of the ERP becomes the same table, without the columns it works out', () => {
  const lists = { customers: 'customers', suppliers: 'suppliers', machines: 'machines', inventory: 'inventory', 'fixed-assets': 'fixed-assets', staff: 'staff', jobs: 'jobs', 'service-reports': 'service-reports',
    receivables: 'invoices', expenses: 'expenses', 'cash-bank': 'cash-entries', 'petty-cash': 'petty-cash-claims' };
  for (const [module, list] of Object.entries(lists)) {
    const { fields } = { ...IMPORT_TARGETS, ...HISTORY_FIELDS }[module];
    const filledIn = Object.fromEntries((LIST_COLUMNS[list].extra || []).map(item => [[item].flat()[0], 'x']));
    const headers = listColumns(list, [filledIn]).map(column => column.header);
    const { columns } = readTable({ rows: [headers, headers.map(() => 'x')] }, 0);
    const targets = firstTargets(columns, fields, workedOutColumns(module));
    const known = fields.filter(field => LIST_COLUMNS[list].from?.[field.key] !== null).map(field => field.key);
    assert.deepEqual(targets.slice(0, known.length), known, module);
    const rest = targets.slice(known.length).filter(target => target !== LEAVE_OUT);
    assert.ok(rest.every(target => /^own:(Quotation number|Supporting staff|Vehicle|Team leader|Remarks|Job purpose)$/.test(target)), `${module}: ${rest}`);
  }
});

test("a column of a person's own file is never left out because of its name", () => {
  const { columns } = readTable({ rows: [['Date', 'Amount', 'Type', 'Status', 'Balance'], ['2024-01-05', 5, 'a', 'b', 1]] });
  assert.deepEqual(firstTargets(columns, HISTORY_FIELDS['cash-bank'].fields, workedOutColumns('cash-bank')), ['date', 'own:Amount', 'own:Type', 'own:Status', 'own:Balance']);
});

test('invoices: the unpaid part is saved; paid and cancelled ones are skipped', () => {
  const schema = IMPORT_TARGETS.receivables;
  const row = (line, values) => ({ line, values: { customer_id: 'ACME', date: '2024-01-05', old_ref: `INV-${line}`, ...values } });
  const prepared = prepareEntryRows({ schema, target: 'receivables', lookups: { customers: new Map([['acme', 'c1']]), jobs: new Map() }, existing: new Map(), rows: [
    row(1, { original_amount: '1000', received: '400', total: '600', status: 'Partially paid', po_number: 'PO-1' }), row(2, { original_amount: '1000', received: '300' }),
    row(3, { original_amount: '500', received: '500', total: '0', status: 'Paid' }), row(4, { total: '900', status: 'Cancelled' }), row(5, {})] });
  assert.deepEqual(prepared.map(item => item.action), ['create', 'create', 'skip', 'skip', 'error']);
  assert.deepEqual([prepared[0].record.total, prepared[1].record.total], [600, 700]);
  const saved = schema.transform(prepared[0].record);
  assert.deepEqual([saved.number, saved.total, saved.subtotal, saved.status, saved.po_number, saved.received], ['INV-1', 600, 600, 'Issued', 'PO-1', undefined]);
});
