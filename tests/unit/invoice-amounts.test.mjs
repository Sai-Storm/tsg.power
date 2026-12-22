import { test } from 'node:test';
import assert from 'node:assert/strict';
import { invoiceAmounts, invoiceLines, linesTotal, savedLines, withSingleAmount } from '../../src/lib/invoiceAmounts.js';

test('outstanding is the total less what was received', () => {
  const a = invoiceAmounts({ items: [{ qty: 2, unit_price: 500, discount: 100 }], additional_charges: '200', discount: '100', tax_rate: '5', amount_received: 300, received_now: '250' });
  assert.deepEqual([a.subtotal, a.tax, a.total, a.left, a.outstanding], [900, 50, 1050, 750, 500]);
  assert.equal(invoiceAmounts({ items: [{ qty: 1, unit_price: 100 }], received_now: 100 }).outstanding, 0);
});

test('one typed amount prices the line and keeps its quantity', () => {
  const items = withSingleAmount([{ description: 'Filter', qty: 3, unit_price: '', discount: 0 }], '1000');
  assert.equal(items[0].qty, 3);
  assert.equal(linesTotal(items), 1000);
  assert.equal(linesTotal(withSingleAmount([], '')), 0);
});

test('editing an imported invoice keeps its amount', () => {
  assert.equal(linesTotal(invoiceLines({ items: [], subtotal: 0, total: 4000 })), 4000);
  const job = { items: [{ description: 'Service', qty: 1, unit_price: 0 }], subtotal: 900, additional_charges: 200, discount: 100, total: 1000 };
  assert.equal(invoiceAmounts({ ...job, items: invoiceLines(job) }).total, 1000);
  const priced = [{ description: 'A', qty: 1, unit_price: 5 }];
  assert.equal(invoiceLines({ items: priced, total: 5 }), priced);
});

test('saved lines have a description and no blanks', () => {
  assert.deepEqual(savedLines([{ description: '', qty: 1, unit_price: 50 }, { description: ' ', qty: 1, unit_price: '' }]).map(i => i.description), ['Service charges']);
});

test('service charges and travelling fees are added before tax', () => {
  const bill = invoiceAmounts({ items: [{ qty: 1, unit_price: 100000 }], service_charge: '20000', travel_fee: 30000, tax_rate: 10, discount: 0 });
  assert.equal(bill.service, 20000);
  assert.equal(bill.travel, 30000);
  assert.equal(bill.tax, 15000);
  assert.equal(bill.total, 165000);
});

test('an old invoice without lines shows its amount without the fees', () => {
  const [line] = invoiceLines({ items: [], total: 150000, service_charge: 20000, travel_fee: 30000 });
  assert.equal(line.unit_price, 100000);
});
