// Staff ID cards: front and back joined side by side, each half credit-card
// size (85.6 x 54 mm), several per A4 page; cut around and fold in the middle.
// The front carries a Code 39 barcode of the staff ID. idCardsDocument() is
// pure so it can be unit tested; previewIdCards() shows it with Download.
import { COMPANY, esc, formatDate } from '../pdfTemplate.js';
import { printInWindow, safeFileName, showPreview } from './filePreview.js';

// Code 39: each character is 9 elements (bar, space, ...), 1 = wide.
const CODE39 = {
  0: '000110100', 1: '100100001', 2: '001100001', 3: '101100000', 4: '000110001', 5: '100110000', 6: '001110000', 7: '000100101',
  8: '100100100', 9: '001100100', A: '100001001', B: '001001001', C: '101001000', D: '000011001', E: '100011000', F: '001011000',
  G: '000001101', H: '100001100', I: '001001100', J: '000011100', K: '100000011', L: '001000011', M: '101000010', N: '000010011',
  O: '100010010', P: '001010010', Q: '000000111', R: '100000110', S: '001000110', T: '000010110', U: '110000001', V: '011000001',
  W: '111000000', X: '010010001', Y: '110010000', Z: '011010000', '-': '010000101', '.': '110000100', ' ': '011000100', '*': '010010100',
};

/** SVG Code 39 barcode (start/stop *), or '' when the text has characters Code 39 cannot hold. */
export function code39Svg(text, { height = 34, narrow = 1, wide = 2.5 } = {}) {
  const value = String(text || '').toUpperCase().trim();
  if (!value || [...value].some(ch => !CODE39[ch] || ch === '*')) return '';
  let x = 0;
  const bars = [];
  for (const ch of `*${value}*`) {
    [...CODE39[ch]].forEach((bit, index) => {
      const width = bit === '1' ? wide : narrow;
      if (index % 2 === 0) bars.push(`<rect x="${x}" y="0" width="${width}" height="${height}"/>`);
      x += width;
    });
    x += narrow; // gap between characters
  }
  return `<svg class="barcode" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x} ${height}" preserveAspectRatio="none" role="img" aria-label="Barcode ${esc(value)}">${bars.join('')}</svg>`;
}

const initialsOf = name => String(name || '').replace(/[^\p{L}\p{N}\s]/gu, '').split(/\s+/).filter(Boolean).map(word => word[0]).join('').slice(0, 2).toUpperCase();
const addYear = iso => { const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number); return new Date(Date.UTC(y + 1, m - 1, d - 1)).toISOString().slice(0, 10); };

/** One card pair (front and back joined, each half credit-card size) in mm. */
export const ID_CARD_SIZE = { width: 171.2, height: 54 };

export const ID_CARD_CSS = `
  @page{size:A4 portrait;margin:10mm}
  *{box-sizing:border-box}
  body{margin:0;background:#eef2f7;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .toolbar{position:sticky;top:0;display:flex;gap:10px;justify-content:center;padding:10px;background:#1d2633}
  .toolbar button{font:600 14px "Segoe UI",Arial;padding:8px 18px;border:0;border-radius:8px;background:#f2b705;color:#1d2633;cursor:pointer}
  .sheet{display:flex;flex-direction:column;align-items:center;gap:8mm;padding:5mm 0}
  .pair{display:flex;width:171.2mm;height:54mm;background:#fff;border:.45mm solid #111;color:#111;font-family:Verdana,"Segoe UI",Arial,sans-serif;font-size:2.35mm;line-height:1.3;break-inside:avoid;page-break-inside:avoid}
  .card{position:relative;width:50%;height:100%;overflow:hidden;background:#fff}
  .back{border-left:.45mm solid #111;display:flex;flex-direction:column}
  .top{display:flex;align-items:center;justify-content:space-between;gap:3mm;height:13.5mm;margin:0 4.5mm;padding-top:1.5mm;border-bottom:.35mm solid #e39a2d}
  .brand{display:flex;align-items:center;gap:1.8mm;min-width:0}
  .brand img{height:10.5mm;width:10.5mm;object-fit:contain;filter:brightness(.5) saturate(1.4)}
  .co{font:700 4.5mm/1.05 "Segoe UI",Arial,sans-serif;letter-spacing:.1mm;color:#16325c;white-space:nowrap}
  .co small{display:block;margin-top:.5mm;font-weight:600;font-size:2.35mm;color:#33475f;letter-spacing:0}
  .where{max-width:34mm;text-align:right;font-size:1.65mm;line-height:1.45;color:#222}
  .side{position:absolute;left:1.6mm;top:16mm;bottom:3mm;display:flex;align-items:center;justify-content:center;writing-mode:vertical-rl;transform:rotate(180deg);font-size:2.15mm;letter-spacing:.25mm;white-space:nowrap}
  .photo{position:absolute;left:6mm;top:17mm;width:24mm;height:30mm;overflow:hidden;background:#dfe6ef;display:grid;place-items:center;font-weight:800;font-size:8mm;color:#16325c}
  .photo img{width:100%;height:100%;object-fit:cover}
  .who{position:absolute;left:33mm;right:3mm;top:16.5mm}
  .name{font-weight:700;font-size:3.05mm;line-height:1.25;text-transform:uppercase;overflow-wrap:anywhere}
  .name.long{font-size:2.5mm}
  .role{margin:1mm 0 1.6mm;font-weight:700;font-size:2.45mm;text-transform:uppercase}
  .fields{display:grid;grid-template-columns:auto auto 1fr;gap:1.1mm 2mm;margin:0}
  .fields dt{font-weight:700;white-space:nowrap}
  .fields i{font-style:normal;font-weight:700}
  .fields dd{margin:0;overflow-wrap:anywhere}
  .barcode{position:absolute;left:33mm;bottom:3.2mm;width:42mm;height:6mm;fill:#111}
  .back .fields{padding:3mm 3.5mm 0;gap:1.25mm 2.2mm}
  .fields .urgent{color:#e00000}
  .sign{position:absolute;right:4mm;top:8.5mm;width:20mm;text-align:center;font-weight:700;font-size:2mm}
  .sign span{display:block;height:5mm;margin-bottom:.8mm;border-bottom:.2mm solid #111}
  .found{margin-top:auto;display:flex;align-items:center;gap:1mm;font-weight:700;font-size:2.4mm;white-space:nowrap}
  .found::before,.found::after{content:"";flex:1;border-top:.35mm solid #1414d8}
  .return{padding:1.2mm 4mm 2.6mm;text-align:center;font-size:2.05mm;line-height:1.7}
  .return b{display:block;font-weight:400;font-size:2.25mm;color:#1414d8}
  @media print{html{zoom:1!important}body{background:#fff}.toolbar{display:none}.sheet{padding:0}}
`;

/** One card pair (front on the left, back on the right) as HTML. */
export function idCardHtml(card, { logoUrl = '', issued, validUntil } = {}) {
  const id = card.employee_id || card.short_name || '';
  const photo = card.avatar ? `<img src="${esc(card.avatar)}" alt="">` : esc(initialsOf(card.name));
  const row = (label, value, urgent) => (value ? `<dt${urgent ? ' class="urgent"' : ''}>${esc(label)}</dt><i${urgent ? ' class="urgent"' : ''}>:</i><dd>${esc(value)}</dd>` : '');
  const phone = String(COMPANY.phones || '').split(',').slice(0, 2).map(part => part.trim()).filter(Boolean).join(', ');
  const lines = (...items) => items.filter(Boolean).map(esc).join('<br>');
  return `<div class="pair">
  <section class="card front">
    <div class="top"><div class="brand">${logoUrl ? `<img src="${esc(logoUrl)}" alt="">` : ''}<div class="co">${esc(COMPANY.name)}<small>${esc(COMPANY.subtitle)}</small></div></div>
      <div class="where">${lines(COMPANY.address, phone && `Ph. : ${phone}`, COMPANY.email)}</div></div>
    <div class="side">STAFF ID CARD</div>
    <div class="photo">${photo}</div>
    <div class="who"><div class="name${String(card.name || '').length > 24 ? ' long' : ''}">${esc(card.name)}</div><div class="role">${esc(card.designation || 'Staff')}</div>
      <dl class="fields">${row('STAFF ID', id || '—')}${row('SHORT NAME', card.short_name)}${row('JOINED', formatDate(card.join_date))}</dl></div>
    ${code39Svg(id)}
  </section>
  <section class="card back">
    <dl class="fields">${row('Contact No.', card.phone)}${row('Blood Group', card.blood_group)}${row('Issued', formatDate(card.issued_on || issued))}${row('Valid Through', formatDate(card.valid_until || validUntil))}${row('Emergency Contact', card.emergency_contact, true)}</dl>
    <div class="sign"><span></span>ISSUED BY</div>
    <div class="found">If found please return to :</div>
    <div class="return"><b>${esc(COMPANY.legalName)}</b>${lines(COMPANY.address, phone && `Phone No : ${phone}`, COMPANY.email)}</div>
  </section>
</div>`;
}

/** Full printable document for the cards. */
export function idCardsDocument(cards, { logoUrl = '', issued = new Date().toISOString().slice(0, 10), validUntil } = {}) {
  const until = validUntil || addYear(issued);
  // A card issued by the admin keeps its own dates (card.issued_on / valid_until).
  const title = cards.length === 1 ? `ID card - ${cards[0].name}` : `Staff ID cards (${cards.length})`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${ID_CARD_CSS}</style></head><body>`
    + `<main class="sheet">${cards.map(card => idCardHtml(card, { logoUrl, issued, validUntil: until })).join('')}</main></body></html>`;
}

/** What the preview window needs to show and save the cards. */
export function idCardsPreview(cards, options = {}) {
  if (!cards.length) throw new Error('Choose at least one staff member.');
  const html = idCardsDocument(cards, { logoUrl: new URL('/tsg-mark.png', window.location.href).href, ...options });
  const title = cards.length === 1 ? `ID card - ${cards[0].name}` : 'Staff ID cards';
  return { kind: 'cards', title, html, filename: `${safeFileName(title)}.pdf` };
}

export function previewIdCards(cards, options) {
  const item = idCardsPreview(cards, options);
  return showPreview(item) ? null : printInWindow(item.html);
}

export { addYear as idCardValidUntil };
