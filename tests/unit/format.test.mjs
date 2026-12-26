import test from 'node:test';
import assert from 'node:assert/strict';
import { humanizeKey, printableValue } from '../../src/lib/format.js';

test('humanizeKey turns keys into labels', () => {
  assert.equal(humanizeKey('unit_price'), 'Unit price');
  assert.equal(humanizeKey('jobOrder-no'), 'Job Order no');
  assert.equal(humanizeKey(null), '');
});

test('printableValue formats numbers, booleans, lists and line items', () => {
  assert.equal(printableValue(null), '');
  assert.equal(printableValue(1234.5678), '1,234.57');
  assert.equal(printableValue(true), 'Yes');
  assert.equal(printableValue(['a', '', 'b']), 'a\nb');
  assert.equal(printableValue('[{"name":"Filter","qty":2,"unit":"pcs","price":5}]'), 'Filter — 2 pcs — 5');
  assert.equal(printableValue('data:image/png;base64,' + 'A'.repeat(200)), '[attachment]');
});
