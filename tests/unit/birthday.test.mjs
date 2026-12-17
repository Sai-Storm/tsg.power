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

import { BIRTHDAY_DEFAULTS, birthdaySettingsFrom, birthdaySettingsToValues, birthdayTitle } from '../../src/lib/birthdaySettings.js';

test('birthday card settings fall back to the original wording', () => {
  const settings = birthdaySettingsFrom({});
  assert.deepEqual(settings, BIRTHDAY_DEFAULTS);
  assert.equal(birthdayTitle(settings, 'Ngwe Phyo'), '🎉 မွေးနေ့မှာ ပျော်ရွှင်ပါစေ။ Ngwe Phyo 🎂');
});

test('birthday card settings read the admin wording and options', () => {
  const settings = birthdaySettingsFrom({
    birthday_greeting: ' Happy birthday! ', birthday_wishes: 'Line one\r\n\r\n  Line two  ', birthday_theme: 'rose',
    birthday_show_photo: 'no', birthday_show_designation: 'yes', birthday_show_decorations: 'false', birthday_signature: '',
  });
  assert.equal(settings.greeting, 'Happy birthday!');
  assert.deepEqual(settings.wishes, ['Line one', 'Line two']);
  assert.equal(settings.theme, 'rose');
  assert.equal(settings.showPhoto, false);
  assert.equal(settings.showDesignation, true);
  assert.equal(settings.showDecorations, false);
  assert.equal(settings.signature, BIRTHDAY_DEFAULTS.signature);
  assert.equal(birthdaySettingsFrom({ birthday_theme: 'neon' }).theme, 'navy');
});

test('birthday card settings save and load back the same', () => {
  const custom = { ...BIRTHDAY_DEFAULTS, greeting: 'Hi', wishes: ['A', 'B'], theme: 'cream', showPhoto: false };
  assert.deepEqual(birthdaySettingsFrom(birthdaySettingsToValues(custom)), custom);
});
