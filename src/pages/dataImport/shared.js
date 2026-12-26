import { resolveArchiveUrl } from '../../api/client.js';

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

// Grid helpers shared by the historical-records editors.
export const blankRow = () => ({ id: Math.random().toString(36).slice(2) });
export const filled = row => Object.entries(row).some(([key, value]) => key !== 'id' && String(value ?? '').trim());
export const today = () => new Date().toISOString().slice(0, 10);
