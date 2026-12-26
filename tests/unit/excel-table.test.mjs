// "Create table from Excel": the same columns, order and rows as the sheet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEAVE_OUT, buildTable, chooseTarget, firstTargets, missingFields, readTable } from '../../src/lib/excelTable.js';
import { HISTORY_FIELDS } from '../../src/lib/historyFields.js';
import { IMPORT_TARGETS } from '../../src/lib/importSchemas.js';
import { withOwnColumns } from '../../src/lib/oldTable.js';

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
