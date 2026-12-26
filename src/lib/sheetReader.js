// Reads .xlsx and .csv files in the browser, without dependencies.
// readSpreadsheet(file) -> [{ name, rows: [[cell, ...], ...], copies }]
// copies: 'row,column' -> 'down' | 'across' for cells filled from a merged cell.
// Cells are strings, numbers, booleans, or 'YYYY-MM-DD' strings for date cells.

const decoder = new TextDecoder();

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot open .xlsx files. Use a current Chrome, Edge, Safari or Firefox, or save the sheet as CSV.');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Minimal ZIP reader: returns read(name) -> text | null.
function openZip(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error('This file is not a valid .xlsx workbook. Old .xls files must be saved as .xlsx (Excel: File → Save As → Excel Workbook) or CSV first.');
  const count = view.getUint16(end + 10, true);
  let p = view.getUint32(end + 16, true);
  const entries = new Map();
  for (let n = 0; n < count && p + 46 <= bytes.length; n += 1) {
    if (view.getUint32(p, true) !== 0x02014b50) break;
    const method = view.getUint16(p + 10, true);
    const size = view.getUint32(p + 20, true);
    const nameLength = view.getUint16(p + 28, true);
    const extraLength = view.getUint16(p + 30, true);
    const commentLength = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLength)).replace(/^\/+/, '');
    entries.set(name.toLowerCase(), { method, size, local });
    p += 46 + nameLength + extraLength + commentLength;
  }
  return async name => {
    const entry = entries.get(String(name).replace(/^\/+/, '').toLowerCase());
    if (!entry) return null;
    const start = entry.local + 30 + view.getUint16(entry.local + 26, true) + view.getUint16(entry.local + 28, true);
    const data = bytes.subarray(start, start + entry.size);
    if (entry.method === 0) return decoder.decode(data);
    if (entry.method === 8) return decoder.decode(await inflateRaw(data));
    throw new Error('This workbook uses an unsupported compression method. Save it again in Excel and retry.');
  };
}

const parseXml = text => new DOMParser().parseFromString(text, 'application/xml');
const tags = (node, name) => Array.from(node.getElementsByTagNameNS('*', name));
const attr = (node, name) => node.getAttribute(name) ?? node.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', name.replace(/^r:/, ''));

// Built-in number formats that show dates.
const DATE_FORMAT_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
function isDateFormat(code) {
  const plain = String(code).replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
  return /[dy]/i.test(plain) || (/m/i.test(plain) && !/[hs]/i.test(plain));
}

function columnIndex(ref) {
  const letters = String(ref).match(/^[A-Z]+/i)?.[0]?.toUpperCase();
  if (!letters) return -1;
  let index = 0;
  for (const ch of letters) index = index * 26 + (ch.charCodeAt(0) - 64);
  return index - 1;
}

export function serialToIsoDate(serial, date1904 = false) {
  const days = Math.floor(Number(serial)) + (date1904 ? 1462 : 0);
  if (!Number.isFinite(days) || days < 1 || days > 2958465) return null;
  return new Date(Date.UTC(1899, 11, 30) + days * 86400000).toISOString().slice(0, 10);
}

const textOf = node => tags(node, 't').filter(t => t.parentNode?.localName !== 'rPh').map(t => t.textContent).join('');

async function readXlsx(buffer) {
  const read = openZip(buffer);
  const workbookText = await read('xl/workbook.xml');
  if (!workbookText) throw new Error('This file has no workbook inside. Save it as .xlsx or CSV and try again.');
  const workbook = parseXml(workbookText);
  const date1904 = tags(workbook, 'workbookPr').some(node => /^(1|true)$/i.test(node.getAttribute('date1904') || ''));

  const rels = new Map();
  const relsText = await read('xl/_rels/workbook.xml.rels');
  if (relsText) for (const rel of tags(parseXml(relsText), 'Relationship')) {
    const target = rel.getAttribute('Target') || '';
    rels.set(rel.getAttribute('Id'), target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`);
  }

  const shared = [];
  const sharedText = await read('xl/sharedStrings.xml');
  if (sharedText) for (const si of tags(parseXml(sharedText), 'si')) shared.push(textOf(si));

  const dateStyles = new Set();
  const stylesText = await read('xl/styles.xml');
  if (stylesText) {
    const styles = parseXml(stylesText);
    const custom = new Map(tags(styles, 'numFmt').map(node => [Number(node.getAttribute('numFmtId')), node.getAttribute('formatCode') || '']));
    const cellXfs = tags(styles, 'cellXfs')[0];
    if (cellXfs) Array.from(cellXfs.children).filter(node => node.localName === 'xf').forEach((xf, index) => {
      const id = Number(xf.getAttribute('numFmtId') || 0);
      if (DATE_FORMAT_IDS.has(id) || (custom.has(id) && isDateFormat(custom.get(id)))) dateStyles.add(index);
    });
  }

  const sheets = [];
  for (const [position, sheetNode] of tags(workbook, 'sheet').entries()) {
    if (/hidden/i.test(sheetNode.getAttribute('state') || '')) continue;
    const path = rels.get(attr(sheetNode, 'r:id')) || `xl/worksheets/sheet${position + 1}.xml`;
    const text = await read(path);
    if (!text) continue;
    const rows = [];
    const sheetXml = parseXml(text);
    for (const rowNode of tags(sheetXml, 'row')) {
      const rowIndex = Number(rowNode.getAttribute('r') || rows.length + 1) - 1;
      const row = [];
      let next = 0;
      for (const c of Array.from(rowNode.children).filter(node => node.localName === 'c')) {
        const ref = c.getAttribute('r');
        const col = ref ? columnIndex(ref) : next;
        next = col + 1;
        const type = c.getAttribute('t') || 'n';
        const v = tags(c, 'v')[0]?.textContent;
        let value = null;
        if (type === 's') value = v != null ? shared[Number(v)] ?? '' : null;
        else if (type === 'inlineStr') value = textOf(c);
        else if (type === 'b') value = v === '1';
        else if (type === 'str' || type === 'e' || type === 'd') value = v ?? null;
        else if (v != null && v !== '') {
          const number = Number(v);
          value = dateStyles.has(Number(c.getAttribute('s') || 0)) ? (serialToIsoDate(number, date1904) ?? number) : number;
        }
        if (typeof value === 'string') value = value.trim();
        if (value !== null && value !== '') row[col] = value;
      }
      if (row.length) rows[rowIndex] = Array.from(row, cell => cell ?? null);
    }
    const dense = Array.from(rows, row => row ?? []);
    const copies = new Map();
    // Merged cells keep their value only in the top-left cell: copy it across the range.
    for (const merge of tags(sheetXml, 'mergeCell')) {
      const [from, to] = String(merge.getAttribute('ref') || '').split(':');
      const r1 = Number(from?.match(/\d+/)?.[0]) - 1;
      const r2 = Number(to?.match(/\d+/)?.[0]) - 1;
      const c1 = columnIndex(from || '');
      const c2 = columnIndex(to || '');
      if (!(r1 >= 0 && r2 >= r1 && c1 >= 0 && c2 >= c1) || r2 - r1 > 5000) continue;
      const value = dense[r1]?.[c1];
      if (value == null || value === '') continue;
      for (let r = r1; r <= r2; r += 1) {
        dense[r] = dense[r] || [];
        for (let c = c1; c <= c2; c += 1) if (dense[r][c] == null || dense[r][c] === '') { dense[r][c] = value; copies.set(`${r},${c}`, c === c1 ? 'down' : 'across'); }
        dense[r] = Array.from(dense[r], cell => cell ?? null);
      }
    }
    sheets.push({ name: sheetNode.getAttribute('name') || `Sheet ${position + 1}`, rows: dense, copies });
  }
  if (!sheets.length) throw new Error('No visible sheets with data were found in this workbook.');
  return sheets;
}

export function parseCsv(text) {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] || '';
  const delimiter = [',', ';', '\t'].map(d => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) { row.push(field.trim()); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i += 1;
      row.push(field.trim()); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field || row.length) { row.push(field.trim()); rows.push(row); }
  return rows.map(r => r.map(cell => (cell === '' ? null : cell)));
}

export async function readSpreadsheet(file) {
  const name = String(file?.name || '').toLowerCase();
  if (/\.(csv|tsv|txt)$/.test(name)) return [{ name: file.name.replace(/\.[^.]+$/, ''), rows: parseCsv(await file.text()) }];
  if (/\.xls$/.test(name)) throw new Error('Old .xls files cannot be read. Open the file in Excel and use File → Save As → Excel Workbook (.xlsx), then upload that.');
  return readXlsx(await file.arrayBuffer());
}

const filledCell = cell => cell != null && cell !== '';
// A heading cell: text that is not a date or a number.
const isLabel = cell => typeof cell === 'string' && !/^\d{4}-\d{2}-\d{2}$/.test(cell) && !/^[\d.,\s()-]+$/.test(cell);

// The row (among the first 20) that most looks like a header: the most different
// text cells. A merged title ("TSG POWER ENGINEERING" across the sheet) counts
// once, so it never wins over the real column headings.
export function guessHeaderRow(rows) {
  let best = 0;
  let bestScore = -1;
  rows.slice(0, 20).forEach((row, index) => {
    const filled = (row || []).filter(filledCell);
    const labels = new Set(filled.filter(isLabel).map(cell => cell.toLowerCase()));
    const score = labels.size * 2 - (filled.length - filled.filter(isLabel).length);
    if (labels.size >= 2 && score > bestScore) { best = index; bestScore = score; }
  });
  // Two-row headings: a merged group heading above ("Amount received") and its
  // parts below ("Cash", "Bank"). Start at the upper row.
  if (best > 0 && headerDepth(rows, best - 1) === 2) return best - 1;
  return best;
}

/**
 * How many rows the header takes: 2 when a merged group heading ("Amount
 * received" over two columns) has its parts ("Cash", "Bank") in the row below.
 */
export function headerDepth(rows, header) {
  const top = rows[header] || [];
  const next = rows[header + 1] || [];
  const filled = next.filter(filledCell);
  if (filled.length < 2 || !filled.every(isLabel) || top.filter(filledCell).length < 2) return 1;
  const grouped = top.some((value, i) => i > 0 && filledCell(value) && value === top[i - 1] && filledCell(next[i]) && next[i] !== value);
  return grouped ? 2 : 1;
}

/** Column names for a header row ("Amount received Cash" for two-row headings) and the first data row. */
export function headerColumns(rows, header) {
  const depth = headerDepth(rows, header);
  const top = rows[header] || [];
  const sub = depth === 2 ? rows[header + 1] || [] : [];
  const width = Math.max(top.length, sub.length, ...rows.slice(header + depth, header + depth + 50).map(row => row?.length || 0));
  const text = value => (value == null ? '' : String(value));
  const names = Array.from({ length: width }, (_, i) => {
    const parent = text(top[i]);
    const child = text(sub[i]);
    return child && child !== parent ? (parent ? `${parent} ${child}` : child) : parent;
  });
  return { names, start: header + depth, depth };
}
