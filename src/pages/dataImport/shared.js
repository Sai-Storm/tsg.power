import { resolveArchiveUrl } from '../../api/client.js';
import { IMPORT_TARGETS } from '../../lib/importSchemas.js';

export const MAX_FILE_MB = 25;
export const MODULE_LABELS = {
  customers: 'Customers', suppliers: 'Suppliers', machines: 'Machines', inventory: 'Inventory', 'fixed-assets': 'Fixed assets',
  staff: 'Staff', jobs: 'Job orders', quotations: 'Quotations', invoices: 'Invoices', receivables: 'Opening receivables',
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

/** An empty sheet with the right column headers for one import target. */
export async function downloadTemplate(target) {
  const { downloadXlsx } = await import('../../excel.js');
  const schema = IMPORT_TARGETS[target];
  downloadXlsx(`${target}-import-template`, [{
    name: schema.label.slice(0, 31),
    columns: schema.fields.map(field => ({ header: field.label, type: field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text' })),
    rows: [schema.fields.map(field => (field.type === 'select' ? field.default || field.options[0] : field.type === 'date' ? new Date().toISOString().slice(0, 10) : ''))],
  }]);
}
