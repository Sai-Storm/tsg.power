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
