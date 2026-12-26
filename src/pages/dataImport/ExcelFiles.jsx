import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Eye, FileSpreadsheet, Lock, Search, Trash2, Upload } from 'lucide-react';
import { createArchivedDocument, deleteArchivedDocument, listArchivedDocuments, resolveArchiveUrl, uploadArchiveFile } from '../../api/client.js';
import { confirmDialog } from '../../components/AskDialog.jsx';
import { showPreview } from '../../lib/filePreview.js';
import { guessHeaderRow, headerColumns, readSpreadsheet } from '../../lib/sheetReader.js';
import { MAX_FILE_MB, MODULE_LABELS, fileSize, openArchived, shortDate } from './shared.js';

// Old Excel files kept in the ERP's private archive (Finance and Admin only).
// Each one opens inside the ERP, and its rows can be sent to Historical records
// of a module, where they arrive already pasted into the table.

const CATEGORY = 'Excel file';
const isSheet = doc => doc.category === CATEGORY || doc.category === 'Excel import' || /\.(xlsx|xlsm|csv)$/i.test(doc.file_name || '');
const letters = n => { let s = ''; for (let i = n + 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };

async function readArchived(doc) {
  const url = await resolveArchiveUrl(doc);
  const response = await fetch(url);
  if (!response.ok) throw new Error('This file could not be downloaded.');
  const blob = await response.blob();
  return readSpreadsheet(new File([blob], doc.file_name || 'file.xlsx', { type: blob.type }));
}

// The sheet as rows of text, from its column names on (two-row headings joined), ready to paste.
const toTsv = rows => {
  if (!rows.length) return '';
  const { names, start } = headerColumns(rows, guessHeaderRow(rows));
  return [names, ...rows.slice(start)]
    .filter(row => (row || []).some(cell => cell != null && cell !== ''))
    .map(row => row.map(cell => String(cell ?? '').replace(/[\t\n\r]+/g, ' ')).join('\t')).join('\n');
};

export default function ExcelFiles({ modules, isAdmin, notify }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const [files, setFiles] = useState([]);
  const [module, setModule] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState('');
  const [busy, setBusy] = useState('');
  const [search, setSearch] = useState('');
  const docs = useQuery({ queryKey: ['archived-documents'], queryFn: listArchivedDocuments, staleTime: 20_000 });

  const pick = list => {
    const picked = Array.from(list || []);
    const allowed = picked.filter(file => /\.(xlsx|xlsm|csv)$/i.test(file.name) && file.size <= MAX_FILE_MB * 1048576);
    if (allowed.length < picked.length) notify?.(`Only .xlsx and .csv files up to ${MAX_FILE_MB} MB can be stored here (save old .xls files as .xlsx first). ${picked.length - allowed.length} left out.`, 'info');
    setFiles(allowed);
  };

  const save = async event => {
    event.preventDefault();
    if (!files.length) return;
    let done = 0;
    try {
      for (const file of files) {
        setSaving(`Storing ${done + 1} of ${files.length}…`);
        const path = await uploadArchiveFile(file);
        await createArchivedDocument({
          title: file.name.replace(/\.[^.]+$/, ''), category: CATEGORY, module: module || null, notes: note.trim() || null,
          file_url: path, storage_bucket: 'archive', file_name: file.name, file_type: file.type || null, file_size: file.size, source: 'Upload',
        });
        done += 1;
      }
      notify?.(`${done} Excel file${done === 1 ? '' : 's'} stored.`);
      setFiles([]); setNote('');
      if (inputRef.current) inputRef.current.value = '';
    } catch (error) {
      notify?.(done ? `${done} stored, then: ${error.message}` : error.message, 'error');
    } finally {
      setSaving('');
      queryClient.invalidateQueries({ queryKey: ['archived-documents'] });
    }
  };

  const open = async doc => {
    setBusy(doc.id);
    try {
      const book = await readArchived(doc);
      const sheets = book.map(sheet => {
        const width = Math.max(1, ...sheet.rows.map(row => (row || []).length));
        return { name: sheet.name, columns: Array.from({ length: width }, (_, i) => ({ header: letters(i) })), rows: sheet.rows.map(row => Array.from({ length: width }, (_, i) => row?.[i] ?? '')) };
      });
      if (!showPreview({ kind: 'excel', title: doc.title, filename: doc.file_name, sheets, download: () => openArchived(doc, notify) })) await openArchived(doc, notify);
    } catch (error) { notify?.(error.message, 'error'); } finally { setBusy(''); }
  };

  const enter = async (doc, target) => {
    if (!target) return;
    setBusy(doc.id);
    try {
      const book = await readArchived(doc);
      const sheet = book.find(each => each.rows.some(row => (row || []).some(cell => cell != null && cell !== ''))) || book[0];
      const paste = toTsv(sheet?.rows || []);
      if (!paste) { notify?.('This file has no rows to enter.', 'error'); return; }
      navigate(`/historical-records/${target}`, { state: { paste, from: `${doc.file_name}${book.length > 1 ? ` · sheet ${sheet.name}` : ''}` } });
    } catch (error) { notify?.(error.message, 'error'); } finally { setBusy(''); }
  };

  const remove = async doc => {
    if (!await confirmDialog(`Remove "${doc.title}"?`, { title: 'Remove Excel file', confirmLabel: 'Remove', tone: 'danger' })) return;
    try { await deleteArchivedDocument(doc.id); notify?.('Excel file removed.'); queryClient.invalidateQueries({ queryKey: ['archived-documents'] }); }
    catch (error) { notify?.(error.message, 'error'); }
  };

  const all = (docs.data || []).filter(isSheet);
  const term = search.trim().toLowerCase();
  const shown = all.filter(doc => !term || [doc.title, doc.file_name, doc.notes, MODULE_LABELS[doc.module], modules.find(([key]) => key === doc.module)?.[1]].some(value => String(value || '').toLowerCase().includes(term)));
  const moduleLabel = key => modules.find(([value]) => value === key)?.[1] || MODULE_LABELS[key] || '—';

  return <>
    <section className="ins-panel">
      <h2 className="ins-title"><FileSpreadsheet size={18} />Store Excel files <small><Lock size={13} /> Finance & Admin only</small></h2>
      <form onSubmit={save}>
        <label className="di-drop small" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); pick(event.dataTransfer.files); }}>
          <input ref={inputRef} type="file" multiple accept=".xlsx,.xlsm,.csv" aria-label="Choose Excel files" onChange={event => pick(event.target.files)} />
          <Upload size={24} />
          <b>{files.length ? `${files.length} file${files.length === 1 ? '' : 's'} selected` : 'Choose Excel files or drop them here'}</b>
          <small>{files.length ? files.map(file => file.name).join(', ') : `.xlsx or .csv, up to ${MAX_FILE_MB} MB each`}</small>
        </label>
        <div className="di-form">
          <label>Module (optional)<select value={module} aria-label="Module of the file" onChange={event => setModule(event.target.value)}><option value="">—</option>{modules.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label className="wide">Note<input value={note} aria-label="Note for the file" onChange={event => setNote(event.target.value)} placeholder="Year, branch, anything that helps find it later" /></label>
        </div>
        <div className="ins-actions" style={{ marginTop: 14 }}>
          <button className="ins-btn primary" type="submit" disabled={!files.length || Boolean(saving)}><Upload size={16} />{saving || 'Store Excel files'}</button>
        </div>
      </form>
    </section>

    <section className="ins-panel">
      <h2 className="ins-title"><FileSpreadsheet size={18} />Excel files <small>{all.length.toLocaleString('en-US')} file{all.length === 1 ? '' : 's'}</small></h2>
      <div className="ins-filters">
        <label className="ins-grow">Search<span className="ins-search"><Search size={16} /><input value={search} aria-label="Search Excel files" onChange={event => setSearch(event.target.value)} placeholder="File name, module, note…" /></span></label>
      </div>
      {docs.isError && <p className="ins-error">{docs.error?.message}</p>}
      {!docs.isLoading && !docs.isError && !shown.length && <p className="ins-empty" style={{ marginTop: 12 }}>{all.length ? 'No files match.' : 'No Excel files stored yet.'}</p>}
      {shown.length > 0 && <div className="ins-table-wrap" style={{ marginTop: 12 }}><table className="ins-table di-files">
        <thead><tr><th>File</th><th>Module</th><th>Stored</th><th /></tr></thead>
        <tbody>{shown.map(doc => <tr key={doc.id}>
          <td data-label="File"><b>{doc.title}</b><small>{[doc.file_name, doc.file_size ? fileSize(doc.file_size) : ''].filter(Boolean).join(' · ')}</small>{doc.notes && <small>{doc.notes}</small>}</td>
          <td data-label="Module">{moduleLabel(doc.module)}</td>
          <td data-label="Stored">{shortDate(doc.created_at)}<small>{doc.uploaded_by?.name || ''}</small></td>
          <td data-label=""><div className="ins-actions">
            <button className="ins-btn primary" disabled={busy === doc.id} onClick={() => open(doc)}><Eye size={15} />{busy === doc.id ? 'Opening…' : 'Open'}</button>
            <select className="di-enter" value="" disabled={busy === doc.id} aria-label={`Enter ${doc.title} into a module`} onChange={event => enter(doc, event.target.value)} data-no-float>
              <option value="">Enter into ERP…</option>{modules.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <button className="ins-btn" onClick={() => openArchived(doc, notify)} aria-label={`Download ${doc.title}`} title="Download the original"><Download size={15} /></button>
            {isAdmin && <button className="ins-btn" onClick={() => remove(doc)} aria-label={`Remove ${doc.title}`} title="Remove"><Trash2 size={15} /></button>}
          </div></td>
        </tr>)}</tbody>
      </table></div>}
    </section>
  </>;
}
