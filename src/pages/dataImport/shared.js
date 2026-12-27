import { archivedFile, resolveArchiveUrl } from '../../api/client.js';
import { saveBlob, showPreview } from '../../lib/filePreview.js';
import { readSpreadsheet, sheetPreview } from '../../lib/sheetReader.js';

export const MAX_FILE_MB = 25;
// What a stored file can be about. The keys are saved with the file.
export const FILE_TYPES = {
  income: 'Income', expenses: 'Expenses', invoices: 'Invoices', 'cash-entries': 'Cash & bank', 'petty-cash': 'Petty cash',
  jobs: 'Job orders', 'service-reports': 'Service reports', quotations: 'Quotations', customers: 'Customers', suppliers: 'Suppliers',
  machines: 'Machines', inventory: 'Inventory', 'fixed-assets': 'Fixed assets', staff: 'Staff', salary: 'Salary', other: 'Other',
};

export const shortDate = value => (value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const fileSize = bytes => (bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((bytes || 0) / 1024))} KB`);
export const money = value => `${Math.round(Number(value) || 0).toLocaleString('en-US')} MMK`;

const nameOf = doc => doc.file_name || doc.title || 'file';
export const isPdf = doc => /\.pdf$/i.test(nameOf(doc));
/** Old .xls files can be stored and downloaded, but a browser cannot show them. */
export const canView = doc => /\.(xlsx|xlsm|csv|pdf)$/i.test(nameOf(doc));

/** Saves the file on this device, exactly as it was uploaded. */
export async function downloadOldFile(doc) {
  saveBlob(await archivedFile(doc), nameOf(doc));
}

/** Excel files open in the preview window, PDF files in a new tab. */
export async function viewOldFile(doc) {
  if (isPdf(doc)) {
    const win = window.open('', '_blank');
    try {
      const url = await resolveArchiveUrl(doc);
      if (win) win.location.href = url; else window.location.href = url;
    } catch (error) { win?.close(); throw error; }
    return;
  }
  const blob = await archivedFile(doc);
  const sheets = await readSpreadsheet(new File([blob], nameOf(doc)));
  showPreview({ kind: 'excel', title: nameOf(doc), sheets: sheets.map(sheetPreview), maxRows: 1000, download: () => saveBlob(blob, nameOf(doc)) });
}
