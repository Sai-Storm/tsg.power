import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Minus, Plus, X } from 'lucide-react';
import { ID_CARD_CSS, ID_CARD_SIZE } from '../lib/idCard.js';
import { printInWindow } from '../lib/filePreview.js';
import { previewRows, saveXlsx } from '../excel.js';
import './filePreview.css';

const MAX_ROWS = 200;
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
// Safari cannot print a frame on its own, nor draw a page into a picture reliably.
const isSafari = () => /^((?!chrome|chromium|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent) || /iP(hone|ad|od)/.test(navigator.userAgent);

/** A printable page in a frame, made smaller when the window is narrower than the paper
    (or larger, up to maxFit, when there is room). */
export function PageFrame({ html, title, pageWidth, zoom = 1, maxFit = 1, frameRef }) {
  const own = useRef(null);
  const ref = frameRef || own;
  const fit = () => {
    const frame = ref.current;
    const root = frame?.contentDocument?.documentElement;
    if (root && frame.clientWidth) root.style.zoom = String(Math.min(maxFit, frame.clientWidth / pageWidth) * zoom);
  };
  useLayoutEffect(fit, [zoom, pageWidth, html]);
  useEffect(() => {
    const observer = new ResizeObserver(fit);
    observer.observe(ref.current);
    return () => observer.disconnect();
  });
  return <iframe ref={ref} title={title} srcDoc={html} onLoad={fit} />;
}

/** The window itself: blue bar with the title, Download and Close. */
export function PreviewWindow({ title, icon: Icon = FileText, onDownload, downloading, onClose, tools, children, note }) {
  const download = useRef(null);
  useEffect(() => {
    const before = document.activeElement;
    download.current?.focus({ preventScroll: true });
    return () => before?.focus?.({ preventScroll: true });
  }, []);
  useEffect(() => {
    // Escape closes only the preview, not the dialog behind it.
    const onKey = event => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return <div className="modal-backdrop preview-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <section className="modal preview-window" role="dialog" aria-modal="true" aria-label={title}>
      <header className="preview-bar">
        <h2><Icon size={22} /><span>{title}</span></h2>
        {tools}
        <div className="preview-actions">
          {onDownload && <button ref={download} type="button" className="preview-download" disabled={downloading} onClick={onDownload}><Download size={17} />{downloading ? 'Preparing…' : 'Download'}</button>}
          <button type="button" className="preview-close" onClick={onClose}><X size={17} />Close</button>
        </div>
      </header>
      <div className="preview-body">{children}</div>
      {note && <p className="preview-note">{note}</p>}
    </section>
  </div>;
}

function ZoomTools({ zoom, setZoom }) {
  const step = by => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(zoom) + by))]);
  return <div className="preview-zoom" role="group" aria-label="Zoom">
    <button type="button" aria-label="Zoom out" disabled={zoom === ZOOMS[0]} onClick={() => step(-1)}><Minus size={16} /></button>
    <b>{Math.round(zoom * 100)}%</b>
    <button type="button" aria-label="Zoom in" disabled={zoom === ZOOMS.at(-1)} onClick={() => step(1)}><Plus size={16} /></button>
  </div>;
}

/** Staff ID card(s): Download saves the PDF file straight away. */
export function CardPreview({ item, notify, onClose }) {
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      if (isSafari()) { printInWindow(item.html); return; }
      const { saveIdCardsPdf } = await import('../lib/cardPdf.js');
      await saveIdCardsPdf({ html: item.html, css: ID_CARD_CSS, size: ID_CARD_SIZE, title: item.title, filename: item.filename });
      notify?.('ID card downloaded.');
    } catch (error) { notify?.(`Could not save the ID card: ${error.message}`, 'error'); }
    finally { setBusy(false); }
  };
  return <PreviewWindow title="ID Card Preview" onDownload={download} downloading={busy} onClose={onClose} tools={<ZoomTools zoom={zoom} setZoom={setZoom} />}>
    <PageFrame html={item.html} title="ID card preview" pageWidth={700} maxFit={1.6} zoom={zoom} />
  </PreviewWindow>;
}

/** Invoices, slips, reports…: Download opens the browser's "Save as PDF". */
function PagePreview({ item, notify, onClose }) {
  const [zoom, setZoom] = useState(1);
  const frame = useRef(null);
  const download = () => {
    try {
      if (isSafari()) { printInWindow(item.html); return; }
      // The browser suggests the page title as the file name.
      const before = document.title;
      document.title = item.title;
      const win = frame.current.contentWindow;
      win.addEventListener('afterprint', () => { document.title = before; }, { once: true });
      win.focus();
      win.print();
    } catch (error) { notify?.(error.message, 'error'); }
  };
  return <PreviewWindow title={item.title} onDownload={download} onClose={onClose} tools={<ZoomTools zoom={zoom} setZoom={setZoom} />}
    note="After Download, choose “Save as PDF” as the printer to keep a file, or your printer to print it.">
    <PageFrame html={item.html} title="Document preview" pageWidth={item.pageWidth} zoom={zoom} frameRef={frame} />
  </PreviewWindow>;
}

function ExcelPreview({ item, notify, onClose }) {
  const [index, setIndex] = useState(0);
  const sheet = item.sheets[index];
  const view = useMemo(() => previewRows(sheet, MAX_ROWS), [sheet]);
  const download = () => {
    try { saveXlsx(item.filename, item.sheets); notify?.('Excel file downloaded.'); } catch (error) { notify?.(error.message, 'error'); }
  };
  const kind = i => (sheet.columns[i].type === 'number' ? 'num' : sheet.columns[i].type === 'date' ? 'date' : undefined);
  return <PreviewWindow title={item.title} icon={FileSpreadsheet} onDownload={download} onClose={onClose}
    note={sheet.rows.length > MAX_ROWS ? `Showing the first ${MAX_ROWS} of ${sheet.rows.length.toLocaleString('en-US')} rows. The downloaded file has all of them.` : null}>
    <div className="preview-sheet" tabIndex={0} aria-label={sheet.name}>
      {sheet.title && <h3>{sheet.title}</h3>}
      {sheet.subtitle && <p>{sheet.subtitle}</p>}
      <table>
        <thead><tr>{sheet.columns.map((column, i) => <th key={i}>{column.header}</th>)}</tr></thead>
        <tbody>
          {view.rows.map((row, r) => <tr key={r}>{row.map((value, i) => <td key={i} className={kind(i)}>{value}</td>)}</tr>)}
          {!view.rows.length && <tr><td className="preview-empty" colSpan={sheet.columns.length}>{item.sheets.length > 1 || sheet.title ? 'No rows on this sheet.' : 'Empty sheet with the column headers.'}</td></tr>}
        </tbody>
        {view.totals && <tfoot><tr>{view.totals.map((value, i) => <td key={i} className={i ? kind(i) : undefined}>{value}</td>)}</tr></tfoot>}
      </table>
    </div>
    {item.sheets.length > 1 && <div className="preview-tabs" role="tablist" aria-label="Sheets">
      {item.sheets.map((each, i) => <button key={i} type="button" role="tab" aria-selected={i === index} className={i === index ? 'active' : ''} onClick={() => setIndex(i)}>{each.name}</button>)}
    </div>}
  </PreviewWindow>;
}

export default function FilePreview({ item, notify, onClose }) {
  const View = { cards: CardPreview, page: PagePreview, excel: ExcelPreview }[item.kind];
  return <View item={item} notify={notify} onClose={onClose} />;
}
