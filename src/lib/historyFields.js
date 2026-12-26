import { normalizeKey, toNumber } from './importSchemas.js';

// The columns of the money modules (income, cash & bank, expenses, petty cash).
// This is the only list: the table on the page, the blank Excel sheet, the paste
// and the working Excel files (cash board, petty cash, expenses) all use it, in
// this order, so they can never differ.
//
// choices / list: suggestions of a text column (list = the drop-down on the page)
// pasteFields:    columns that old sheets have but the table does not. They are
//                 recognised when pasted and turned into table columns by combine().
// width:          column width in Excel
// combine:        one pasted line → the table row(s) it makes

export const METHODS = ['Cash', 'Bank Transfer', 'Mobile Banking', 'Cheque', 'Other'];
export const EXPENSE_CATEGORIES = ['Travel', 'Fuel', 'Meals', 'Accommodation', 'Materials', 'Job', 'Office', 'Other'];
export const ENTRIES = ['Opening balance', 'Given', 'Spent', 'Returned'];
export const PAID_BY = ['Company cash', 'Company card', 'Employee'];
export const INCOME_TYPES = ['Customer payment', 'Service income', 'Other income'];
export const CASH_CATEGORIES = ['Customer payment', 'Other income', 'Cash payment', 'Bank deposit', 'Bank withdrawal'];

const f = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });

const DATE = f('date', 'Date', 'date', { required: true,
  synonyms: ['day', 'dated', 'dt', 'txn date', 'transaction date', 'voucher date', 'entry date', 'posting date', 'value date', 'payment date', 'paid on', 'paid date', 'receipt date', 'date received', 'received on', 'received date', 'collection date', 'invoice date', 'bill date', 'expense date', 'spent on date', 'issue date', 'given on'] });
const JOB = f('job', 'Job order', 'text', { list: 'jobs', example: 'TSG-NP-Jan-001', help: 'The job order number exactly as it is in the ERP. Enter old job orders first.',
  synonyms: ['job', 'job no', 'job number', 'job order no', 'job order number', 'jo', 'jo no', 'work order'] });
const METHOD = f('method', 'Payment method', 'text', { list: 'methods', choices: METHODS, example: 'Bank Transfer', help: 'Left empty: Bank Transfer when there is a bank, else Cash.',
  synonyms: ['method', 'mode', 'payment mode', 'pay by'] });
const BANK = f('bank', 'Bank', 'text', { list: 'banks', names: true, example: 'KBZ Bank', help: 'The bank name exactly as in Settings → Company → Bank accounts. Left empty: cash.',
  synonyms: ['bank name', 'bank account'] });
const BANK_REFERENCE = f('bank_reference', 'Bank / slip ref.', 'text', { example: 'SLIP-77', help: 'The number on the bank slip, transfer or cheque.',
  synonyms: ['slip', 'slip no', 'slip number', 'slip ref', 'bank ref', 'bank reference', 'bank slip', 'bank slip no', 'cheque no', 'cheque number', 'transfer no', 'transaction id', 'transaction no'] });
const reference = (example, synonyms = [], key = 'reference') => f(key, 'Reference', 'text', { example, help: 'Your old receipt or voucher number.',
  synonyms: ['ref', 'ref no', 'reference no', 'reference number', 'voucher', 'voucher no', 'voucher reference number', 'receipt no', ...synonyms, 'no'] });
const party = (key, help, synonyms) => f(key, 'Party', 'text', { example: 'ABC Trading Co., Ltd.', help, synonyms });
const DESCRIPTION = f('description', 'Description', 'text', { wide: true, synonyms: ['details', 'detail', 'particulars', 'particular', 'narration', 'remarks', 'remark', 'note', 'notes', 'purpose', 'memo'] });

const positive = value => { const n = toNumber(value); return n != null && n > 0; };
const without = (values, keys) => Object.fromEntries(Object.entries(values).filter(([key]) => !keys.includes(key)));

// Amount split over several columns (Received in cash / Received in bank): each filled one makes a row.
function splitAmounts(values, parts) {
  const rest = without(values, Object.keys(parts));
  const filled = Object.keys(parts).filter(key => positive(values[key]));
  if (positive(values.amount) || !filled.length) {
    // Amount is the total: a single filled part still tells the method or entry.
    return [filled.length === 1 ? { ...parts[filled[0]], ...withoutEmpty(rest) } : rest];
  }
  return filled.map(key => ({ ...parts[key], ...withoutEmpty(rest), amount: values[key] }));
}
const withoutEmpty = values => Object.fromEntries(Object.entries(values).filter(([, value]) => value !== ''));

export const HISTORY_FIELDS = {
  income: {
    fields: [DATE,
      reference('RV-001', ['receipt', 'receipt reference number', 'invoice', 'invoice no']),
      f('income_type', 'Category', 'text', { list: 'income-types', choices: INCOME_TYPES, example: 'Customer payment', synonyms: ['type', 'income type', 'head', 'account head', 'account', 'nature'] }),
      JOB,
      party('party', 'Who paid.', ['received from', 'customer', 'customer name', 'client', 'payer', 'from', 'name']),
      DESCRIPTION, METHOD, BANK, BANK_REFERENCE,
      f('amount', 'Amount', 'number', { required: true, positive: true, synonyms: ['amount mmk', 'amount received', 'received', 'income', 'cash in', 'credit', 'collected', 'value', 'total'] })],
    pasteFields: [
      f('amount_cash', 'Received in cash', 'number', { synonyms: ['cash', 'in cash', 'cash amount', 'cash received', 'amount received cash', 'received cash', 'amount cash'] }),
      f('amount_bank', 'Received in bank', 'number', { synonyms: ['bank', 'in bank', 'bank amount', 'bank received', 'amount received bank', 'received bank', 'amount bank', 'bank transfer', 'transfer'] }),
    ],
    needs: [['amount', 'amount_cash', 'amount_bank']],
    combine: values => splitAmounts(values, { amount_cash: { method: 'Cash' }, amount_bank: { method: 'Bank Transfer' } }),
  },
  'cash-bank': {
    fields: [DATE,
      reference('CV-001'),
      f('category', 'Category', 'text', { list: 'cash-categories', choices: CASH_CATEGORIES, example: 'Customer payment', synonyms: ['reference type', 'head', 'account head', 'account'] }),
      JOB,
      party('party', 'Who paid or was paid.', ['name', 'paid to', 'received from', 'received from paid to', 'customer', 'supplier', 'payee', 'payer', 'counterparty']),
      DESCRIPTION, METHOD, BANK, BANK_REFERENCE,
      f('cash_in', 'Cash in', 'number', { help: 'Money received. Each row has Cash in or Cash out, never both.', example: '500,000', synonyms: ['in', 'money in', 'receipt', 'receipts', 'received', 'amount received', 'debit', 'dr', 'deposit', 'deposits', 'income', 'inflow'] }),
      f('cash_out', 'Cash out', 'number', { help: 'Money paid. Each row has Cash in or Cash out, never both.', synonyms: ['out', 'money out', 'payment', 'payments', 'paid', 'amount paid', 'credit', 'cr', 'withdrawal', 'withdrawals', 'expense', 'expenses', 'outflow'] })],
    pasteFields: [
      f('type', 'Type (Receipt / Payment)', 'text', { synonyms: ['type', 'in out', 'transaction type', 'dr cr'] }),
      f('amount', 'Amount (with Type)', 'number', { signed: true, synonyms: ['amount', 'amount mmk', 'value', 'total'] }),
    ],
    needs: [['cash_in', 'cash_out', 'amount']],
    combine: ({ type, amount, ...row }) => {
      const n = toNumber(amount);
      if (n && !positive(row.cash_in) && !positive(row.cash_out)) {
        const kind = normalizeKey(type);
        const goesIn = /^(receipt|received|receive|in|income|cash in|money in|deposit|dr|debit)/.test(kind) ? true
          : /^(payment|paid|pay|out|expense|cash out|money out|withdraw|cr|credit)/.test(kind) ? false : kind ? null : n > 0;
        if (goesIn != null) row[goesIn ? 'cash_in' : 'cash_out'] = String(Math.abs(n));
      }
      // The type is also the category when the sheet has no category of its own.
      if (type && !row.category && !/^(receipt|payment|in|out|dr|cr|debit|credit)$/.test(normalizeKey(type))) row.category = type;
      return [row];
    },
  },
  expenses: {
    fields: [DATE,
      reference('PV-001', ['bill no', 'invoice no']),
      f('category', 'Category', 'text', { list: 'expense-categories', choices: EXPENSE_CATEGORIES, example: 'Fuel', help: 'Left empty: Other.', synonyms: ['type', 'expense type', 'head', 'account head', 'account'] }),
      JOB,
      party('paid_to', 'Who was paid.', ['paid to', 'paid to supplier', 'supplier', 'supplier name', 'vendor', 'payee', 'name']),
      DESCRIPTION,
      f('paid_by', 'Payment method', 'text', { list: 'paid-by', choices: PAID_BY, example: 'Company cash', help: 'Left empty: Bank Transfer when there is a bank, else Company cash.', synonyms: ['paid by', 'payment source', 'source', 'payment', 'method'] }),
      BANK, BANK_REFERENCE,
      f('amount', 'Amount', 'number', { required: true, positive: true, synonyms: ['amount mmk', 'paid', 'debit', 'cost', 'value', 'total', 'expense', 'cash out'] })],
    needs: [['amount']],
  },
  'petty-cash': {
    fields: [DATE,
      reference('PC-001', ['bill no', 'pc no'], 'voucher'),
      f('entry', 'Entry', 'entry', { options: ENTRIES, example: 'Given', help: 'Opening balance = money the staff member already held, Given = money handed out, Spent = a voucher, Returned = money handed back. Left empty: Spent.',
        synonyms: ['type', 'entry type', 'kind', 'movement', 'what happened', 'transaction type', 'in out'] }),
      f('expense_type', 'Expense type', 'text', { list: 'expense-categories', choices: EXPENSE_CATEGORIES, example: 'Fuel', help: 'Only for Spent rows. Left empty: Other.', synonyms: ['category', 'head', 'item', 'spent on'] }),
      JOB,
      f('staff', 'Staff', 'text', { required: true, list: 'staff', example: 'Aung Aung', help: 'The staff name exactly as in Staff management.', synonyms: ['staff member', 'staff name', 'employee', 'employee name', 'name', 'holder', 'given to', 'person'] }),
      DESCRIPTION,
      { ...METHOD, help: 'Only for Given and Returned rows. Left empty: Cash.', example: 'Cash' },
      { ...BANK, help: 'Only for Given rows. The bank name exactly as in Settings → Company → Bank accounts.', example: '' },
      f('amount', 'Amount', 'number', { required: true, positive: true, synonyms: ['amount mmk', 'value', 'total', 'cost'] })],
    pasteFields: [
      f('amount_given', 'Given to staff', 'number', { synonyms: ['given', 'cash given', 'issued', 'float', 'received from office', 'received', 'cash received', 'top up', 'topup', 'in'] }),
      f('amount_spent', 'Spent', 'number', { synonyms: ['amount spent', 'expense', 'expenses', 'paid', 'used', 'out', 'payment'] }),
      f('amount_returned', 'Returned by staff', 'number', { synonyms: ['returned', 'return', 'refund', 'given back', 'cash returned', 'balance returned'] }),
    ],
    needs: [['amount', 'amount_given', 'amount_spent', 'amount_returned']],
    combine: values => splitAmounts(values, { amount_given: { entry: 'Given' }, amount_spent: { entry: 'Spent' }, amount_returned: { entry: 'Returned' } }),
  },
};

/** Excel columns of a money module: the same names and order as its page and blank sheet. */
export const historyColumns = module => HISTORY_FIELDS[module].fields.map(field => (field.type === 'number' ? { header: field.label, type: 'number', width: 15 }
  : field.type === 'date' ? { header: field.label, type: 'date' } : { header: field.label, width: field.wide ? 32 : field.key === 'party' || field.key === 'paid_to' || field.key === 'staff' ? 24 : 17 }));
/** One Excel row from { field key: value }. */
export const historyRow = (module, values) => HISTORY_FIELDS[module].fields.map(field => values[field.key] ?? '');
/** Where a column is in the sheet (for the total line). */
export const historyColumn = (module, key) => HISTORY_FIELDS[module].fields.findIndex(field => field.key === key);

/** Required things no pasted column was matched to, as readable names. */
export function missingColumns(fields, needs, matchedKeys) {
  const has = new Set(matchedKeys);
  const grouped = new Set((needs || []).flat());
  const label = key => fields.find(field => field.key === key)?.label || key;
  return [
    ...fields.filter(field => field.required && !grouped.has(field.key) && !has.has(field.key)).map(field => field.label),
    ...(needs || []).filter(keys => !keys.some(key => has.has(key))).map(keys => keys.filter(key => fields.some(field => field.key === key)).map(label).join(' or ')),
  ];
}
