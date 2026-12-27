import { humanizeKey } from './format.js';
import { HISTORY_FIELDS } from './historyFields.js';
import { LIST_FIELDS } from './listFields.js';

// Columns of the Excel lists: first the fixed columns (listFields.js /
// historyFields.js), then the ones the ERP works out, such as stock value.
//
// from:  column → field of the record (default: the same name), a function
//        (row → value), or null for a column that is not in this list
// extra: the ERP's own columns: a name, or [name, header]

const received = row => /receipt/i.test(row.type || '');
const person = key => row => (row[key] === 'Unassigned' ? '' : row[key]);
const reference = key => row => row.old_reference || row[key];
const INVOICE = {
  fields: LIST_FIELDS.invoices,
  from: { old_ref: 'number', job_id: 'job_order', customer_id: 'customer', original_amount: 'invoice_amount', total: 'outstanding', note: null },
  extra: [],
};
const EXPENSE = {
  fields: HISTORY_FIELDS.expenses.fields,
  from: { reference: reference('reference'), job: 'job_order', paid_to: 'employee_source', paid_by: row => row.payment_method || row.payment_source, bank: 'bank_name' },
  extra: ['type', 'status', 'historical'],
};

export const LIST_COLUMNS = {
  customers: { fields: LIST_FIELDS.customers, extra: ['code', 'machines'] },
  suppliers: { fields: LIST_FIELDS.suppliers, extra: ['number', 'items_supplied', 'qty_bought', 'purchase_value', 'last_purchase'] },
  machines: { fields: LIST_FIELDS.machines, from: { customer_id: 'customer' }, extra: [['number', 'Machine code']] },
  inventory: { fields: LIST_FIELDS.inventory, from: { supplier_id: 'supplier_name', opening_qty: 'qty_on_hand' }, extra: ['issued', 'stock_value', 'stock_status'] },
  'fixed-assets': { fields: LIST_FIELDS['fixed-assets'], from: { supplier_id: 'supplier_name', assigned_to: person('assigned_to_name') }, extra: ['code', 'in_use', 'available'] },
  staff: { fields: LIST_FIELDS.staff, extra: ['short_name', 'age', 'national_id', 'active_jobs'] },
  jobs: {
    fields: LIST_FIELDS.jobs,
    from: { customer_id: 'customer_name', machine_id: 'machine_code', team_leader: person('team_leader_name'), assigned_to: person('assigned_to_name') },
    extra: ['customer_phone', 'machine_label', 'quotation_number', 'supporting_staff', ['vehicle_label', 'Vehicle']],
  },
  'service-reports': { fields: LIST_FIELDS['service-reports'], from: { job_id: 'job_order', technician: 'technician_names' }, extra: ['customer', 'prepared_by'] },
  invoices: INVOICE,
  income: INVOICE,
  expenses: EXPENSE,
  'cash-claims': EXPENSE,
  'cash-entries': {
    fields: HISTORY_FIELDS['cash-bank'].fields,
    from: { reference: reference('number'), category: 'reference_type', job: 'job_order', party: row => row.counterparty || row.account, bank: 'bank_name', bank_reference: 'source_id',
      cash_in: row => (received(row) ? row.amount : ''), cash_out: row => (received(row) ? '' : row.amount) },
    extra: ['type', 'status', ['team_leader_name', 'Team leader'], 'remarks', 'historical'],
  },
  'cash-book': { fields: HISTORY_FIELDS['cash-bank'].fields, from: { job: 'job_order', method: null, bank: null, bank_reference: null }, extra: ['balance', 'source'] },
  'petty-cash-claims': {
    fields: HISTORY_FIELDS['petty-cash'].fields,
    from: { date: 'claim_date', voucher: 'number', entry: () => 'Spent', job: 'job_number', staff: 'staff_name', method: 'repaid_method', bank: 'repaid_bank_name' },
    extra: ['job_purpose', 'status'],
  },
};

const isEmpty = value => value == null || value === '' || (Array.isArray(value) && !value.length);

/**
 * The columns of one list as [{ header, type, value(row) }], or null when the
 * list has no fixed columns. ERP columns without any value are left out.
 */
export function listColumns(resource, rows) {
  const list = LIST_COLUMNS[resource];
  if (!list) return null;
  const { fields, from = {}, extra = [] } = list;
  return [
    ...fields.filter(field => from[field.key] !== null).map(field => {
      const source = from[field.key] ?? field.key;
      return { header: field.label, type: ['number', 'date'].includes(field.type) ? field.type : 'text', value: typeof source === 'function' ? source : row => row[source] };
    }),
    ...extra.map(item => (Array.isArray(item) ? item : [item, humanizeKey(item)]))
      .filter(([key]) => rows.some(row => !isEmpty(row[key])))
      .map(([key, header]) => ({ header, value: row => row[key] })),
  ];
}
