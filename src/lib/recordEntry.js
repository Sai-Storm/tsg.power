import { normalizeKey, normalizeValue, recordKey } from './importSchemas.js';

// Historical records for the ERP's other modules (job orders, customers,
// machines, staff…): rows typed into a table, checked in the browser
// against what is already in the ERP, then saved as one undoable batch.
//
// rows:      [{ line, values: { fieldKey: text } }]  (only filled rows)
// lookups:   { customers: Map(normalized name/number → id), … }
// existing:  Map(recordKey → existing record) for the schema's unique fields
// asOf:      date used when a required date is empty
//
// Each row comes back as { line, record, errors, warnings, links, action, note }
// with action 'create', 'skip' (already in the ERP or repeated) or 'error'.
export function prepareEntryRows({ schema, target, rows, lookups, existing, asOf = '' }) {
  const seen = new Set();
  return rows.map(({ line, values }) => {
    let record = {};
    const errors = [];
    const warnings = [];
    const links = {};
    for (const field of schema.fields) {
      let raw = values[field.key];
      if (field.type === 'date' && field.required && (raw == null || String(raw).trim() === '') && asOf) raw = asOf;
      if (field.type === 'lookup') {
        if (raw == null || String(raw).trim() === '') { if (field.required) errors.push(`${field.label} is empty`); continue; }
        const id = lookups?.[field.lookup]?.get(normalizeKey(raw));
        if (id) { record[field.key] = id; links[field.key] = 'linked'; }
        else if (lookups) {
          links[field.key] = 'missing';
          (field.required ? errors : warnings).push(`${field.label}: "${String(raw).trim()}" is not in the ERP${field.required ? '' : ', left empty'}`);
        }
        continue;
      }
      const { value, warning, error } = normalizeValue(field, raw);
      if (error) errors.push(error);
      if (warning) warnings.push(warning);
      const finalValue = value ?? field.default ?? null;
      if (finalValue != null && finalValue !== '') record[field.key] = finalValue;
      else if (field.required && !error) errors.push(`${field.label} is empty`);
    }
    if (target === 'machines' && !record.name && !record.brand && !record.model && !record.serial_no) errors.push('Needs at least a machine name, manufacturer, model or serial number');

    if (schema.complete) record = schema.complete(record);
    const checked = errors.length || !schema.check ? {} : schema.check(record);
    if (checked.error) errors.push(checked.error);

    let action = errors.length ? 'error' : checked.skip ? 'skip' : 'create';
    let note = checked.skip || '';
    const key = action !== 'create' ? '' : recordKey(record, schema.unique);
    if (key) {
      const found = existing?.get(key);
      if (seen.has(key)) { action = 'skip'; note = 'Same as a row above'; }
      else if (found) { action = 'skip'; note = `Already in the ERP${found.number ? ` as ${found.number}` : ''}`; }
      seen.add(key);
    }
    return { line, record, errors, warnings, links, action, note };
  });
}

// Totals for the review step.
export function entryCounts(prepared) {
  return {
    create: prepared.filter(row => row.action === 'create').length,
    skip: prepared.filter(row => row.action === 'skip').length,
    errors: prepared.filter(row => row.action === 'error').length,
    linked: prepared.reduce((sum, row) => sum + Object.values(row.links).filter(state => state === 'linked').length, 0),
  };
}
