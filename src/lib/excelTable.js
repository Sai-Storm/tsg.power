import { normalizeKey, toIsoDate } from './importSchemas.js';
import { ownKey } from './oldTable.js';
import { guessHeaderRow, headerColumns } from './sheetReader.js';

// A table for old data made from an Excel sheet: the same columns, order and
// rows. A column goes to an ERP column by itself only when the names are the
// same; the person chooses the rest. Nothing is guessed and nothing is dropped
// without being shown.

export const MAX_EXCEL_ROWS = 2000;   // what one save takes
export const LEAVE_OUT = '';

const filled = cell => cell != null && String(cell).trim() !== '';
const letters = n => { let s = ''; for (let i = n + 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };
const show = cell => {
  if (cell == null) return '';
  if (typeof cell === 'boolean') return cell ? 'TRUE' : 'FALSE';
  // Excel keeps 15 digits: 0.1 + 0.2 is 0.3 there, not 0.30000000000000004.
  if (typeof cell === 'number') return Number(cell.toPrecision(15)).toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 15 });
  return String(cell).replace(/\s*[\r\n]+\s*/g, ' ').trim();
};

/**
 * The sheet as { header, columns: [{ index, name, samples }], rows: [[text]] }.
 * header: index of the row with the column names (guessed when not given).
 * Rows above it are titles and are not part of the table.
 */
export function readTable(sheet, header = guessHeaderRow(sheet.rows)) {
  const { names, start } = headerColumns(sheet.rows, header);
  const body = sheet.rows.slice(start).map((row, i) => (row || []).map((cell, column) => {
    // A merged cell counts once. A date or name merged over several rows belongs to each of them; an amount does not.
    const copied = sheet.copies?.get(`${start + i},${column}`);
    return copied === 'across' || (copied && typeof cell === 'number') ? '' : show(cell);
  })).filter(row => row.some(filled));
  const width = Math.max(names.length, ...body.map(row => row.length));
  const taken = new Set();
  const columns = [];
  for (let index = 0; index < width; index += 1) {
    const samples = [];
    for (const row of body) { if (filled(row[index])) samples.push(row[index]); if (samples.length === 3) break; }
    const title = show(names[index]).replace(/\s*\*$/, '');
    if (!title && !samples.length) continue;
    const base = (title || `Column ${letters(index)}`).slice(0, 34);
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${base} (${n})`;
    taken.add(name.toLowerCase());
    columns.push({ index, name, samples });
  }
  return { header, columns, rows: body };
}

/**
 * Is this one of the ERP's own Excel files? Then every column is one of the
 * module's or one the ERP works out (worked), and those are left out.
 */
export function isErpFile(columns, fields, worked = []) {
  const known = new Set(fields.map(field => normalizeKey(field.label)));
  const own = new Set(worked.map(normalizeKey));
  const names = columns.map(column => normalizeKey(column.name));
  const matched = names.filter(name => known.has(name)).length;
  return matched >= Math.min(5, fields.length) && names.filter(name => !known.has(name) && !own.has(name)).length <= 4;
}

/** Where every Excel column goes at first: the ERP column of the same name, else an own column. */
export function firstTargets(columns, fields, worked = []) {
  const leave = isErpFile(columns, fields, worked) ? new Set(worked.map(normalizeKey)) : new Set();
  const used = new Set();
  return columns.map(({ name }) => {
    const field = fields.find(item => !used.has(item.key) && normalizeKey(item.label) === normalizeKey(name) && normalizeKey(name));
    if (field) used.add(field.key);
    return field ? field.key : leave.has(normalizeKey(name)) ? LEAVE_OUT : ownKey(name);
  });
}

/** A new choice for one column. An ERP column holds one Excel column: the earlier one becomes an own column. */
export const chooseTarget = (targets, columns, position, target) => targets.map((old, i) => {
  if (i === position) return target;
  return target !== LEAVE_OUT && old === target ? ownKey(columns[i].name) : old;
});

function cellFor(field, text) {
  if (!text || !field) return text;
  if (field.type === 'date') return toIsoDate(text) || text;
  if (field.options) return field.options.find(option => normalizeKey(option) === normalizeKey(text)) || text;
  return text;
}

/** The table to fill in: { layout, rows: [{ key: text }] }. Needed columns that the sheet does not have come last, empty. */
export function buildTable({ columns, rows }, targets, fields, oneOf = []) {
  const kept = columns.map((column, i) => ({ index: column.index, key: targets[i] })).filter(item => item.key !== LEAVE_OUT);
  const layout = kept.map(item => item.key);
  const missing = missingFields(targets, fields, oneOf);
  return {
    layout: [...layout, ...missing.map(field => field.key)],
    rows: rows.map(row => Object.fromEntries(kept.map(({ index, key }) => [key, cellFor(fields.find(field => field.key === key), row[index] ?? '')]).filter(([, value]) => value !== '')))
      .filter(row => Object.keys(row).length),
  };
}

/** Columns the ERP needs that no Excel column was chosen for. */
export const missingFields = (targets, fields, oneOf = []) => fields.filter(field => !targets.includes(field.key)
  && (field.required || (oneOf.includes(field.key) && !oneOf.some(key => targets.includes(key)))));
