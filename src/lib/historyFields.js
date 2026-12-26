// The columns of the money modules (income, cash & bank, expenses, petty cash).
// This is the only list: the table on the page and the working Excel files (cash
// board, petty cash, expenses) both use it, in this order.
//
// choices / list: suggestions of a text column (list = the drop-down on the page)
// oneOf:          at least one of these columns must be in the table

export const METHODS = ['Cash', 'Bank Transfer', 'Mobile Banking', 'Cheque', 'Other'];
export const EXPENSE_CATEGORIES = ['Travel', 'Fuel', 'Meals', 'Accommodation', 'Materials', 'Job', 'Office', 'Other'];
export const ENTRIES = ['Opening balance', 'Given', 'Spent', 'Returned'];
export const PAID_BY = ['Company cash', 'Company card', 'Employee'];
export const INCOME_TYPES = ['Customer payment', 'Service income', 'Other income'];
export const CASH_CATEGORIES = ['Customer payment', 'Other income', 'Cash payment', 'Bank deposit', 'Bank withdrawal'];

const f = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });

const DATE = f('date', 'Date', 'date', { required: true });
const JOB = f('job', 'Job order', 'text', { list: 'jobs', help: 'The job order number exactly as it is in the ERP. Enter old job orders first.' });
const METHOD = f('method', 'Payment method', 'text', { list: 'methods', choices: METHODS, help: 'Left empty: Bank Transfer when there is a bank, else Cash.' });
const BANK = f('bank', 'Bank', 'text', { list: 'banks', help: 'The bank name exactly as in Settings → Company → Bank accounts. Left empty: cash.' });
const BANK_REFERENCE = f('bank_reference', 'Bank / slip ref.', 'text', { help: 'The number on the bank slip, transfer or cheque.' });
const reference = (key = 'reference') => f(key, 'Reference', 'text', { help: 'Your old receipt or voucher number.' });
const party = (key, list, help) => f(key, 'Party', 'text', { list, help });
const DESCRIPTION = f('description', 'Description', 'text', { wide: true });

export const HISTORY_FIELDS = {
  income: {
    fields: [DATE,
      reference(),
      f('income_type', 'Category', 'text', { list: 'income-types', choices: INCOME_TYPES }),
      JOB,
      party('party', 'customers', 'Who paid.'),
      DESCRIPTION, METHOD, BANK, BANK_REFERENCE,
      f('amount', 'Amount', 'number', { required: true, positive: true })],
  },
  'cash-bank': {
    fields: [DATE,
      reference(),
      f('category', 'Category', 'text', { list: 'cash-categories', choices: CASH_CATEGORIES }),
      JOB,
      party('party', 'partners', 'Who paid or was paid.'),
      DESCRIPTION, METHOD, BANK, BANK_REFERENCE,
      f('cash_in', 'Cash in', 'number', { help: 'Money received. Each row has Cash in or Cash out, never both.' }),
      f('cash_out', 'Cash out', 'number', { help: 'Money paid. Each row has Cash in or Cash out, never both.' })],
    oneOf: ['cash_in', 'cash_out'],
  },
  expenses: {
    fields: [DATE,
      reference(),
      f('category', 'Category', 'text', { list: 'expense-categories', choices: EXPENSE_CATEGORIES, help: 'Left empty: Other.' }),
      JOB,
      party('paid_to', 'suppliers', 'Who was paid.'),
      DESCRIPTION,
      f('paid_by', 'Payment method', 'text', { list: 'paid-by', choices: PAID_BY, help: 'Left empty: Bank Transfer when there is a bank, else Company cash.' }),
      BANK, BANK_REFERENCE,
      f('amount', 'Amount', 'number', { required: true, positive: true })],
  },
  'petty-cash': {
    fields: [DATE,
      reference('voucher'),
      f('entry', 'Entry', 'entry', { options: ENTRIES, help: 'Opening balance = money the staff member already held, Given = money handed out, Spent = a voucher, Returned = money handed back. Left empty: Spent.' }),
      f('expense_type', 'Expense type', 'text', { list: 'expense-categories', choices: EXPENSE_CATEGORIES, help: 'Only for Spent rows. Left empty: Other.' }),
      JOB,
      f('staff', 'Staff', 'text', { required: true, list: 'staff', help: 'The staff name exactly as in Staff management.' }),
      DESCRIPTION,
      { ...METHOD, help: 'Only for Given and Returned rows. Left empty: Cash.' },
      { ...BANK, help: 'Only for Given rows. The bank name exactly as in Settings → Company → Bank accounts.' },
      f('amount', 'Amount', 'number', { required: true, positive: true })],
  },
};

/** Excel columns of a money module: the same names and order as its page. */
export const historyColumns = module => HISTORY_FIELDS[module].fields.map(field => (field.type === 'number' ? { header: field.label, type: 'number', width: 15 }
  : field.type === 'date' ? { header: field.label, type: 'date' } : { header: field.label, width: field.wide ? 32 : field.key === 'party' || field.key === 'paid_to' || field.key === 'staff' ? 24 : 17 }));
/** One Excel row from { field key: value }. */
export const historyRow = (module, values) => HISTORY_FIELDS[module].fields.map(field => values[field.key] ?? '');
/** Where a column is in the sheet (for the total line). */
export const historyColumn = (module, key) => HISTORY_FIELDS[module].fields.findIndex(field => field.key === key);
