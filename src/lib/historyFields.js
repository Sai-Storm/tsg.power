// The columns of the money sheets (income, cash book, expenses, petty cash) in
// the Excel files of the cash board, petty cash and expenses, in this order.

const f = (key, label, type = 'text', extra = {}) => ({ key, label, type, ...extra });

export const HISTORY_FIELDS = {
  income: {
    fields: [
      f('date', 'Date', 'date'),
      f('reference', 'Reference'),
      f('income_type', 'Category'),
      f('job', 'Job order'),
      f('party', 'Party'),
      f('description', 'Description', 'text', { wide: true }),
      f('method', 'Payment method'),
      f('bank', 'Bank'),
      f('bank_reference', 'Bank / slip ref.'),
      f('amount', 'Amount', 'number'),
    ],
  },
  'cash-bank': {
    fields: [
      f('date', 'Date', 'date'),
      f('reference', 'Reference'),
      f('category', 'Category'),
      f('job', 'Job order'),
      f('party', 'Party'),
      f('description', 'Description', 'text', { wide: true }),
      f('method', 'Payment method'),
      f('bank', 'Bank'),
      f('bank_reference', 'Bank / slip ref.'),
      f('cash_in', 'Cash in', 'number'),
      f('cash_out', 'Cash out', 'number'),
    ],
  },
  expenses: {
    fields: [
      f('date', 'Date', 'date'),
      f('reference', 'Reference'),
      f('category', 'Category'),
      f('job', 'Job order'),
      f('paid_to', 'Party'),
      f('description', 'Description', 'text', { wide: true }),
      f('paid_by', 'Payment method'),
      f('bank', 'Bank'),
      f('bank_reference', 'Bank / slip ref.'),
      f('amount', 'Amount', 'number'),
    ],
  },
  'petty-cash': {
    fields: [
      f('date', 'Date', 'date'),
      f('voucher', 'Reference'),
      f('entry', 'Entry'),
      f('expense_type', 'Expense type'),
      f('job', 'Job order'),
      f('staff', 'Staff'),
      f('description', 'Description', 'text', { wide: true }),
      f('method', 'Payment method'),
      f('bank', 'Bank'),
      f('amount', 'Amount', 'number'),
    ],
  },
};

/** Excel columns of a money sheet. */
export const historyColumns = module => HISTORY_FIELDS[module].fields.map(field => (field.type === 'number' ? { header: field.label, type: 'number', width: 15 }
  : field.type === 'date' ? { header: field.label, type: 'date' } : { header: field.label, width: field.wide ? 32 : field.key === 'party' || field.key === 'paid_to' || field.key === 'staff' ? 24 : 17 }));
/** One Excel row from { field key: value }. */
export const historyRow = (module, values) => HISTORY_FIELDS[module].fields.map(field => values[field.key] ?? '');
/** Where a column is in the sheet (for the total line). */
export const historyColumn = (module, key) => HISTORY_FIELDS[module].fields.findIndex(field => field.key === key);
