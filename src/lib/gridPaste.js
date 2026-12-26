import { autoMap, normalizeKey, toIsoDate, toNumber } from './importSchemas.js';

const isBlank = value => !String(value ?? '').trim();

/**
 * Cells copied in Excel → lines of values. A cell with a line break inside (Alt+Enter)
 * arrives in quotes and stays one cell.
 */
export function parseTsv(text) {
  const source = String(text ?? '').replace(/\r\n?/g, '\n');
  const lines = [];
  let line = [];
  let at = 0;
  while (at <= source.length) {
    let value;
    const quoted = source[at] === '"' ? /^"((?:[^"]|"")*)"(?=\t|\n|$)/.exec(source.slice(at)) : null;
    if (quoted) { value = quoted[1].replace(/""/g, '"'); at += quoted[0].length; }
    else {
      let end = at;
      while (end < source.length && source[end] !== '\t' && source[end] !== '\n') end += 1;
      value = source.slice(at, end); at = end;
    }
    line.push(value.replace(/[\u00a0\u200b]/g, ' ').trim());
    if (source[at] !== '\t') { lines.push(line); line = []; }
    at += 1;
  }
  while (lines.length && lines[lines.length - 1].every(isBlank)) lines.pop();
  return lines;
}

const isValue = cell => toNumber(cell) != null || toIsoDate(cell) != null;
// "Opening balance" and "Closing balance" lines of a cash book have no date.
const BALANCE = /^(opening|closing)\s+(cash\s+)?balance$|^balance\s+(b\/?f|c\/?f|(brought|carried)\s+forward)$/i;
const TOTAL = /^((grand|sub|monthly|net)[\s-]*)?totals?(\s*(amount|for|of|in)\b.*)?[\s:.=]*$/i;

// "No" / "Sr" columns that only count the lines 1, 2, 3 are not a reference.
function isCounter(header, values) {
  if (header != null && !/^(|no|sr|sr no|sl|sl no|s no|s n|sn|serial|serial no|item no)$/.test(normalizeKey(header))) return false;
  const numbers = values.filter(value => !isBlank(value)).map(toNumber);
  return numbers.length >= 2 && Number.isInteger(numbers[0]) && numbers[0] <= 1000 && numbers.every((n, i) => n === numbers[0] + i);
}

// 01/25/2024 shows that a column writes the month first; then 01/02/2024 is 2 January.
function monthFirst(values) {
  let month = false;
  for (const value of values) {
    const m = String(value ?? '').trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}\b/);
    if (m && +m[1] > 12) return false;
    if (m && +m[2] > 12) month = true;
  }
  return month;
}

// The line that holds the column names: the one that matches the most columns, with only
// shorter lines (a company name, a title) above it.
function findHeader(cells, fields) {
  const count = line => line.filter(value => !isBlank(value)).length;
  let best = -1;
  let bestCount = 1;
  let widest = 0;
  cells.slice(0, 15).forEach((line, index) => {
    const size = count(line);
    const above = widest;
    widest = Math.max(widest, size);
    if (size <= above || line.some(value => !isBlank(value) && isValue(value))) return;
    const matched = Object.keys(autoMap(line, fields)).length;
    if (matched > bestCount && (index < cells.length - 1 || matched >= 3)) { best = index; bestCount = matched; }
  });
  // One copied column with its name on top: "Amount", 100, 200.
  if (best < 0 && widest === 1 && cells.length > 1 && !isValue(cells[0][0])) {
    const [key] = Object.values(autoMap(cells[0], fields));
    const field = fields.find(item => item.key === key);
    if ((field?.type === 'number' || field?.type === 'date') && cells.slice(1).every(line => isBlank(line[0]) || isValue(line[0]))) return 0;
  }
  return best;
}

// Two-row headings: "Amount received" over "Cash" and "Bank". Copied merged cells
// leave the cells beside the group heading empty.
function joinHeadings(top, next) {
  const filled = (next || []).map((value, i) => (isBlank(value) ? -1 : i)).filter(i => i >= 0);
  if (filled.length < 2 || filled.some(i => isValue(next[i]))) return null;
  const grouped = i => isBlank(top[i]) || isBlank(top[i + 1]);
  if (!filled.every(grouped) || !filled.some(i => isBlank(top[i]))) return null;
  let parent = '';
  return Array.from({ length: Math.max(top.length, next.length) }, (_, i) => {
    if (!isBlank(top[i])) parent = top[i];
    return isBlank(next[i]) ? top[i] || '' : `${parent} ${next[i]}`.trim();
  });
}

/**
 * Reads cells copied from Excel for a grid.
 *   order     the columns on screen, for cells pasted without column names
 *   startCol  the column on screen the paste started in
 *   header    true / false to say if the first line holds column names (default: found out)
 *   columns   { column: field key or '' } chosen by hand
 * Returns { columns, body, header, headers, samples, leftOut, removed, sure }:
 *   columns   the field each pasted column goes into (null = left out)
 *   leftOut   names of filled columns that go nowhere
 *   removed   number of total lines and repeated heading lines that were taken out
 *   sure      false when the columns should be checked by a person first
 */
export function parseGrid(text, fields, { order = fields, startCol = 0, header, pasteFields = [], columns: chosen } = {}) {
  const cells = parseTsv(text);
  const empty = { columns: [], body: [], header: false, headers: [], samples: [], leftOut: [], removed: 0, sure: true };
  if (!cells.length) return empty;
  const all = [...fields, ...pasteFields];
  let at = header === false ? -1 : findHeader(cells, all);
  if (at < 0 && header === true) at = cells.findIndex(line => !line.every(isBlank));
  const hasHeader = at >= 0;

  let headers = [];
  let body = cells;
  if (hasHeader) {
    const joined = joinHeadings(cells[at], cells[at + 1]);
    headers = joined || cells[at];
    body = cells.slice(at + (joined ? 2 : 1));
  }
  const width = Math.max(headers.length, ...body.map(line => line.length), 1);
  const valuesOf = column => body.map(line => line[column]).filter(value => !isBlank(value));

  let mapping = {};
  let fits = true;
  if (hasHeader) {
    const names = Array.from({ length: width }, (_, i) => (isCounter(headers[i] || '', body.slice(0, 20).map(line => line[i])) ? '' : headers[i] || ''));
    mapping = autoMap(names, all, body.slice(0, 20));
  } else {
    for (let column = 0; column < width; column += 1) {
      const field = order[startCol + column];
      const values = valuesOf(column);
      if (!values.length) { if (field) mapping[column] = field.key; continue; }
      const good = !field || field.type === 'number' ? values.filter(value => toNumber(value) != null || value === '-').length
        : field.type === 'date' ? values.filter(value => toIsoDate(value) != null).length : values.length;
      if (field && good >= values.length / 2) mapping[column] = field.key; else fits = false;
    }
  }
  if (chosen) for (const [column, key] of Object.entries(chosen)) { if (key) mapping[column] = key; else delete mapping[column]; }

  const columns = Array.from({ length: width }, (_, column) => all.find(field => field.key === mapping[column]) || null);
  const dateColumn = columns.findIndex(field => field?.type === 'date' && field.required);
  const book = !all.some(field => field.type === 'entry');
  let removed = 0;
  body = body.filter(line => {
    if (line.every(isBlank)) return !hasHeader;   // a gap in a plain block keeps its place
    const repeated = hasHeader && line.every((value, i) => value === (cells[at][i] ?? ''));
    const total = line.some(value => TOTAL.test(value)) && (dateColumn < 0 ? line.every(value => isBlank(value) || TOTAL.test(value) || toNumber(value) != null) : toIsoDate(line[dateColumn]) == null);
    const balance = book && dateColumn >= 0 && isBlank(line[dateColumn]) && line.some(value => BALANCE.test(String(value ?? '').trim()));
    if (repeated || total || balance) { removed += 1; return false; }
    return true;
  });
  columns.forEach((field, column) => {
    if (field?.type !== 'date' || !monthFirst(body.map(line => line[column]))) return;
    body = body.map(line => line.map((value, i) => (i === column ? String(value).replace(/^(\d{1,2})([-/.])(\d{1,2})(?=[-/.])/, '$3$2$1') : value)));
  });

  const samples = columns.map((_, column) => valuesOf(column).slice(0, 3));
  const leftOut = columns.map((field, column) => (field || !samples[column].length ? null : headers[column] || `Column ${column + 1}`)).filter(Boolean);
  return { columns, body, header: hasHeader, headers, samples, leftOut, removed, sure: fits };
}

/**
 * Puts parsed lines into the grid rows from row `at` on (the first empty row when null).
 * combine turns one pasted line into the row(s) it makes (see historyFields.js).
 */
export function fillRows(rows, { columns, body }, at, cellValue, blankRow, isFilled, combine) {
  const next = [...rows];
  let start = at ?? next.findIndex(row => !isFilled(row));
  if (start < 0) start = next.length;
  const lines = body.flatMap(line => {
    const values = {};
    line.forEach((raw, column) => { const field = columns[column]; if (field) values[field.key] = cellValue(field, raw); });
    return combine ? combine(values) : [values];
  });
  lines.forEach((values, offset) => {
    const index = start + offset;
    while (next.length <= index) next.push(blankRow());
    next[index] = { ...next[index], ...values };
  });
  if (!next.some(row => !isFilled(row))) next.push(blankRow());
  return next;
}
