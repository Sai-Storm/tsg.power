// The view of a stored Excel file.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { columnLetter, parseCsv, sheetPreview } from '../../src/lib/sheetReader.js';
import { previewRows } from '../../src/excel.js';

test('a sheet is laid out as in Excel: row numbers, column letters, every row', () => {
  const view = sheetPreview({ name: 'Income', rows: [['TSG', 'TSG', 'TSG'], [], ['Date', 'Amount', 'Year'], ['2023-02-05', 1250000, 2023], [true, 12.5, null]], copies: new Map([['0,1', 'across'], ['0,2', 'across']]) });
  assert.deepEqual(view.columns.map(column => column.header), ['', 'A', 'B', 'C']);
  assert.deepEqual(view.rows, [[1, 'TSG', '', ''], [2, '', '', ''], [3, 'Date', 'Amount', 'Year'], [4, '05-Feb-2023', '1,250,000', '2023'], [5, 'TRUE', '12.5', '']]);
  assert.equal(previewRows(view, 1000).rows.length, 5);
});

test('column letters go on after Z; an empty sheet does not break', () => {
  assert.deepEqual([0, 25, 26, 701, 702].map(columnLetter), ['A', 'Z', 'AA', 'ZZ', 'AAA']);
  assert.deepEqual(sheetPreview({ name: 'Empty', rows: [] }).rows, []);
  assert.deepEqual(sheetPreview({ name: 'csv', rows: parseCsv('a,b\n1,"x, y"') }).rows, [[1, 'a', 'b'], [2, '1', 'x, y']]);
});
