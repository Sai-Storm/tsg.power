import { adminOnly, statusOf } from './shared.js';

export function serviceReportActions(row, columns, role) {
  const status = statusOf(row, columns);
  if (status === 'draft') return [{ label: 'Submit for review', action: 'status', status: 'Submitted' }];
  if (status === 'submitted') return adminOnly(role, [{ label: 'Mark reviewed', action: 'status', status: 'Reviewed' }]);
  if (status === 'reviewed') return adminOnly(role, [{ label: 'Approve report', action: 'status', status: 'Approved' }, { label: 'Reject report', action: 'status', status: 'Rejected' }]);
  if (status === 'rejected') return [{ label: 'Resubmit', action: 'status', status: 'Submitted' }];
  return [];
}

export function materialRequestActions(row, columns, role) {
  const status = statusOf(row, columns);
  if (['pending', 'pending approval'].includes(status)) return adminOnly(role, [{ label: 'Approve', action: 'status', status: 'Approved' }, { label: 'Reject', action: 'status', status: 'Rejected' }]);
  if (status === 'approved' || status === 'partially issued') return adminOnly(role, [{ label: 'Issue materials', action: 'issue-materials' }]);
  if (status === 'issued') return adminOnly(role, [{ label: 'Record return', action: 'return-materials' }]);
  return [];
}

// Fixed assets: check units out to a person / job and record them coming back.
export function fixedAssetActions(row, _columns, role) {
  if (role !== 'Admin') return [];
  const record = row._record || {};
  const available = Number(record.available ?? 0);
  const inUse = Number(record.in_use ?? 0);
  return [
    ...(available > 0 && !/disposed/i.test(record.status || '') ? [{ label: 'Check out', action: 'asset-checkout' }] : []),
    ...(inUse > 0 ? [{ label: 'Record return', action: 'asset-return' }] : []),
    { label: 'Check-out history', action: 'asset-history' },
  ];
}

// Inventory: receive stock from a supplier, count it, see every movement.
export const inventoryActions = (_row, _columns, role) => (role === 'Admin'
  ? [{ label: 'Receive stock', action: 'stock-receive' }, { label: 'Stock count', action: 'stock-count' }, { label: 'Stock history', action: 'stock-history' }]
  : []);

export const supplierActions = (_row, _columns, role) => (role === 'Admin'
  ? [{ label: 'Record purchase', action: 'supplier-purchase' }, { label: 'Purchase history', action: 'supplier-history' }]
  : []);

// A machine due for service becomes a draft job order in one click.
export const machineActions = (_row, _columns, role) => (role === 'Admin' ? [{ label: 'Create service job order', action: 'machine-job' }] : []);
