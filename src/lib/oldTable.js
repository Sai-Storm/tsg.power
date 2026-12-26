import { normalizeKey } from './importSchemas.js';

// The table a person makes for old data: which columns, in which order, and how
// many rows. A layout is a list of column keys. Every column is one of the
// module's own fields, so what is typed can be saved and linked. A column the
// ERP does not have is written as "own:<name>" and is kept in the record's
// note or description as "<name>: <value>".

export const MAX_ROWS = 100;
const OWN = 'own:';
export const ownKey = name => OWN + name;
const START_COLUMNS = 10;

/** The field that keeps the values of own columns, or undefined when the module has none. */
export const ownTarget = fields => ['note', 'notes', 'description'].map(key => fields.find(field => field.key === key && field.type === 'text')).find(Boolean);

export const startLayout = (fields, oneOf = []) => fields.filter((field, i) => i < START_COLUMNS || field.required || oneOf.includes(field.key)).map(field => field.key);

/** A saved layout made safe: known columns once each, and every required one. */
export function cleanLayout(saved, fields, oneOf) {
  if (!Array.isArray(saved) || !saved.length) return startLayout(fields, oneOf);
  const known = new Set(fields.map(field => field.key));
  const target = ownTarget(fields);
  const kept = [...new Set(saved)].filter(key => known.has(key) || (target && typeof key === 'string' && key.startsWith(OWN) && key.length > OWN.length));
  return [...fields.filter(field => field.required && !kept.includes(field.key)).map(field => field.key), ...kept];
}

export const layoutColumns = (layout, fields) => layout.map(key => fields.find(field => field.key === key)
  || { key, label: key.slice(OWN.length), type: 'text', own: true });

/** Adds a column by name: the ERP's own column when it has that name, else an own one. */
export function addOwnColumn(layout, fields, name) {
  const label = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!label) return layout;
  const same = value => normalizeKey(value) === normalizeKey(label);
  if (layoutColumns(layout, fields).some(column => same(column.label))) return layout;
  const field = fields.find(item => same(item.label));
  return [...layout, field ? field.key : OWN + label];
}

export function moveColumn(layout, index, step) {
  const to = index + step;
  if (to < 0 || to >= layout.length) return layout;
  const next = [...layout];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}

/** Rows to make: a whole number from 1 to MAX_ROWS. */
export const rowCount = value => Math.min(MAX_ROWS, Math.max(1, Math.floor(Number(value)) || 1));

/** One row as the module saves it: own columns are written into the note or description. */
export function withOwnColumns(row, layout, fields) {
  const own = layoutColumns(layout, fields).filter(column => column.own);
  if (!own.length) return row;
  const target = ownTarget(fields).key;
  const out = { ...row };
  own.forEach(column => delete out[column.key]);
  const text = [row[target], ...own.map(column => (String(row[column.key] ?? '').trim() ? `${column.label}: ${String(row[column.key]).trim()}` : ''))]
    .map(value => String(value ?? '').trim()).filter(Boolean).join(' · ');
  if (text) out[target] = text;
  return out;
}
