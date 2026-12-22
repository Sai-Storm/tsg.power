import { supabase, requireSupabase } from './supabase.js';
import { signInWithPassword } from './auth.js';
import { BIRTHDAY_SETTING_KEYS, birthdaySettingsFrom, birthdaySettingsToValues } from '../lib/birthdaySettings.js';
import { DROPDOWN_KEYS } from '../lib/dropdownLists.js';
import { COMPANY_SETTING_KEYS, applyCompany, companyFromSettings, companyToSettings, refreshCompany } from '../lib/company.js';
// PDF and Excel builders are loaded only when an export is requested.

const READ_VIEW = {
  customers: 'v_customers',
  quotations: 'v_quotations',
  jobs: 'v_jobs',
  'service-reports': 'v_service_reports',
  machines: 'v_machines',
  inventory: 'v_inventory',
  'material-requests': 'v_material_requests',
  suppliers: 'v_suppliers',
  invoices: 'v_invoices',
  income: 'v_invoices',
  'cash-claims': 'v_expenses',
  expenses: 'v_expenses',
  advances: 'v_advances',
  'my-advances': 'v_advances',
  'my-claims': 'v_expense_claims',
  'staff-claims': 'v_expense_claims',
  'cash-entries': 'v_cash_entries',
  'fixed-assets': 'v_fixed_assets',
  staff: 'v_staff',
  salary: 'v_salaries',
  salaries: 'v_salaries',
  accounts: 'v_profiles',
  users: 'v_profiles',
  notifications: 'v_notifications',
  'purchase-requests': 'v_purchase_requests',
  settings: 'v_settings',
  'recycle-bin': 'v_recycle_bin',
};

const WRITE_TABLE = {
  customers: 'customers',
  quotations: 'quotations',
  jobs: 'jobs',
  'service-reports': 'service_reports',
  machines: 'machines',
  inventory: 'inventory_items',
  'material-requests': 'material_requests',
  suppliers: 'suppliers',
  invoices: 'invoices',
  'cash-claims': 'expenses',
  expenses: 'expenses',
  advances: 'advances',
  'my-advances': 'advances',
  'cash-entries': 'cash_entries',
  'fixed-assets': 'fixed_assets',
  staff: 'staff',
  salary: 'salaries',
  salaries: 'salaries',
  accounts: 'profiles',
  users: 'profiles',
  notifications: 'notifications',
  settings: 'settings',
  'recycle-bin': 'recycle_bin',
};

const WRITE_COLUMNS = {
  customers: ['name', 'trading_name', 'customer_type', 'tax_number', 'contact_person', 'designation', 'phone', 'email', 'additional_contacts', 'billing_address', 'service_sites', 'payment_terms', 'credit_limit', 'status', 'notes'],
  quotations: ['date', 'valid_until', 'customer_id', 'machine_id', 'attention', 'job_type', 'prepared_by', 'scope_of_work', 'items', 'service_charge', 'travel_fee', 'tax_rate', 'advance_percent', 'payment_terms', 'terms', 'acceptance_evidence', 'subtotal', 'tax', 'total', 'status'],
  jobs: ['job_date', 'job_type', 'status', 'department', 'customer_id', 'site_location', 'quotation_id', 'customer_approval', 'payment_terms', 'title', 'machine_id', 'equipment_type', 'equipment_model', 'serial_number', 'description', 'scope_of_work', 'expected_result', 'special_instructions', 'planned_start_date', 'planned_end_date', 'site_visit_date', 'team_leader', 'assigned_to', 'assigned_employees', 'supporting_staff', 'vehicle_id', 'assignment_date', 'responsibilities', 'job_amount', 'service_charge', 'travel_fee', 'additional_charges', 'note', 'notes', 'cancellation_reason'],
  'service-reports': ['job_id', 'service_date', 'started_at', 'finished_at', 'technicians', 'customer_complaint', 'findings', 'work_done', 'parts_used', 'test_results', 'recommendations', 'attachments', 'customer_representative', 'customer_acceptance', 'acceptance_notes', 'technician_signature', 'customer_signature', 'status'],
  machines: ['name', 'customer_id', 'site_location', 'machine_type', 'brand', 'model', 'serial_no', 'capacity', 'capacity_unit', 'fuel_type', 'meter_hours', 'install_date', 'warranty_start', 'warranty_until', 'next_service_date', 'status', 'attachments'],
  inventory: ['sku', 'name', 'category', 'specification', 'unit', 'warehouse', 'supplier_id', 'reorder_level', 'cost_price', 'sell_price', 'status', 'attachments'],
  'material-requests': ['job_id', 'required_date', 'requester_id', 'warehouse', 'items', 'note', 'status'],
  suppliers: ['name', 'supplier_type', 'tax_number', 'contact', 'phone', 'email', 'address', 'payment_terms', 'currency', 'bank_beneficiary', 'bank_name', 'bank_account', 'bank_verified', 'status', 'documents'],
  invoices: ['customer_id', 'attention', 'po_number', 'job_id', 'quotation_id', 'service_report_id', 'date', 'due_date', 'payment_terms', 'items', 'tax_rate', 'subtotal', 'tax', 'service_charge', 'travel_fee', 'additional_charges', 'discount', 'total', 'status'],
  expenses: ['category', 'office_type', 'job_id', 'supplier_id', 'supplier_name', 'employee_id', 'date', 'amount', 'currency', 'description', 'payment_source', 'advance_id', 'receipt_file', 'exception_reason', 'status', 'approved_by', 'approved_at', 'reimbursed_at'],
  advances: ['staff_id', 'job_id', 'date', 'due_date', 'amount', 'purpose', 'claimed', 'status', 'issued_on', 'issued_by', 'settled_at'],
  'cash-entries': ['type', 'date', 'account', 'reference_type', 'source_id', 'job_id', 'counterparty', 'amount', 'method', 'bank_id', 'team_leader_id', 'remarks', 'description', 'attachment', 'status', 'posted_at'],
  'fixed-assets': ['name', 'asset_tag', 'category', 'purchase_date', 'supplier_id', 'quantity', 'unit_cost', 'purchase_cost', 'residual_value', 'useful_life', 'depreciation_method', 'accumulated_depreciation', 'net_book_value', 'location', 'assigned_to', 'condition', 'status', 'warranty_until', 'attachments'],
  staff: ['name', 'short_name', 'phone', 'email', 'designation', 'join_date', 'salary', 'status', 'profile_id', 'blood_group', 'emergency_contact', 'date_of_birth', 'reports_to'],
  salary: ['staff_id', 'salary_month', 'basic_salary', 'ot_hours', 'ot_bonus', 'allowances', 'loan_deduction', 'deductions', 'paid_on', 'payment_method', 'status', 'notes'],
  salaries: ['staff_id', 'salary_month', 'basic_salary', 'ot_hours', 'ot_bonus', 'allowances', 'loan_deduction', 'deductions', 'paid_on', 'payment_method', 'status', 'notes'],
  users: ['name', 'username', 'avatar', 'phone', 'role', 'is_active'],
  accounts: ['name', 'username', 'avatar', 'phone', 'role', 'is_active'],
  notifications: ['title', 'details', 'related_to', 'is_read', 'user_id'],
};

const SEARCH_COLUMNS = {
  customers: ['name', 'code', 'contact', 'location', 'status'],
  suppliers: ['supplier', 'contact', 'phone', 'email'],
  machines: ['machine', 'customer', 'model', 'serial_no'],
  inventory: ['item', 'sku', 'category', 'specification'],
  'fixed-assets': ['asset', 'code', 'assigned_to_name'],
  quotations: ['number', 'customer', 'status'],
  jobs: ['number', 'customer_machine', 'assigned_to_name', 'title'],
  'service-reports': ['report', 'job_order', 'customer', 'prepared_by'],
  'material-requests': ['request', 'job_order', 'requested_by', 'items_display'],
  invoices: ['number', 'customer', 'status', 'job_order'],
  income: ['number', 'customer', 'status', 'job_order'],
  'cash-claims': ['reference', 'employee_source', 'description', 'job_order'],
  expenses: ['reference', 'employee_source', 'description', 'job_order'],
  advances: ['advance', 'staff_name', 'purpose'],
  'my-advances': ['advance', 'purpose'],
  'my-claims': ['claim', 'purpose', 'job_order'],
  'staff-claims': ['claim', 'staff_name', 'purpose', 'job_order'],
  'cash-entries': ['number', 'counterparty', 'description'],
  staff: ['staff_member', 'employee_id', 'designation'],
  salary: ['voucher', 'staff_member'],
  salaries: ['voucher', 'staff_member'],
  accounts: ['user', 'username', 'role', 'short_name'],
  users: ['user', 'username', 'role'],
  notifications: ['notification', 'details'],
  settings: ['setting', 'current_value'],
  'recycle-bin': ['module', 'record', 'deleted_by'],
};

const FILTER_DATE = {
  customers: { name: 'created_at', timestamp: true },
  suppliers: { name: 'created_at', timestamp: true },
  machines: { name: 'created_at', timestamp: true },
  inventory: { name: 'created_at', timestamp: true },
  'fixed-assets': { name: 'purchased' },
  quotations: { name: 'date' },
  jobs: { name: 'due_date' },
  'service-reports': { name: 'delivered' },
  'material-requests': { name: 'date' },
  invoices: { name: 'issued' },
  income: { name: 'issued' },
  'cash-claims': { name: 'date' },
  expenses: { name: 'date' },
  advances: { name: 'issued' },
  'my-advances': { name: 'issued' },
  'my-claims': { name: 'date' },
  'staff-claims': { name: 'date' },
  'cash-entries': { name: 'date' },
  staff: { name: 'created_at', timestamp: true },
  salary: { name: 'paid_on' },
  salaries: { name: 'paid_on' },
  accounts: { name: 'created', timestamp: true },
  users: { name: 'created', timestamp: true },
  notifications: { name: 'received', timestamp: true },
  settings: { name: 'updated', timestamp: true },
  'recycle-bin': { name: 'deleted_date', timestamp: true },
};

const ORDER_COLUMN = {
  settings: 'updated',
  'recycle-bin': 'deleted_date',
  'my-advances': 'issued',
  advances: 'issued',
};

const REPORT_SOURCES = {
  'job-register': 'jobs',
  'quotation-register': 'quotations',
  'machine-service-history': 'machines',
  'invoice-register': 'invoices',
  'receivables-aging': 'invoices',
  'cash-book': 'cash-book',
  'income-expense': 'cash-claims',
  'advance-outstanding': 'advances',
  'expense-claims': 'staff-claims',
  'inventory-stock': 'inventory',
  'material-usage-job': 'material-requests',
  'supplier-register': 'suppliers',
  'fixed-asset-register': 'fixed-assets',
};

const PRINT_COLUMNS = {
  customers: ['name', 'code', 'contact', 'phone', 'email', 'location', 'status'],
  suppliers: ['supplier', 'supplier_type', 'contact', 'phone', 'items_supplied', 'qty_bought', 'purchase_value', 'last_purchase', 'status'],
  machines: ['machine', 'customer', 'type', 'brand', 'model', 'serial_no', 'capacity', 'capacity_unit', 'status', 'next_service_date'],
  inventory: ['item', 'sku', 'category', 'unit', 'on_hand', 'issued', 'unit_price', 'stock_value', 'reorder_at', 'stock_status', 'supplier_name'],
  'fixed-assets': ['asset', 'code', 'category', 'quantity', 'in_use', 'available', 'unit_price', 'cost', 'assigned_to_name', 'location', 'status'],
  quotations: ['number', 'customer', 'date', 'valid_until', 'job_type', 'amount', 'status', 'payment_terms'],
  jobs: ['number', 'customer_machine', 'title', 'machine_code', 'status', 'team_leader_name', 'due_date', 'job_amount', 'payment_terms'],
  'service-reports': ['report', 'job_order', 'customer', 'delivered', 'prepared_by', 'customer_acceptance', 'status'],
  'material-requests': ['request', 'job_order', 'job_title', 'requested_by', 'date', 'items_display', 'status'],
  invoices: ['number', 'job_order', 'customer', 'issued', 'due_date', 'invoice_amount', 'received', 'outstanding', 'status', 'payment_terms'],
  income: ['number', 'job_order', 'customer', 'issued', 'due_date', 'invoice_amount', 'received', 'outstanding', 'status', 'payment_terms'],
  'cash-claims': ['reference', 'type', 'category', 'employee_source', 'job_order', 'date', 'amount', 'status', 'description'],
  expenses: ['reference', 'type', 'category', 'employee_source', 'job_order', 'date', 'amount', 'status', 'description'],
  advances: ['advance', 'staff_name', 'issued', 'job_order', 'purpose', 'amount', 'spent', 'balance', 'to_reimburse', 'status'],
  'my-advances': ['advance', 'job_order', 'issued', 'purpose', 'amount', 'spent', 'balance', 'to_reimburse', 'status'],
  'my-claims': ['claim', 'date', 'purpose', 'job_order', 'claimed', 'approved', 'paid', 'status'],
  'cash-book': ['date', 'source', 'reference', 'job_order', 'party', 'description', 'cash_in', 'cash_out', 'balance'],
  'staff-claims': ['claim', 'staff_name', 'date', 'job_order', 'purpose', 'claimed', 'approved', 'to_pay', 'status'],
  'cash-entries': ['number', 'type', 'date', 'account', 'counterparty', 'job_order', 'amount', 'method', 'status', 'description'],
  staff: ['staff_member', 'employee_id', 'designation', 'age', 'phone', 'email', 'active_jobs', 'status'],
  salary: ['voucher', 'staff_member', 'salary_month', 'net_pay', 'paid_on', 'status'],
  salaries: ['voucher', 'staff_member', 'salary_month', 'net_pay', 'paid_on', 'status'],
  accounts: ['user', 'username', 'role', 'last_login', 'created', 'status'],
  users: ['user', 'username', 'role', 'last_login', 'created', 'status'],
  notifications: ['notification', 'details', 'received', 'related_to', 'status'],
  settings: ['setting', 'current_value', 'last_updated_by', 'updated'],
  'recycle-bin': ['module', 'record', 'deleted_by', 'deleted_date', 'deletion_mode'],
};

// Excel exports carry every business field (the PDF list above stays short to fit the page).
const EXCEL_COLUMNS = {
  jobs: ['number', 'job_date', 'customer_name', 'customer_phone', 'title', 'status', 'site_location', 'machine_code', 'machine_label', 'quotation_number', 'team_leader_name', 'assigned_to_name', 'supporting_staff', 'vehicle_label', 'planned_start_date', 'planned_end_date', 'job_amount', 'service_charge', 'travel_fee', 'additional_charges', 'payment_terms'],
  'service-reports': ['report', 'job_order', 'customer', 'service_date', 'delivered', 'prepared_by', 'customer_representative', 'customer_acceptance', 'status'],
  'material-requests': ['request', 'job_order', 'job_title', 'requested_by', 'date', 'items_display', 'status'],
  expenses: ['reference', 'job_order', 'type', 'category', 'employee_source', 'date', 'amount', 'status', 'description'],
  invoices: ['number', 'job_order', 'customer', 'issued', 'due_date', 'invoice_amount', 'received', 'outstanding', 'status', 'payment_terms', 'po_number', 'attention'],
  income: ['number', 'job_order', 'customer', 'issued', 'due_date', 'invoice_amount', 'received', 'outstanding', 'status', 'payment_terms', 'po_number', 'attention'],
  'cash-entries': ['number', 'type', 'date', 'account', 'method', 'bank_name', 'source_id', 'reference_type', 'job_order', 'team_leader_name', 'counterparty', 'amount', 'status', 'description', 'remarks'],
  advances: ['advance', 'staff_name', 'requested', 'issued', 'due_date', 'job_order', 'purpose', 'amount', 'spent', 'returned', 'reimbursed', 'balance', 'to_reimburse', 'status'],
  'my-advances': ['advance', 'requested', 'issued', 'due_date', 'job_order', 'purpose', 'amount', 'spent', 'returned', 'reimbursed', 'balance', 'to_reimburse', 'status'],
  staff: ['staff_member', 'short_name', 'employee_id', 'designation', 'phone', 'email', 'join_date', 'date_of_birth', 'age', 'blood_group', 'emergency_contact', 'national_id', 'active_jobs', 'status'],
  salary: ['voucher', 'staff_member', 'salary_month', 'basic_salary', 'ot_hours', 'ot_bonus', 'allowances', 'loan_deduction', 'deductions', 'net_pay', 'payment_method', 'paid_on', 'status'],
  salaries: ['voucher', 'staff_member', 'salary_month', 'basic_salary', 'ot_hours', 'ot_bonus', 'allowances', 'loan_deduction', 'deductions', 'net_pay', 'payment_method', 'paid_on', 'status'],
  accounts: ['user', 'short_name', 'username', 'email', 'phone', 'role', 'last_login', 'created', 'status'],
  users: ['user', 'short_name', 'username', 'email', 'phone', 'role', 'last_login', 'created', 'status'],
};

const PRINT_SKIP_KEY = /(^id$|_id$|_by$|^created_at$|^updated_at$|^deleted_at$|^avatar$|^attachments$|^documents$|^receipt_file$|^technician_signature$|^customer_signature$|^equipment_records$|^assigned_employees$|^materials$|^notes$|^is_active$|^password$|^record$|^access_token$|^refresh_token$)/;

const UUID_TEXT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function printKeys(rows, resource, list = PRINT_COLUMNS) {
  const available = rows.length ? Object.keys(rows[0]) : [];
  const preferred = (list[resource] || PRINT_COLUMNS[resource] || []).filter(key => available.includes(key));
  const base = preferred.length >= 3
    ? preferred
    : available.filter(key => !PRINT_SKIP_KEY.test(key) && !rows.every(row => row[key] == null || row[key] === '' || UUID_TEXT.test(String(row[key])))).slice(0, 12);
  const visible = rows.length
    ? base.filter(key => rows.some(row => {
        const value = row[key];
        if (value == null || value === '') return false;
        if (Array.isArray(value)) return value.length > 0;
        if (typeof value === 'object') return Object.keys(value).length > 0;
        return true;
      }))
    : base;
  return visible.length ? visible : base;
}

function parsePath(path) {
  const raw = String(path || '');
  const [pathname, search = ''] = raw.split('?');
  return {
    pathname: pathname.startsWith('/') ? pathname : `/${pathname}`,
    params: new URLSearchParams(search),
  };
}

function errorMessage(error) {
  return error?.message || 'The request could not be completed.';
}

async function rpc(name, args = {}) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(errorMessage(error));
  return data;
}

function clean(payload) {
  return Object.fromEntries(
    Object.entries(payload || {})
      .filter(([, value]) => value !== undefined && value !== null && value !== '')
      .map(([key, value]) => [key, value]),
  );
}

function filterColumns(resource, payload) {
  const columns = WRITE_COLUMNS[resource];
  if (!columns) return clean(payload);
  const filtered = {};
  for (const column of columns) {
    if (Object.prototype.hasOwnProperty.call(payload || {}, column)) filtered[column] = payload[column];
  }
  return clean(filtered);
}

function preparePayload(resource, payload) {
  const prepared = filterColumns(resource, payload);
  if (resource === 'machines' && !prepared.name) {
    prepared.name = [prepared.brand, prepared.model].filter(Boolean).join(' ') || prepared.machine_type || 'Machine';
  }
  if (resource === 'expenses' && Array.isArray(prepared.receipt_file)) {
    prepared.receipt_files = prepared.receipt_file.filter(Boolean);
    prepared.receipt_file = prepared.receipt_files[0] || null;
  }
  // One "Job title / type" box on the job form fills both columns.
  if (resource === 'jobs' && prepared.title && !payload?.job_type) prepared.job_type = prepared.title;
  if (resource === 'jobs') {
    const assigned = Boolean(prepared.assigned_to || prepared.team_leader || (Array.isArray(prepared.assigned_employees) && prepared.assigned_employees.length));
    if (assigned && (!prepared.status || /^(draft|new)$/i.test(prepared.status))) {
      prepared.status = prepared.planned_start_date || prepared.planned_end_date ? 'Scheduled' : 'Assigned';
    }
  }
  return prepared;
}

async function readBody(options) {
  const body = options?.body;
  if (!body) return {};
  if (typeof FormData !== 'undefined' && body instanceof FormData) return uploadFormData(body);
  if (typeof body === 'string') {
    try { return JSON.parse(body); } catch { return {}; }
  }
  return body;
}

async function uploadFile(file, bucket = 'attachments') {
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData?.user?.id || 'anonymous';
  const safeName = String(file.name || 'file').replace(/[^a-zA-Z0-9._-]/g, '-');
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName}`;
  const { error } = await supabase.storage.from(bucket).upload(path, file, {
    contentType: file.type || undefined,
    upsert: false,
  });
  if (error) throw new Error(errorMessage(error));
  if (bucket !== 'attachments') return path; // private bucket: keep the path, sign it when opened
  const { data } = supabase.storage.from('attachments').getPublicUrl(path);
  return data.publicUrl;
}

// Turn a stored attachment link into one the signed-in user can open. Works
// whether the 'attachments' bucket is public or private (signed URL, 1 hour).
const ATTACHMENT_PATH = /\/storage\/v1\/object\/(?:public|sign|authenticated)\/attachments\/([^?#]+)/;
const signedCache = new Map();
export function attachmentPath(url) {
  const text = String(url || '').trim();
  const match = text.match(ATTACHMENT_PATH);
  if (match) return decodeURIComponent(match[1]);
  if (text && !/^(https?:|data:|blob:)/i.test(text) && /\.[a-z0-9]{2,5}$/i.test(text) && text.includes('/')) return text;
  return null;
}
export async function resolveAttachmentUrl(url) {
  const path = attachmentPath(url);
  if (!path || !supabase) return url;
  const cached = signedCache.get(path);
  if (cached && cached.expires > Date.now()) return cached.url;
  const { data, error } = await supabase.storage.from('attachments').createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) return url;
  signedCache.set(path, { url: data.signedUrl, expires: Date.now() + 50 * 60 * 1000 });
  return data.signedUrl;
}

async function uploadFormData(form) {
  const payload = {};
  for (const [key, value] of form.entries()) {
    let next = value;
    if (typeof File !== 'undefined' && value instanceof File) {
      next = await uploadFile(value);
    } else if (typeof value === 'string' && /^\s*[[{]/.test(value)) {
      try { next = JSON.parse(value); } catch { next = value; }
    }
    if (Object.prototype.hasOwnProperty.call(payload, key)) {
      payload[key] = Array.isArray(payload[key]) ? [...payload[key], next] : [payload[key], next];
    } else {
      payload[key] = next;
    }
  }
  return payload;
}

async function currentUserId() {
  const { data } = await supabase.auth.getSession();
  return data?.session?.user?.id || null;
}

// Admin message to staff: one notification row per recipient.
//   audience: 'staff' (all active staff) | 'everyone' (all active users) | 'people' (recipients: [profile id])
// Sends queued email alerts now (the database also schedules it).
// Never blocks the caller: a missing or unconfigured function is ignored.
export function deliverMessages() {
  if (!supabase) return Promise.resolve(null);
  return supabase.functions.invoke('deliver-messages', { body: {} }).then(result => result.data).catch(() => null);
}

async function saveAlertPreferences(payload = {}) {
  const me = await currentUserId();
  if (!me) throw new Error('Sign in again to save alert settings.');
  const { data, error } = await supabase.from('profiles')
    .update({ email_alerts: Boolean(payload.email_alerts) })
    .eq('id', me).select('email_alerts').single();
  if (error) throw new Error(errorMessage(error));
  return data;
}

async function alertPreferences() {
  const me = await currentUserId();
  if (!me) return { email_alerts: false };
  const { data, error } = await supabase.from('profiles').select('email, email_alerts').eq('id', me).single();
  if (error) throw new Error(errorMessage(error));
  return data;
}

// Send the queue now and report how this batch's emails went.
async function deliverBatch(batch) {
  let note = null;
  for (let round = 0; round < 10; round += 1) {
    const result = await deliverMessages();
    if (!result) { note = 'unreachable'; break; }
    if (result.note) { note = 'not-configured'; break; }
    if ((result.sent || 0) + (result.failed || 0) < 50) break;
  }
  // The database may already be sending the same batch: wait a moment for it.
  let status = null;
  for (let check = 0; check < 8; check += 1) {
    status = await rpc('delivery_status', { p_batch: batch }).catch(() => null);
    if (note || !status || !status.queued || status.error) break;
    await new Promise(resolve => { setTimeout(resolve, 1500); });
  }
  return { ...(status || {}), note };
}

/** Settings > Email: the switch, the app's address, counts, and whether the email service can send. */
export async function emailSettings() {
  const [values, status, service] = await Promise.all([
    settingValues(['notification_emails', 'app_url']),
    rpc('email_status'),
    requireSupabase().functions.invoke('deliver-messages', { body: { check: true } })
      .then(({ data, error }) => (error || !data ? 'unreachable' : data.provider || 'not-configured')).catch(() => 'unreachable'),
  ]);
  return { enabled: String(values.notification_emails ?? 'on').trim().toLowerCase() !== 'off', appUrl: String(values.app_url || '').trim(), status, service };
}
export async function saveEmailSettings({ enabled, appUrl }) {
  const address = String(appUrl || '').trim().replace(/\/+$/, '');
  if (address && !/^https:\/\/[^\s/]+/.test(address)) throw new Error('Write the full address of the app, starting with https://');
  const me = await currentUserId();
  await must(requireSupabase().from('settings').upsert([
    { key: 'notification_emails', label: 'Notification emails: on or off', value: enabled ? 'on' : 'off', updated_by: me },
    { key: 'app_url', label: 'Address of the app (button in emails)', value: address, updated_by: me },
  ], { onConflict: 'key' }));
}
export async function sendTestEmail() {
  const { batch, email } = await rpc('send_test_email');
  return { email, delivery: await deliverBatch(batch) };
}
export const retryFailedEmails = async () => { const count = await rpc('retry_failed_emails'); if (count) await deliverMessages(); return count; };

async function sendNotification(payload = {}) {
  const title = String(payload.title || '').trim();
  if (!title) throw new Error('Write a title for the notification.');
  const me = await currentUserId();
  let ids = Array.isArray(payload.recipients) ? payload.recipients.filter(Boolean) : [];
  if (payload.audience !== 'people') {
    let query = supabase.from('profiles').select('id, role').eq('is_active', true);
    if (payload.audience !== 'everyone') query = query.eq('role', 'Staff');
    const { data, error } = await query;
    if (error) throw new Error(errorMessage(error));
    ids = (data || []).map(profile => profile.id);
  }
  ids = [...new Set(ids)].filter(id => id !== me);
  if (!ids.length) throw new Error('There is no one to send this to. Choose at least one person.');
  const inApp = payload.in_app !== false;
  const byEmail = Boolean(payload.email);
  const result = await rpc('send_admin_notification', {
    p_users: ids, p_title: title, p_details: String(payload.details || '').trim() || null,
    p_related: String(payload.related_to || '').trim() || null, p_in_app: inApp, p_email: byEmail,
    p_image: payload.image_url || null,
  });
  const delivery = result.email > 0 ? await deliverBatch(result.batch) : null;
  return { sent: result.people, ...result, delivery };
}

async function listResource(resource, params) {
  // Cash book: every cash movement with a running balance (finance/admin only).
  if (resource === 'cash-book') {
    const rows = await rpc('cash_book', { p_from: params.get('from') || null, p_to: params.get('to') || null }) || [];
    const limit = Math.max(1, Number(params.get('limit')) || rows.length || 1);
    const page = Math.max(1, Number(params.get('page')) || 1);
    return { items: rows.slice((page - 1) * limit, page * limit), total: rows.length };
  }
  const view = READ_VIEW[resource] || resource;
  let query = supabase.from(view).select('*', { count: 'exact' });
  // Everyone's inbox is their own, admins included (admins may read all rows).
  if (resource === 'notifications') {
    const me = await currentUserId();
    if (me) query = query.eq('user_id', me);
  }
  // "My" lists show only the signed-in person's rows (Finance can read everyone's).
  if (resource === 'my-advances' || resource === 'my-claims') query = query.eq('is_mine', true);
  if (resource === 'settings') query = query.not('id', 'in', `(${MANAGED_SETTINGS.join(',')})`);

  const status = params.get('status');
  if (status) query = query.ilike('status', status);

  const date = FILTER_DATE[resource];
  const from = params.get('from');
  const to = params.get('to');
  if (date && from) query = query.gte(date.name, from);
  if (date && to) query = query.lte(date.name, date.timestamp ? `${to}T23:59:59` : to);

  const search = params.get('search');
  const searchColumns = SEARCH_COLUMNS[resource] || [];
  if (search && searchColumns.length) {
    const term = String(search).replace(/[(),]/g, ' ').trim();
    if (term) query = query.or(searchColumns.map(column => `${column}.ilike.%${term}%`).join(','));
  }

  const page = Math.max(1, Number(params.get('page')) || 1);
  const limit = Math.min(5000, Math.max(1, Number(params.get('limit')) || 10));
  query = query
    .order(ORDER_COLUMN[resource] || 'created_at', { ascending: false, nullsFirst: false })
    .range((page - 1) * limit, page * limit - 1);

  const { data, count, error } = await query;
  if (error) throw new Error(errorMessage(error));
  return { items: data || [], total: count ?? (data?.length || 0), page, limit };
}

async function getResource(resource, id) {
  const view = READ_VIEW[resource] || resource;
  const { data, error } = await supabase.from(view).select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(errorMessage(error));
  return data;
}

async function invokeAdmin(action, payload) {
  const { data, error } = await supabase.functions.invoke('admin-users', { body: { action, ...payload } });
  if (error) {
    try {
      const body = await error.context?.json?.();
      if (body?.error) throw new Error(body.error);
    } catch (inner) {
      if (inner instanceof Error && inner.message && inner.message !== 'Failed to fetch') throw inner;
    }
    throw new Error(errorMessage(error));
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

async function createAccount(payload) {
  const email = String(payload?.email || '').trim();
  if (!email) throw new Error('An email address is required for the new account.');
  const shortName = String(payload?.short_name || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{1,6}$/.test(shortName)) throw new Error('Enter a short name of 1 to 6 letters, e.g. NP for Ngwe Phyo.');
  if (!await shortNameAvailable(shortName)) throw new Error(`The short name ${shortName} is already used. Choose another one.`);
  const result = await invokeAdmin('create', {
    email,
    password: payload.password,
    name: payload.name,
    username: payload.username,
    role: payload.role,
    avatar: payload.avatar,
  });
  const profileId = result?.user?.id;
  if (profileId) {
    try { await setAccountShortName(profileId, shortName); }
    catch (error) { throw new Error(`The account was created, but the short name was not saved: ${error.message} Set it in Staff management.`); }
  }
  return result.user;
}

async function updateUser(id, payload) {
  if (Object.prototype.hasOwnProperty.call(payload || {}, 'is_active')) {
    return (await invokeAdmin('set-active', { user_id: id, is_active: Boolean(payload.is_active) })).user;
  }
  if (Object.prototype.hasOwnProperty.call(payload || {}, 'role')) {
    return (await invokeAdmin('set-role', { user_id: id, role: payload.role })).user;
  }
  const updates = filterColumns('users', payload);
  // filterColumns drops empty values; for these an empty value means "remove"
  // (Remove photo, a cleared phone number), so save them as empty.
  for (const key of ['avatar', 'phone']) {
    if (Object.prototype.hasOwnProperty.call(payload || {}, key) && (payload[key] === '' || payload[key] === null)) updates[key] = null;
  }
  const { data: sessionData } = await supabase.auth.getSession();
  if (payload?.password) {
    if (sessionData?.session?.user?.id === id) {
      const { error } = await supabase.auth.updateUser({ password: payload.password });
      if (error) throw new Error(errorMessage(error));
    } else {
      await invokeAdmin('reset-password', { user_id: id, password: payload.password });
    }
  }
  if (Object.keys(updates).length) {
    const { error } = await supabase.from('profiles').update(updates).eq('id', id);
    if (error) throw new Error(errorMessage(error));
  }
  return getResource('users', id);
}

async function saveSettings(payload) {
  const entries = Object.entries(payload || {}).filter(([, value]) => value !== '' && value != null && typeof value !== 'object');
  if (!entries.length) throw new Error('Enter at least one setting value.');
  for (const [key, value] of entries) {
    const label = key.replaceAll('_', ' ').replace(/(^|\s)\S/g, letter => letter.toUpperCase());
    const { error } = await supabase.from('settings').upsert({
      key,
      label,
      value: String(value),
      updated_by: (await supabase.auth.getUser()).data?.user?.id || null,
    }, { onConflict: 'key' });
    if (error) throw new Error(errorMessage(error));
  }
  return { ok: true };
}

async function updateSetting(id, payload) {
  const value = payload?.[id] ?? payload?.value ?? payload?.current_value;
  if (value === undefined || value === null || value === '') throw new Error('Enter a value to save this setting.');
  const { error } = await supabase.from('settings').update({
    value: String(value),
    updated_by: (await supabase.auth.getUser()).data?.user?.id || null,
  }).eq('key', id);
  if (error) throw new Error(errorMessage(error));
  const { data, error: readError } = await supabase.from('v_settings').select('*').eq('id', id).maybeSingle();
  if (readError) throw new Error(errorMessage(readError));
  return data;
}

// staff.salary is not selectable through the API (admin reads it via v_staff),
// so writes to staff must not ask for it back.
// Settings with their own screen (Settings → Numbering & rules) are not
// repeated in the general settings list.
export const MANAGED_SETTINGS = ['job_order_prefix', 'invoice_prefix', 'expense_prefix', 'advance_prefix', 'receipt_prefix', 'cash_prefix',
  'quotation_prefix', 'loan_prefix', 'leave_prefix', 'overtime_prefix', 'claim_prefix', 'service_report_prefix', 'material_request_prefix', 'petty_cash_prefix', 'petty_cash_claim_prefix', ...DROPDOWN_KEYS,
  'default_due_days', 'ot_rate_per_hour', 'attendance_bonus_amount', 'attendance_bonus_max_leave_days',
  'payment_methods', 'expense_categories', 'leave_types', 'bonus_counted_leave_types', 'opening_cash_balance', 'opening_cash_breakdown', 'as_of',
  ...BIRTHDAY_SETTING_KEYS, ...COMPANY_SETTING_KEYS, 'welcome_voice', 'welcome_voice_text', 'notification_emails', 'app_url'];

// Only columns the API roles may read from public.staff (salary, blood group,
// emergency contact and date of birth are read through v_staff instead).
// Asking for any other column after a save fails with "permission denied for table staff".
const STAFF_RETURN_COLUMNS = 'id,employee_id,name,short_name,phone,email,designation,join_date,status,profile_id,created_at,updated_at';
const returnColumns = resource => (resource === 'staff' ? STAFF_RETURN_COLUMNS : '*');

async function insertResource(resource, payload) {
  if (resource === 'users' || resource === 'accounts') return createAccount(payload);
  if (resource === 'settings') return saveSettings(payload);
  const table = WRITE_TABLE[resource] || resource;
  const prepared = preparePayload(resource, payload);
  const { data, error } = await supabase.from(table).insert(prepared).select(returnColumns(resource)).single();
  if (error) throw new Error(errorMessage(error));
  return data;
}

async function updateResource(resource, id, payload) {
  if (resource === 'users' || resource === 'accounts') return updateUser(id, payload);
  if (resource === 'settings') return updateSetting(id, payload);
  const table = WRITE_TABLE[resource] || resource;
  const prepared = preparePayload(resource, payload);
  if (!Object.keys(prepared).length) throw new Error('There are no changes to save.');
  const { data, error } = await supabase.from(table).update(prepared).eq('id', id).select(returnColumns(resource)).maybeSingle();
  if (error) throw new Error(errorMessage(error));
  if (resource === 'staff' && data?.profile_id) {
    const profileUpdates = filterColumns('users', { name: prepared.name, phone: prepared.phone });
    if (Object.keys(profileUpdates).length) {
      const { error: profileError } = await supabase.from('profiles').update(profileUpdates).eq('id', data.profile_id);
      if (profileError) throw new Error(errorMessage(profileError));
    }
  }
  return data;
}

async function deleteResource(resource, id, params) {
  if (resource === 'users' || resource === 'accounts') {
    await invokeAdmin('set-active', { user_id: id, is_active: false });
    return null;
  }
  if (resource === 'notifications') {
    let query = supabase.from('notifications').delete();
    if (id) query = query.eq('id', id);
    else {
      // "Clear all" empties only the signed-in user's inbox.
      const me = await currentUserId();
      if (!me) throw new Error('Sign in again to clear notifications.');
      query = query.eq('user_id', me);
    }
    const { error } = await query;
    if (error) throw new Error(errorMessage(error));
    return null;
  }
  if (resource === 'recycle-bin') {
    await rpc('purge_recycle_entry', { p_id: id });
    return null;
  }
  await rpc('soft_delete_record', {
    p_resource: resource,
    p_id: id,
    p_mode: params.get('force') === 'true' ? 'Force' : 'Restricted',
  });
  return null;
}

async function workflowRoute(resource, id, action, payload) {
  if (resource === 'recycle-bin' && action === 'restore') return rpc('restore_recycle_entry', { p_id: id });

  if (resource === 'jobs') {
    if (action === 'status') return rpc('set_job_status', { p_job: id, p_status: payload?.status });
    if (action === 'close') return rpc('close_job', {
      p_job: id,
      p_payment_status: payload?.payment_status ?? null,
      p_payment_amount: payload?.payment_amount ?? 0,
      p_due_date: payload?.due_date ?? null,
    });
    if (action === 'assign') return rpc('assign_job', { p_job: id, p_payload: payload || {} });
    if (action === 'service-report') {
      const report = { ...(payload || {}) };
      if (report.customer_representative == null && report.customer_name != null) report.customer_representative = report.customer_name;
      if (report.customer_acceptance == null && report.customer_approval != null) report.customer_acceptance = report.customer_approval ? 'Accepted' : 'Not accepted';
      if (report.technicians == null && report.technician_name != null) report.technicians = [{ name: report.technician_name }];
      if (typeof report.attachments === 'string') report.attachments = [report.attachments];
      if (typeof report.parts_used === 'string' && report.parts_used.trim()) report.parts_used = [{ description: report.parts_used }];
      return rpc('submit_service_report', { p_job: id, p_payload: report });
    }
  }

  if (resource === 'invoices' && action === 'payments') {
    return rpc('record_invoice_payment', { p_invoice: id, p_payload: payload || {} });
  }

  if (resource === 'advances') {
    if (action === 'cancel-claim') return rpc('cancel_expense_claim', { p_advance: id });
    if (action === 'issue') return rpc('issue_advance', { p_advance: id, p_payload: payload || {} });
    if (action === 'claim') return rpc('claim_advance', { p_advance: id, p_payload: payload || {} });
    if (action === 'draft') return rpc('save_advance_draft', { p_advance: id, p_payload: payload || {} });
    if (action === 'delete-draft') return rpc('delete_advance_draft', { p_expense: payload?.expense_id });
    if (action === 'submit-drafts' || action === 'submit-settlement') return rpc('submit_advance_settlement', { p_advance: id, p_note: payload?.note || null });
    if (action === 'review-expense') return rpc('review_advance_expense', { p_expense: payload?.expense_id, p_decision: payload?.decision, p_reason: payload?.reason || null });
    if (action === 'decide') return rpc('decide_advance_settlement', { p_advance: id, p_decision: payload?.decision, p_note: payload?.note || null });
    if (action === 'settle' || action === 'reconcile') return rpc('reconcile_advance', { p_advance: id, p_payload: payload || {} });
    if (action === 'approve') return rpc('set_advance_status', { p_advance: id, p_status: 'Approved' });
    if (action === 'reject') return rpc('set_advance_status', { p_advance: id, p_status: 'Rejected' });
  }

  if (resource === 'expenses') {
    const status = { approve: 'Approved', reject: 'Rejected', pay: 'Paid' }[action];
    if (status) return rpc('set_expense_status', { p_expense: id, p_status: status });
  }

  if (resource === 'cash-entries') {
    const status = { approve: 'Approved', reject: 'Rejected', post: 'Posted' }[action];
    if (status) return rpc('set_cash_entry_status', { p_entry: id, p_status: status });
  }

  if (resource === 'quotations' && action === 'convert-to-job') {
    return rpc('convert_quotation_to_job', { p_quotation: id });
  }

  if (resource === 'material-requests' && (action === 'issue' || action === 'return')) {
    return rpc('stock_movement', {
      p_request: id,
      p_item: payload?.item_id,
      p_type: action,
      p_payload: payload || {},
    });
  }

  return undefined;
}

export async function apiRequest(path, options = {}) {
  requireSupabase(); // throws a clear error when Supabase is not configured
  const { pathname, params } = parsePath(path);
  const parts = pathname.split('/').filter(Boolean);
  if (!parts.length) throw new Error('Invalid API path.');

  const method = String(options.method || 'GET').toUpperCase();
  const resource = parts[0];
  const id = parts[1] ? decodeURIComponent(parts[1]) : null;
  const action = parts[2] || null;
  const payload = method === 'GET' ? null : await readBody(options);

  if (method === 'GET') {
    if (resource === 'dashboard') return rpc('dashboard_summary');
    if (resource === 'reports') return { items: [] };
    if (resource === 'schedule') return rpc('team_schedule', { p_from: params.get('from'), p_to: params.get('to') });
    if (resource === 'cash-board') return rpc('cash_board', { p_from: params.get('from'), p_to: params.get('to') });
    if (resource === 'advances' && id && action === 'expenses') return rpc('advance_expenses', { p_advance: id });
    if (resource === 'job-profitability') return rpc('job_profitability', { p_from: params.get('from') || null, p_to: params.get('to') || null });
    if (resource === 'advance-overview') return rpc('advance_overview');
    if (resource === 'schema-version') return rpc('schema_version');
    if (resource === 'low-stock') return rpc('low_stock_items');
    if (resource === 'receivables') return rpc('receivables_summary');
    if (resource === 'customer-statement' && id) return rpc('customer_statement', { p_customer: id, p_from: params.get('from') || null, p_to: params.get('to') || null });
    if (resource === 'management-report') return rpc('management_report', { p_month: `${params.get('month') || new Date().toISOString().slice(0, 7)}-01` });
    if (resource === 'alerts' && id === 'preferences') return alertPreferences();
    if (resource === 'unread-count') {
      const me = await currentUserId();
      const { count, error } = await supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', me).eq('is_read', false);
      if (error) throw new Error(errorMessage(error));
      return count || 0;
    }
    if (id) return getResource(resource, id);
    return listResource(resource, params);
  }

  if (method === 'DELETE') return deleteResource(resource, id, params);

  if (resource === 'users') {
    if (action === 'reset-password') {
      const result = await invokeAdmin('reset-password', { user_id: id, password: payload?.password });
      return result;
    }
    if (method === 'POST') return createAccount(payload);
    if (method === 'PUT') return updateUser(id, payload);
  }

  // Daily advance reminders (safe to repeat: at most one reminder per advance per day).
  if (method === 'POST' && resource === 'advances' && id === 'reminders' && !action) return rpc('send_advance_reminders');
  // Expense claim (staff paid with their own money): an advance of kind 'Claim'.
  if (method === 'POST' && resource === 'advance-claims' && !id) return rpc('open_expense_claim', { p_payload: payload || {} });
  if (method === 'POST' && resource === 'notifications' && id === 'send' && !action) return sendNotification(payload);
  if (method === 'POST' && resource === 'alerts' && id === 'daily' && !action) { const sent = await rpc('send_daily_alerts'); if (sent) deliverMessages(); return sent; }
  if (method === 'PUT' && resource === 'alerts' && id === 'preferences') return saveAlertPreferences(payload);
  if (method === 'POST' && resource === 'purchase-requests' && !id) return rpc('create_purchase_request', { p_item: payload?.item_id, p_quantity: Number(payload?.quantity) || null, p_note: payload?.note || null });
  if (method === 'POST' && resource === 'purchase-requests' && action === 'status') return rpc('set_purchase_request_status', { p_request: id, p_status: payload?.status });
  if (method === 'POST' && resource === 'customers' && action === 'remind') { const result = await rpc('send_invoice_reminder', { p_customer: id }); deliverMessages(); return result; }

  if (method === 'POST' && action) {
    const result = await workflowRoute(resource, id, action, payload);
    if (result !== undefined) return result;
  }

  if (method === 'POST') return insertResource(resource, payload);
  if (method === 'PUT' || method === 'PATCH') return updateResource(resource, id, payload);

  throw new Error(`Unsupported request: ${method} ${pathname}`);
}

export async function signIn(email, password) {
  return signInWithPassword(email, password);
}

function toCsv(rows) {
  const keys = rows.length
    ? Object.keys(rows[0]).filter(key => !['id', 'record'].includes(key) && !key.endsWith('_id') && !key.endsWith('_by') && key !== 'created_at' && key !== 'updated_at' && key !== 'is_read' && key !== 'is_active')
    : [];
  const quote = value => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const lines = [keys.map(key => quote(key.replaceAll('_', ' '))).join(',')];
  for (const row of rows) {
    lines.push(keys.map(key => {
      const value = row[key];
      if (value == null) return '""';
      return quote(typeof value === 'object' ? JSON.stringify(value) : value);
    }).join(','));
  }
  return lines.join('\r\n');
}

function downloadCsv(rows, filename) {
  const url = URL.createObjectURL(new Blob([`\uFEFF${toCsv(rows)}`], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function humanizeKey(key) {
  return String(key || '').replace(/[_-]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim().replace(/^./, char => char.toUpperCase());
}

function printableValue(value) {
  if (value == null || value === '') return '';
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return '';
    if (/^data:[^,]*,/i.test(text) && text.length > 120) return '[attachment]';
    if ((text.startsWith('[') || text.startsWith('{')) && text.length > 1) {
      try { return printableValue(JSON.parse(text)); } catch { return text; }
    }
    return text;
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.map(item => printableValue(item)).filter(Boolean).join('\n');
  if (typeof value === 'object') {
    const name = value.description ?? value.name ?? value.item_name ?? value.item ?? value.title;
    const qty = value.qty ?? value.quantity;
    const unit = value.unit ?? value.uom;
    const price = value.unit_price ?? value.price ?? value.rate;
    if (name != null && (qty != null || price != null)) {
      const parts = [String(name)];
      if (qty != null && qty !== '') parts.push(`${printableValue(qty)}${unit ? ` ${unit}` : ''}`);
      if (price != null && price !== '') parts.push(printableValue(price));
      Object.entries(value).forEach(([key, entry]) => {
        if (['description', 'name', 'item_name', 'item', 'title', 'qty', 'quantity', 'unit', 'uom', 'unit_price', 'price', 'rate'].includes(key)) return;
        if (entry == null || entry === '' || entry === 0 || entry === false) return;
        parts.push(`${humanizeKey(key)}: ${printableValue(entry)}`);
      });
      return parts.join(' — ');
    }
    const entries = Object.entries(value).filter(([, entry]) => entry != null && entry !== '');
    return entries.map(([key, entry]) => `${humanizeKey(key)}: ${printableValue(entry)}`).join(' · ');
  }
  return String(value);
}

async function printRows(rows, title, resource) {
  const { openTableReport } = await import('../pdfTemplate.js');
  await refreshCompany();
  const keys = printKeys(rows, resource);
  openTableReport({
    title: String(title || 'report'),
    columns: keys.map(humanizeKey),
    rows: rows.map(row => keys.map(key => printableValue(row[key]))),
  });
}

// Exports read the list in pages of 1,000 rows so the browser never asks the
// database for everything at once, and stop at a limit: past it the user is
// asked to narrow the date range instead of freezing the page.
const EXPORT_PAGE = 1000;
const PDF_EXPORT_LIMIT = 2000;
const EXCEL_EXPORT_LIMIT = 20000;
async function exportRows(resource, filters, limit) {
  const first = await listResource(resource, new URLSearchParams({ page: '1', limit: String(EXPORT_PAGE), ...filters }));
  const total = Number(first.total) || 0;
  if (total > limit) {
    throw new Error(`This export has ${total.toLocaleString('en-US')} records, more than the ${limit.toLocaleString('en-US')} allowed${limit === PDF_EXPORT_LIMIT ? ' in a PDF' : ''}. Use the Filters (date range or status) to narrow it down${limit === PDF_EXPORT_LIMIT ? ', or export to Excel' : ''}.`);
  }
  const rows = [...(first.items || [])];
  for (let page = 2; rows.length < total; page += 1) {
    const next = await listResource(resource, new URLSearchParams({ page: String(page), limit: String(EXPORT_PAGE), ...filters }));
    if (!next.items?.length) break;
    rows.push(...next.items);
  }
  return rows;
}

// Records linked to job orders, for the job order Excel export. A list the
// signed-in person may not read is left out instead of failing the export.
const JOB_LINKED = [
  ['Invoices', 'invoices'], ['Service reports', 'service-reports'], ['Expenses', 'expenses'],
  ['Cash & bank', 'cash-entries'], ['Advances', 'advances'], ['Material requests', 'material-requests'],
];
async function jobRelatedRecords(jobIds) {
  return Promise.all(JOB_LINKED.map(async ([name, resource]) => {
    const rows = [];
    try {
      for (let start = 0; start < jobIds.length; start += 150) {
        const chunk = jobIds.slice(start, start + 150);
        for (let from = 0; ; from += 1000) {
          const { data, error } = await supabase.from(READ_VIEW[resource]).select('*').in('job_id', chunk).range(from, from + 999);
          if (error) throw error;
          rows.push(...(data || []));
          if (!data || data.length < 1000) break;
        }
      }
    } catch { return { name, resource, rows: [], byJob: new Map() }; }
    const byJob = new Map();
    for (const row of rows) byJob.set(row.job_id, [...(byJob.get(row.job_id) || []), row]);
    return { name, resource, rows, byJob };
  }));
}

export async function exportModule(module, format, filters = {}) {
  requireSupabase();
  const reportId = String(module).startsWith('reports/') ? String(module).slice('reports/'.length) : null;
  const resource = reportId ? (REPORT_SOURCES[reportId] || 'jobs') : module;
  const rows = await exportRows(resource, filters, format === 'pdf' ? PDF_EXPORT_LIMIT : EXCEL_EXPORT_LIMIT);
  if (format === 'pdf') {
    await printRows(rows, reportId ? reportId.replaceAll('-', ' ') : resource.replaceAll('-', ' '), resource);
    return;
  }
  if (format === 'xlsx') {
    const { downloadXlsx, guessColumnType } = await import('../excel.js');
    const title = (reportId || resource).replace(/[_-]+/g, ' ').replace(/\b\w/g, char => char.toUpperCase());
    const stamp = new Date().toLocaleString();
    const sheetOf = (name, sheetTitle, keys, list, extra = []) => {
      const headers = [...keys.map(humanizeKey), ...extra.map(([header]) => header)];
      const values = list.map(row => [...keys.map(key => printableValue(row[key])), ...extra.map(([, value]) => value(row))]);
      return {
        name, title: `TSG Power Engineering · ${sheetTitle}`,
        subtitle: `Exported ${stamp} · ${list.length} record${list.length === 1 ? '' : 's'}`,
        columns: headers.map((header, index) => ({ header, type: guessColumnType(header, values.map(row => row[index])) })),
        rows: values,
      };
    };
    const fileName = `${reportId || resource}-${new Date().toISOString().slice(0, 10)}`;
    // Job orders: one workbook with everything linked to them, and totals per job.
    if (resource === 'jobs') {
      const related = await jobRelatedRecords(rows.map(row => row.id).filter(Boolean));
      const sum = (list, key) => list.reduce((total, row) => total + (Number(row[key]) || 0), 0);
      const of = (name, job) => related.find(item => item.name === name)?.byJob.get(job.id) || [];
      const totals = [
        ['Invoiced', job => sum(of('Invoices', job), 'invoice_amount')],
        ['Received', job => sum(of('Invoices', job), 'received')],
        ['Outstanding', job => sum(of('Invoices', job), 'outstanding')],
        ['Expenses', job => sum(of('Expenses', job), 'amount')],
        ['Advances', job => sum(of('Advances', job), 'amount')],
        ['Service reports', job => of('Service reports', job).length],
      ];
      const linkedSheets = related.filter(item => item.rows.length).map(item => {
        const keys = printKeys(item.rows, item.resource, EXCEL_COLUMNS);
        const ordered = ['job_order', ...keys.filter(key => key !== 'job_order')].filter(key => key in item.rows[0]);
        return sheetOf(item.name, `${item.name} linked to these job orders`, ordered, item.rows);
      });
      downloadXlsx(fileName, [sheetOf(title, title, printKeys(rows, resource, EXCEL_COLUMNS), rows, totals), ...linkedSheets]);
      return;
    }
    downloadXlsx(fileName, [sheetOf(title, title, printKeys(rows, resource, EXCEL_COLUMNS), rows)]);
    return;
  }
  downloadCsv(rows, `${reportId || resource}.csv`);
}

// ---------------------------------------------------------------------------
// Old-data import (Excel), opening balances and document archive (PDF)

const IMPORT_TABLE = {
  customers: 'customers', suppliers: 'suppliers', machines: 'machines', inventory: 'inventory_items',
  'fixed-assets': 'fixed_assets', staff: 'staff', expenses: 'expenses', 'cash-entries': 'cash_entries',
  receivables: 'invoices', jobs: 'jobs', 'service-reports': 'service_reports',
};
// Columns an import keeps although the normal forms never write them (old document numbers).
const IMPORT_KEEP = { jobs: ['number'], 'service-reports': ['number'] };

async function fetchAllRows(table, columns, apply = query => query) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const base = supabase.from(table).select(columns);
    // Banks are switched off, not deleted: they have no deleted_at column.
    const { data, error } = await apply(table === 'banks' ? base : base.is('deleted_at', null)).range(from, from + 999);
    if (error) throw new Error(errorMessage(error));
    rows.push(...(data || []));
    if (!data || data.length < 1000) return rows;
  }
}

const importKey = value => String(value ?? '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

/** name/number -> id for a lookup source such as { table: 'customers', columns: ['name', 'number'] }. */
export async function importLookupIndex(source) {
  requireSupabase();
  const rows = await fetchAllRows(source.table, ['id', ...source.columns].join(','));
  const index = new Map();
  for (const row of rows) for (const column of source.columns) {
    const key = importKey(row[column]);
    if (key && !index.has(key)) index.set(key, row.id);
  }
  return index;
}

/** Existing records of an import target (id + the given columns), to find duplicates and update them. */
export async function importExistingRows(target, columns) {
  requireSupabase();
  const table = IMPORT_TABLE[target];
  if (!table || !columns.length) return [];
  return fetchAllRows(table, ['id', ...new Set(columns)].join(','));
}

export async function createImportBatch(payload) {
  requireSupabase();
  const created_by = await currentUserId();
  const { data, error } = await supabase.from('import_batches').insert({ ...clean(payload), created_by, status: 'Running' }).select('id').single();
  if (error) throw new Error(/import_batches/.test(error.message || '') ? 'The import tables are missing. Run the newest files in supabase/migrations, then reload.' : errorMessage(error));
  return data.id;
}

export async function finishImportBatch(id, payload) {
  requireSupabase();
  const { error } = await supabase.from('import_batches').update({ ...payload, status: 'Done' }).eq('id', id);
  if (error) throw new Error(errorMessage(error));
}

export async function listImportBatches() {
  requireSupabase();
  const { data, error } = await supabase.from('import_batches')
    .select('id, target, file_name, sheet, total_rows, imported, updated, failed, status, created_at, undone_at, archived_document_id, created_by, by:profiles!import_batches_created_by_fkey(name)')
    .order('created_at', { ascending: false }).limit(50);
  if (error) throw new Error(errorMessage(error));
  return data || [];
}

export async function undoImport(id) {
  return rpc('undo_import', { p_batch: id });
}

/**
 * Insert many records tagged with the import batch. Rows go in batches of 50;
 * when a batch is refused each row is retried alone so one bad row does not
 * block the others. Returns [{ index, error }] for the rows that failed.
 */
export async function importRecords(target, records, batchId, onProgress) {
  requireSupabase();
  const table = IMPORT_TABLE[target];
  const resource = target === 'receivables' ? 'invoices' : target;
  const failed = [];
  const keep = row => Object.fromEntries((IMPORT_KEEP[target] || []).filter(key => row[key] != null && row[key] !== '').map(key => [key, row[key]]));
  const insert = rows => supabase.from(table).insert(rows.map(row => ({ ...preparePayload(resource, row), ...keep(row), import_batch: batchId })));
  for (let start = 0; start < records.length; start += 50) {
    const batch = records.slice(start, start + 50);
    const { error } = await insert(batch);
    if (error) {
      for (const [offset, record] of batch.entries()) {
        const { error: rowError } = await insert([record]);
        if (rowError) failed.push({ index: start + offset, error: errorMessage(rowError) });
      }
    }
    onProgress?.(Math.min(start + 50, records.length), records.length);
  }
  return failed;
}

/** Update existing records: [{ id, patch }]. Returns [{ index, error }] for failures. */
export async function importUpdates(target, updates, onProgress) {
  requireSupabase();
  const table = IMPORT_TABLE[target];
  const failed = [];
  for (const [index, { id, patch }] of updates.entries()) {
    const payload = filterColumns(target, patch);
    if (Object.keys(payload).length) {
      const { error } = await supabase.from(table).update(payload).eq('id', id);
      if (error) failed.push({ index, error: errorMessage(error) });
    }
    if (index % 10 === 9 || index === updates.length - 1) onProgress?.(index + 1, updates.length);
  }
  return failed;
}

/** Ids of the inventory items an import created, by SKU. */
export async function importedItemsBySku(batchId) {
  requireSupabase();
  const rows = await fetchAllRows('inventory_items', 'id,sku', query => query.eq('import_batch', batchId));
  return new Map(rows.map(row => [importKey(row.sku), row.id]));
}

export async function importOpeningStock(batchId, items) {
  if (!items.length) return 0;
  return rpc('import_opening_stock', { p_batch: batchId, p_items: items });
}

export async function getOpeningCash() {
  requireSupabase();
  const { data, error } = await supabase.from('settings').select('key, value, updated_at').in('key', ['opening_cash_balance', 'opening_cash_breakdown']);
  if (error) throw new Error(errorMessage(error));
  const byKey = Object.fromEntries((data || []).map(row => [row.key, row]));
  let breakdown = {};
  try { breakdown = JSON.parse(byKey.opening_cash_breakdown?.value || '{}'); } catch { breakdown = {}; }
  return { total: Number(String(byKey.opening_cash_balance?.value || '0').replace(/[^0-9.-]/g, '')) || 0, asOf: breakdown.as_of || '', accounts: breakdown.accounts || [], updatedAt: byKey.opening_cash_breakdown?.updated_at || byKey.opening_cash_balance?.updated_at || null };
}

export async function setOpeningCash(asOf, accounts) {
  return rpc('set_opening_cash', { p_as_of: asOf || null, p_accounts: accounts });
}

/** Records a document can be linked to: [{ id, label }]. */
const RECORD_OPTIONS = {
  customers: { table: 'customers', columns: 'id,name,number', label: r => [r.name, r.number].filter(Boolean).join(' · ') },
  suppliers: { table: 'suppliers', columns: 'id,name,number', label: r => [r.name, r.number].filter(Boolean).join(' · ') },
  machines: { table: 'machines', columns: 'id,name,serial_no', label: r => [r.name, r.serial_no].filter(Boolean).join(' · ') },
  'fixed-assets': { table: 'fixed_assets', columns: 'id,name,asset_tag', label: r => [r.name, r.asset_tag].filter(Boolean).join(' · ') },
  staff: { table: 'staff', columns: 'id,name,employee_id', label: r => [r.name, r.employee_id].filter(Boolean).join(' · ') },
  jobs: { table: 'jobs', columns: 'id,number,title', label: r => [r.number, r.title].filter(Boolean).join(' · ') },
  quotations: { table: 'quotations', columns: 'id,number,date', label: r => [r.number, r.date].filter(Boolean).join(' · ') },
  invoices: { table: 'invoices', columns: 'id,number,date,total', label: r => [r.number, r.date, r.total != null ? `${Number(r.total).toLocaleString('en-US')} MMK` : ''].filter(Boolean).join(' · ') },
};
export const LINKABLE_MODULES = Object.keys(RECORD_OPTIONS);
export async function listRecordOptions(module) {
  requireSupabase();
  const source = RECORD_OPTIONS[module];
  if (!source) return [];
  const rows = await fetchAllRows(source.table, source.columns);
  return rows.map(row => ({ id: row.id, label: source.label(row) || row.id })).sort((a, b) => a.label.localeCompare(b.label));
}

export async function uploadArchiveFile(file) {
  requireSupabase();
  return uploadFile(file, 'archive');
}

/** A link the signed-in user can open for an archived document. */
export async function resolveArchiveUrl(doc) {
  if (doc?.storage_bucket !== 'archive') return resolveAttachmentUrl(doc?.file_url);
  const { data, error } = await supabase.storage.from('archive').createSignedUrl(doc.file_url, 3600);
  if (error || !data?.signedUrl) throw new Error(error ? errorMessage(error) : 'This file could not be opened.');
  return data.signedUrl;
}

const ARCHIVE_COLUMNS = '*, uploaded_by:profiles!archived_documents_created_by_fkey(name)';
export async function listArchivedDocuments() {
  requireSupabase();
  const { data, error } = await supabase.from('archived_documents').select(ARCHIVE_COLUMNS).order('created_at', { ascending: false }).limit(1000);
  if (error) throw new Error(errorMessage(error));
  return data || [];
}

export async function listDocumentsForRecord(recordId) {
  if (!recordId || !supabase) return [];
  const { data, error } = await supabase.from('archived_documents').select(ARCHIVE_COLUMNS).eq('record_id', recordId).order('document_date', { ascending: false, nullsFirst: false });
  if (error) return []; // not finance, or the table is not there yet
  return data || [];
}

export async function createArchivedDocument(payload) {
  requireSupabase();
  const created_by = await currentUserId();
  const { data, error } = await supabase.from('archived_documents').insert({ ...clean(payload), created_by }).select('id').single();
  if (error) throw new Error(errorMessage(error));
  return data;
}

export async function deleteArchivedDocument(id) {
  requireSupabase();
  const { error } = await supabase.from('archived_documents').delete().eq('id', id);
  if (error) throw new Error(errorMessage(error));
}

// ---------------------------------------------------------------------------
// Settings lists, banks, short names, HR, salary, loans, finance exports
// ---------------------------------------------------------------------------
async function must(promise) {
  const { data, error } = await promise;
  if (error) throw new Error(errorMessage(error));
  return data;
}

/** One-per-line settings (payment methods, leave types...) as arrays. */
export async function settingLists(keys) {
  const rows = await must(requireSupabase().from('settings').select('key,value').in('key', keys));
  const lists = Object.fromEntries(keys.map(key => [key, []]));
  for (const row of rows || []) lists[row.key] = String(row.value || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  return lists;
}

export async function settingValues(keys) {
  const rows = await must(requireSupabase().from('settings').select('key,value').in('key', keys));
  return Object.fromEntries((rows || []).map(row => [row.key, row.value ?? '']));
}

/** Birthday card wording and look (Settings > Birthday card). */
const BIRTHDAY_LABELS = {
  birthday_header: 'Birthday card: company line', birthday_greeting: 'Birthday card: greeting',
  birthday_wishes: 'Birthday card: wishes (one paragraph per line)', birthday_sign_off: 'Birthday card: sign-off',
  birthday_signature: 'Birthday card: signed by', birthday_theme: 'Birthday card: colour theme',
  birthday_show_photo: 'Birthday card: show the profile photo', birthday_show_designation: 'Birthday card: show the job title',
  birthday_show_decorations: 'Birthday card: balloons and confetti',
};
export const birthdaySettings = async () => birthdaySettingsFrom(await settingValues(BIRTHDAY_SETTING_KEYS));
export async function saveBirthdaySettings(settings) {
  const values = birthdaySettingsToValues(settings);
  if (!values.birthday_greeting) throw new Error('Enter the greeting.');
  if (!values.birthday_wishes) throw new Error('Enter the wishes.');
  if (!values.birthday_signature) throw new Error('Enter who the card is from.');
  const me = await currentUserId();
  const rows = Object.entries(values).map(([key, value]) => ({ key, label: BIRTHDAY_LABELS[key] || key, value, updated_by: me }));
  await must(requireSupabase().from('settings').upsert(rows, { onConflict: 'key' }));
}

// ---------------------------------------------------------------------------
// Fixed assets out / back, inventory purchases and counts (admin only).
export const assetCheckOut = ({ assetId, quantity, staffId, jobId, due, note, date }) => rpc('asset_check_out', {
  p_asset: assetId, p_quantity: Number(quantity), p_staff: staffId || null, p_job: jobId || null, p_due: due || null, p_note: note || null, p_date: date || null,
});
export const assetReturn = ({ checkoutId, returned, lost, condition, note, date }) => rpc('asset_return', {
  p_checkout: checkoutId, p_returned: Number(returned) || 0, p_lost: Number(lost) || 0, p_condition: condition || null, p_note: note || null, p_date: date || null,
});
export const assetCheckouts = (assetId, { openOnly = false } = {}) => {
  let query = requireSupabase().from('v_asset_checkouts').select('*').eq('asset_id', assetId).order('checked_out_on', { ascending: false }).order('created_at', { ascending: false });
  if (openOnly) query = query.neq('status', 'Returned');
  return must(query.limit(200));
};
export const inventoryReceive = ({ itemId, quantity, unitCost, supplierId, note, date }) => rpc('inventory_receive', {
  p_item: itemId, p_quantity: Number(quantity), p_unit_cost: unitCost === '' || unitCost == null ? null : Number(unitCost), p_supplier: supplierId || null, p_note: note || null, p_date: date || null,
});
export const inventoryAdjust = ({ itemId, counted, note }) => rpc('inventory_adjust', { p_item: itemId, p_counted: Number(counted), p_note: note || null });
export const stockMovements = ({ itemId, supplierId }) => {
  let query = requireSupabase().from('v_stock_movements').select('*').order('created_at', { ascending: false });
  if (itemId) query = query.eq('item_id', itemId);
  if (supplierId) query = query.eq('supplier_id', supplierId).eq('type', 'in');
  return must(query.limit(300));
};
/** Choices for the stock dialogs: active staff, open job orders, items, suppliers. */
export async function stockChoices() {
  const db = requireSupabase();
  const [staff, jobs, items, suppliers] = await Promise.all([
    must(db.from('v_staff').select('id,name,employee_id,status').order('name').limit(1000)),
    must(db.from('v_jobs').select('id,number,title,customer_name,status').not('status', 'in', '("Closed - Paid","Cancelled")').order('job_date', { ascending: false }).limit(500)),
    must(db.from('v_inventory').select('id,name,sku,unit,qty_on_hand,cost_price,supplier_id').eq('status', 'Active').order('name').limit(2000)),
    must(db.from('suppliers').select('id,name').is('deleted_at', null).order('name').limit(1000)),
  ]);
  return { staff: (staff || []).filter(row => !/inactive/i.test(row.status || '')), jobs: jobs || [], items: items || [], suppliers: suppliers || [] };
}

/** The voice that greets people after they sign in (Settings > Sign-in voice; admin only). */
export const WELCOME_VOICE_DEFAULT = 'Welcome to TSG Family';
export async function welcomeVoiceSettings() {
  const values = await settingValues(['welcome_voice', 'welcome_voice_text']);
  return { enabled: String(values.welcome_voice ?? 'on').trim().toLowerCase() !== 'off', text: String(values.welcome_voice_text || '').trim() || WELCOME_VOICE_DEFAULT };
}
export async function saveWelcomeVoiceSettings({ enabled, text }) {
  const me = await currentUserId();
  const rows = [{ key: 'welcome_voice', label: 'Sign-in voice: on or off', value: enabled ? 'on' : 'off', updated_by: me }];
  if (text !== undefined) {
    const words = String(text || '').trim();
    if (!words) throw new Error('Enter what the voice should say.');
    if (words.length > 200) throw new Error('Keep the greeting under 200 characters.');
    rows.push({ key: 'welcome_voice_text', label: 'Sign-in voice: what it says', value: words, updated_by: me });
  }
  await must(requireSupabase().from('settings').upsert(rows, { onConflict: 'key' }));
}

/** Letterhead and company details for printed documents (also applied to every PDF). */
export async function companyDetails() {
  const rows = await must(requireSupabase().from('settings').select('key,value').in('key', COMPANY_SETTING_KEYS));
  return applyCompany(companyFromSettings(Object.fromEntries((rows || []).map(row => [row.key, row.value ?? '']))));
}
const COMPANY_LABELS = {
  company_header_name: 'Letterhead: company name', company_header_subtitle: 'Letterhead: second line',
  company_name: 'Company legal name', company_address: 'Company address', company_phone: 'Company phone numbers',
  company_email: 'Company email', company_signatory_name: 'Signatory name', company_signatory_title: 'Signatory title',
  company_bank_accounts: 'Bank accounts on invoices, quotations and statements',
};
export async function saveCompanyDetails(company) {
  const values = companyToSettings(company);
  if (!values.company_header_name) throw new Error('Enter the company name for the letterhead.');
  if (!values.company_name) throw new Error('Enter the company legal name.');
  if (values.company_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.company_email)) throw new Error('Check the email address.');
  const me = await currentUserId();
  const rows = Object.entries(values).map(([key, value]) => ({ key, label: COMPANY_LABELS[key] || key, value, updated_by: me }));
  await must(requireSupabase().from('settings').upsert(rows, { onConflict: 'key' }));
  const saved = applyCompany(companyFromSettings(values));
  await addCompanyBanks(saved.bankAccounts, me);
  return saved;
}

// The "Bank name" choices (payments, loans, cash) follow the bank accounts in
// Settings: a new bank there is added to the list. Old banks stay on old records.
async function addCompanyBanks(accounts, me) {
  const known = new Set((await listBanks()).map(bank => bank.name.trim().toLowerCase()));
  const rows = [];
  for (const name of accounts.map(item => String(item.bank || '').trim())) {
    if (!name || known.has(name.toLowerCase())) continue;
    known.add(name.toLowerCase());
    rows.push({ name, is_active: true, created_by: me });
  }
  if (rows.length) await must(requireSupabase().from('banks').insert(rows));
}

/** Settings > Company & lists: every setting that has no screen of its own. */
export async function generalSettings() {
  const rows = await must(requireSupabase().from('v_settings').select('key,setting,value,last_updated_by,updated').order('setting'));
  return (rows || []).filter(row => !MANAGED_SETTINGS.includes(row.key));
}

/** Saves { key: value } pairs; labels are used for settings that do not exist yet. */
export async function saveGeneralSettings(values, labels = {}) {
  const me = await currentUserId();
  const rows = Object.entries(values).map(([key, value]) => ({
    key, label: labels[key] || key.replaceAll('_', ' ').replace(/^\S/, letter => letter.toUpperCase()), value: String(value ?? '').trim(), updated_by: me,
  }));
  if (rows.length) await must(requireSupabase().from('settings').upsert(rows, { onConflict: 'key' }));
}

export async function saveSettingValues(values) {
  const me = await currentUserId();
  for (const [key, value] of Object.entries(values)) {
    await must(requireSupabase().from('settings').update({ value: String(value ?? ''), updated_by: me }).eq('key', key));
  }
}

export const listBanks = () => must(requireSupabase().from('banks').select('id,name,account_number,is_active').order('name'));

export const listStaffShortNames = () => must(requireSupabase().from('v_staff').select('id,name,employee_id,designation,status,short_name').order('name'));
export async function saveShortName(id, shortName) {
  return must(requireSupabase().from('staff').update({ short_name: String(shortName || '').trim() || null }).eq('id', id).select('id,short_name').single());
}

const HR_TABLE = { leave: 'leave_requests', overtime: 'overtime_entries' };
export async function listHr(kind, { staffId, from, to, removed = false } = {}) {
  const dateColumn = kind === 'leave' ? 'start_date' : 'ot_date';
  let query = requireSupabase().from(HR_TABLE[kind]).select('*, staff:staff_id(name, short_name)').order(dateColumn, { ascending: false }).limit(1000);
  // Waiting for confirmation and confirmed.
  if (!removed) query = query.in('status', ['Pending', 'Recorded']);
  if (staffId) query = query.eq('staff_id', staffId);
  if (from) query = query.gte(dateColumn, from);
  if (to) query = query.lte(dateColumn, to);
  return must(query);
}
export const recordLeave = payload => rpc('record_leave', { p_payload: payload });
export const submitLeave = payload => rpc('submit_leave', { p_payload: payload });
export const confirmLeave = (id, note) => rpc('confirm_leave', { p_id: id, p_note: note || null });
export const recordOvertime = payload => rpc('record_overtime', { p_payload: payload });
export const submitOvertime = payload => rpc('submit_overtime', { p_payload: payload });
export const confirmOvertime = (id, payload = {}) => rpc('confirm_overtime', { p_id: id, p_payload: payload });
export const staffIdCards = (staffIds = null) => rpc('staff_id_cards', { p_staff: staffIds });
export const issueIdCard = (staffId, payload) => rpc('issue_id_card', { p_staff: staffId, p_payload: payload });
export const myIdCard = () => rpc('my_id_card');

// Birthday cards: today's (everyone) and any staff member's (admin).
export const todaysBirthdays = () => rpc('todays_birthdays');
export const staffBirthdayCard = staffId => rpc('staff_birthday_card', { p_staff: staffId });

// Pictures (notifications, News & moments) are stored exactly as chosen, at
// full quality, in the app's attachments storage. Returns the stored link.
export const PICTURE_MAX_MB = 50;   // storage limit per file
export async function uploadPicture(file) {
  if (!file || !/^image\//.test(file.type)) throw new Error('Choose a picture (JPG, PNG, WebP or HEIC).');
  if (file.size > PICTURE_MAX_MB * 1024 * 1024) throw new Error(`“${file.name}” is larger than ${PICTURE_MAX_MB} MB. Choose a smaller picture.`);
  return uploadFile(file);
}

// News & moments: everyone reads, the admin posts.
export async function listNews() {
  const { data, error } = await supabase.from('v_news_posts').select('*').order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(200);
  if (error) throw new Error(errorMessage(error));
  return data || [];
}
export const publishNews = post => rpc('publish_news', { p_post: post });
export const deleteNews = id => rpc('delete_news', { p_id: id });
export const removeHr = (kind, id, reason) => rpc('remove_hr_record', { p_kind: kind, p_id: id, p_reason: reason || null });
export const shortNameAvailable = (shortName, staffId = null) => rpc('short_name_available', { p_short: shortName, p_staff: staffId });
export const setAccountShortName = (profileId, shortName) => rpc('set_account_short_name', { p_profile: profileId, p_short: shortName });
export const bonusPreview = month => rpc('bonus_preview', { p_month: month });
export const applyBonus = (month, staffIds) => rpc('apply_bonus_to_salary', { p_month: month, p_staff: staffIds });

export const mySalary = () => rpc('my_salary');
export const listLoans = () => must(requireSupabase().from('staff_loans').select('*, staff:staff_id(name), bank:bank_id(name)').is('deleted_at', null).order('date', { ascending: false }));
export async function createLoan(payload) {
  if (!(Number(payload.amount) > 0)) throw new Error('Enter the loan amount.');
  if (!payload.staff_id) throw new Error('Choose the staff member.');
  return must(requireSupabase().from('staff_loans').insert({
    staff_id: payload.staff_id, date: payload.date, amount: Number(payload.amount), reason: payload.reason || null,
    method: payload.method || 'Cash', bank_id: payload.bank_id || null, created_by: await currentUserId(),
  }).select().single());
}
export const loanOutstanding = staffId => rpc('staff_loan_outstanding', { p_staff: staffId });

export const masterCashBook = (from, to) => rpc('master_cash_book', { p_from: from, p_to: to });
export const advanceReport = (from, to) => rpc('advance_report', { p_from: from, p_to: to });

// ---------------------------------------------------------------------------
// Customer machines, team, vehicles, TSG Library, celebration cards, petty cash
// ---------------------------------------------------------------------------
export const customerMachines = customerId => rpc('customer_machines', { p_customer: customerId });
export const saveCustomerMachines = (customerId, machines) => rpc('save_customer_machines', { p_customer: customerId, p_machines: machines || [] });
export const myTeam = () => rpc('my_team');

/** A file (picture, voucher) in the attachments storage; returns its link. */
export const uploadAttachment = file => uploadFile(file);

export const listVehicles = () => must(requireSupabase().from('vehicles').select('*, staff:staff_id(name)').order('plate_number'));
export async function saveVehicle(vehicle) {
  const row = {
    staff_id: vehicle.staff_id || null, plate_number: String(vehicle.plate_number || '').trim(), vehicle_type: vehicle.vehicle_type || null,
    brand_model: vehicle.brand_model || null, color: vehicle.color || null, notes: vehicle.notes || null,
    photos: vehicle.photos || [], is_active: vehicle.is_active !== false, updated_at: new Date().toISOString(),
  };
  const table = requireSupabase().from('vehicles');
  return must(vehicle.id ? table.update(row).eq('id', vehicle.id).select().single() : table.insert(row).select().single());
}
export const deleteVehicle = id => must(requireSupabase().from('vehicles').delete().eq('id', id));

export const listLibrary = () => must(requireSupabase().from('v_library').select('*').order('created_at', { ascending: false }));
export async function saveLibraryEntry(entry) {
  const row = {
    machine_name: String(entry.machine_name || '').trim(), issue: String(entry.issue || '').trim(),
    solution: String(entry.solution || '').trim(), photos: entry.photos || [], updated_at: new Date().toISOString(),
  };
  const table = requireSupabase().from('library_entries');
  return must(entry.id ? table.update(row).eq('id', entry.id).select().single() : table.insert(row).select().single());
}
export const deleteLibraryEntry = id => must(requireSupabase().from('library_entries').delete().eq('id', id));

export const listCelebrations = () => must(requireSupabase().from('celebrations').select('*').order('created_at', { ascending: false }).limit(50));
export const sendCelebration = card => rpc('send_celebration', { p_payload: card });
export const deleteCelebration = id => must(requireSupabase().from('celebrations').delete().eq('id', id));

export const listPettyCash = () => must(requireSupabase().from('v_petty_cash').select('*').order('issue_date', { ascending: false }).order('created_at', { ascending: false }));
export const listPettyCashClaims = () => must(requireSupabase().from('v_petty_cash_claims').select('*').order('claim_date', { ascending: false }).order('created_at', { ascending: false }));
export const issuePettyCash = payload => rpc('issue_petty_cash', { p_payload: payload });
export const submitPettyCashClaim = payload => rpc('submit_petty_cash_claim', { p_payload: payload });
export const cancelPettyCashClaim = id => rpc('cancel_petty_cash_claim', { p_id: id });
export const reviewPettyCashClaim = (id, approve, note) => rpc('review_petty_cash_claim', { p_id: id, p_approve: approve, p_note: note || null });
export const repayPettyCashClaims = (ids, payload) => rpc('repay_petty_cash_claims', { p_ids: ids, p_payload: payload });
export const closePettyCash = (id, payload) => rpc('close_petty_cash', { p_id: id, p_payload: payload });
export const cancelPettyCash = (id, reason) => rpc('cancel_petty_cash', { p_id: id, p_reason: reason });
/** The signed-in person's own staff record (id and name), or null. */
export async function myStaffRecord() {
  const me = await currentUserId();
  if (!me) return null;
  const read = columns => must(requireSupabase().from('v_staff').select(columns).eq('profile_id', me).limit(1));
  // Before the ID card database update the extra columns do not exist yet.
  const rows = await read('id,name,employee_id,designation,national_id,national_id_front,national_id_back,national_id_updated_at')
    .catch(() => read('id,name,employee_id,designation'));
  return rows?.[0] || null;
}

// National ID card pictures (front and back). They live in the private
// 'staff-documents' bucket, in the staff member's own folder; only the person
// and the admin can open them (signed links that expire after 10 minutes).
const ID_BUCKET = 'staff-documents';
export async function staffNationalId(staffId) {
  const rows = await must(requireSupabase().from('v_staff').select('id,name,national_id,national_id_front,national_id_back,national_id_updated_at').eq('id', staffId).limit(1));
  return rows?.[0] || null;
}
export async function staffDocumentUrl(path) {
  if (!path) return '';
  const { data, error } = await requireSupabase().storage.from(ID_BUCKET).createSignedUrl(path, 600);
  if (error) throw new Error(errorMessage(error));
  return data?.signedUrl || '';
}
/** Upload one side of the card at full quality, save it, then delete the old picture. */
export async function saveNationalIdSide(staffId, side, file) {
  if (!file) throw new Error('Choose a picture.');
  if (!/^image\//.test(file.type || '')) throw new Error('Choose a picture (JPG, PNG or WebP) of the ID card.');
  if (file.size > 15 * 1024 * 1024) throw new Error('The picture is larger than 15 MB.');
  const ext = (String(file.name || '').match(/\.([a-z0-9]{2,5})$/i)?.[1] || 'jpg').toLowerCase();
  const path = `${staffId}/national-id-${side}-${Date.now()}.${ext}`;
  const storage = requireSupabase().storage.from(ID_BUCKET);
  const { error } = await storage.upload(path, file, { contentType: file.type || undefined, upsert: false });
  if (error) throw new Error(/bucket not found/i.test(errorMessage(error)) ? 'ID card storage needs the latest database update.' : errorMessage(error));
  let saved;
  try { saved = await rpc('set_national_id', { p_staff: staffId, p_side: side, p_path: path }); }
  catch (failure) { await storage.remove([path]).catch(() => {}); throw failure; }
  if (saved?.old_path) await storage.remove([saved.old_path]).catch(() => {});
  return saved;
}
export async function removeNationalIdSide(staffId, side) {
  const saved = await rpc('set_national_id', { p_staff: staffId, p_side: side, p_path: null });
  if (saved?.old_path) await requireSupabase().storage.from(ID_BUCKET).remove([saved.old_path]).catch(() => {});
  return saved;
}
