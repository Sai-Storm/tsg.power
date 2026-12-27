// The columns of the modules old records can be entered into, and how each
// value is cleaned. The working Excel lists use the same columns.
//
// field types: text | phone | email | number | date | select | lookup
//   select  options + default; strict = unknown values fall back to the default
//   lookup  matched by name/number against an existing record (lookup: resource)
// unique: the fields that together identify a record already in the ERP.
// adminOnly: master data only an admin may write.
// oneOf: at least one of these columns must be in the table.
// complete / check: fills in or refuses a whole record before it is saved.
// extra: a value used when saving but not stored as a column of its own.
// help: shown on the column name.
// keep: columns stored even though the normal forms do not write them (old numbers).

const f = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });

export const IMPORT_TARGETS = {
  customers: {
    label: 'Customers', resource: 'customers', unique: ['name'],
    fields: [
      f('name', 'Company name', 'text', { required: true }),
      f('trading_name', 'Trading name', 'text'),
      f('customer_type', 'Customer type', 'select', { options: ['Corporate', 'Individual', 'Government', 'Dealer'], default: 'Corporate', strict: true }),
      f('tax_number', 'Tax number', 'text'),
      f('contact_person', 'Contact person', 'text'),
      f('designation', 'Contact designation', 'text'),
      f('phone', 'Phone', 'phone'),
      f('email', 'Email', 'email'),
      f('billing_address', 'Billing address', 'text'),
      f('service_sites', 'Service sites', 'text'),
      f('payment_terms', 'Payment terms', 'select', { options: ['Cash', 'Advance', '15 days', '30 days', 'Custom'] }),
      f('credit_limit', 'Credit limit', 'number'),
      f('status', 'Status', 'select', { options: ['Active', 'Inactive', 'On hold'], default: 'Active', strict: true }),
      f('notes', 'Notes', 'text'),
    ],
  },
  suppliers: {
    label: 'Suppliers', resource: 'suppliers', unique: ['name'], adminOnly: true,
    fields: [
      f('name', 'Supplier name', 'text', { required: true }),
      f('supplier_type', 'Supplier type', 'select', { options: ['Parts', 'Service', 'Contractor', 'General'], default: 'General', strict: true }),
      f('tax_number', 'Tax number', 'text'),
      f('contact', 'Contact person', 'text'),
      f('phone', 'Phone', 'phone'),
      f('email', 'Email', 'email'),
      f('address', 'Address', 'text'),
      f('payment_terms', 'Payment terms', 'text'),
      f('currency', 'Currency', 'text', { default: 'MMK' }),
      f('bank_beneficiary', 'Bank beneficiary', 'text'),
      f('bank_name', 'Bank name', 'text'),
      f('bank_account', 'Bank account', 'text'),
      f('status', 'Status', 'select', { options: ['Active', 'Inactive', 'On hold'], default: 'Active', strict: true }),
      f('notes', 'Notes', 'text'),
    ],
  },
  machines: {
    label: 'Machines', resource: 'machines', unique: ['serial_no'], oneOf: ['name', 'brand', 'model', 'serial_no'], adminOnly: true,
    fields: [
      f('customer_id', 'Customer', 'lookup', { lookup: 'customers' }),
      f('name', 'Machine name', 'text'),
      f('site_location', 'Service site', 'text'),
      f('machine_type', 'Equipment type', 'select', { options: ['Generator', 'Engine', 'Alternator', 'Pump', 'Compressor', 'Chiller', 'Other'], default: 'Generator', strict: true }),
      f('brand', 'Manufacturer', 'text'),
      f('model', 'Model', 'text'),
      f('serial_no', 'Serial number', 'text'),
      f('capacity', 'Capacity', 'number'),
      f('capacity_unit', 'Capacity unit', 'select', { options: ['kVA', 'kW', 'HP', 'L/min', 'Other'] }),
      f('fuel_type', 'Fuel type', 'select', { options: ['Diesel', 'Gas', 'Petrol', 'Electric', 'Other'] }),
      f('meter_hours', 'Meter hours', 'number'),
      f('install_date', 'Installation date', 'date'),
      f('warranty_start', 'Warranty start', 'date'),
      f('warranty_until', 'Warranty end', 'date'),
      f('next_service_date', 'Next service date', 'date'),
      f('status', 'Status', 'select', { options: ['Operational', 'Under Repair', 'Retired'], default: 'Operational', strict: true }),
      f('notes', 'Notes', 'text'),
    ],
  },
  inventory: {
    label: 'Inventory items', resource: 'inventory', unique: ['sku'], adminOnly: true,
    note: 'An opening quantity is added to stock as an "Opening stock" movement. For items already in the ERP use "Opening stock" instead.',
    fields: [
      f('sku', 'Item code', 'text', { required: true }),
      f('name', 'Item name', 'text', { required: true }),
      f('category', 'Category', 'text', { default: 'General' }),
      f('specification', 'Specification / part number', 'text'),
      f('unit', 'Unit', 'text', { default: 'pcs' }),
      f('warehouse', 'Warehouse / bin', 'text', { default: 'Main' }),
      f('supplier_id', 'Preferred supplier', 'lookup', { lookup: 'suppliers' }),
      f('reorder_level', 'Reorder level', 'number'),
      f('cost_price', 'Cost price', 'number'),
      f('sell_price', 'Selling price', 'number'),
      f('status', 'Status', 'select', { options: ['Active', 'Inactive'], default: 'Active', strict: true }),
      f('opening_qty', 'On hand', 'number', { extra: true, help: 'The opening quantity.' }),
      f('notes', 'Notes', 'text'),
    ],
  },
  'opening-stock': {
    label: 'Opening stock (existing items)', resource: 'opening-stock', adminOnly: true,
    note: 'Adds the quantity to items already in the ERP, as an "Opening stock" movement. Undo takes it off again.',
    fields: [
      f('item_id', 'Item', 'lookup', { lookup: 'inventory', required: true }),
      f('quantity', 'Quantity', 'number', { required: true, positive: true }),
      f('note', 'Note', 'text'),
    ],
  },
  'fixed-assets': {
    label: 'Fixed assets', resource: 'fixed-assets', unique: ['asset_tag'], adminOnly: true,
    fields: [
      f('name', 'Asset name', 'text', { required: true }),
      f('asset_tag', 'Asset tag / serial', 'text'),
      f('category', 'Category', 'select', { options: ['Vehicle', 'Plant / machinery', 'IT', 'Furniture', 'Tools', 'Other'], default: 'Other', strict: true }),
      f('purchase_date', 'Purchase date', 'date'),
      f('supplier_id', 'Supplier', 'lookup', { lookup: 'suppliers' }),
      f('quantity', 'Quantity', 'number', { help: 'How many of this asset the company owns. Left empty: 1.' }),
      f('unit_cost', 'Unit price', 'number', { help: 'Price of one unit. The total is worked out as unit price × quantity.' }),
      f('purchase_cost', 'Total purchase cost', 'number', { help: 'Only needed when there is no unit price: the unit price is then total ÷ quantity.' }),
      f('residual_value', 'Residual value', 'number'),
      f('useful_life', 'Useful life (years)', 'number'),
      f('depreciation_method', 'Depreciation method', 'select', { options: ['Straight line', 'Declining balance', 'Not depreciated'], default: 'Straight line', strict: true }),
      f('location', 'Location', 'text'),
      f('assigned_to', 'Custodian', 'lookup', { lookup: 'staff' }),
      f('condition', 'Condition', 'select', { options: ['New', 'Good', 'Needs repair', 'Retired'], default: 'Good', strict: true }),
      f('status', 'Status', 'select', { options: ['Active', 'Maintenance', 'Disposed'], default: 'Active', strict: true }),
      f('warranty_until', 'Warranty expiry', 'date'),
      f('notes', 'Notes', 'text'),
    ],
  },
  staff: {
    label: 'Staff', resource: 'staff', unique: ['name'], adminOnly: true, keep: ['employee_id'],
    fields: [
      f('name', 'Full name', 'text', { required: true }),
      f('phone', 'Phone', 'phone'),
      f('email', 'Email', 'email'),
      f('designation', 'Designation', 'text'),
      f('join_date', 'Join date', 'date'),
      f('salary', 'Salary', 'number'),
      f('status', 'Status', 'select', { options: ['Active', 'Inactive'], default: 'Active', strict: true }),
      f('employee_id', 'Employee ID', 'text', { help: 'Your old employee ID. Left empty: the ERP gives a new one.' }),
      f('date_of_birth', 'Date of birth', 'date'),
      f('blood_group', 'Blood group', 'select', { options: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] }),
      f('emergency_contact', 'Emergency contact', 'text'),
      f('notes', 'Notes', 'text'),
    ],
  },
  jobs: {
    label: 'Job orders (history)', resource: 'jobs', unique: ['number'], adminOnly: true, keep: ['number'],
    note: 'Keep your old job order numbers: other old records link to the job order by that number. Leave it empty and the ERP gives a new number.',
    fields: [
      f('number', 'Job order', 'text', { help: 'Your old job order number. Keep it the same as in your other old records so they link to this job.' }),
      f('job_date', 'Job date', 'date', { required: true }),
      f('customer_id', 'Customer', 'lookup', { lookup: 'customers', required: true }),
      f('title', 'Job title', 'text', { required: true, help: 'A short name for the work.' }),
      f('job_type', 'Job type', 'select', { options: ['Repair', 'Maintenance', 'Installation', 'Inspection', 'Other'], default: 'Repair', strict: true }),
      f('status', 'Status', 'select', { options: ['New', 'Assigned', 'Scheduled', 'In Progress', 'On Hold', 'Waiting for Parts', 'Completed', 'Invoice Generated', 'Closed - Paid', 'Closed - Pending Payment', 'Cancelled'], default: 'Completed', strict: true }),
      f('department', 'Department', 'select', { options: ['Service', 'Installation', 'Maintenance', 'Electrical', 'Mechanical'] }),
      f('site_location', 'Site location', 'text'),
      f('machine_id', 'Machine', 'lookup', { lookup: 'machines' }),
      f('equipment_type', 'Equipment type', 'text'),
      f('equipment_model', 'Equipment model', 'text'),
      f('serial_number', 'Equipment serial number', 'text', { help: 'Only when the machine is not registered in Machines.' }),
      f('team_leader', 'Team leader', 'lookup', { lookup: 'staff' }),
      f('assigned_to', 'Lead technician', 'lookup', { lookup: 'staff' }),
      f('planned_start_date', 'Start date', 'date'),
      f('planned_end_date', 'Completion date', 'date'),
      f('job_amount', 'Job amount', 'number'),
      f('service_charge', 'Service charge', 'number'),
      f('travel_fee', 'Travel fee', 'number'),
      f('additional_charges', 'Additional charges', 'number'),
      f('payment_terms', 'Payment terms', 'text'),
      f('description', 'Job description', 'text'),
      f('scope_of_work', 'Scope of work', 'text'),
      f('note', 'Note', 'text'),
    ],
  },
  'service-reports': {
    label: 'Service reports (history)', resource: 'service-reports', unique: ['number'], adminOnly: true, keep: ['number'],
    note: 'Every report belongs to a job order, so enter the job orders first.',
    fields: [
      f('number', 'Service report', 'text', { help: 'Your old report number. Leave empty for a new one.' }),
      f('job_id', 'Job order', 'lookup', { lookup: 'jobs', required: true }),
      f('service_date', 'Service date', 'date', { required: true }),
      f('technician', 'Technician', 'lookup', { lookup: 'staff', extra: true }),
      f('customer_complaint', 'Customer complaint', 'text'),
      f('findings', 'Findings', 'text'),
      f('work_done', 'Work performed', 'text'),
      f('test_results', 'Test results / readings', 'text'),
      f('recommendations', 'Recommendations', 'text'),
      f('customer_representative', 'Customer representative', 'text'),
      f('customer_acceptance', 'Customer acceptance', 'select', { options: ['Accepted', 'Rejected', 'Pending'], default: 'Accepted', strict: true }),
      f('status', 'Status', 'select', { options: ['Draft', 'Submitted', 'Reviewed', 'Approved', 'Rejected'], default: 'Approved', strict: true }),
      f('notes', 'Notes', 'text'),
    ],
    transform: ({ technician, ...report }) => ({ ...report, technicians: technician ? [technician] : [] }),
  },
  // Income, cash & bank, expenses and petty cash have their columns in historyFields.js.
  receivables: {
    label: 'Opening receivables (unpaid invoices)', resource: 'receivables', unique: ['customer_id', 'date', 'total'], keep: ['number'], oneOf: ['total', 'original_amount'],
    note: 'Same columns as the Invoice Excel. The unpaid part is saved. Paid and cancelled invoices are skipped: enter that money under Income, so it is not counted twice.',
    fields: [
      f('old_ref', 'Invoice', 'text', { extra: true, help: 'Your old invoice number. Left empty: the ERP gives a new one.' }),
      f('job_id', 'Job order', 'lookup', { lookup: 'jobs' }),
      f('customer_id', 'Customer', 'lookup', { lookup: 'customers', required: true }),
      f('date', 'Invoice date', 'date', { required: true }),
      f('due_date', 'Due date', 'date'),
      f('original_amount', 'Invoice amount', 'number', { extra: true, help: 'The full amount of the old invoice.' }),
      f('received', 'Received', 'number', { extra: true, help: 'What the customer already paid before. Only written on the invoice, not added to cash.' }),
      f('total', 'Outstanding', 'number', { help: 'The amount still unpaid. Left empty: Invoice amount less Received.' }),
      f('payment_terms', 'Payment terms', 'text'),
      f('status', 'Status', 'select', { options: ['Draft', 'Issued', 'Unpaid', 'Partially paid', 'Paid', 'Overdue', 'Cancelled', 'Void'], default: 'Issued' }),
      f('po_number', 'PO number', 'text'),
      f('attention', 'Attention', 'text'),
      f('note', 'Note', 'text', { extra: true }),
    ],
    // What is still owed, and which invoices are not saved.
    complete: record => (record.total == null && record.original_amount != null ? { ...record, total: record.original_amount - (record.received || 0) } : record),
    check: record => {
      if (/^(draft|cancelled|void)$/i.test(record.status || '')) return { skip: `${record.status} invoices are not saved` };
      if (record.total == null) return { error: 'Outstanding or Invoice amount is needed' };
      if (record.total < 0) return { error: 'Outstanding is less than 0' };
      if (record.total === 0) return { skip: 'Fully paid: enter the money under Income' };
      return {};
    },
    // The invoice the ERP stores for one opening-balance row.
    transform: ({ old_ref, original_amount, received, note, ...invoice }) => ({
      ...invoice,
      ...(old_ref ? { number: String(old_ref) } : {}),
      items: [{
        description: ['Opening balance', old_ref && `old invoice ${old_ref}`, original_amount && `original amount ${Number(original_amount).toLocaleString('en-US')}`, received && `already received ${Number(received).toLocaleString('en-US')}`, note].filter(Boolean).join(' · '),
        qty: 1, unit: 'lot', unit_price: invoice.total, discount: 0,
      }],
      subtotal: invoice.total, tax_rate: 0, tax: 0, status: 'Issued',
    }),
  },
};

// Where lookups search, and which columns identify a record.
export const LOOKUP_SOURCES = {
  customers: { table: 'customers', columns: ['name', 'trading_name', 'number'] },
  suppliers: { table: 'suppliers', columns: ['name', 'number'] },
  staff: { table: 'staff', columns: ['name', 'employee_id', 'email'] },
  jobs: { table: 'jobs', columns: ['number'] },
  machines: { table: 'machines', columns: ['serial_no', 'number', 'name'] },
  inventory: { table: 'inventory_items', columns: ['sku', 'name'] },
  banks: { table: 'banks', columns: ['name', 'account_number'] },
};

// One comparable key from the unique fields ('' when they are all empty).
export function recordKey(record, unique) {
  if (!unique?.length || !record) return '';
  const parts = unique.map(key => {
    const value = record[key];
    if (value == null || value === '') return '';
    if (typeof value === 'number' || /^-?\d+(\.\d+)?$/.test(String(value))) return String(Number(value));
    return normalizeKey(value);
  });
  return parts.some(Boolean) ? parts.join('|') : '';
}

export const normalizeKey = value => String(value ?? '').toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const monthOf = name => MONTHS[name.slice(0, 4).toLowerCase()] ?? MONTHS[name.slice(0, 3).toLowerCase()];
const iso = (y, m, d) => {
  const year = y < 100 ? 2000 + y : y;
  const date = new Date(Date.UTC(year, m - 1, d));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
};

// Dates as people write them: 2024-01-31, 31/01/2024 (day first), 31-Jan-2024, Jan 31 2024.
export function toIsoDate(value) {
  if (value == null || value === '') return null;
  // A time after the date and a weekday before it do not matter.
  const text = String(value).trim().replace(/[\sT]+\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?\s*([ap]\.?m\.?|Z)?$/i, '').replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*[,.]?\s+/i, '');
  let m = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) {
    let [day, month] = [+m[1], +m[2]];
    if (month > 12 && day <= 12) [day, month] = [month, day];
    return iso(+m[3], month, day);
  }
  m = text.match(/^(\d{1,2})[-\s/.]?([a-z]{3,9})[-\s/.,]*(\d{2,4})$/i);
  if (m && monthOf(m[2])) return iso(+m[3], monthOf(m[2]), +m[1]);
  m = text.match(/^([a-z]{3,9})[-\s/.]+(\d{1,2}),?[-\s/.]+(\d{2,4})$/i);
  if (m && monthOf(m[1])) return iso(+m[3], monthOf(m[1]), +m[2]);
  return null;
}

// "MMK 1,250,000", "1,250,000 Ks", "(5,000)" -> numbers.
export function toNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value == null) return null;
  let text = String(value).trim();
  if (!text || text === '-' || text === '—') return null;
  const negative = /^\(.*\)$/.test(text) || /^-/.test(text);
  text = text.replace(/mmk|kyats?|ks\.?|usd|rs\.?|inr|\$|₹/gi, '').replace(/[,\s()]/g, '').replace(/^-/, '');
  if (!/^\d*\.?\d+$/.test(text)) return null;
  const number = Number(text);
  return negative ? -number : number;
}

const numberAsText = value => (typeof value === 'number' ? value.toLocaleString('fullwide', { useGrouping: false, maximumFractionDigits: 10 }) : String(value).trim());

// Clean one value for a field: { value } or { value, warning } or { error }.
export function normalizeValue(field, raw) {
  const empty = raw == null || String(raw).trim() === '' || String(raw).trim() === '—';
  if (empty) return { value: null };
  switch (field.type) {
    case 'number': {
      const number = toNumber(raw);
      if (number == null) return { error: `${field.label}: "${raw}" is not a number` };
      if (field.positive && !(number > 0)) return number < 0 ? { value: Math.abs(number), warning: `${field.label}: negative amount stored as ${Math.abs(number)}` } : { error: `${field.label} must be more than 0` };
      return { value: number };
    }
    case 'date': {
      const date = toIsoDate(raw);
      return date ? { value: date } : { error: `${field.label}: "${raw}" is not a date` };
    }
    case 'email': {
      const email = String(raw).trim().toLowerCase();
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? { value: email } : { value: email, warning: `${field.label}: "${raw}" does not look like an email` };
    }
    case 'phone': return { value: numberAsText(raw).replace(/\s+/g, ' ') };
    case 'select': {
      const text = String(raw).trim();
      const key = normalizeKey(text);
      const match = field.options.find(option => normalizeKey(option) === key)
        || field.options.find(option => key && (normalizeKey(option).startsWith(key) || key.startsWith(normalizeKey(option))));
      if (match) return { value: match };
      if (field.strict) return { value: field.default ?? null, warning: `${field.label}: "${text}" is not a known value, saved as ${field.default}` };
      return { value: text };
    }
    default: return { value: numberAsText(raw).replace(/\r\n?/g, '\n') };
  }
}
