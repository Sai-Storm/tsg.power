// Test helpers: read the store-only .xlsx ZIP that src/excel.js writes, and a
// fake browser window that captures the HTML a printable document writes.
import { registerHooks } from 'node:module';

// print.js imports a React dialog (.jsx) that Node cannot load: replace it with a stub.
registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('/components/AskDialog.jsx')) {
      return { format: 'module', shortCircuit: true, source: 'export const alertDialog = (message) => { globalThis.__alerts.push(message); };' };
    }
    return nextLoad(url, context);
  },
});
globalThis.__alerts = [];

const decoder = new TextDecoder();

function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) {
    c ^= byte;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** Unzip a store-only ZIP: { name: text }. Checks every CRC and the central directory. */
export async function unzip(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const endAt = bytes.length - 22;
  if (view.getUint32(endAt, true) !== 0x06054b50) throw new Error('missing end of central directory');
  const count = view.getUint16(endAt + 10, true);
  let at = view.getUint32(endAt + 16, true);
  const files = {};
  for (let i = 0; i < count; i += 1) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error(`bad central entry ${i}`);
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    if (view.getUint32(local, true) !== 0x04034b50) throw new Error(`bad local header for ${name}`);
    const start = local + 30 + view.getUint16(local + 26, true);
    const data = bytes.subarray(start, start + size);
    if (crc32(data) !== crc) throw new Error(`CRC mismatch in ${name}`);
    files[name] = decoder.decode(data);
    at += 46 + nameLength;
  }
  return files;
}

/** Sheet names in workbook order. */
export const sheetNames = files => [...files['xl/workbook.xml'].matchAll(/<sheet name="([^"]*)"/g)].map(m => m[1]
  .replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"'));

/** Cell values of one worksheet: { A1: value } (numbers as numbers, formulas as '=SUM(...)'). */
export function cells(sheetXml) {
  const out = {};
  for (const m of sheetXml.matchAll(/<c r="([A-Z]+\d+)"[^>]*?(?:\/>|>(.*?)<\/c>)/g)) {
    const [, ref, inner = ''] = m;
    const formula = inner.match(/<f>(.*?)<\/f>/);
    const text = inner.match(/<t[^>]*>(.*?)<\/t>/s);
    const value = inner.match(/<v>(.*?)<\/v>/);
    out[ref] = formula ? `=${formula[1]}` : text ? text[1].replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>') : value ? Number(value[1]) : null;
    if (formula && value) out[`${ref}:value`] = Number(value[1]);
  }
  return out;
}

/** Fake window: window.open returns a window whose document captures the HTML. */
export function fakeBrowser({ blockPopups = false } = {}) {
  const opened = [];
  globalThis.window = {
    location: { href: 'https://erp.example.test/salary' },
    open(url, target, features) {
      if (blockPopups) return null;
      const win = {
        features, html: '', printed: 0,
        document: { images: [], open() {}, write(text) { win.html += text; }, close() {} },
        focus() {}, print() { win.printed += 1; },
      };
      opened.push(win);
      return win;
    },
  };
  return opened;
}
