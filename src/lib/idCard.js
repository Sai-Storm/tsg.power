// Staff ID cards: CR80 size (54 x 85.6 mm, portrait), front and back side by
// side with cut lines, several per A4 page. The back carries a Code 39
// barcode of the staff ID. idCardsDocument() is pure so it can be unit tested;
// printIdCards() opens it in a window and starts printing (Save as PDF).
import { COMPANY, esc, formatDate } from '../pdfTemplate.js';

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

export const ID_CARD_CSS = `
  @page{size:A4 portrait;margin:10mm}
  *{box-sizing:border-box}
  body{margin:0;font-family:"Segoe UI",Arial,sans-serif;color:#1d2633;background:#eef2f7;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .toolbar{position:sticky;top:0;display:flex;gap:10px;justify-content:center;padding:10px;background:#1d2633}
  .toolbar button{font:600 14px "Segoe UI",Arial;padding:8px 18px;border:0;border-radius:8px;background:#f2b705;color:#1d2633;cursor:pointer}
  .sheet{display:flex;flex-direction:column;align-items:center;gap:7mm;padding:8mm 0}
  .pair{display:flex;gap:6mm;break-inside:avoid;page-break-inside:avoid}
  .card{position:relative;width:54mm;height:85.6mm;border-radius:3mm;overflow:hidden;background:#fff;outline:.2mm dashed #9aa7b6;outline-offset:1.2mm;display:flex;flex-direction:column}
  .front .top{background:linear-gradient(160deg,#0d2a52,#16427c);color:#fff;padding:3mm 3mm 9mm;text-align:center}
  .front .top img{height:9mm;display:block;margin:0 auto 1.2mm;padding:.8mm 1.2mm;background:#fff;border-radius:1.6mm}
  .front .co{font-weight:800;font-size:3.6mm;letter-spacing:.3mm}
  .front .co small{display:block;font-weight:500;font-size:2.3mm;letter-spacing:.1mm;opacity:.85}
  .front .rule{height:1.2mm;background:#f2b705}
  .photo{width:24mm;height:29mm;margin:-7mm auto 0;border:.8mm solid #fff;border-radius:2mm;background:#dfe6ef;box-shadow:0 .5mm 1.5mm rgba(0,0,0,.25);overflow:hidden;display:grid;place-items:center;font-weight:800;font-size:8mm;color:#16427c}
  .photo img{width:100%;height:100%;object-fit:cover}
  .who{text-align:center;padding:2mm 2.5mm 0}
  .who .name{font-weight:800;font-size:3.7mm;line-height:1.15;text-transform:uppercase}
  .who .role{margin-top:.8mm;font-size:2.7mm;color:#16427c;font-weight:600}
  .idno{margin:2mm auto 0;display:inline-block;padding:.8mm 2.5mm;border-radius:1mm;background:#f4f7fb;border:.2mm solid #d5dee9;font-size:2.7mm}
  .idno b{font-size:3mm;letter-spacing:.2mm}
  .front .foot{margin-top:auto;background:#0d2a52;color:#f2b705;text-align:center;font-weight:800;font-size:2.8mm;letter-spacing:.8mm;padding:1.6mm 0}
  .back{padding:3mm 3mm 0;font-size:2.45mm}
  .back h3{margin:0 0 1.5mm;font-size:2.9mm;color:#0d2a52;text-align:center;letter-spacing:.3mm}
  .back dl{display:grid;grid-template-columns:auto 1fr;gap:.9mm 2mm;margin:0}
  .back dt{color:#5b6b7d}
  .back dd{margin:0;font-weight:600;word-break:break-word}
  .back .note{margin-top:2mm;padding-top:1.5mm;border-top:.2mm solid #d5dee9;font-size:2.15mm;color:#435366;line-height:1.35;text-align:center}
  .back .sign{margin-top:auto;display:flex;flex-direction:column;align-items:center;font-size:2.2mm;color:#435366;padding-bottom:1mm}
  .back .sign span{width:30mm;border-top:.2mm solid #1d2633;margin-bottom:.6mm}
  .back .barcode{display:block;width:44mm;height:7mm;margin:1.5mm auto 0;fill:#1d2633}
  .back .code{text-align:center;font-size:2.2mm;letter-spacing:.6mm}
  .back .strip{margin:2mm -3mm 0;height:1.2mm;background:#f2b705}
  @media print{body{background:#fff}.toolbar{display:none}.sheet{padding:0}}
`;

/** One card pair (front + back) as HTML. */
export function idCardHtml(card, { logoUrl = '', issued, validUntil } = {}) {
  const id = card.employee_id || card.short_name || '';
  const photo = card.avatar ? `<img src="${esc(card.avatar)}" alt="">` : esc(initialsOf(card.name));
  const row = (label, value) => (value ? `<dt>${esc(label)}</dt><dd>${esc(value)}</dd>` : '');
  return `<div class="pair">
  <section class="card front">
    <div class="top">${logoUrl ? `<img src="${esc(logoUrl)}" alt="">` : ''}<div class="co">${esc(COMPANY.name)}<small>${esc(COMPANY.subtitle)}</small></div></div>
    <div class="rule"></div>
    <div class="photo">${photo}</div>
    <div class="who"><div class="name">${esc(card.name)}</div><div class="role">${esc(card.designation || 'Staff')}</div>
      <div class="idno">ID No. <b>${esc(id || '—')}</b></div></div>
    <div class="foot">STAFF ID CARD</div>
  </section>
  <section class="card back">
    <h3>${esc(COMPANY.legalName)}</h3>
    <dl>
      ${row('ID No.', id)}${row('Short name', card.short_name)}${row('Phone', card.phone)}${row('Blood group', card.blood_group)}
      ${row('Joined', formatDate(card.join_date))}${row('Issued', formatDate(card.issued_on || issued))}${row('Valid until', formatDate(card.valid_until || validUntil))}
      ${row('Emergency', card.emergency_contact)}
    </dl>
    <div class="note">This card is the property of ${esc(COMPANY.legalName)} and must be shown on request. If found, please return to:<br>${esc(COMPANY.address)}<br>${esc(COMPANY.phones.split(',')[0])}</div>
    ${code39Svg(id)}${code39Svg(id) ? `<div class="code">${esc(String(id).toUpperCase())}</div>` : ''}
    <div class="sign"><span></span>${esc(COMPANY.signatory.name)} · ${esc(COMPANY.signatory.title)}</div>
    <div class="strip"></div>
  </section>
</div>`;
}

/** Full printable document for the cards. */
export function idCardsDocument(cards, { logoUrl = '', issued = new Date().toISOString().slice(0, 10), validUntil } = {}) {
  const until = validUntil || addYear(issued);
  // A card issued by the administrator keeps its own dates (card.issued_on / valid_until).
  const title = cards.length === 1 ? `ID card - ${cards[0].name}` : `Staff ID cards (${cards.length})`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${ID_CARD_CSS}</style></head><body>`
    + '<div class="toolbar"><button onclick="window.print()">Print / Save as PDF</button></div>'
    + `<main class="sheet">${cards.map(card => idCardHtml(card, { logoUrl, issued, validUntil: until })).join('')}</main></body></html>`;
}

export function printIdCards(cards, options = {}) {
  if (!cards.length) throw new Error('Choose at least one staff member.');
  const win = window.open('', '_blank', 'width=900,height=900');
  if (!win) throw new Error('Allow pop-ups for this site to save the ID cards.');
  win.document.open();
  win.document.write(idCardsDocument(cards, { logoUrl: new URL('/tsg-mark.png', window.location.href).href, ...options }));
  win.document.close();
  setTimeout(() => { try { win.focus(); win.print(); } catch { /* the toolbar still offers printing */ } }, 700);
  return win;
}

export { addYear as idCardValidUntil };
