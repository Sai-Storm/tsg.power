import { resolveArchiveUrl } from '../../api/client.js';
import { IMPORT_ORDER, isJobLinked, templateGuide } from '../../lib/importSchemas.js';

export const MAX_FILE_MB = 25;
export const MODULE_LABELS = {
  customers: 'Customers', suppliers: 'Suppliers', machines: 'Machines', inventory: 'Inventory', 'fixed-assets': 'Fixed assets',
  staff: 'Staff', jobs: 'Job orders', 'service-reports': 'Service reports', quotations: 'Quotations', invoices: 'Invoices', receivables: 'Opening receivables',
  'opening-stock': 'Opening stock', expenses: 'Expenses', 'cash-entries': 'Cash / bank', salary: 'Salary', other: 'General',
};

export const shortDate = value => (value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const fileSize = bytes => (bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((bytes || 0) / 1024))} KB`);
export const money = value => `${Math.round(Number(value) || 0).toLocaleString('en-US')} MMK`;

/** Open an archived document in a new tab (private files get a 1-hour link). */
export async function openArchived(doc, notify) {
  const win = window.open('', '_blank');
  try {
    const url = await resolveArchiveUrl(doc);
    if (win) win.location.href = url; else window.location.href = url;
  } catch (error) {
    win?.close();
    notify?.(error.message, 'error');
  }
}

/**
 * The blank Excel sheet of one historical-records module, made from the same
 * columns as its page (config: an entry of HISTORY_MODULES). The working Excel files use the same column
 * names. A "Fill in" sheet with the column names, a "How to fill" sheet that explains every
 * column, and the order to import in so job order numbers and names link up.
 */
export async function downloadTemplate(target, config) {
  const { downloadXlsx } = await import('../../excel.js');
  const schema = { label: config.label, note: config.schema?.note || config.help, fields: config.fields || config.schema.fields };
  const typeOf = field => (field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text');
  const notes = [
    schema.note,
    isJobLinked(schema) && 'The job order links each row: write its number exactly as it is in the ERP.',
    `Fill in the "Fill in" sheet, copy it with its column names and paste it on the page. These columns must be filled in: ${schema.fields.filter(field => field.required).map(field => field.label).join(', ')}. Columns you do not need can be left empty or deleted.`,
  ].filter(Boolean).join(' ');
  downloadXlsx(`${target}-old-records`, [
    {
      name: 'Fill in',
      columns: schema.fields.map(field => ({ header: field.label, type: typeOf(field) })),
      rows: [],
    },
    {
      name: 'How to fill',
      title: `${schema.label}: how to fill the "Fill in" sheet`,
      subtitle: notes,
      columns: [
        { header: 'Column', width: 30 }, { header: 'Required?', width: 11 }, { header: 'What to write', width: 70 },
        { header: 'Allowed values', width: 40 }, { header: 'Example', width: 26 },
      ],
      rows: templateGuide(schema),
    },
    {
      name: 'Import order',
      title: 'Import your old data in this order',
      subtitle: 'Later sheets link to earlier ones by name or number, so import them first.',
      columns: [{ header: 'Step', type: 'number', width: 7 }, { header: 'Sheet', width: 30 }, { header: 'Why', width: 70 }, { header: 'This template', width: 14 }],
      rows: IMPORT_ORDER.map(([key, label, why], index) => [index + 1, label, why, key === target ? '◀ this one' : '']),
    },
  ]);
}

// Grid helpers shared by the historical-records editors.
export const blankRow = () => ({ id: Math.random().toString(36).slice(2) });
export const filled = row => Object.entries(row).some(([key, value]) => key !== 'id' && String(value ?? '').trim());
export const today = () => new Date().toISOString().slice(0, 10);
