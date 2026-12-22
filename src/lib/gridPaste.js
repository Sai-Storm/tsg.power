import { autoMap, toNumber } from './importSchemas.js';

// Cells copied in Excel arrive as tab-separated lines. Returns the field each
// pasted column goes into, and the lines of values. When the first line holds
// column names (two or more match a field, none is a number), the columns are
// matched by name and that line is left out; otherwise they fill the grid from
// the column the paste started in.
export function parseGrid(text, fields, startCol = 0) {
  const lines = String(text ?? '').replace(/\r/g, '').split('\n');
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (!lines.length) return { columns: [], body: [], header: false };
  const unquote = value => { const cell = String(value).trim(); return /^".*"$/s.test(cell) ? cell.slice(1, -1).replace(/""/g, '"') : cell; };
  const cells = lines.map(line => line.split('\t').map(unquote));
  const mapping = autoMap(cells[0], fields, cells.slice(1, 21));
  const looksLikeHeader = cells.length > 1 && Object.keys(mapping).length >= 2 && cells[0].every(value => !value || toNumber(value) == null);
  if (looksLikeHeader) {
    return { columns: cells[0].map((_, column) => fields.find(field => field.key === mapping[column]) || null), body: cells.slice(1), header: true };
  }
  return { columns: cells[0].map((_, i) => fields[startCol + i] || null), body: cells, header: false };
}

/** Puts parsed lines into the grid rows from row `at` on (the first empty row when null). */
export function fillRows(rows, { columns, body }, at, cellValue, blankRow, isFilled) {
  const next = [...rows];
  let start = at ?? next.findIndex(row => !isFilled(row));
  if (start < 0) start = next.length;
  body.forEach((line, offset) => {
    const index = start + offset;
    while (next.length <= index) next.push(blankRow());
    const row = { ...next[index] };
    line.forEach((raw, column) => { const field = columns[column]; if (field) row[field.key] = cellValue(field, raw); });
    next[index] = row;
  });
  if (!next.some(row => !isFilled(row))) next.push(blankRow());
  return next;
}
