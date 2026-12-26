// Shared text helpers for printing and exports.
export function humanizeKey(key) {
  return String(key || '')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^./, char => char.toUpperCase());
}
export function printableValue(value) {
  if (value == null || value === '') return '';
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return '';
    if (/^data:[^,]*,/i.test(text) && text.length > 120) return '[attachment]';
    if ((text.startsWith('[') || text.startsWith('{')) && text.length > 1) {
      try {
        return printableValue(JSON.parse(text));
      } catch {
        return text;
      }
    }
    return text;
  }
  if (typeof value === 'number')
    return Number.isFinite(value) ? value.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(value);
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value))
    return value
      .map(item => printableValue(item))
      .filter(Boolean)
      .join('\n');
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
        if (
          ['description', 'name', 'item_name', 'item', 'title', 'qty', 'quantity', 'unit', 'uom', 'unit_price', 'price', 'rate'].includes(
            key,
          )
        )
          return;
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
