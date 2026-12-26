// The table a person makes for old data: its columns, its rows, and what is saved and linked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HISTORY_FIELDS } from '../../src/lib/historyFields.js';
import { IMPORT_TARGETS, LOOKUP_SOURCES, normalizeKey, toIsoDate } from '../../src/lib/importSchemas.js';
import { addOwnColumn, cleanLayout, layoutColumns, moveColumn, ownTarget, rowCount, startLayout, withOwnColumns } from '../../src/lib/oldTable.js';
import { prepareEntryRows } from '../../src/lib/recordEntry.js';

const MODULES = { ...IMPORT_TARGETS, ...HISTORY_FIELDS };
const income = HISTORY_FIELDS.income.fields;

test('every module starts with a table that can be saved', () => {
  for (const [key, { fields, oneOf }] of Object.entries(MODULES)) {
    const layout = startLayout(fields, oneOf);
    assert.ok(fields.filter(field => field.required).every(field => layout.includes(field.key)), `${key}: required columns`);
    assert.ok((oneOf || []).every(name => layout.includes(name)), `${key}: oneOf`);
    assert.equal(new Set(fields.map(field => normalizeKey(field.label))).size, fields.length, `${key}: no column name twice`);
  }
});

test('a remembered table keeps its order; unknown columns go and required ones come back', () => {
  assert.deepEqual(cleanLayout(['amount', 'gone', 'party', 'party', 'own:Truck no.'], income), ['date', 'amount', 'party', 'own:Truck no.']);
  assert.deepEqual(cleanLayout(['own:', 'name'], IMPORT_TARGETS.staff.fields), ['name'], 'a column without a name is dropped');
  for (const bad of [null, [], 'x', {}]) assert.deepEqual(cleanLayout(bad, income), startLayout(income));
});

test('columns are added by name and moved', () => {
  assert.deepEqual(addOwnColumn(['date', 'amount'], income, ' Truck   no. '), ['date', 'amount', 'own:Truck no.']);
  assert.deepEqual(addOwnColumn(['date', 'amount'], income, 'job ORDER'), ['date', 'amount', 'job'], 'the ERP column is used when it has that name');
  assert.deepEqual(addOwnColumn(['date', 'amount'], income, 'Amount'), ['date', 'amount']);
  assert.deepEqual(addOwnColumn(['date', 'own:ကားနံပါတ်'], income, 'ကားအမည်'), ['date', 'own:ကားနံပါတ်', 'own:ကားအမည်'], 'Burmese names are different columns');
  assert.deepEqual(moveColumn(['a', 'b', 'c'], 2, -1), ['a', 'c', 'b']);
  assert.deepEqual(moveColumn(['a', 'b'], 0, -1), ['a', 'b']);
  assert.deepEqual([rowCount('12'), rowCount(''), rowCount(-4), rowCount(5000), rowCount('2.9')], [12, 1, 1, 100, 2]);
});

test('own columns are saved in the description or note, never lost', () => {
  const layout = ['date', 'own:Truck no.', 'amount', 'own:Driver'];
  assert.deepEqual(withOwnColumns({ id: 'r', date: '2024-01-02', amount: '5', 'own:Truck no.': '7K-1', 'own:Driver': '' }, layout, income), { id: 'r', date: '2024-01-02', amount: '5', description: 'Truck no.: 7K-1' });
  assert.equal(withOwnColumns({ description: 'Diesel', 'own:Truck no.': '7K-1', 'own:Driver': 'Ko Aung' }, layout, income).description, 'Diesel · Truck no.: 7K-1 · Driver: Ko Aung');
  assert.equal(ownTarget(IMPORT_TARGETS.customers.fields).key, 'notes');
  assert.equal(ownTarget(IMPORT_TARGETS.jobs.fields).key, 'note');
  for (const [key, { fields }] of Object.entries(MODULES)) assert.ok(ownTarget(fields), `${key} can keep own columns`);
  assert.equal(layoutColumns(layout, income)[1].label, 'Truck no.');
});

test('names link to the ERP, Burmese names too', () => {
  const lookups = { customers: new Map([[normalizeKey('ABC Trading Co., Ltd.'), 'c1'], [normalizeKey('ရွှေမြန်မာ'), 'c2']]), staff: new Map(), machines: new Map() };
  const row = (line, customer_id) => ({ line, values: { job_date: '2024-01-02', title: 'Repair', customer_id } });
  const [a, b, c] = prepareEntryRows({ schema: IMPORT_TARGETS.jobs, target: 'jobs', rows: [row(1, 'abc trading co ltd'), row(2, 'ရွှေမြန်မာ'), row(3, 'မြန်မာ')], lookups, existing: new Map() });
  assert.deepEqual([a.record.customer_id, b.record.customer_id], ['c1', 'c2']);
  assert.deepEqual([c.action, c.links.customer_id], ['error', 'missing']);
});

test('every lookup has a source, and old records link to job orders', () => {
  for (const schema of Object.values(IMPORT_TARGETS)) for (const field of schema.fields.filter(item => item.type === 'lookup')) assert.ok(LOOKUP_SOURCES[field.lookup], field.lookup);
  for (const key of ['service-reports', 'expenses', 'cash-bank', 'income', 'petty-cash', 'receivables']) assert.ok(MODULES[key].fields.some(field => field.lookup === 'jobs' || field.list === 'jobs'), key);
  assert.ok(IMPORT_TARGETS.jobs.adminOnly && IMPORT_TARGETS['service-reports'].adminOnly);
  assert.deepEqual(IMPORT_TARGETS['service-reports'].transform({ job_id: 'j1', technician: 's1', work_done: 'x' }), { job_id: 'j1', work_done: 'x', technicians: ['s1'] });
});

test('dates', () => {
  assert.deepEqual(['2024-01-31', '31/01/2024', '31-Jan-2024', 'Jan 31 2024', '45000', 'x', ''].map(toIsoDate), ['2024-01-31', '2024-01-31', '2024-01-31', '2024-01-31', null, null, null]);
});
