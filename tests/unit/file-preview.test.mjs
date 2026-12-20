// The preview shown before every PDF / Excel download, and the ID card PDF.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import './helpers.mjs';

const { setPreviewHost } = await import('../../src/lib/filePreview.js');
const { downloadXlsx, previewRows } = await import('../../src/excel.js');
const { openDocument } = await import('../../src/pdfTemplate.js');
const { buildPdf } = await import('../../src/lib/cardPdf.js');

test('exports open in the preview window when there is one', () => {
  globalThis.window = { location: { href: 'https://erp.example.test/' }, open() { throw new Error('no pop-up expected'); } };
  const shown = [];
  const remove = setPreviewHost(item => shown.push(item));
  downloadXlsx('Leave', [{ name: 'A', columns: [{ header: 'X' }], rows: [] }]);
  openDocument({ title: 'Invoice 1', body: '<p>Hi</p>' });
  remove();
  assert.deepEqual(shown.map(item => [item.kind, item.title]), [['excel', 'Leave.xlsx'], ['page', 'Invoice 1']]);
  assert.match(shown[1].html, /<p>Hi<\/p>/);
  assert.doesNotMatch(shown[1].html, /onclick/, 'the window has its own Download button');
});

test('the Excel preview shows what Excel shows', () => {
  const sheet = {
    columns: [{ header: 'Name' }, { header: 'Date', type: 'date' }, { header: 'Amount', type: 'number' }, { header: 'Hours', type: 'number' }],
    rows: [['Ko Aung', '2026-12-05', '1,500', 2.5], ['—', null, 2500, 1], ['Late', '2026-01-31', 1000, 1]],
    totals: { label: 'Total', columns: [2] },
  };
  const view = previewRows(sheet, 2);
  assert.deepEqual(view.rows, [['Ko Aung', '05-Dec-2026', '1,500', '2.50'], ['', '', '2,500', '1.00']]);
  assert.deepEqual(view.totals, ['Total', '', '5,000', ''], 'the total counts every row, not only the shown ones');
});

test('the ID card PDF is a valid file', async () => {
  const picture = { jpeg: new Uint8Array([255, 216, 1, 2, 3, 255, 217]), pixelWidth: 10, pixelHeight: 5, x: 19.4, y: 12, width: 171.2, height: 54 };
  const text = Buffer.from(await buildPdf([[picture, picture], [picture]], 'ID card - မောင်').arrayBuffer()).toString('latin1');
  assert.match(text, /^%PDF-1\.4/);
  assert.match(text, /\/Count 2/);
  const at = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.equal(text.slice(at, at + 4), 'xref');
  const entries = [...text.slice(at).matchAll(/^(\d{10}) 00000 n /gm)].map(m => Number(m[1]));
  assert.equal(entries.length, 10);
  entries.forEach((offset, i) => assert.ok(text.startsWith(`${i + 1} 0 obj`, offset), `object ${i + 1}`));
});
