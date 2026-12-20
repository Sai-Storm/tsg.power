// Every PDF and Excel export is shown in a preview window first, with Download
// and Close (components/FilePreview.jsx). The window registers itself here, so
// the export code stays free of React and can be unit tested.
//
// item = { kind: 'page',  title, html, pageWidth }        letterhead documents and reports
//      | { kind: 'cards', title, html, cards, filename }  staff ID cards
//      | { kind: 'excel', title, sheets, filename }       workbooks

let host = null;

/** Called by the preview window; returns a function that removes it. */
export function setPreviewHost(open) {
  host = open;
  return () => { if (host === open) host = null; };
}

/** Shows the preview. False when there is no window to show it in. */
export function showPreview(item) {
  if (!host) return false;
  host(item);
  return true;
}

/** Saves a file made in the browser. */
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const safeFileName = name => String(name || 'TSG').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'TSG';

/** Prints once every picture has loaded. */
export function schedulePrint(win) {
  let printed = false;
  const run = () => { if (printed) return; printed = true; try { win.focus(); win.print(); } catch { /* the toolbar still offers printing */ } };
  const pending = Array.from(win.document.images || []).filter(image => !image.complete);
  if (!pending.length) { setTimeout(run, 300); return; }
  let remaining = pending.length;
  const settle = () => { remaining -= 1; if (remaining <= 0) setTimeout(run, 200); };
  pending.forEach(image => { image.addEventListener('load', settle, { once: true }); image.addEventListener('error', settle, { once: true }); });
  setTimeout(run, 3000);
}

const TOOLBAR = '<div class="toolbar"><button onclick="window.print()">Print / Save as PDF</button></div>';

/** Opens the document in its own window and starts printing (Save as PDF). */
export function printInWindow(html, { width = 920 } = {}) {
  const win = window.open('', '_blank', `width=${width},height=900`);
  if (!win) throw new Error('Allow pop-ups for this site to save the PDF.');
  win.document.open();
  win.document.write(html.replace('<body>', `<body>${TOOLBAR}`));
  win.document.close();
  schedulePrint(win);
  return win;
}
