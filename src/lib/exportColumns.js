import { humanizeKey } from './format.js';
import { HISTORY_FIELDS } from './historyFields.js';
import { IMPORT_TARGETS } from './importSchemas.js';

// Columns of the Excel lists that old data can also be entered into. The first
// columns are the ones of the old-data table, same names and same order
// (importSchemas.js / historyFields.js); after them come the ERP's own columns,
// such as stock value or status, that old data does not have.
//
// from:  field of the old-data table → column of the list (default: the same name),
//        a function (row → value), or null for a column that only old data has
// extra: the ERP's own columns: a name, or [name, header]

const received = row => /receipt/i.test(row.type || '');
const person = key => row => (row[key] === 'Unassigned' ? '' : row[key]);
const reference = key => row => row.old_reference || row[key];
const INVOICE = {
  fields: IMPORT_TARGETS.receivables.fields,
  from: { old_ref: 'number', job_id: 'job_order', customer_id: 'customer', original_amount: 'invoice_amount', total: 'outstanding', note: null },
  extra: [],
};
const EXPENSE = {
  fields: HISTORY_FIELDS.expenses.fields,
  from: { reference: reference('reference'), job: 'job_order', paid_to: 'employee_source', paid_by: row => row.payment_method || row.payment_source, bank: 'bank_name' },
  extra: ['type', 'status', 'historical'],
};

export const LIST_COLUMNS = {
  customers: { fields: IMPORT_TARGETS.customers.fields, extra: ['code', 'machines'] },
  suppliers: { fields: IMPORT_TARGETS.suppliers.fields, extra: ['number', 'items_supplied', 'qty_bought', 'purchase_value', 'last_purchase'] },
  machines: { fields: IMPORT_TARGETS.machines.fields, from: { customer_id: 'customer' }, extra: [['number', 'Machine code']] },
  inventory: { fields: IMPORT_TARGETS.inventory.fields, from: { supplier_id: 'supplier_name', opening_qty: 'qty_on_hand' }, extra: ['issued', 'stock_value', 'stock_status'] },
  'fixed-assets': { fields: IMPORT_TARGETS['fixed-assets'].fields, from: { supplier_id: 'supplier_name', assigned_to: person('assigned_to_name') }, extra: ['code', 'in_use', 'available'] },
  staff: { fields: IMPORT_TARGETS.staff.fields, extra: ['short_name', 'age', 'national_id', 'active_jobs'] },
  jobs: {
    fields: IMPORT_TARGETS.jobs.fields,
    from: { customer_id: 'customer_name', machine_id: 'machine_code', team_leader: person('team_leader_name'), assigned_to: person('assigned_to_name') },
    extra: ['customer_phone', 'machine_label', 'quotation_number', 'supporting_staff', ['vehicle_label', 'Vehicle']],
  },
  'service-reports': { fields: IMPORT_TARGETS['service-reports'].fields, from: { job_id: 'job_order', technician: 'technician_names' }, extra: ['customer', 'prepared_by'] },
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

// Which list an old-data module is exported as, when the name differs.
const LIST_OF = { receivables: 'invoices', 'cash-bank': 'cash-entries', 'petty-cash': 'petty-cash-claims', income: null, 'opening-stock': null };
// Columns of the lists that a person filled in: they are kept as own columns.
const TYPED = ['quotation_number', 'supporting_staff', 'vehicle_label', 'team_leader_name', 'remarks', 'job_purpose'];
/** Column names the ERP works out by itself in the Excel files of a module (Stock value, Balance…). */
export function workedOutColumns(module) {
  const list = LIST_COLUMNS[module in LIST_OF ? LIST_OF[module] : module];
  const names = (list?.extra || []).map(item => (Array.isArray(item) ? item : [item, humanizeKey(item)])).filter(([key]) => !TYPED.includes(key)).map(([, header]) => header);
  return [...names, ...(module === 'cash-bank' ? ['Balance', 'Source', 'Nature'] : []), ...(module === 'receivables' ? ['Days overdue'] : []),
    ...(module === 'jobs' ? ['Invoiced', 'Received', 'Outstanding', 'Expenses', 'Petty cash claims', 'Service reports'] : [])];
}

const isEmpty = value => value == null || value === '' || (Array.isArray(value) && !value.length);

/**
 * The columns of one list as [{ header, type, value(row) }], or null when the
 * list has no old-data table. ERP columns without any value are left out.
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
