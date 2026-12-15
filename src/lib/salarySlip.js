// Salary slip lines: basic + OT bonus + other bonus - loan deduction - other
// deductions = net pay (the same formula as the database). Pure, so it can be
// unit tested; used by the printable salary slip.
const num = value => Number(String(value ?? '').replace(/[^0-9.-]/g, '')) || 0;

export function salarySlipLines(record = {}) {
  const basic = num(record.basic_salary ?? record.basic);
  const otBonus = num(record.ot_bonus);
  const otherBonus = num(record.allowances ?? record.other_bonus);
  const loan = num(record.loan_deduction);
  const deductions = num(record.deductions);
  const otHours = num(record.ot_hours);
  const computed = Math.max(0, basic + otBonus + otherBonus - loan - deductions);
  const stored = record.net_pay_value ?? record.net;
  const net = stored === undefined || stored === null || stored === '' ? computed : num(stored);
  const lines = [
    { description: 'Basic Salary', amount: basic },
    ...(otBonus ? [{ description: otHours ? `OT Bonus (${otHours} h)` : 'OT Bonus', amount: otBonus }] : []),
    ...(otherBonus ? [{ description: 'Other Bonus / Allowances', amount: otherBonus }] : []),
    ...(loan ? [{ description: 'Less: Staff Loan Deduction', amount: -loan }] : []),
    ...(deductions ? [{ description: 'Less: Other Deductions', amount: -deductions }] : []),
  ];
  return { lines, net, computed, matches: Math.abs(net - computed) < 0.01 };
}
