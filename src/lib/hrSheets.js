// Excel sheets for the Leave, overtime & bonus page. Pure functions (no
// network), so they can be unit tested; the page passes them to downloadXlsx.

const num = value => Number(value) || 0;
const time = value => String(value || '').slice(0, 5);

// Leave and overtime statuses as people read them (Recorded = confirmed by the admin).
export const OT_STATUS = { Pending: 'Waiting for confirmation', Recorded: 'Confirmed', Removed: 'Removed / not confirmed' };
export const otStatus = row => OT_STATUS[row.status] || row.status;

export function leaveSheet(rows, label) {
  return {
    name: 'Leave', title: `Leave · ${label}`, subtitle: 'Only confirmed leave counts. Leave waiting for confirmation and removed records are listed with 0 days.',
    columns: [{ header: 'Ref.', width: 18 }, { header: 'Staff', width: 22 }, { header: 'Short name', width: 10 }, { header: 'Leave type', width: 16 },
      { header: 'From', type: 'date' }, { header: 'To', type: 'date' }, { header: 'Confirmed days', type: 'number', width: 10 }, { header: 'Reason', width: 28 },
      { header: 'Status', width: 22 }, { header: 'Admin note / reason', width: 26 }],
    rows: rows.map(row => [row.number, row.staff?.name || '', row.staff?.short_name || '', row.leave_type, row.start_date, row.end_date,
      row.status === 'Recorded' ? num(row.days) : 0, row.reason || '', otStatus(row), row.decision_note || row.removed_reason || '']),
    totals: { label: 'Total', columns: [6] },
  };
}

export function overtimeSheet(rows, label) {
  return {
    name: 'Overtime', title: `Overtime · ${label}`, subtitle: 'Only confirmed overtime counts for the bonus. Hours registered by staff are shown next to the confirmed hours.',
    columns: [{ header: 'Ref.', width: 18 }, { header: 'Staff', width: 22 }, { header: 'Short name', width: 10 }, { header: 'Date', type: 'date' },
      { header: 'Start', width: 8 }, { header: 'End', width: 8 }, { header: 'Registered hours', type: 'number', width: 11 }, { header: 'Confirmed hours', type: 'number', width: 11 },
      { header: 'Reason', width: 28 }, { header: 'Status', width: 22 }, { header: 'Admin note / reason', width: 26 }],
    rows: rows.map(row => [row.number, row.staff?.name || '', row.staff?.short_name || '', row.ot_date, time(row.start_time), time(row.end_time),
      num(row.submitted_hours ?? row.hours), row.status === 'Recorded' ? num(row.hours) : 0, row.reason || '', otStatus(row), row.decision_note || row.removed_reason || '']),
    totals: { label: 'Total', columns: [6, 7] },
  };
}

export function bonusSheet(data, month) {
  const rows = data?.rows || [];
  return {
    name: 'Bonus', title: `OT & attendance bonus · ${month}`,
    subtitle: `OT rate ${num(data?.ot_rate).toLocaleString('en-US')} per hour · attendance bonus ${num(data?.attendance_bonus).toLocaleString('en-US')} when counted leave is at most ${num(data?.max_leave_days)} day(s)`,
    columns: [{ header: 'Staff', width: 22 }, { header: 'Short name', width: 10 }, { header: 'OT hours', type: 'number' }, { header: 'OT bonus', type: 'number' },
      { header: 'Leave days', type: 'number' }, { header: 'Counted leave days', type: 'number' }, { header: 'Attendance bonus', type: 'number' },
      { header: 'Total bonus', type: 'number' }, { header: 'Salary status', width: 14 }],
    rows: rows.map(row => [row.staff, row.short_name || '', num(row.ot_hours), num(row.ot_bonus), num(row.leave_days), num(row.counted_leave_days),
      row.attendance_eligible ? num(row.attendance_bonus) : 0, num(row.total), row.salary_status || 'Not prepared']),
    totals: { label: 'Total', columns: [2, 3, 4, 5, 6, 7] },
  };
}

export function loansSheet(loans) {
  return {
    name: 'Staff loans', title: 'Staff loans', subtitle: 'Paid out of company cash; repaid through the staff loan deduction on salary.',
    columns: [{ header: 'Loan', width: 18 }, { header: 'Staff', width: 22 }, { header: 'Date', type: 'date' }, { header: 'Amount', type: 'number' },
      { header: 'Method', width: 15 }, { header: 'Bank', width: 16 }, { header: 'Reason', width: 30 }],
    rows: loans.map(loan => [loan.number, loan.staff?.name || '', loan.date, num(loan.amount), loan.method || '', loan.bank?.name || '', loan.reason || '']),
    totals: { label: 'Total', columns: [3] },
  };
}
