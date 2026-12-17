import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ageFrom } from '../../src/lib/records.js';

test('age is counted in whole years from the date of birth', () => {
  const today = new Date(2026, 11, 18);            // 18 Dec 2026
  assert.equal(ageFrom('1996-12-18', today), 30);  // birthday today
  assert.equal(ageFrom('1996-12-19', today), 29);  // tomorrow
  assert.equal(ageFrom('1996-01-01', today), 30);
  assert.equal(ageFrom('2004-02-29', new Date(2027, 1, 28)), 22);
  assert.equal(ageFrom('2004-02-29', new Date(2027, 2, 1)), 23);
});

test('no age without a valid date of birth', () => {
  assert.equal(ageFrom(''), null);
  assert.equal(ageFrom(null), null);
  assert.equal(ageFrom('not a date'), null);
  assert.equal(ageFrom('2999-01-01', new Date(2026, 0, 1)), null);
});
