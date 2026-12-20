// Turns the ID card HTML into a PDF file in the browser, so Download saves the
// card directly instead of opening the print dialog. Each card is drawn as a
// sharp picture (500 dpi) and placed at its real size on an A4 page.
import { saveBlob } from './filePreview.js';

const MM = 72 / 25.4;            // PDF points per millimetre
const A4 = { width: 210, height: 297 };
const PAIRS_PER_PAGE = 4;
const DPI = 500;

const bytesOf = text => new TextEncoder().encode(text);

/**
 * A small PDF with JPEG pictures. pages = [[{ jpeg, pixelWidth, pixelHeight, x, y, width, height }]],
 * positions in mm from the top left of an A4 page.
 */
export function buildPdf(pages, title = 'TSG') {
  const parts = [];
  const offsets = [];
  let length = 0;
  const push = chunk => { const data = typeof chunk === 'string' ? bytesOf(chunk) : chunk; parts.push(data); length += data.length; };
  const object = (id, ...chunks) => { offsets[id] = length; push(`${id} 0 obj\n`); chunks.forEach(push); push('\nendobj\n'); };
  // PDF text strings: UTF-16 in hexadecimal, so any language works.
  const text = value => `<FEFF${[...Array(value.length)].map((_, i) => value.charCodeAt(i).toString(16).padStart(4, '0')).join('')}>`;

  let next = 4;
  const plan = pages.map(images => ({ page: next++, content: next++, images: images.map(image => ({ ...image, id: next++ })) }));
  push('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  object(1, '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /DisplayDocTitle true >> >>');
  object(2, `<< /Type /Pages /Count ${plan.length} /Kids [${plan.map(p => `${p.page} 0 R`).join(' ')}] >>`);
  object(3, `<< /Title ${text(title)} /Producer (TSG Power ERP) >>`);
  for (const { page, content, images } of plan) {
    const draw = images.map(i => `q ${(i.width * MM).toFixed(2)} 0 0 ${(i.height * MM).toFixed(2)} ${(i.x * MM).toFixed(2)} ${((A4.height - i.y - i.height) * MM).toFixed(2)} cm /I${i.id} Do Q`).join('\n');
    object(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${(A4.width * MM).toFixed(2)} ${(A4.height * MM).toFixed(2)}] /Contents ${content} 0 R /Resources << /XObject << ${images.map(i => `/I${i.id} ${i.id} 0 R`).join(' ')} >> >> >>`);
    object(content, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    for (const i of images) {
      object(i.id, `<< /Type /XObject /Subtype /Image /Width ${i.pixelWidth} /Height ${i.pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${i.jpeg.length} >>\nstream\n`, i.jpeg, '\nendstream');
    }
  }
  const xref = length;
  push(`xref\n0 ${next}\n0000000000 65535 f \n${offsets.slice(1).map(at => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`);
  push(`trailer\n<< /Size ${next} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

const asDataUrl = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(new Error('Could not read a picture on the card.'));
  reader.readAsDataURL(blob);
});

// A picture inside an SVG may not load anything from outside: put the logo and the photo into it.
async function inlineImages(element) {
  await Promise.all([...element.querySelectorAll('img')].map(async image => {
    const source = image.getAttribute('src') || '';
    if (source.startsWith('data:')) return;
    const response = await fetch(source);
    if (!response.ok) throw new Error('Could not load a picture on the card.');
    image.setAttribute('src', await asDataUrl(await response.blob()));
  }));
}

async function drawPair(pair, css, size) {
  await inlineImages(pair);
  const width = size.width * 96 / 25.4;
  const height = size.height * 96 / 25.4;
  const scale = DPI / 96;
  const pixelWidth = Math.round(width * scale);
  const pixelHeight = Math.round(height * scale);
  const html = new XMLSerializer().serializeToString(pair);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${pixelWidth}" height="${pixelHeight}" viewBox="0 0 ${width} ${height}"><foreignObject width="${width}" height="${height}"><div xmlns="http://www.w3.org/1999/xhtml" class="card-root"><style>${css.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style>${html}</div></foreignObject></svg>`;
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = pixelWidth;
  canvas.height = pixelHeight;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, pixelWidth, pixelHeight);
  context.drawImage(image, 0, 0, pixelWidth, pixelHeight);
  const blob = await new Promise((resolve, reject) => { canvas.toBlob(result => (result ? resolve(result) : reject(new Error('Could not draw the card.'))), 'image/jpeg', 0.95); });
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), pixelWidth, pixelHeight };
}

/** html: the document from idCardsDocument(). size: one card pair in mm. */
export async function idCardsPdf(html, css, size, title) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const pages = [];
  for (const [index, pair] of [...doc.querySelectorAll('.pair')].entries()) {
    const picture = await drawPair(pair, css, size);
    if (index % PAIRS_PER_PAGE === 0) pages.push([]);
    pages.at(-1).push({ ...picture, ...size, x: (A4.width - size.width) / 2, y: 12 + (index % PAIRS_PER_PAGE) * (size.height + 8) });
  }
  return buildPdf(pages, title);
}

export async function saveIdCardsPdf({ html, css, size, title, filename }) {
  saveBlob(await idCardsPdf(html, css, size, title), filename);
}
