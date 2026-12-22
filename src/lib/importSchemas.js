import { serialToIsoDate } from './sheetReader.js';

// What an Excel sheet can be imported into, and how each column is cleaned.
//
// field types: text | phone | email | number | date | select | lookup
//   select  options + default; strict = unknown values fall back to the default
//   lookup  matched by name/number against an existing record (lookup: resource)
// unique: the fields that together identify a record already in the ERP.
//   With one field the existing record can also be updated from the sheet.
// adminOnly: master data only an admin may write.
// extra: a value used by the import but not stored as a column of its own.
// help / example: shown in the template's "How to fill" sheet and on the import page.
// keep: columns stored even though the normal forms do not write them (old numbers).
// part: one of several amount columns that stand in for Amount (Cash in / Cash out,
//   Cash / Bank, Given / Spent…). A row fills one of them; the part's values
//   (type, method, movement) are used unless the sheet has its own column for them.

const f = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });

export const IMPORT_TARGETS = {
  customers: {
    label: 'Customers', resource: 'customers', unique: ['name'],
    fields: [
      f('name', 'Company name', 'text', { required: true, synonyms: ['customer', 'customer name', 'company', 'company name', 'client', 'client name', 'legal name'] }),
      f('trading_name', 'Trading name', 'text', { synonyms: ['brand', 'dba', 'short name'] }),
      f('customer_type', 'Customer type', 'select', { options: ['Corporate', 'Individual', 'Government', 'Dealer'], default: 'Corporate', strict: true, synonyms: ['type', 'category'] }),
      f('tax_number', 'Tax number', 'text', { synonyms: ['tax id', 'tin', 'registration', 'registration no', 'reg no', 'company registration'] }),
      f('contact_person', 'Contact person', 'text', { synonyms: ['contact', 'contact name', 'attention', 'person in charge', 'pic'] }),
      f('designation', 'Contact designation', 'text', { synonyms: ['position', 'job title'] }),
      f('phone', 'Phone', 'phone', { synonyms: ['mobile', 'tel', 'telephone', 'phone no', 'phone number', 'contact number', 'contact no'] }),
      f('email', 'Email', 'email', { synonyms: ['e mail', 'mail', 'email address'] }),
      f('billing_address', 'Billing address', 'text', { synonyms: ['address', 'office address', 'company address'] }),
      f('service_sites', 'Service sites', 'text', { synonyms: ['site', 'site address', 'sites', 'location'] }),
      f('payment_terms', 'Payment terms', 'select', { options: ['Cash', 'Advance', '15 days', '30 days', 'Custom'], synonyms: ['terms', 'credit terms'] }),
      f('credit_limit', 'Credit limit', 'number'),
      f('status', 'Status', 'select', { options: ['Active', 'Inactive', 'On hold'], default: 'Active', strict: true }),
      f('notes', 'Notes', 'text', { synonyms: ['remark', 'remarks', 'comment', 'comments', 'note'] }),
    ],
  },
  suppliers: {
    label: 'Suppliers', resource: 'suppliers', unique: ['name'], adminOnly: true,
    fields: [
      f('name', 'Supplier name', 'text', { required: true, synonyms: ['supplier', 'vendor', 'vendor name', 'company', 'company name'] }),
      f('supplier_type', 'Supplier type', 'select', { options: ['Parts', 'Service', 'Contractor', 'General'], default: 'General', strict: true, synonyms: ['type', 'category'] }),
      f('tax_number', 'Tax number', 'text', { synonyms: ['tax id', 'tin', 'registration', 'reg no'] }),
      f('contact', 'Contact person', 'text', { synonyms: ['contact', 'contact name', 'person in charge', 'pic'] }),
      f('phone', 'Phone', 'phone', { synonyms: ['mobile', 'tel', 'telephone', 'phone no', 'contact number', 'contact no'] }),
      f('email', 'Email', 'email', { synonyms: ['e mail', 'mail', 'email address'] }),
      f('address', 'Address', 'text', { synonyms: ['office address', 'location'] }),
      f('payment_terms', 'Payment terms', 'text', { synonyms: ['terms', 'credit terms'] }),
      f('currency', 'Currency', 'text', { default: 'MMK' }),
      f('bank_beneficiary', 'Bank beneficiary', 'text', { synonyms: ['beneficiary', 'account name'] }),
      f('bank_name', 'Bank name', 'text', { synonyms: ['bank'] }),
      f('bank_account', 'Bank account', 'text', { synonyms: ['account no', 'account number', 'bank account no'] }),
      f('status', 'Status', 'select', { options: ['Active', 'Inactive', 'On hold'], default: 'Active', strict: true }),
    ],
  },
  machines: {
    label: 'Machines', resource: 'machines', unique: ['serial_no'], adminOnly: true,
    fields: [
      f('customer_id', 'Customer (name or code)', 'lookup', { lookup: 'customers', synonyms: ['customer', 'customer name', 'owner', 'client'] }),
      f('name', 'Machine name', 'text', { synonyms: ['machine', 'equipment', 'equipment name', 'description'] }),
      f('site_location', 'Service site', 'text', { synonyms: ['site', 'location', 'site location', 'address'] }),
      f('machine_type', 'Equipment type', 'select', { options: ['Generator', 'Engine', 'Alternator', 'Pump', 'Compressor', 'Chiller', 'Other'], default: 'Generator', strict: true, synonyms: ['type', 'equipment type', 'machine type'] }),
      f('brand', 'Manufacturer', 'text', { synonyms: ['make', 'brand', 'manufacturer'] }),
      f('model', 'Model', 'text', { synonyms: ['model no', 'model number'] }),
      f('serial_no', 'Serial number', 'text', { synonyms: ['serial', 'serial no', 's n', 'sn', 'engine no', 'engine number'] }),
      f('capacity', 'Capacity', 'number', { synonyms: ['rating', 'size', 'kva', 'kw'] }),
      f('capacity_unit', 'Capacity unit', 'select', { options: ['kVA', 'kW', 'HP', 'L/min', 'Other'], synonyms: ['unit'] }),
      f('fuel_type', 'Fuel type', 'select', { options: ['Diesel', 'Gas', 'Petrol', 'Electric', 'Other'], synonyms: ['fuel'] }),
      f('meter_hours', 'Meter hours', 'number', { synonyms: ['running hours', 'hours', 'hour meter', 'hrs'] }),
      f('install_date', 'Installation date', 'date', { synonyms: ['installed', 'installed on', 'commissioning date'] }),
      f('warranty_start', 'Warranty start', 'date'),
      f('warranty_until', 'Warranty end', 'date', { synonyms: ['warranty', 'warranty expiry', 'warranty until', 'warranty end date'] }),
      f('next_service_date', 'Next service date', 'date', { synonyms: ['next service', 'service due'] }),
      f('status', 'Status', 'select', { options: ['Operational', 'Under Repair', 'Retired'], default: 'Operational', strict: true }),
    ],
  },
  inventory: {
    label: 'Inventory items', resource: 'inventory', unique: ['sku'], adminOnly: true,
    note: 'An opening quantity is added to stock as an "Opening stock" movement. For items already in the ERP use "Opening stock" instead.',
    fields: [
      f('sku', 'Item code', 'text', { required: true, synonyms: ['sku', 'code', 'item code', 'part code', 'item no', 'stock code'] }),
      f('name', 'Item name', 'text', { required: true, synonyms: ['item', 'description', 'item description', 'product', 'product name'] }),
      f('category', 'Category', 'text', { default: 'General', synonyms: ['group', 'type', 'item group'] }),
      f('specification', 'Specification / part number', 'text', { synonyms: ['spec', 'part number', 'part no', 'pn'] }),
      f('unit', 'Unit', 'text', { default: 'pcs', synonyms: ['uom', 'unit of measure', 'units'] }),
      f('warehouse', 'Warehouse / bin', 'text', { default: 'Main', synonyms: ['store', 'location', 'bin'] }),
      f('supplier_id', 'Preferred supplier', 'lookup', { lookup: 'suppliers', synonyms: ['supplier', 'vendor'] }),
      f('reorder_level', 'Reorder level', 'number', { synonyms: ['reorder', 'min qty', 'minimum', 'reorder qty'] }),
      f('cost_price', 'Cost price', 'number', { synonyms: ['cost', 'unit cost', 'purchase price', 'buying price'] }),
      f('sell_price', 'Selling price', 'number', { synonyms: ['price', 'sell price', 'sale price', 'unit price', 'selling price', 'rate'] }),
      f('status', 'Status', 'select', { options: ['Active', 'Inactive'], default: 'Active', strict: true }),
      f('opening_qty', 'Opening quantity', 'number', { extra: true, synonyms: ['qty', 'quantity', 'on hand', 'qty on hand', 'stock', 'balance', 'closing stock', 'opening stock', 'balance qty'] }),
    ],
  },
  'opening-stock': {
    label: 'Opening stock (existing items)', resource: 'opening-stock', adminOnly: true,
    note: 'Adds the quantity to items already in the ERP, as an "Opening stock" movement. Undo takes it off again.',
    fields: [
      f('item_id', 'Item (code or name)', 'lookup', { lookup: 'inventory', required: true, synonyms: ['item', 'item code', 'sku', 'code', 'part code', 'item name', 'description'] }),
      f('quantity', 'Quantity', 'number', { required: true, positive: true, synonyms: ['qty', 'on hand', 'qty on hand', 'stock', 'balance', 'closing stock', 'opening stock', 'balance qty'] }),
      f('note', 'Note', 'text', { synonyms: ['remark', 'remarks', 'location', 'notes'] }),
    ],
  },
  'fixed-assets': {
    label: 'Fixed assets', resource: 'fixed-assets', unique: ['asset_tag'], adminOnly: true,
    fields: [
      f('name', 'Asset name', 'text', { required: true, synonyms: ['asset', 'description', 'item'] }),
      f('asset_tag', 'Asset tag / serial', 'text', { synonyms: ['tag', 'asset code', 'asset no', 'serial', 'serial no', 'code'] }),
      f('category', 'Category', 'select', { options: ['Vehicle', 'Plant / machinery', 'IT', 'Furniture', 'Tools', 'Other'], default: 'Other', strict: true, synonyms: ['type', 'asset type', 'group'] }),
      f('purchase_date', 'Purchase date', 'date', { synonyms: ['purchased', 'date', 'bought on', 'acquisition date'] }),
      f('supplier_id', 'Supplier', 'lookup', { lookup: 'suppliers', synonyms: ['supplier', 'vendor'] }),
      f('quantity', 'Quantity', 'number', { synonyms: ['qty', 'quantity owned', 'units', 'count', 'no of units'], example: '30', help: 'How many of this asset the company owns. Left empty: 1.' }),
      f('unit_cost', 'Unit price', 'number', { synonyms: ['unit cost', 'price per unit', 'rate', 'unit price'], example: '15,000', help: 'Price of one unit. The total is worked out as unit price × quantity.' }),
      f('purchase_cost', 'Total purchase cost', 'number', { synonyms: ['cost', 'price', 'amount', 'value', 'purchase cost', 'total cost'], help: 'Only needed when there is no unit price: the unit price is then total ÷ quantity.' }),
      f('residual_value', 'Residual value', 'number', { synonyms: ['salvage value', 'scrap value'] }),
      f('useful_life', 'Useful life (years)', 'number', { synonyms: ['life', 'useful life', 'years'] }),
      f('depreciation_method', 'Depreciation method', 'select', { options: ['Straight line', 'Declining balance', 'Not depreciated'], default: 'Straight line', strict: true, synonyms: ['depreciation'] }),
      f('location', 'Location', 'text', { synonyms: ['site', 'office'] }),
      f('assigned_to', 'Custodian (staff name)', 'lookup', { lookup: 'staff', synonyms: ['custodian', 'assigned to', 'user', 'holder'] }),
      f('condition', 'Condition', 'select', { options: ['New', 'Good', 'Needs repair', 'Retired'], default: 'Good', strict: true }),
      f('status', 'Status', 'select', { options: ['Active', 'Maintenance', 'Disposed'], default: 'Active', strict: true }),
      f('warranty_until', 'Warranty expiry', 'date', { synonyms: ['warranty', 'warranty end'] }),
    ],
  },
  staff: {
    label: 'Staff', resource: 'staff', unique: ['name'], adminOnly: true,
    fields: [
      f('name', 'Full name', 'text', { required: true, synonyms: ['name', 'staff', 'staff name', 'employee', 'employee name'] }),
      f('phone', 'Phone', 'phone', { synonyms: ['mobile', 'tel', 'phone no', 'contact number', 'contact no'] }),
      f('email', 'Email', 'email', { synonyms: ['e mail', 'mail', 'email address'] }),
      f('designation', 'Designation', 'text', { synonyms: ['position', 'job title', 'title', 'role', 'post'] }),
      f('join_date', 'Join date', 'date', { synonyms: ['joined', 'joining date', 'date joined', 'start date', 'hire date', 'date of joining'] }),
      f('salary', 'Salary', 'number', { synonyms: ['basic salary', 'monthly salary', 'basic', 'wage'] }),
      f('status', 'Status', 'select', { options: ['Active', 'Inactive'], default: 'Active', strict: true }),
    ],
  },
  jobs: {
    label: 'Job orders (history)', resource: 'jobs', unique: ['number'], adminOnly: true, keep: ['number'],
    note: 'Write your old job order numbers in "Job order number": expenses, cash / bank, unpaid invoices and service reports imported later link to the job order by that number. Leave it empty and the ERP gives a new number.',
    fields: [
      f('number', 'Job order number', 'text', { synonyms: ['job', 'job no', 'job order', 'job order no', 'job number', 'jo no', 'jo', 'work order', 'wo no'], help: 'Your old job order number. Keep it the same as in your other sheets so they link to this job.', example: 'TSG-NP-Jan-001' }),
      f('job_date', 'Job date', 'date', { required: true, synonyms: ['date', 'job date', 'order date', 'opened', 'received date'] }),
      f('customer_id', 'Customer (name or code)', 'lookup', { lookup: 'customers', required: true, synonyms: ['customer', 'customer name', 'client', 'client name'] }),
      f('title', 'Job title', 'text', { required: true, synonyms: ['title', 'job title', 'job', 'subject', 'work'], help: 'A short name for the work.', example: '500 kVA generator overhaul' }),
      f('job_type', 'Job type', 'select', { options: ['Repair', 'Maintenance', 'Installation', 'Inspection', 'Other'], default: 'Repair', strict: true, synonyms: ['type', 'job type', 'service type', 'work type'] }),
      f('status', 'Status', 'select', { options: ['New', 'Assigned', 'Scheduled', 'In Progress', 'On Hold', 'Waiting for Parts', 'Completed', 'Invoice Generated', 'Closed - Paid', 'Closed - Pending Payment', 'Cancelled'], default: 'Completed', strict: true, synonyms: ['status', 'job status', 'state'] }),
      f('department', 'Department', 'select', { options: ['Service', 'Installation', 'Maintenance', 'Electrical', 'Mechanical'], synonyms: ['dept', 'section', 'division'] }),
      f('site_location', 'Site location', 'text', { synonyms: ['site', 'location', 'site address', 'address'], example: 'Thilawa SEZ, Yangon' }),
      f('machine_id', 'Machine (serial number or name)', 'lookup', { lookup: 'machines', synonyms: ['machine', 'machine serial', 'serial no', 'serial number', 'equipment', 'generator'] }),
      f('equipment_type', 'Equipment type', 'text', { synonyms: ['equipment type', 'machine type'], example: 'Generator' }),
      f('equipment_model', 'Equipment model', 'text', { synonyms: ['model', 'model no'], example: 'Cummins C500D5' }),
      f('serial_number', 'Equipment serial number', 'text', { synonyms: ['equipment serial', 'engine no'], help: 'Only when the machine is not registered in Machines.' }),
      f('team_leader', 'Team leader (staff name)', 'lookup', { lookup: 'staff', synonyms: ['team leader', 'leader', 'supervisor', 'engineer in charge'] }),
      f('assigned_to', 'Lead technician (staff name)', 'lookup', { lookup: 'staff', synonyms: ['technician', 'lead technician', 'assigned to', 'engineer'] }),
      f('planned_start_date', 'Start date', 'date', { synonyms: ['start', 'start date', 'planned start', 'from'] }),
      f('planned_end_date', 'Completion date', 'date', { synonyms: ['end', 'end date', 'completion', 'completed on', 'finish date', 'due date', 'to'] }),
      f('job_amount', 'Job amount', 'number', { synonyms: ['amount', 'job amount', 'job value', 'contract amount', 'value', 'price', 'total'], example: '2,500,000' }),
      f('additional_charges', 'Additional charges', 'number', { synonyms: ['extra charges', 'additional', 'extra'] }),
      f('payment_terms', 'Payment terms', 'text', { synonyms: ['terms', 'credit terms'], example: '30 days' }),
      f('description', 'Job description', 'text', { synonyms: ['description', 'details', 'problem', 'complaint'] }),
      f('scope_of_work', 'Scope of work', 'text', { synonyms: ['scope', 'work scope', 'work to do'] }),
      f('note', 'Note', 'text', { synonyms: ['remark', 'remarks', 'notes', 'comment'] }),
    ],
  },
  'service-reports': {
    label: 'Service reports (history)', resource: 'service-reports', unique: ['number'], adminOnly: true, keep: ['number'],
    note: 'Every report belongs to a job order: write the job order number exactly as it is in the ERP (import the job orders first).',
    fields: [
      f('number', 'Service report number', 'text', { synonyms: ['report', 'report no', 'service report', 'service report no', 'sr no', 'sr'], help: 'Your old report number. Leave empty for a new one.', example: 'SR-NP-Jan-001' }),
      f('job_id', 'Job order number', 'lookup', { lookup: 'jobs', required: true, synonyms: ['job', 'job no', 'job order', 'job order no', 'job number', 'jo no'] }),
      f('service_date', 'Service date', 'date', { required: true, synonyms: ['date', 'service date', 'visit date', 'delivered', 'report date'] }),
      f('technician', 'Technician (staff name)', 'lookup', { lookup: 'staff', extra: true, synonyms: ['technician', 'engineer', 'prepared by', 'serviced by'] }),
      f('customer_complaint', 'Customer complaint', 'text', { synonyms: ['complaint', 'problem', 'issue', 'fault'] }),
      f('findings', 'Findings', 'text', { synonyms: ['inspection', 'inspection findings', 'diagnosis', 'cause'] }),
      f('work_done', 'Work performed', 'text', { synonyms: ['work done', 'work performed', 'action taken', 'action', 'repair done', 'description'] }),
      f('test_results', 'Test results / readings', 'text', { synonyms: ['test', 'readings', 'test result', 'results'] }),
      f('recommendations', 'Recommendations', 'text', { synonyms: ['recommendation', 'advice', 'next action'] }),
      f('customer_representative', 'Customer representative', 'text', { synonyms: ['customer rep', 'received by', 'signed by', 'customer name'] }),
      f('customer_acceptance', 'Customer acceptance', 'select', { options: ['Accepted', 'Rejected', 'Pending'], default: 'Accepted', strict: true, synonyms: ['acceptance', 'accepted'] }),
      f('status', 'Status', 'select', { options: ['Draft', 'Submitted', 'Reviewed', 'Approved', 'Rejected'], default: 'Approved', strict: true }),
    ],
    transform: ({ technician, ...report }) => ({ ...report, technicians: technician ? [technician] : [] }),
  },
  expenses: {
    label: 'Company expenses (history)', resource: 'expenses', unique: ['date', 'amount', 'description'],
    note: 'Historical expenses are imported as Approved so they show in reports without going through approval again.',
    fields: [
      f('date', 'Expense date', 'date', { required: true, synonyms: ['date', 'day', 'dated', 'dt', 'expense date', 'voucher date', 'bill date', 'invoice date', 'receipt date', 'entry date', 'posting date', 'transaction date', 'paid on', 'paid date', 'payment date', 'spent on', 'issued', 'issue date', 'created', 'created at', 'created date', 'submitted', 'submitted on'] }),
      f('category', 'Category', 'select', { options: ['Travel', 'Fuel', 'Meals', 'Accommodation', 'Materials', 'Job', 'Office', 'Other'], default: 'Other', strict: true, synonyms: ['expense type', 'type', 'account', 'head'] }),
      f('amount', 'Amount', 'number', { required: true, positive: true, synonyms: ['amount', 'total', 'value', 'debit', 'cost', 'amount mmk', 'paid'] }),
      f('description', 'Description', 'text', { synonyms: ['particulars', 'details', 'purpose', 'narration', 'remarks', 'memo'] }),
      f('supplier_name', 'Paid to / supplier', 'text', { synonyms: ['supplier', 'vendor', 'paid to', 'payee'] }),
      f('job_id', 'Job order number', 'lookup', { lookup: 'jobs', synonyms: ['job', 'job no', 'job order', 'job number'] }),
      f('employee_id', 'Staff member', 'lookup', { lookup: 'staff', synonyms: ['staff', 'employee', 'paid by staff'] }),
      f('office_type', 'Office expense type', 'text'),
      f('payment_source', 'Paid by', 'select', { options: ['Company cash', 'Company card', 'Employee'], default: 'Company cash', strict: true, synonyms: ['paid by', 'payment', 'payment method', 'source'] }),
      f('currency', 'Currency', 'text', { default: 'MMK' }),
      f('status', 'Status', 'select', { options: ['Approved', 'Paid', 'Submitted', 'Rejected'], default: 'Approved', strict: true }),
    ],
  },
  'cash-entries': {
    label: 'Cash / bank transactions (history)', resource: 'cash-entries', unique: ['date', 'type', 'amount', 'counterparty'],
    note: 'Rows are imported as Posted, so they show on the Cash board (by month and by bank). Rows from before your opening cash balance date are already in that balance: set their Status to Approved so they are not counted twice.',
    fields: [
      f('date', 'Transaction date', 'date', { required: true, synonyms: [...new Set(['date', 'day', 'dated', 'dt', 'expense date', 'voucher date', 'bill date', 'invoice date', 'receipt date', 'entry date', 'posting date', 'transaction date', 'paid on', 'paid date', 'payment date', 'spent on', 'issued', 'issue date', 'created', 'created at', 'created date', 'submitted', 'submitted on', 'txn date', 'value date'])] }),
      f('type', 'Type', 'select', { options: ['Receipt', 'Payment', 'Transfer'], default: 'Payment', strict: true, synonyms: ['type', 'in out', 'transaction type', 'dr cr'] }),
      f('amount', 'Amount', 'number', { required: true, positive: true, synonyms: ['amount', 'value', 'total', 'amount mmk'] }),
      f('cash_in', 'Cash in', 'number', { extra: true, part: { type: 'Receipt' }, synonyms: ['cash in', 'in', 'money in', 'receipt', 'receipts', 'received', 'amount received', 'debit', 'dr', 'deposit', 'deposits', 'income', 'inflow'],
        help: 'Use Cash in and Cash out instead of Amount when the sheet has two money columns. Each row fills one of them.' }),
      f('cash_out', 'Cash out', 'number', { extra: true, part: { type: 'Payment' }, synonyms: ['cash out', 'out', 'money out', 'payment', 'payments', 'paid', 'amount paid', 'credit', 'cr', 'withdrawal', 'withdrawals', 'expense', 'expenses', 'outflow'] }),
      f('counterparty', 'Received from / paid to', 'text', { synonyms: ['party', 'payee', 'payer', 'customer', 'supplier', 'received from', 'paid to', 'name'] }),
      f('account', 'Cash / bank account', 'text', { default: 'Cash', synonyms: ['account', 'cash account'] }),
      f('method', 'Payment method', 'select', { options: ['Cash', 'Bank Transfer', 'Mobile Banking', 'Cheque', 'Other'], default: 'Cash', synonyms: ['method', 'mode', 'payment mode'] }),
      f('bank_id', 'Bank name', 'lookup', { lookup: 'banks', synonyms: ['bank', 'bank name', 'bank account'], help: 'The bank as it is named in Settings → Company → Bank accounts. Empty = cash.' }),
      f('reference_type', 'Reference type', 'text', { default: 'Opening data' }),
      f('source_id', 'Reference number', 'text', { synonyms: ['reference', 'ref', 'ref no', 'voucher', 'voucher no', 'receipt no', 'cheque no'] }),
      f('job_id', 'Job order number', 'lookup', { lookup: 'jobs', synonyms: ['job', 'job no', 'job order'] }),
      f('description', 'Description', 'text', { synonyms: ['particulars', 'details', 'narration', 'remarks', 'purpose', 'memo'] }),
      f('status', 'Status', 'select', { options: ['Draft', 'Pending Approval', 'Approved', 'Rejected', 'Posted'], default: 'Posted', strict: true }),
    ],
  },
  income: {
    label: 'Income (history)', resource: 'cash-entries', unique: ['date', 'amount', 'counterparty'],
    note: 'Old money received: customer receipts and other income. Each row becomes a posted cash / bank receipt, so it shows on the Cash board and in its Excel as income. Rows from before your opening cash balance date are already in that balance: set their Status to Approved so they are not counted twice.',
    fields: [
      f('date', 'Date received', 'date', { required: true, synonyms: ['date', 'day', 'dated', 'dt', 'receipt date', 'received on', 'received date', 'payment date', 'paid on', 'collection date', 'entry date', 'transaction date', 'value date', 'invoice date'] }),
      f('amount', 'Amount', 'number', { required: true, positive: true, synonyms: ['amount', 'received', 'amount received', 'income', 'cash in', 'credit', 'collected', 'value', 'total', 'amount mmk'] }),
      f('amount_cash', 'Received in cash', 'number', { extra: true, part: { method: 'Cash' }, synonyms: ['cash', 'in cash', 'cash amount', 'cash received', 'amount received cash', 'received cash', 'income cash', 'amount cash'],
        help: 'Use Received in cash and Received in bank instead of Amount when the sheet has a column for each. Each row fills one of them.' }),
      f('amount_bank', 'Received in bank', 'number', { extra: true, part: { method: 'Bank Transfer' }, synonyms: ['bank', 'in bank', 'bank amount', 'bank received', 'amount received bank', 'received bank', 'income bank', 'amount bank', 'bank transfer', 'transfer'] }),
      f('counterparty', 'Received from', 'text', { synonyms: ['customer', 'customer name', 'client', 'party', 'payer', 'received from', 'name'] }),
      f('reference_type', 'Income type', 'text', { default: 'Income (old data)', synonyms: ['income type', 'category', 'type', 'head', 'account head', 'nature'], help: 'For example Customer receipt, Service income, Rental income. Empty = Income (old data).', example: 'Customer receipt' }),
      f('method', 'Payment method', 'select', { options: ['Cash', 'Bank Transfer', 'Mobile Banking', 'Cheque', 'Other'], default: 'Cash', synonyms: ['method', 'mode', 'payment mode', 'payment method'] }),
      f('bank_id', 'Bank name', 'lookup', { lookup: 'banks', synonyms: ['bank', 'bank name', 'bank account'], help: 'The bank as it is named in Settings → Company → Bank accounts. Empty = cash.' }),
      f('source_id', 'Receipt / reference number', 'text', { synonyms: ['reference', 'ref', 'ref no', 'receipt', 'receipt no', 'voucher', 'voucher no', 'invoice', 'invoice no', 'slip no', 'cheque no'] }),
      f('job_id', 'Job order number', 'lookup', { lookup: 'jobs', synonyms: ['job', 'job no', 'job order', 'job number'] }),
      f('description', 'Description', 'text', { synonyms: ['particulars', 'details', 'narration', 'remarks', 'purpose', 'memo'] }),
      f('status', 'Status', 'select', { options: ['Posted', 'Approved'], default: 'Posted', strict: true }),
    ],
    transform: record => ({ ...record, type: 'Receipt', account: record.bank_id ? 'Bank' : 'Cash' }),
  },
  'petty-cash': {
    label: 'Petty cash (history)', resource: 'cash-entries', unique: ['date', 'amount', 'counterparty'],
    note: 'Old petty cash, one row per movement: money given to a staff member, money the staff member gave back, or a voucher the company repaid (spending). Spending counts as an expense; money given and returned only moves cash to and from staff. Rows from before your opening cash balance date are already in that balance: set their Status to Approved.',
    fields: [
      f('date', 'Date', 'date', { required: true, synonyms: ['date', 'day', 'dated', 'dt', 'voucher date', 'issue date', 'given on', 'paid on', 'entry date', 'transaction date'] }),
      f('movement', 'What happened', 'select', { extra: true, options: ['Given to staff', 'Returned by staff', 'Spent (voucher repaid)'], default: 'Spent (voucher repaid)', strict: true,
        synonyms: ['movement', 'type', 'transaction type', 'in out', 'what happened', 'entry type'], help: 'Given to staff, Returned by staff, or Spent (voucher repaid). Empty = Spent.' }),
      f('counterparty', 'Staff member', 'text', { required: true, synonyms: ['staff', 'staff name', 'employee', 'name', 'given to', 'holder', 'person'] }),
      f('amount', 'Amount', 'number', { required: true, positive: true, synonyms: ['amount', 'value', 'total', 'amount mmk', 'cost'] }),
      f('amount_given', 'Given to staff', 'number', { extra: true, part: { movement: 'Given to staff' }, synonyms: ['given', 'given to staff', 'cash given', 'issued', 'float', 'received from office', 'received', 'cash received', 'top up', 'topup', 'in'],
        help: 'Use Given to staff, Returned by staff and Spent instead of Amount when the sheet has a column for each. Each row fills one of them.' }),
      f('amount_returned', 'Returned by staff', 'number', { extra: true, part: { movement: 'Returned by staff' }, synonyms: ['returned', 'return', 'refund', 'given back', 'cash returned', 'balance returned'] }),
      f('amount_spent', 'Spent', 'number', { extra: true, part: { movement: 'Spent (voucher repaid)' }, synonyms: ['spent', 'amount spent', 'expense', 'expenses', 'paid', 'used', 'out', 'payment'] }),
      f('expense_type', 'Expense type', 'text', { extra: true, synonyms: ['expense type', 'category', 'expense', 'head', 'item', 'spent on'], help: 'For spending: Fuel, Parts, Food, Transport… Empty = Other.', example: 'Fuel' }),
      f('method', 'Payment method', 'select', { options: ['Cash', 'Bank Transfer', 'Mobile Banking', 'Cheque', 'Other'], default: 'Cash', synonyms: ['method', 'mode', 'payment mode'] }),
      f('bank_id', 'Bank name', 'lookup', { lookup: 'banks', synonyms: ['bank', 'bank name', 'bank account'], help: 'The bank as it is named in Settings → Company → Bank accounts. Empty = cash.' }),
      f('source_id', 'Voucher / reference number', 'text', { synonyms: ['reference', 'ref', 'ref no', 'voucher', 'voucher no', 'receipt no', 'bill no', 'pc no'] }),
      f('job_id', 'Job order number', 'lookup', { lookup: 'jobs', synonyms: ['job', 'job no', 'job order', 'job number'] }),
      f('description', 'Description', 'text', { synonyms: ['particulars', 'details', 'narration', 'remarks', 'purpose', 'memo'] }),
      f('status', 'Status', 'select', { options: ['Posted', 'Approved'], default: 'Posted', strict: true }),
    ],
    transform: ({ movement, expense_type, ...record }) => ({
      ...record,
      type: movement === 'Returned by staff' ? 'Receipt' : 'Payment',
      reference_type: movement === 'Given to staff' ? 'Petty cash given (old data)' : movement === 'Returned by staff' ? 'Petty cash returned (old data)' : `Petty cash · ${String(expense_type || '').trim() || 'Other'}`,
      account: record.bank_id ? 'Bank' : 'Cash',
    }),
  },
  receivables: {
    label: 'Opening receivables (unpaid invoices)', resource: 'receivables', unique: ['customer_id', 'date', 'total'],
    note: 'Each row becomes an issued invoice for the amount still unpaid, so Receivables and customer statements are right from day one. Old payments are not recorded as cash received.',
    fields: [
      f('customer_id', 'Customer (name or code)', 'lookup', { lookup: 'customers', required: true, synonyms: ['customer', 'customer name', 'client', 'party', 'name'] }),
      f('old_ref', 'Old invoice number', 'text', { extra: true, synonyms: ['invoice', 'invoice no', 'invoice number', 'inv no', 'bill no', 'reference', 'ref', 'ref no'] }),
      f('date', 'Invoice date', 'date', { required: true, synonyms: ['date', 'invoice date', 'bill date', 'issued', 'issue date'] }),
      f('due_date', 'Due date', 'date', { synonyms: ['due', 'due on', 'payment due'] }),
      f('total', 'Amount still unpaid', 'number', { required: true, positive: true, synonyms: ['outstanding', 'balance', 'balance due', 'amount due', 'unpaid', 'due amount', 'receivable', 'outstanding amount', 'balance amount'] }),
      f('original_amount', 'Original invoice amount', 'number', { extra: true, synonyms: ['invoice amount', 'amount', 'total', 'invoice total', 'gross'] }),
      f('job_id', 'Job order number', 'lookup', { lookup: 'jobs', synonyms: ['job', 'job no', 'job order', 'job order no', 'job number', 'jo no'] }),
      f('payment_terms', 'Payment terms', 'text', { synonyms: ['terms', 'credit terms'] }),
      f('note', 'Note', 'text', { extra: true, synonyms: ['remark', 'remarks', 'description', 'details'] }),
    ],
    // The invoice the ERP stores for one opening-balance row.
    transform: ({ old_ref, original_amount, note, ...invoice }) => ({
      ...invoice,
      items: [{
        description: ['Opening balance', old_ref && `old invoice ${old_ref}`, original_amount && `original amount ${Number(original_amount).toLocaleString('en-US')}`, note].filter(Boolean).join(' · '),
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
  machines: { table: 'machines', columns: ['serial_no', 'name'] },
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

export const normalizeKey = value => String(value ?? '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

// Pair each sheet column with the field it most likely holds.
export function autoMap(headers, fields, samples = []) {
  const scores = [];
  headers.forEach((header, column) => {
    const h = normalizeKey(header);
    if (!h) return;
    // What the column holds: amounts do not go into a name field, nor words into an amount.
    const values = samples.map(row => row?.[column]).filter(value => value != null && value !== '');
    const numeric = values.length ? values.filter(value => toNumber(value) != null).length / values.length : null;
    for (const field of fields) {
      if (numeric != null && values.length >= 2 && field.type === 'number' && numeric < 0.5) continue;
      if (numeric != null && values.length >= 2 && field.type === 'lookup' && numeric >= 0.8 && !/number|serial|sku|code/i.test(field.label)) continue;
      const candidates = [field.key.replace(/_id$/, '').replace(/_/g, ' '), field.label, ...(field.synonyms || [])].map(normalizeKey);
      let score = 0;
      for (const c of candidates) {
        if (!c) continue;
        if (c === h) score = Math.max(score, 3);
        else if (c.length >= 3 && (` ${h} `.includes(` ${c} `) || ` ${c} `.includes(` ${h} `))) score = Math.max(score, 1 + Math.min(c.length, h.length) / 100);
      }
      if (score) scores.push({ column, key: field.key, score });
    }
  });
  scores.sort((a, b) => b.score - a.score);
  const mapping = {};
  const used = new Set();
  for (const { column, key } of scores) {
    if (mapping[column] || used.has(key)) continue;
    mapping[column] = key;
    used.add(key);
  }
  // A date field whose header did not match: take the free column whose values are dates.
  for (const field of fields.filter(item => item.type === 'date' && !used.has(item.key))) {
    let best = null;
    let bestShare = field.required ? 0.6 : 0.8;
    headers.forEach((_, column) => {
      if (mapping[column]) return;
      const values = samples.map(row => row?.[column]).filter(value => value != null && value !== '');
      if (values.length < 1) return;
      const share = values.filter(looksLikeDate).length / values.length;
      if (share >= bestShare) { best = column; bestShare = share + 0.0001; }
    });
    if (best != null) { mapping[best] = field.key; used.add(field.key); }
  }
  return mapping;
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const monthOf = name => MONTHS[name.slice(0, 4).toLowerCase()] ?? MONTHS[name.slice(0, 3).toLowerCase()];
const iso = (y, m, d) => {
  const year = y < 100 ? 2000 + y : y;
  const date = new Date(Date.UTC(year, m - 1, d));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
};

// Dates in old sheets: Excel dates, 2024-01-31, 31/01/2024 (day first), 31-Jan-2024, Jan 31 2024.
export function toIsoDate(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return value > 59 && value < 2958465 ? serialToIsoDate(value) : null;
  const text = String(value).trim();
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
  if (/^\d+(\.\d+)?$/.test(text)) return toIsoDate(Number(text));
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

// Stricter than toIsoDate: plain numbers count only in the Excel range for 1982-2091.
function looksLikeDate(value) {
  if (typeof value === 'number') return value > 30000 && value < 70000 && Number.isInteger(value);
  const text = String(value).trim();
  return !/^\d+(\.\d+)?$/.test(text) && toIsoDate(text) != null;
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
      if (/^0+$/.test(String(raw).trim())) return { value: null }; // Excel shows an empty date formula as 0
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

// ---------------------------------------------------------------------------
// What to fill: guidance for the templates and the import page.

const LOOKUP_LABELS = {
  customers: ['customer', 'Customers', 'ABC Trading Co., Ltd.'],
  suppliers: ['supplier', 'Suppliers', 'Myanmar Parts Co.'],
  staff: ['staff member', 'Staff', 'Aung Aung'],
  jobs: ['job order', 'Job orders', 'TSG-NP-Jan-001'],
  inventory: ['inventory item', 'Inventory items', 'FLT-001'],
  machines: ['machine', 'Machines', 'SN-45879-A'],
};

/** The order to import in, so later sheets can link to earlier ones. */
export const IMPORT_ORDER = [
  ['customers', 'Customers', 'Machines, job orders and invoices link to them by name.'],
  ['suppliers', 'Suppliers', 'Inventory items and fixed assets link to them.'],
  ['staff', 'Staff', 'Job orders, service reports, expenses and assets link to them by name.'],
  ['machines', 'Machines', 'Job orders link to them by serial number.'],
  ['inventory', 'Inventory items', 'Then opening stock for items already in the ERP.'],
  ['jobs', 'Job orders', 'Keep the old job order numbers.'],
  ['service-reports', 'Service reports', 'Linked to job orders by job order number.'],
  ['expenses', 'Expenses', 'Linked to job orders and staff.'],
  ['cash-entries', 'Cash / bank transactions', 'Linked to job orders.'],
  ['income', 'Income', 'Old money received, linked to job orders.'],
  ['petty-cash', 'Petty cash', 'Old petty cash given, returned and spent.'],
  ['receivables', 'Opening receivables', 'Linked to customers and job orders.'],
];

export const isJobLinked = schema => schema.fields.some(field => field.lookup === 'jobs');

/** "What to write" for one column. */
export function fieldHelp(field) {
  const parts = [];
  if (field.help) parts.push(field.help);
  switch (field.type) {
    case 'date': parts.push('A date, e.g. 2026-12-20, 20/12/2026 or 20-Dec-2026.'); break;
    case 'number': parts.push(field.positive ? 'An amount more than 0. Commas and "MMK" are fine.' : 'A number. Commas and "MMK" are fine.'); break;
    case 'phone': parts.push('Phone number(s). Format the column as Text so the first 0 is kept.'); break;
    case 'email': parts.push('An email address.'); break;
    case 'select': parts.push(field.strict ? 'One of the allowed values.' : 'One of the allowed values, or your own.'); break;
    case 'lookup': {
      const [what, sheet] = LOOKUP_LABELS[field.lookup] || [field.lookup, field.lookup];
      parts.push(`Must match a ${what} already in the ERP (${(LOOKUP_SOURCES[field.lookup]?.columns || []).join(' or ').replace(/_/g, ' ')}). Import ${sheet} first.`);
      break;
    }
    default: if (!field.help) parts.push('Text.');
  }
  if (field.default && !field.required) parts.push(`Left empty: ${field.default}.`);
  return parts.join(' ');
}

/** An example value for one column. */
export function fieldExample(field) {
  if (field.example) return field.example;
  switch (field.type) {
    case 'date': return '2026-01-15';
    case 'number': return field.positive ? '150,000' : '';
    case 'phone': return '09 420 164 696';
    case 'email': return 'name@example.com';
    case 'select': return field.default || field.options[0];
    case 'lookup': return LOOKUP_LABELS[field.lookup]?.[2] || '';
    default: return '';
  }
}

/** Column header in a template: required columns end with " *". */
export const templateHeader = field => `${field.label}${field.required ? ' *' : ''}`;

/** Rows of the "How to fill" sheet for one target. */
export function templateGuide(schema) {
  return schema.fields.map(field => [
    templateHeader(field),
    field.required ? 'Required' : 'Optional',
    fieldHelp(field),
    field.type === 'select' ? field.options.join(', ') : '',
    fieldExample(field),
  ]);
}
