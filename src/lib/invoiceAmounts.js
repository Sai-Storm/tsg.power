// The money on an invoice or quotation form: amount (from the lines), service
// charges, travelling fees, other charges,
// discount, tax, what was received and what is still outstanding.

const num = value => Number(value) || 0;
const round = value => Math.round(value * 100) / 100;

const lineAmount = item => Math.max(0, num(item.qty) * num(item.unit_price) - num(item.discount));
export const linesTotal = items => round((items || []).reduce((sum, item) => sum + lineAmount(item), 0));

/** Typing one invoice amount prices the (only) line; its quantity stays. */
export function withSingleAmount(items, amount) {
  const line = { description: '', qty: 1, unit: 'pcs', discount: 0, ...(items?.[0] || {}) };
  if (!(num(line.qty) > 0)) line.qty = 1;
  if (amount === '' || amount == null) return [{ ...line, unit_price: '' }];
  return [{ ...line, unit_price: Math.round(((num(amount) + num(line.discount)) / num(line.qty)) * 1e6) / 1e6 }];
}

/** Older and imported invoices have a total but no priced lines: show that total as one line. */
export function invoiceLines(record) {
  const items = Array.isArray(record?.items) ? record.items : [];
  if (linesTotal(items) > 0) return items;
  const amount = num(record?.subtotal) || num(record?.total) - num(record?.tax) - num(record?.additional_charges) - num(record?.service_charge) - num(record?.travel_fee) + num(record?.discount);
  if (amount <= 0) return items.length ? items : withSingleAmount([], '');
  if (items.length > 1) return [...items, ...withSingleAmount([{ description: 'Total for the work above' }], amount)];
  return withSingleAmount(items, amount);
}

/** What is saved: no empty lines, and every priced line has a description. */
export function savedLines(items) {
  return (items || []).filter(item => item.description?.trim() || lineAmount(item) > 0)
    .map(item => ({ ...item, description: item.description?.trim() || 'Service charges' }));
}

export function invoiceAmounts(values) {
  const subtotal = linesTotal(values.items);
  const service = num(values.service_charge);
  const travel = num(values.travel_fee);
  const charges = num(values.additional_charges);
  const discount = num(values.discount);
  const beforeTax = Math.max(0, subtotal + service + travel + charges - discount);
  const tax = round((beforeTax * num(values.tax_rate)) / 100);
  const total = round(beforeTax + tax);
  const already = num(values.amount_received);
  const now = num(values.received_now);
  return { subtotal, service, travel, charges, discount, tax, total, already, now, left: round(total - already), outstanding: round(Math.max(0, total - already - now)) };
}
