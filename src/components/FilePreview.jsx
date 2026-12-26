import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Minus, Plus, X } from 'lucide-react';
import { ID_CARD_CSS, ID_CARD_SIZE } from '../lib/idCard.js';
import { printInWindow } from '../lib/filePreview.js';
import { previewRows, saveXlsx } from '../excel.js';
import './filePreview.css';

const MAX_ROWS = 200;
// "2026-12" reads as "December 2026" in a choice list.
const pickLabel = value => (/^\d{4}-\d{2}$/.test(value)
  ? new Date(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, 1).toLocaleString('en-US', { month: 'long', year: 'numeric' })
  : value);
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
// Safari cannot print a frame on its own, nor draw a page into a picture reliably.
const isSafari = () => /^((?!chrome|chromium|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent) || /iP(hone|ad|od)/.test(navigator.userAgent);

/** A printable page in a frame, made smaller when the window is narrower than the paper
    (or larger, up to maxFit, when there is room). */
export function PageFrame({ html, title, pageWidth, zoom = 1, maxFit = 1, frameRef, onLoad }) {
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
  return <iframe ref={ref} title={title} srcDoc={html} onLoad={() => { fit(); onLoad?.(); }} />;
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

// The places to sign on a page ("Customer Acceptance", "Prepared by"...).
const signRoles = html => (/data-sign-role=/.test(html || '')
  ? [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('[data-sign-role]')].map(node => node.textContent.trim())
  : []);
const SIGN_KEY = 'tsg-pdf-signers';
const rememberedSigners = () => { try { return JSON.parse(localStorage.getItem(SIGN_KEY) || '{}') || {}; } catch { return {}; } };

/** Name and position under each signature line: typed here, or left empty to write by hand. */
function SignerFields({ roles, signers, setSigner }) {
  return <div className="preview-signers" role="group" aria-label="Names under the signatures">
    <span className="preview-signers-hint">Names under the signatures (optional — leave empty to write by hand after printing)</span>
    {roles.map((role, index) => <fieldset key={index} className="preview-signer">
      <legend>{role}</legend>
      <input aria-label={`${role}: name`} placeholder="Name" value={signers[index]?.name || ''} onChange={e => setSigner(index, 'name', e.target.value)} />
      <input aria-label={`${role}: position`} placeholder="Position" value={signers[index]?.title || ''} onChange={e => setSigner(index, 'title', e.target.value)} />
    </fieldset>)}
  </div>;
}

/** Invoices, slips, reports…: Download opens the browser's "Save as PDF". */
function PagePreview({ item, notify, onClose }) {
  const [zoom, setZoom] = useState(1);
  const frame = useRef(null);
  const roles = useMemo(() => signRoles(item.html), [item.html]);
  // The last name typed for a role ("Customer Acceptance"...) is offered again next time.
  const [signers, setSigners] = useState(() => { const saved = rememberedSigners(); return roles.map(role => saved[role] || { name: '', title: '' }); });
  const setSigner = (index, key, value) => setSigners(old => {
    const next = roles.map((_, i) => ({ name: '', title: '', ...old[i], ...(i === index ? { [key]: value } : {}) }));
    try { localStorage.setItem(SIGN_KEY, JSON.stringify({ ...rememberedSigners(), [roles[index]]: next[index] })); } catch { /* private mode */ }
    return next;
  });
  const showSigners = () => {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    signers.forEach((signer, index) => {
      doc.querySelectorAll(`[data-sign-name="${index}"]`).forEach(node => { node.textContent = signer?.name || ''; });
      doc.querySelectorAll(`[data-sign-title="${index}"]`).forEach(node => { node.textContent = signer?.title || ''; });
    });
  };
  useEffect(showSigners, [signers]);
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
    {roles.length > 0 && <SignerFields roles={roles} signers={signers} setSigner={setSigner} />}
    <PageFrame html={item.html} title="Document preview" pageWidth={item.pageWidth} zoom={zoom} frameRef={frame} onLoad={showSigners} />
  </PreviewWindow>;
}

function ExcelPreview({ item, notify, onClose }) {
  const [index, setIndex] = useState(0);
  // A sheet with "pick" columns (e.g. Month and Bank) gets a drop-down for each:
  // choose a value to see only its rows. The downloaded file keeps every row.
  const [picked, setPicked] = useState({});
  const whole = item.sheets[index];
  const picks = useMemo(() => (whole.pick || []).map(column => ({ column, header: whole.columns[column].header,
    options: [...new Set(whole.rows.map(row => String(row[column] ?? '')))].filter(Boolean).sort() })), [whole]);
  const sheet = useMemo(() => (picks.length
    ? { ...whole, rows: whole.rows.filter(row => picks.every(({ column }) => !picked[column] || String(row[column] ?? '') === picked[column])) }
    : whole), [whole, picks, picked]);
  const view = useMemo(() => previewRows(sheet, MAX_ROWS), [sheet]);
  const openSheet = i => { setIndex(i); setPicked({}); };
  const download = () => {
    // A stored file downloads as it is; a made one is built from its sheets.
    if (item.download) { item.download(); return; }
    try { saveXlsx(item.filename, item.sheets); notify?.('Excel file downloaded.'); } catch (error) { notify?.(error.message, 'error'); }
  };
  const kind = i => (sheet.columns[i].type === 'number' ? 'num' : sheet.columns[i].type === 'date' ? 'date' : undefined);
  return <PreviewWindow title={item.title} icon={FileSpreadsheet} onDownload={download} onClose={onClose}
    note={sheet.rows.length > MAX_ROWS ? `Showing the first ${MAX_ROWS} of ${sheet.rows.length.toLocaleString('en-US')} rows. The downloaded file has all of them.` : null}>
    <div className="preview-sheet" tabIndex={0} aria-label={sheet.name}>
      {sheet.title && <h3 translate="no">{sheet.title}</h3>}
      {sheet.subtitle && <p translate="no">{sheet.subtitle}</p>}
      {picks.length > 0 && <div className="preview-picks" data-no-float role="group" aria-label="Choose what to show">
        {picks.map(({ column, header, options }) => <label key={column}><span>{header}</span>
          <select value={picked[column] || ''} onChange={event => setPicked(old => ({ ...old, [column]: event.target.value }))} aria-label={header}>
            <option value="">All</option>{options.map(option => <option key={option} value={option}>{pickLabel(option)}</option>)}
          </select></label>)}
        <span className="preview-pick-count">{sheet.rows.length.toLocaleString('en-US')} {sheet.rows.length === 1 ? 'entry' : 'entries'}</span>
      </div>}
      <table translate="no">
        <thead><tr>{sheet.columns.map((column, i) => <th key={i}>{column.header}</th>)}</tr></thead>
        <tbody>
          {view.rows.map((row, r) => <tr key={r}>{row.map((value, i) => <td key={i} className={kind(i) || (String(value).length <= 10 ? 'short' : undefined)}>{value}</td>)}</tr>)}
          {!view.rows.length && <tr><td className="preview-empty" colSpan={sheet.columns.length}>{picks.length && whole.rows.length ? 'Nothing for this choice.' : item.sheets.length > 1 || sheet.title ? 'No rows on this sheet.' : 'Empty sheet with the column headers.'}</td></tr>}
        </tbody>
        {view.totals && <tfoot><tr>{view.totals.map((value, i) => <td key={i} className={i ? kind(i) : undefined}>{value}</td>)}</tr></tfoot>}
      </table>
    </div>
    {item.sheets.length > 1 && <div className="preview-tabs" translate="no" role="tablist" aria-label="Sheets">
      {item.sheets.map((each, i) => <button key={i} type="button" role="tab" aria-selected={i === index} className={i === index ? 'active' : ''} onClick={() => openSheet(i)}>{each.name}</button>)}
    </div>}
  </PreviewWindow>;
}

export default function FilePreview({ item, notify, onClose }) {
  const View = { cards: CardPreview, page: PagePreview, excel: ExcelPreview }[item.kind];
  return <View item={item} notify={notify} onClose={onClose} />;
}
