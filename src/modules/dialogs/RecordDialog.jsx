import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, ShieldCheck, X } from 'lucide-react';
import { apiRequest, customerMachines, settingLists, settingValues, listBanks } from '../../api/client.js';
import { formSchemas } from '../../formSchemas.js';
import FormField, { readFormValues } from '../../components/FormField.jsx';
import { FieldProblem, MissingSummary, useMissingFields } from '../../components/MissingFields.jsx';
import { AttachmentGallery, collectAttachments } from '../../Attachments.jsx';
import RecordDocuments from '../../components/RecordDocuments.jsx';
import NationalIdCard from '../../components/NationalIdCard.jsx';
import { ageFrom, initials, lookupOptions, lookupRecords, rowAvatar, toDisplayRow } from '../../lib/records.js';
import { listOrDefaults } from '../../lib/dropdownLists.js';
import { invoiceAmounts, invoiceLines, savedLines, withSingleAmount } from '../../lib/invoiceAmounts.js';
import { canPrintDocument, documentLabel, printRecordDetails, printRecordDocument } from '../../lib/print.js';

// The general-purpose record dialog: view, create, edit, delete, plus the
// smaller workflow forms (payment, job note, completion report, accounts).
// The caller reads what the user entered from the `dialog` object on confirm.

const CLAIM_MODULES = ['cash-claims'];
const RECEIPT_DETAILS = ['received_date', 'received_method', 'received_bank_id', 'received_reference'];
const today = () => new Date().toISOString().slice(0, 10);
const mmk = value => `MMK ${Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const isFileValue = value => (typeof File !== 'undefined' && value instanceof File) || (Array.isArray(value) && value.length > 0);

function readPhoto(file, apply, setError) {
  if (!file) { apply(''); setError(''); return; }
  if (!/^image\//.test(file.type)) { setError('Choose an image file (JPG, PNG or WebP).'); return; }
  if (file.size > 1.5 * 1024 * 1024) { setError('Choose an image smaller than 1.5 MB.'); return; }
  const reader = new FileReader();
  reader.onload = () => { apply(String(reader.result || '')); setError(''); };
  reader.readAsDataURL(file);
}

const addDays = (isoDate, days) => {
  const [y, m, d] = String(isoDate).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};
const DUE_RULES = {
  invoices: { setting: 'default_due_days', base: 'invoice date', noun: 'due date', label: days => `Default period (invoice date + ${days} days)` },
  income: { setting: 'default_due_days', base: 'invoice date', noun: 'due date', label: days => `Default period (invoice date + ${days} days)` },
  'new-advance': { setting: 'advance_settlement_days', base: 'request date', noun: 'expected settlement date', label: days => `Auto (request date + ${days} days)` },
  'my-advance': { setting: 'advance_settlement_days', base: 'request date', noun: 'expected settlement date', label: days => `Auto (request date + ${days} days)` },
};

export default function RecordDialog({ dialog, columns, typedConfirm, setTypedConfirm, onClose, onConfirm, notify }) {
  const formFields = dialog.fields?.length ? dialog.fields : formSchemas[dialog.module] || [];
  const type = dialog.type;
  const isDelete = type === 'delete' || type === 'force';
  const isView = type === 'view';
  const isForm = type === 'create' || type === 'edit';
  const isAssign = type === 'assign-job';
  const isJobNote = type === 'job-note';
  const isAccountCreate = Boolean(dialog.accountMode);
  const isAccountPhoto = type === 'account-photo';
  const isMyAccount = type === 'my-account';
  const isReset = type === 'reset-password';
  const isPayment = type === 'payment';
  const isServiceReport = type === 'service-report';
  const isSchemaForm = ((isForm && !isAccountCreate) || isAssign) && Boolean(formFields.length);

  const [values, setValues] = useState(dialog.row || []);
  const isInvoice = isSchemaForm && dialog.module === 'invoices';
  const [fieldValues, setFieldValues] = useState(() => {
    const initial = readFormValues(formFields, type === 'edit' || type === 'assign-job' ? dialog.row : null, columns);
    if (isInvoice) Object.assign(initial, { received_date: today() }, type === 'edit' ? { items: invoiceLines(dialog.row?._record || initial) } : {});
    if (dialog.module === 'customers' && type === 'create') initial.machines = [{ machine_type: '', model: '', serial_no: '' }];
    return initial;
  });
  const setField = (key, value) => setFieldValues(old => ({ ...old, [key]: value }));

  // Quotation / invoice totals
  const itemRows = fieldValues.items || [];
  const bill = invoiceAmounts(isInvoice ? fieldValues : { items: itemRows, tax_rate: fieldValues.tax_rate, service_charge: fieldValues.service_charge, travel_fee: fieldValues.travel_fee });
  const { subtotal, tax, total } = bill;
  // One line: the amount can be typed. Several lines: it is added up from them.
  const amountFromLines = isInvoice && itemRows.length > 1;

  // Account forms
  const [account, setAccount] = useState({ name: '', username: '', role: 'Staff', password: '', email: '', photo: '', short_name: '', shortTouched: false });
  const [photo, setPhoto] = useState(() => rowAvatar(dialog.row) || dialog.user?.avatar || '');
  const [photoError, setPhotoError] = useState('');
  const [mine, setMine] = useState({ name: dialog.user?.name || '', username: dialog.user?.username || String(dialog.user?.name || '').toLowerCase().replace(/\s+/g, '.'), password: '', confirm: '' });
  const [password, setPassword] = useState('');

  // Payment
  const invoiceDue = isPayment ? Number(dialog.row?._record?.outstanding_value ?? String(dialog.row?.[columns ? columns.indexOf('Outstanding') : -1] ?? '').replace(/[^0-9.]/g, '')) || 0 : 0;
  const [payment, setPayment] = useState({ amount: invoiceDue ? String(invoiceDue) : '', method: 'Bank Transfer', date: today(), bank_id: '', reference: '', remarks: '' });
  const paymentLeft = Math.max(0, invoiceDue - (Number(payment.amount) || 0));
  const paymentBanks = useQuery({ queryKey: ['banks'], queryFn: listBanks, enabled: isPayment, staleTime: 60_000 });
  const activeBanks = (paymentBanks.data || []).filter(bank => bank.is_active);

  // Completion report
  const [report, setReport] = useState({
    workDone: '', findings: '', complaint: '', testResults: '', recommendations: '', partsUsed: '', customerName: '', technicianName: '',
    customerSignature: '', technicianSignature: '', photos: [], approved: false,
    startedAt: new Date(Date.now() - 3600000).toISOString().slice(0, 16), finishedAt: new Date().toISOString().slice(0, 16),
  });
  const setReportField = (key, value) => setReport(old => ({ ...old, [key]: value }));
  const [jobNote, setJobNote] = useState('');

  // Lookup options for schema forms
  const lookupResources = [...new Set(formFields.filter(field => ['lookup', 'lookup-multiple', 'materials', 'request-items'].includes(field.type)).map(field => field.resource).filter(Boolean))];
  const lookupsQuery = useQuery({
    queryKey: ['form-lookups', lookupResources],
    queryFn: async () => Object.fromEntries(await Promise.all(lookupResources.map(async resource => [resource, await apiRequest(`/${resource}?limit=100`)]))),
    enabled: lookupResources.length > 0,
    staleTime: 60_000,
  });

  // Dropdowns kept in Settings (payment methods, expense categories...).
  const settingKeys = [...new Set([
    ...formFields.map(field => field.settingOptions).filter(Boolean), ...(isPayment ? ['payment_methods'] : []),
    ...(formFields.some(field => field.type === 'request-items') ? ['units_of_measure'] : []),
    ...(formFields.some(field => field.type === 'machine-rows') ? ['machine_types'] : []),
  ])];
  const settingsQuery = useQuery({ queryKey: ['setting-lists', settingKeys], queryFn: () => settingLists(settingKeys), enabled: settingKeys.length > 0, staleTime: 60_000 });
  const settingOptionsFor = (field, current) => {
    const list = settingsQuery.data?.[field.settingOptions] || [];
    if (!list.length) return field.options;
    return current && !list.includes(current) ? [...list, current] : list;
  };
  const settingList = key => listOrDefaults(key, settingsQuery.data?.[key]);

  // The customer's machines: edited on the customer form, picked on quotations and job orders.
  const machineField = isSchemaForm && formFields.find(field => ['machine-rows', 'machine-pick', 'machine-cards'].includes(field.type));
  const machineCustomer = dialog.module === 'customers' ? (type === 'edit' ? dialog.row?._id : null) : fieldValues.customer_id;
  const machinesQuery = useQuery({
    queryKey: ['customer-machines', machineCustomer], queryFn: () => customerMachines(machineCustomer),
    enabled: Boolean(machineField && machineCustomer), staleTime: 30_000,
  });
  const machineList = machineCustomer && machinesQuery.isSuccess ? (Array.isArray(machinesQuery.data) ? machinesQuery.data : []) : null;
  const machinesLoaded = useRef(false);
  useEffect(() => {
    if (dialog.module !== 'customers' || type !== 'edit' || !machineList || machinesLoaded.current) return;
    machinesLoaded.current = true;
    setField('machines', machineList.map(machine => ({ id: machine.id, code: machine.code, machine_type: machine.machine_type || '', model: machine.model || '', serial_no: machine.serial_no || '' })));
  }, [machineList]);
  // Choosing a machine on a job order copies its details onto the job.
  useEffect(() => {
    if (dialog.module !== 'jobs' || !machineList || !fieldValues.machine_id) return;
    const machine = machineList.find(item => String(item.id) === String(fieldValues.machine_id));
    if (!machine) return;
    setFieldValues(old => ({
      ...old, equipment_type: machine.machine_type || machine.name || '', equipment_model: machine.model || '', serial_number: machine.serial_no || '',
      ...(!old.site_location && machine.site_location ? { site_location: machine.site_location } : {}),
    }));
  }, [dialog.module, fieldValues.machine_id, machineList]);

  const paymentMethods = settingsQuery.data?.payment_methods?.length ? settingsQuery.data.payment_methods : ['Cash', 'Bank Transfer', 'Mobile Banking', 'Other'];
  const netPreview = dialog.module === 'salary' || dialog.module === 'salaries'
    ? ['basic_salary', 'ot_bonus', 'allowances'].reduce((sum, key) => sum + (Number(fieldValues[key]) || 0), 0)
      - ['loan_deduction', 'deductions'].reduce((sum, key) => sum + (Number(fieldValues[key]) || 0), 0)
    : null;

  // Due dates with two options: automatic (base date + days from Settings,
  // 14 by default) or a manual date. Invoices: payment due date; advances:
  // expected settlement date.
  // Age follows the date of birth as it is typed (Staff management).
  const hasAgeField = isSchemaForm && formFields.some(field => field.key === 'age');
  useEffect(() => {
    if (!hasAgeField) return;
    const age = ageFrom(fieldValues.date_of_birth);
    const text = age === null ? '' : `${age} years`;
    if (text !== (fieldValues.age || '')) setField('age', text);
  }, [hasAgeField, fieldValues.date_of_birth]);
  const dueRule = isSchemaForm ? DUE_RULES[dialog.module] : null;
  const dueDaysQuery = useQuery({ queryKey: ['setting-values', dueRule?.setting], queryFn: () => settingValues([dueRule.setting]), enabled: Boolean(dueRule), staleTime: 60_000 });
  const settingDueDays = Number.parseInt(dueDaysQuery.data?.[dueRule?.setting], 10);
  const dueDays = Number.isFinite(settingDueDays) ? settingDueDays : 14;
  const defaultDueLabel = dueRule ? dueRule.label(dueDays) : '';
  useEffect(() => {
    if (!dueRule) return;
    // A record that already has a due date keeps it (manual), new ones start on the automatic date.
    if (type === 'edit' && fieldValues.due_date) setField('due_option', 'Manual date');
  }, [Boolean(dueRule)]);
  useEffect(() => {
    if (!dueRule || fieldValues.due_option === 'Manual date' || !fieldValues.date) return;
    const due = addDays(fieldValues.date, dueDays);
    if (due !== fieldValues.due_date) setField('due_date', due);
  }, [Boolean(dueRule), fieldValues.due_option, fieldValues.date, dueDays]);
  const dueError = dueRule && fieldValues.date && fieldValues.due_date && String(fieldValues.due_date) < String(fieldValues.date).slice(0, 10)
    ? `The ${dueRule.noun} cannot be before the ${dueRule.base}.` : '';

  // Jobs, quotations and invoices: fill customer / quotation details automatically.
  useEffect(() => {
    if (!['jobs', 'quotations', 'invoices'].includes(dialog.module)) return;
    const findRecord = (resource, id) => lookupRecords(resource, lookupsQuery.data?.[resource]).find(record => String(record.id ?? record.uuid ?? record.code ?? record.number) === String(id));
    const quotation = fieldValues.quotation_id ? findRecord('quotations', fieldValues.quotation_id) : null;
    const customer = (quotation?.customer_id ? findRecord('customers', quotation.customer_id) : null) || (fieldValues.customer_id ? findRecord('customers', fieldValues.customer_id) : null);
    const updates = {};
    if (customer) Object.assign(updates, {
      customer_name: customer.name || customer.legal_name || customer.customer_name || '',
      billing_address: customer.billing_address || customer.address || '',
      contact_person: customer.contact_person || customer.contact_name || '',
      phone: customer.phone || customer.phone_number || '',
      email: customer.email || '',
      address: customer.address || customer.billing_address || '',
    });
    if (quotation && dialog.module === 'jobs') Object.assign(updates, {
      quotation_date: String(quotation.date || quotation.quotation_date || quotation.created_at || '').slice(0, 10),
      quotation_amount: mmk(quotation.total ?? quotation.total_amount ?? 0),
      customer_approval: 'Accepted',
      payment_terms: quotation.payment_terms || '',
      job_amount: String(quotation.subtotal ?? quotation.total ?? ''),
      service_charge: String(quotation.service_charge ?? ''),
      travel_fee: String(quotation.travel_fee ?? ''),
      ...(quotation.customer_id ? { customer_id: quotation.customer_id } : {}),
    });
    if (Object.keys(updates).length) setFieldValues(old => ({
      ...old, ...updates,
      ...(customer && !old.site_location ? { site_location: customer.service_sites || customer.billing_address || customer.address || '' } : {}),
      // From the quotation, only into empty boxes: the machine, the work and the title.
      ...(quotation && dialog.module === 'jobs' ? {
        ...(!old.machine_id && quotation.machine_id ? { machine_id: quotation.machine_id } : {}),
        ...(!old.scope_of_work && quotation.scope_of_work ? { scope_of_work: quotation.scope_of_work } : {}),
        ...(!old.title && quotation.job_type ? { title: quotation.job_type } : {}),
      } : {}),
    }));
  }, [dialog.module, fieldValues.customer_id, fieldValues.quotation_id, lookupsQuery.data]);

  // Service reports, material requests and invoices: the job order brings its customer and machine.
  useEffect(() => {
    if (!['service-reports', 'material-requests', 'invoices', 'income'].includes(dialog.module) || !fieldValues.job_id) return;
    const job = lookupRecords('jobs', lookupsQuery.data?.jobs).find(record => String(record.id) === String(fieldValues.job_id));
    if (!job) return;
    if (dialog.module === 'invoices' || dialog.module === 'income') {
      setFieldValues(old => ({
        ...old,
        ...(!old.customer_id && job.customer_id ? { customer_id: job.customer_id } : {}),
        ...(!old.quotation_id && job.quotation_id ? { quotation_id: job.quotation_id } : {}),
        ...(type === 'create' && !Number(old.service_charge) && Number(job.service_charge) ? { service_charge: String(job.service_charge) } : {}),
        ...(type === 'create' && !Number(old.travel_fee) && Number(job.travel_fee) ? { travel_fee: String(job.travel_fee) } : {}),
      }));
      return;
    }
    setFieldValues(old => ({
      ...old, job_title: job.title || job.job_type || '', customer_name: job.customer_name || '', customer_contact: job.customer_contact || job.contact_person || '',
      customer_phone: job.customer_phone || '', site_location: job.site_location || job.customer_address || '', machine_code: job.machine_code || '', machine_label: job.machine_label || '',
    }));
  }, [dialog.module, fieldValues.job_id, lookupsQuery.data]);

  // Options of one field: quotations of the chosen customer only, everything else as it comes.
  const optionsFor = field => {
    const list = lookupOptions(field.resource, lookupsQuery.data?.[field.resource], field);
    if (!field.sameCustomer || !fieldValues.customer_id) return list;
    const ofCustomer = new Set(lookupRecords(field.resource, lookupsQuery.data?.[field.resource])
      .filter(record => String(record.customer_id) === String(fieldValues.customer_id)).map(record => String(record.id)));
    return list.filter(option => ofCustomer.has(String(option.value)));
  };
  // The team leader's own vehicle is chosen for the job.
  const vehicleOf = staffId => lookupRecords('vehicles', lookupsQuery.data?.vehicles)
    .find(vehicle => String(vehicle.staff_id) === String(staffId) && vehicle.is_active !== false);

  const hiddenInvoiceField = field => (RECEIPT_DETAILS.includes(field.key) && !(bill.now > 0))
    || (['received_bank_id', 'received_reference'].includes(field.key) && fieldValues.received_method === 'Cash')
    || (field.key === 'received_bank_id' && !lookupOptions('banks', lookupsQuery.data?.banks).length)
    || (field.key === 'amount_received' && !bill.already);
  const hiddenField = field => (isInvoice && hiddenInvoiceField(field)) || CLAIM_MODULES.includes(dialog.module) && (
    (field.key === 'job_id' && fieldValues.category === 'Office')
    || (field.key === 'office_type' && fieldValues.category !== 'Office')
    || (field.key === 'advance_id' && fieldValues.payment_source !== 'From advance'));

  // What is wrong with one field (empty string when it is fine).
  const invoiceProblem = field => {
    const value = Number(fieldValues[field.key] || 0);
    if (field.key === 'invoice_amount' && !(subtotal > 0)) return 'Enter the invoice amount.';
    if (['additional_charges', 'discount', 'received_now'].includes(field.key) && value < 0) return 'Must be 0 or more.';
    if (['service_charge', 'travel_fee'].includes(field.key) && value < 0) return 'Must be 0 or more.';
    if (field.key === 'discount' && bill.discount > bill.subtotal + bill.charges + bill.service + bill.travel) return 'More than the invoice amount.';
    if (field.key === 'invoice_amount' && total < bill.already) return `The total cannot be less than the ${mmk(bill.already)} already received.`;
    if (field.key === 'received_now' && bill.now > bill.left) return `More than the outstanding ${mmk(Math.max(0, bill.left))}.`;
    if (field.key === 'received_date' && bill.now > 0 && !fieldValues.received_date) return 'Required';
    if (field.key === 'status' && bill.now > 0 && ['Cancelled', 'Void'].includes(fieldValues.status)) return 'A cancelled invoice cannot receive money.';
    return '';
  };
  const fieldProblem = field => {
    const wrongAmount = isInvoice ? invoiceProblem(field) : '';
    if (wrongAmount || (isInvoice && field.key === 'invoice_amount')) return wrongAmount;
    const value = fieldValues[field.key];
    const empty = field.type === 'file' ? !isFileValue(value)
      : field.type === 'lookup-multiple' ? !Array.isArray(value) || !value.length
      : Array.isArray(value) ? !value.some(item => item.description || item.item_id)
      : String(value ?? '').trim() === '';
    const claim = CLAIM_MODULES.includes(dialog.module);
    if (field.type === 'request-items' && field.required && (!value.some(item => item.item_id && Number(item.qty) > 0) || value.some(item => item.item_id && Number(item.qty) <= 0))) return 'Add at least one item with a quantity above 0.';
    if (field.type === 'items' && field.required && (!Array.isArray(value) || !value.some(item => item.description?.trim() && Number(item.qty) > 0 && Number(item.unit_price) >= 0))) return 'Add at least one line with a description, quantity and price.';
    if (field.required && empty) {
      if (field.type === 'file') return 'Attach a file.';
      if (field.type === 'lookup-multiple') return 'Choose at least one.';
      if (['select', 'lookup'].includes(field.type)) return 'Choose one.';
      return 'Required';
    }
    if (claim && field.key === 'job_id' && fieldValues.category === 'Job' && empty) return 'Choose the job order.';
    if (claim && field.key === 'office_type' && fieldValues.category === 'Office' && empty) return 'Choose the office expense type.';
    if (claim && field.key === 'advance_id' && fieldValues.payment_source === 'From advance' && empty) return 'Choose the advance.';
    // A claim needs a receipt, or a written reason why there is none.
    if (claim && field.key === 'receipt_file' && !isFileValue(value) && !String(fieldValues.exception_reason || '').trim()) return 'Attach the receipt, or write why there is none.';
    if (!field.money && field.type === 'number' && value !== '' && value != null && Number(value) < Number(field.min || 0)) return `Must be ${field.min || 0} or more.`;
    if (field.type === 'email' && value && !/^\S+@\S+\.\S+$/.test(value)) return 'Enter a valid email address.';
    if (['suppliers', 'customers'].includes(dialog.module) && field.key === 'phone' && !String(value || '').trim() && !String(fieldValues.email || '').trim()) return 'Enter a phone number or an email.';
    if (dueRule && field.key === 'due_date' && fieldValues.date && value && value < String(fieldValues.date).slice(0, 10)) return 'Must be on or after the date.';
    if (dialog.module === 'quotations' && field.key === 'valid_until' && fieldValues.date && value && value < fieldValues.date) return 'Must be on or after the quotation date.';
    if (dialog.module === 'jobs' && field.key === 'planned_end_date' && fieldValues.planned_start_date && value && value < fieldValues.planned_start_date) return 'Must be on or after the start date.';
    return '';
  };
  const schemaProblems = isSchemaForm
    ? formFields.filter(field => field.type !== 'section' && field.type !== 'readonly' && !hiddenField(field))
      .map(field => ({ key: field.key, label: field.label, message: fieldProblem(field) })).filter(item => item.message)
    : [];

  const need = (when, key, label, message = 'Required') => (when ? [{ key, label, message }] : []);
  const problems = [
    ...schemaProblems,
    ...(isAccountCreate ? [
      ...need(account.name.trim().length < 2, 'acc-name', 'Full name', 'At least 2 characters.'),
      ...need(!/^[A-Z0-9]{1,6}$/.test(account.short_name), 'acc-short', 'Short name', '1 to 6 capital letters or numbers.'),
      ...need(!/^\S+@\S+\.\S+$/.test(account.email), 'acc-email', 'Email', 'Enter a valid email address.'),
      ...need(account.username.trim().length < 3, 'acc-username', 'Username', 'At least 3 characters.'),
      ...need(account.password.length < 10, 'acc-password', 'Initial password', 'At least 10 characters.'),
    ] : []),
    ...(isMyAccount ? [
      ...need(mine.name.trim().length < 2, 'mine-name', 'Full name', 'At least 2 characters.'),
      ...need(mine.username.trim().length < 3, 'mine-username', 'Username', 'At least 3 characters.'),
      ...need(mine.password !== '' && mine.password.length < 10, 'mine-password', 'New password', 'At least 10 characters.'),
      ...need(mine.password !== '' && mine.password !== mine.confirm, 'mine-confirm', 'Confirm new password', 'Type the same password again.'),
      ...need(Boolean(photoError), 'mine-photo', 'Profile picture', photoError),
    ] : []),
    ...need(isPayment && !(Number(payment.amount) > 0), 'pay-amount', 'Amount', 'Enter an amount above 0.'),
    ...need(isPayment && invoiceDue > 0 && Number(payment.amount) > invoiceDue, 'pay-amount', 'Amount', `More than the outstanding ${mmk(invoiceDue)}.`),
    ...need(isPayment && !payment.date, 'pay-date', 'Payment date'),
    ...need(isReset && password.length < 10, 'reset-password', 'New temporary password', 'At least 10 characters.'),
    ...need(isJobNote && !jobNote.trim(), 'job-note', 'Work note'),
    ...(isServiceReport ? [
      ...need(report.finishedAt < report.startedAt, 'rep-finish', 'Service finish', 'Must be after the start.'),
      ...need(!report.complaint.trim(), 'rep-complaint', 'Customer complaint'),
      ...need(!report.findings.trim(), 'rep-findings', 'Inspection findings'),
      ...need(!report.workDone.trim(), 'rep-work', 'Work completed'),
      ...need(!report.testResults.trim(), 'rep-tests', 'Test results'),
      ...need(!report.technicianName.trim(), 'rep-tech', 'Technician name'),
      ...need(!report.customerName.trim(), 'rep-customer', 'Customer representative'),
      ...need(!report.technicianSignature, 'rep-tech-sign', 'Technician signature', 'Attach a file.'),
      ...need(!report.customerSignature, 'rep-customer-sign', 'Customer sign-off', 'Attach a file.'),
      ...need(!report.approved, 'rep-approved', 'Customer acceptance', 'Tick when the customer accepted the work.'),
    ] : []),
  ];
  const missing = useMissingFields(problems);
  const say = key => <FieldProblem message={missing.problemFor(key)} />;
  // Only the typed DELETE stays a hard lock; everything else explains itself when pressed.
  const confirmDisabled = type === 'force' && typedConfirm !== 'DELETE';

  const eyebrow = isMyAccount ? 'MY ACCOUNT' : isAccountPhoto ? 'ACCOUNT PROFILE' : isJobNote ? 'JOB NOTE' : isPayment ? 'RECORD CUSTOMER PAYMENT'
    : isServiceReport ? 'COMPLETION REPORT' : type === 'force' ? 'FORCE DELETE' : isReset ? 'ADMIN PASSWORD RESET' : isDelete ? 'DELETE RECORD' : isView ? 'RECORD DETAILS' : 'RECORD';
  const title = isMyAccount ? 'Manage my account' : isAccountPhoto ? `Profile picture · ${dialog.row?.[0]}` : isJobNote ? `Add note · ${dialog.row?.[0]}`
    : isPayment ? `Payment · ${dialog.row?.[0]}` : isServiceReport ? `Complete job · ${dialog.row?.[0]}` : isAccountCreate ? 'Create user account'
    : isAssign ? dialog.title : type === 'create' ? (dialog.title || 'Create new record') : type === 'edit' ? 'Edit record'
    : isReset ? `Reset password · ${dialog.row?.[0]}` : isView ? dialog.row?.[0] : isDelete ? (type === 'force' ? 'Force delete this record?' : 'Delete this record?') : '';
  const confirmLabel = isAccountCreate ? 'Create account' : isAccountPhoto ? 'Save photo' : isMyAccount ? 'Save my account' : isAssign ? 'Save assignment'
    : isJobNote ? 'Save note' : type === 'create' ? (dialog.title || 'Create record') : type === 'edit' ? 'Save changes' : isReset ? 'Reset password'
    : isPayment ? 'Record payment' : isServiceReport ? 'Save completion report' : type === 'force' ? 'Force delete' : 'Delete record';

  // Copy what the user entered onto the dialog object, then let the page act on it.
  const confirm = () => {
    if (!missing.check()) return;
    if (isSchemaForm) {
      dialog.displayPayload = { ...fieldValues };
      const payload = Object.fromEntries(formFields.filter(field => field.type !== 'section' && field.type !== 'readonly').map(field => [field.key, fieldValues[field.key]]));
      if (dialog.module === 'quotations' || dialog.module === 'invoices') Object.assign(payload, { subtotal, tax, total, service_charge: bill.service, travel_fee: bill.travel });
      if (isInvoice) {
        ['invoice_amount', 'received_now', ...RECEIPT_DETAILS].forEach(key => delete payload[key]);
        Object.assign(payload, { items: savedLines(itemRows), additional_charges: bill.charges, discount: bill.discount, tax_rate: Number(fieldValues.tax_rate) || 0 });
        // Money in means the invoice is issued. The money itself is saved as a payment, after the invoice.
        if (bill.now > 0 && payload.status === 'Draft') payload.status = 'Issued';
        const cash = fieldValues.received_method === 'Cash';
        dialog.receipt = bill.now > 0 ? {
          amount: bill.now, date: fieldValues.received_date, method: fieldValues.received_method,
          bank_id: (!cash && fieldValues.received_bank_id) || null, reference: (!cash && String(fieldValues.received_reference || '').trim()) || null,
        } : null;
      }
      dialog.payload = payload;
      dialog.values = toDisplayRow(columns, { ...dialog.displayPayload, ...payload });
    }
    if (isForm && !isAccountCreate && !isSchemaForm) dialog.values = values;
    if (isAccountCreate) dialog.account = { name: account.name, email: account.email, username: account.username, role: account.role, password: account.password, avatar: account.photo, short_name: account.short_name };
    if (isAccountPhoto) { dialog.photo = photo; dialog.accountUsername = dialog.row?.[1]; }
    if (isMyAccount) dialog.myAccount = { name: mine.name.trim(), username: mine.username.trim(), avatar: photo, password: mine.password };
    if (isReset) dialog.password = password;
    if (isPayment) dialog.payment = { amount: Number(payment.amount), date: payment.date, method: payment.method, bank_id: payment.bank_id || null, reference: payment.reference.trim() || null, remarks: payment.remarks.trim() || null };
    if (isJobNote) dialog.note = jobNote;
    if (isServiceReport) dialog.serviceReport = {
      work_done: report.workDone, findings: report.findings, customer_complaint: report.complaint, test_results: report.testResults,
      recommendations: report.recommendations, parts_used: report.partsUsed, technician_name: report.technicianName, customer_name: report.customerName,
      customer_approval: report.approved, technician_signature: report.technicianSignature, customer_signature: report.customerSignature,
      attachments: report.photos, started_at: report.startedAt, finished_at: report.finishedAt, delivered_at: new Date().toISOString(),
    };
    onConfirm();
  };

  const photoPreview = (src, alt, onRemove) => <div className="account-photo-field wide-field">
    <span className="account-photo-preview"><img src={src} alt={alt} /></span>
    <button type="button" className="secondary-button" onClick={onRemove}>Remove photo</button>
  </div>;

  return <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <section className="modal" ref={missing.root}>
      <div className="modal-header">
        <div><div className="eyebrow">{eyebrow}</div><h2>{title}</h2></div>
        <button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={18} /></button>
      </div>

      {isAccountCreate && <div className="record-fields special-fields">
        <label {...missing.attrs('acc-name')}>Full name<input value={account.name} onChange={e => { const name = e.target.value; setAccount(old => ({ ...old, name, short_name: old.shortTouched ? old.short_name : name.split(/\s+/).filter(Boolean).map(word => word[0]).join('').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) })); }} placeholder="Staff member name" />{say('acc-name')}</label>
        <label {...missing.attrs('acc-short')}>Short name<input value={account.short_name} maxLength={6} onChange={e => setAccount({ ...account, short_name: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''), shortTouched: true })} placeholder="e.g. NP for Ngwe Phyo" /><small>Used in every document number this person makes, e.g. TSG-{account.short_name || 'NP'}-{new Date().toLocaleString('en-US', { month: 'short' })}-001. Must be unique.</small>{say('acc-short')}</label>
        <label {...missing.attrs('acc-email')}>Email<input type="email" autoComplete="off" value={account.email} onChange={e => setAccount({ ...account, email: e.target.value })} placeholder="name@company.com" />{say('acc-email')}</label>
        <label {...missing.attrs('acc-username')}>Username<input autoComplete="off" value={account.username} onChange={e => setAccount({ ...account, username: e.target.value })} placeholder="Unique username" />{say('acc-username')}</label>
        <label>Role<select value={account.role} onChange={e => setAccount({ ...account, role: e.target.value })}><option>Staff</option><option>Admin</option></select></label>
        <label {...missing.attrs('acc-password')}>Initial password<input type="password" autoComplete="new-password" value={account.password} onChange={e => setAccount({ ...account, password: e.target.value })} placeholder="At least 10 characters" />{say('acc-password')}</label>
        <label className="wide-field">Profile picture<input type="file" accept="image/*" onChange={e => readPhoto(e.target.files?.[0], value => setAccount(old => ({ ...old, photo: value })), setPhotoError)} /><small>Optional. JPG, PNG or WebP up to 1.5 MB.</small></label>
        {account.photo && photoPreview(account.photo, 'Profile preview', () => setAccount({ ...account, photo: '' }))}
        {photoError && <p className="form-error wide-field">{photoError}</p>}
        <p className="wide-field">The new person is added to Staff management automatically (name, email, phone and short name). Only Admin can create accounts and reset passwords; there is no self-service password recovery.</p>
      </div>}

      {isAccountPhoto && <div className="account-photo-editor">
        <span className="account-photo-preview">{photo ? <img src={photo} alt={`${dialog.row?.[0]} profile`} /> : initials(dialog.row?.[0])}</span>
        <label>Profile picture<input type="file" accept="image/*" onChange={e => readPhoto(e.target.files?.[0], setPhoto, setPhotoError)} /><small>JPG, PNG or WebP up to 1.5 MB. A square image works best.</small></label>
        {photoError && <p className="form-error">{photoError}</p>}
        {photo && <button type="button" className="secondary-button" onClick={() => { setPhoto(''); setPhotoError(''); }}>Remove photo</button>}
      </div>}

      {isMyAccount && <div className="record-fields special-fields">
        <label {...missing.attrs('mine-name')}>Full name<input value={mine.name} onChange={e => setMine({ ...mine, name: e.target.value })} placeholder="Your full name" />{say('mine-name')}</label>
        <label {...missing.attrs('mine-username')}>Username<input autoComplete="off" value={mine.username} onChange={e => setMine({ ...mine, username: e.target.value })} placeholder="Your username" />{say('mine-username')}</label>
        <label>Role<input value={dialog.user?.role || 'Admin'} readOnly /></label>
        <label {...missing.attrs('mine-password')}>New password<input type="password" autoComplete="new-password" value={mine.password} onChange={e => setMine({ ...mine, password: e.target.value })} placeholder="Leave blank to keep current" />{say('mine-password')}</label>
        <label {...missing.attrs('mine-confirm')}>Confirm new password<input type="password" autoComplete="new-password" value={mine.confirm} onChange={e => setMine({ ...mine, confirm: e.target.value })} placeholder="Repeat new password" />{say('mine-confirm')}</label>
        <label className="wide-field">Profile picture<input type="file" accept="image/*" onChange={e => readPhoto(e.target.files?.[0], setPhoto, setPhotoError)} /><small>Optional. JPG, PNG or WebP up to 1.5 MB.</small></label>
        {photo && photoPreview(photo, 'Your profile preview', () => { setPhoto(''); setPhotoError(''); })}
        {photoError && <p className="form-error wide-field">{photoError}</p>}
        {mine.password && mine.confirm && mine.password !== mine.confirm && <p className="form-error wide-field">Passwords do not match.</p>}
        {mine.password && mine.password.length < 10 && <p className="form-error wide-field">Use at least 10 characters for the new password.</p>}
        <p className="wide-field">You are editing your own admin account. Leave the password fields blank to keep your current password.</p>
      </div>}

      {isReset && <div className="record-fields reset-fields">
        <label {...missing.attrs('reset-password')}>New temporary password<input type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter a temporary password" />{say('reset-password')}</label>
        <p>The user will need to contact an admin if they forget this password.</p>
      </div>}

      {isPayment && dialog.row?._record && <div className="payment-summary">
        <span>Invoice <b>{dialog.row._record.invoice_amount || '—'}</b></span>
        <span>Received <b>{dialog.row._record.received || '—'}</b></span>
        <span>Outstanding{Number(payment.amount) > 0 ? ' after this payment' : ''} <b>{mmk(paymentLeft)}</b></span>
      </div>}
      {isPayment && <div className="record-fields special-fields">
        <label {...missing.attrs('pay-amount')}>Amount received<input type="number" value={payment.amount} onChange={e => setPayment({ ...payment, amount: e.target.value })} placeholder="0.00" />{say('pay-amount')}</label>
        <label {...missing.attrs('pay-date')}>Payment date<input type="date" value={payment.date} onChange={e => setPayment({ ...payment, date: e.target.value })} />{say('pay-date')}</label>
        <label>Payment method<select value={payment.method} onChange={e => setPayment({ ...payment, method: e.target.value })}>{paymentMethods.map(method => <option key={method}>{method}</option>)}</select></label>
        {activeBanks.length > 0 && <label>Bank name<select value={payment.bank_id} onChange={e => setPayment({ ...payment, bank_id: e.target.value })}><option value="">— None (cash) —</option>{activeBanks.map(bank => <option key={bank.id} value={bank.id}>{bank.name}</option>)}</select></label>}
        <label>Bank / slip reference<input value={payment.reference} onChange={e => setPayment({ ...payment, reference: e.target.value })} placeholder="e.g. transfer ID (cannot be used twice)" /></label>
        <label className="wide-field">Remarks<input value={payment.remarks} onChange={e => setPayment({ ...payment, remarks: e.target.value })} placeholder="Optional" /></label>
        <p>An official receipt number is given automatically, and the team leader is taken from the job order. Recording a payment also creates the matching cash-in entry.</p>
      </div>}

      {isJobNote && <div className="record-fields special-fields">
        <label {...missing.attrs('job-note')} className="wide-field">Work note<textarea rows={4} value={jobNote} onChange={e => setJobNote(e.target.value)} placeholder="Add a work update or handover note" />{say('job-note')}</label>
      </div>}

      {isServiceReport && <div className="record-fields special-fields">
        <label>Service start<input type="datetime-local" value={report.startedAt} onChange={e => setReportField('startedAt', e.target.value)} /></label>
        <label {...missing.attrs('rep-finish')}>Service finish<input type="datetime-local" value={report.finishedAt} onChange={e => setReportField('finishedAt', e.target.value)} />{say('rep-finish')}</label>
        <label {...missing.attrs('rep-complaint')} className="wide-field">Customer complaint / reported issue<textarea required value={report.complaint} onChange={e => setReportField('complaint', e.target.value)} rows={2} placeholder="What issue did the customer report?" />{say('rep-complaint')}</label>
        <label {...missing.attrs('rep-findings')} className="wide-field">Inspection findings<textarea required value={report.findings} onChange={e => setReportField('findings', e.target.value)} rows={2} placeholder="Diagnosis, measurements and observations" />{say('rep-findings')}</label>
        <label {...missing.attrs('rep-work')} className="wide-field">Work completed<textarea required value={report.workDone} onChange={e => setReportField('workDone', e.target.value)} rows={3} placeholder="Describe the work and corrective actions" />{say('rep-work')}</label>
        <label className="wide-field">Materials used<textarea value={report.partsUsed} onChange={e => setReportField('partsUsed', e.target.value)} rows={2} placeholder="Parts and quantities used" /></label>
        <label {...missing.attrs('rep-tests')} className="wide-field">Test results / readings<textarea required value={report.testResults} onChange={e => setReportField('testResults', e.target.value)} rows={2} placeholder="Record operating checks and readings" />{say('rep-tests')}</label>
        <label className="wide-field">Recommendations<textarea value={report.recommendations} onChange={e => setReportField('recommendations', e.target.value)} rows={2} placeholder="Recommended follow-up work" /></label>
        <label {...missing.attrs('rep-tech')}>Technician name<input required value={report.technicianName} onChange={e => setReportField('technicianName', e.target.value)} placeholder="Technician completing this report" />{say('rep-tech')}</label>
        <label {...missing.attrs('rep-customer')}>Customer representative<input required value={report.customerName} onChange={e => setReportField('customerName', e.target.value)} placeholder="Name and designation" />{say('rep-customer')}</label>
        <label {...missing.attrs('rep-tech-sign')}>Technician signature<input type="file" required accept="image/*,.pdf" onChange={e => setReportField('technicianSignature', e.target.files?.[0] || '')} />{say('rep-tech-sign')}</label>
        <label {...missing.attrs('rep-customer-sign')}>Customer sign-off<input type="file" required accept="image/*,.pdf" onChange={e => setReportField('customerSignature', e.target.files?.[0] || '')} />{say('rep-customer-sign')}</label>
        <label className="wide-field">Job photos / attachments<input type="file" multiple accept="image/*,.pdf" onChange={e => setReportField('photos', Array.from(e.target.files || []))} /><small>{report.photos.length ? `${report.photos.length} file(s) selected` : 'Attach before, during or after photos if available'}</small></label>
        <label {...missing.attrs('rep-approved')} className="approval-check"><input type="checkbox" checked={report.approved} onChange={e => setReportField('approved', e.target.checked)} />Customer accepted the completed service{say('rep-approved')}</label>
        <p className="wide-field">Submitting sends this report to the service manager for review. The job stays open until approval.</p>
      </div>}

      {isDelete && (type === 'force'
        ? <>
          <div className="warning-box force-warning"><ShieldCheck size={19} /><p><b>This action is logged and recoverable.</b><br />Dependants and related records may also be affected. Review the record before proceeding.</p></div>
          <div className="confirm-preview"><b>Record to delete</b><span>{dialog.row?.[0]} · {dialog.row?.[1]}</span></div>
          <label className="confirm-label">Type <b>DELETE</b> to confirm<input value={typedConfirm} onChange={e => setTypedConfirm(e.target.value)} placeholder="Type DELETE" autoFocus /></label>
        </>
        : <div className="warning-box"><div className="warning-symbol">!</div><p><b>This record will be moved to the Recycle Bin.</b><br />It can be restored later by an admin.</p></div>)}

      {(isView || (isForm && !isAccountCreate && !isSchemaForm)) && <div className="record-fields">
        {columns.map((col, i) => <label key={col}>{col}
          {isForm
            ? <input value={values[i] === '—' ? '' : values[i] || ''} onChange={e => setValues(old => old.map((v, j) => (i === j ? e.target.value : v)))} placeholder={`Enter ${col.toLowerCase()}`} />
            : <div className="detail-value">{values[i] || '—'}</div>}
        </label>)}
        {isView && <AttachmentGallery groups={collectAttachments(dialog.row?._record)} title="Uploaded files" />}
        {isView && <RecordDocuments recordId={dialog.row?._record?.id || dialog.row?._id} />}
      </div>}

      {isSchemaForm && <div className="record-fields schema-fields">
        {formFields.filter(field => !hiddenField(field)).map(field => <FormField key={field.key}
          field={field.settingOptions ? { ...field, options: settingOptionsFor(field, fieldValues[field.key]) }
            : field.type === 'request-items' ? { ...field, units: settingList('units_of_measure') }
            : field.type === 'machine-rows' ? { ...field, machineTypes: settingList('machine_types') }
            : ['machine-pick', 'machine-cards'].includes(field.type) ? { ...field, machines: machineList, loading: Boolean(machineCustomer) && machinesQuery.isLoading }
            : field.key === 'due_option' ? { ...field, options: [defaultDueLabel, 'Manual date'] }
            : field.key === 'invoice_amount' && amountFromLines ? { ...field, type: 'readonly', hint: 'Added up from the invoice lines above.' } : field}
          value={isInvoice && field.key === 'invoice_amount' ? (amountFromLines ? mmk(subtotal) : subtotal || '')
            : isInvoice && field.key === 'amount_received' ? mmk(bill.already)
            : isInvoice && field.key === 'balance_due' ? mmk(bill.outstanding)
            : field.key === 'net_preview' && netPreview !== null ? `MMK ${Math.max(0, netPreview).toLocaleString('en-US')}`
            : field.key === 'due_option' ? (fieldValues.due_option === 'Manual date' ? 'Manual date' : defaultDueLabel) : fieldValues[field.key]}
          options={['lookup', 'lookup-multiple', 'materials', 'request-items'].includes(field.type) ? optionsFor(field) : []}
          problem={missing.problemFor(field.key)}
          onChange={value => {
            if (isInvoice && field.key === 'invoice_amount') { setField('items', withSingleAmount(itemRows, value)); return; }
            setField(field.key, value);
            if (field.key === 'team_leader' && formFields.some(item => item.key === 'vehicle_id')) {
              const vehicle = vehicleOf(value);
              if (vehicle) setField('vehicle_id', vehicle.id);
            }
            // Another customer: their quotation and machine no longer fit.
            if (field.key === 'customer_id' && ['jobs', 'quotations'].includes(dialog.module)) {
              const quotation = lookupRecords('quotations', lookupsQuery.data?.quotations).find(record => String(record.id) === String(fieldValues.quotation_id));
              setFieldValues(old => ({ ...old, machine_id: '', ...(quotation && String(quotation.customer_id) !== String(value) ? { quotation_id: '', quotation_date: '', quotation_amount: '' } : {}) }));
            }
            // Money received means the invoice is issued.
            if (isInvoice && field.key === 'received_now' && Number(value) > 0 && fieldValues.status === 'Draft') setField('status', 'Issued');
            // Typing a due date by hand switches to "Manual date".
            if (dueRule && field.key === 'due_date' && fieldValues.due_option !== 'Manual date') setField('due_option', 'Manual date');
          }} />)}
        {dueError && <p className="wide-field field-error" role="alert">{dueError}</p>}
        {(dialog.module === 'quotations' || dialog.module === 'invoices') && <div className="total-preview">
          <span>Subtotal <b>{mmk(subtotal)}</b></span>
          {bill.service > 0 && <span>Service charges <b>{mmk(bill.service)}</b></span>}
          {bill.travel > 0 && <span>Travelling fees <b>{mmk(bill.travel)}</b></span>}
          {bill.charges > 0 && <span>Charges <b>{mmk(bill.charges)}</b></span>}
          {bill.discount > 0 && <span>Discount <b>−{mmk(bill.discount)}</b></span>}
          <span>Tax <b>{mmk(tax)}</b></span>
          <span>Total <b>{mmk(total)}</b></span>
          {isInvoice && <span>Received <b>{mmk(bill.already + bill.now)}</b></span>}
          {isInvoice && <span>Outstanding <b>{mmk(bill.outstanding)}</b></span>}
        </div>}
      </div>}

      {dialog.module === 'staff' && (isView || type === 'edit') && (dialog.row?._record?.id || dialog.row?._id)
        && <NationalIdCard staffId={dialog.row?._record?.id || dialog.row?._id} notify={notify} />}
      {dialog.module === 'staff' && type === 'create' && <p className="ins-hint">Save the staff member first, then open the record again to add the national ID card pictures.</p>}
      <MissingSummary missing={missing} />
      <div className="modal-footer">
        <button className="secondary-button" onClick={onClose}>Cancel</button>
        {isView && dialog.module !== 'notifications' && <button className="secondary-button" onClick={() => (canPrintDocument(dialog.module, dialog.row) ? printRecordDocument(dialog.module, dialog.row, columns) : printRecordDetails(dialog.row?.[0] || 'Record', columns, values, dialog.row?._record))}>
          <Download size={15} />{canPrintDocument(dialog.module, dialog.row) ? `Download ${documentLabel(dialog.module)} PDF` : 'Print / Save PDF'}
        </button>}
        {!isView && <button className={type === 'force' ? 'danger-button' : 'primary-button'} disabled={confirmDisabled} onClick={confirm}>{confirmLabel}</button>}
      </div>
    </section>
  </div>;
}
