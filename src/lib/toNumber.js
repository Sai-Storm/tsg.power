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
