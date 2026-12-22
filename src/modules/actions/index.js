// Row actions (the "…" menu) for each module. Each module's rules live in its
// own file; this map picks the right one.
import accountActions from './accounts.js';
import { cashClaimActions } from './claims.js';
import jobActions from './jobs.js';
import { invoiceActions, quotationActions } from './sales.js';
import { fixedAssetActions, inventoryActions, machineActions, materialRequestActions, serviceReportActions, supplierActions } from './operations.js';
import { notificationActions, recycleBinActions, salaryActions, staffActions } from './admin.js';

const byModule = {
  accounts: accountActions,
  'recycle-bin': recycleBinActions,
  staff: staffActions,
  notifications: notificationActions,
  salary: salaryActions,
  'cash-claims': cashClaimActions,
  invoices: invoiceActions,
  income: invoiceActions,
  jobs: jobActions,
  quotations: quotationActions,
  'service-reports': serviceReportActions,
  'material-requests': materialRequestActions,
  machines: machineActions,
  'fixed-assets': fixedAssetActions,
  inventory: inventoryActions,
  suppliers: supplierActions,
};

export default function workflowActions(slug, row, columns, role) {
  return byModule[slug]?.(row, columns, role) || [];
}
