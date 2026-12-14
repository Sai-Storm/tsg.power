// Colour family for a status word (shared by badges and the status bar).
export function statusTone(value) {
  const val = String(value || '').toLowerCase().replaceAll(' ', '-');
  if (/completed|approved|paid|active|in-stock|received/.test(val)) return 'green';
  if (/overdue|rejected|low-stock/.test(val)) return 'red';
  if (/scheduled|sent|submitted|open|partially-paid/.test(val)) return 'blue';
  if (/waiting|pending|draft|unpaid/.test(val)) return 'amber';
  return 'gray';
}

export default function Status({ value }) {
  return <span className={`status-badge ${statusTone(value)}`}><i />{value}</span>;
}
