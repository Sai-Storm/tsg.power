import assert from 'node:assert/strict';
import { test } from 'node:test';
import burmese from '../../src/i18n/my.js';
import { createTranslator } from '../../src/lib/translate.js';

const translate = createTranslator(burmese);

test('every Burmese text keeps only the changing parts of its English text', () => {
  for (const [english, translated] of Object.entries(burmese)) {
    assert.ok(/[\u1000-\u109f]/.test(translated) || /^[^A-Za-z]+$/.test(translated), `not Burmese: ${english}`);
    for (const place of translated.match(/\{\d\}/g) || []) assert.ok(english.includes(place), `${place} is not in: ${english}`);
  }
});

test('translates words, sentences with changing parts, and keeps the spaces around them', () => {
  assert.equal(translate('Customers'), burmese.Customers);
  assert.equal(translate(' Customers '), ` ${burmese.Customers} `);
  assert.equal(translate('Name *'), `${burmese.Name} *`);
  assert.equal(translate('Loan LN-1 recorded and posted to the cash book.'), burmese['Loan {0} recorded and posted to the cash book.'].replace('{0}', 'LN-1'));
  assert.equal(translate('Paid · KBZ'), `${burmese.Paid} · KBZ`);
});

test('table headings in capitals use the normal words', () => {
  assert.equal(translate('UNIT PRICE'), burmese['Unit price']);
});

test('leaves names, numbers and records alone', () => {
  for (const text of ['Golden Land Hotel', 'TSG-NP-Dec-001', '12,500', '', null]) assert.equal(translate(text), null);
  assert.equal(translate('Open Sky Trading', { data: true }), null);
  assert.equal(translate('Paid', { data: true }), burmese.Paid);
});

test('the word people must type to delete stays in English', () => {
  assert.equal(translate('DELETE'), null);
  assert.match(translate('Type DELETE'), /DELETE/);
});
