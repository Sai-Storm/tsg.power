import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Download, Eye, Lock, Search, Trash2, Upload } from 'lucide-react';
import { createArchivedDocument, deleteArchivedDocument, listArchivedDocuments, uploadArchiveFile } from '../../api/client.js';
import { confirmDialog } from '../../components/AskDialog.jsx';
import { FILE_TYPES, MAX_FILE_MB, canView, downloadOldFile, fileSize, shortDate, viewOldFile } from './shared.js';

const plural = count => `${count.toLocaleString('en-US')} file${count === 1 ? '' : 's'}`;

// Old Excel files, stored as they are in private storage that only Finance and
// Admin can open. Nothing in them is added to the ERP's own figures.
export default function OldFiles({ isAdmin, notify }) {
  const queryClient = useQueryClient();
  const inputRef = useRef(null);
  const [files, setFiles] = useState([]);
  const [form, setForm] = useState({ module: '', period: '', notes: '' });
  const [saving, setSaving] = useState('');
  const [busy, setBusy] = useState('');
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const docs = useQuery({ queryKey: ['archived-documents'], queryFn: listArchivedDocuments, staleTime: 20_000 });
  const refresh = () => ['archived-documents', 'record-documents'].forEach(key => queryClient.invalidateQueries({ queryKey: [key] }));
  const set = key => event => setForm(old => ({ ...old, [key]: event.target.value }));

  const pick = list => {
    const picked = Array.from(list || []);
    const allowed = picked.filter(file => /\.(xlsx|xlsm|xls|csv|pdf)$/i.test(file.name) && file.size <= MAX_FILE_MB * 1048576);
    if (allowed.length < picked.length) notify?.(`Only Excel, CSV and PDF files up to ${MAX_FILE_MB} MB can be stored. ${plural(picked.length - allowed.length)} left out.`, 'info');
    setFiles(allowed);
  };

  const save = async event => {
    event.preventDefault();
    if (!files.length) return;
    let done = 0;
    try {
      for (const file of files) {
        setSaving(`Uploading ${done + 1} of ${files.length}…`);
        const path = await uploadArchiveFile(file);
        await createArchivedDocument({
          title: file.name.replace(/\.[^.]+$/, ''), category: /\.pdf$/i.test(file.name) ? 'Other' : 'Excel file',
          module: form.module || 'other', reference: form.period.trim() || null, notes: form.notes.trim() || null,
          file_url: path, storage_bucket: 'archive', file_name: file.name, file_type: file.type || null, file_size: file.size, source: 'Upload',
        });
        done += 1;
      }
      notify?.(`${plural(done)} stored.`);
      setFiles([]);
      setForm(old => ({ ...old, period: '', notes: '' }));
    } catch (error) {
      // Only the files that are not stored yet stay chosen.
      setFiles(files.slice(done));
      notify?.(done ? `${plural(done)} stored, then: ${error.message}` : error.message, 'error');
    } finally {
      if (inputRef.current) inputRef.current.value = '';
      setSaving('');
      refresh();
    }
  };

  const run = async (key, work) => {
    setBusy(key);
    try { await work(); } catch (error) { notify?.(error.message, 'error'); } finally { setBusy(''); }
  };
  const remove = async doc => {
    if (!await confirmDialog(`Delete "${doc.file_name || doc.title}"?\n\nThe file is deleted for good. Download it first if you may need it again.`, { title: 'Delete file', confirmLabel: 'Delete', tone: 'danger' })) return;
    await run(`delete-${doc.id}`, async () => { await deleteArchivedDocument(doc); notify?.('File deleted.'); refresh(); });
  };

  const all = docs.data || [];
  const typeOf = doc => FILE_TYPES[doc.module] || 'Other';
  const term = search.trim().toLowerCase();
  const shown = all.filter(doc => (!type || typeOf(doc) === type)
    && (!term || [doc.title, doc.file_name, doc.reference, doc.notes, doc.record_label, typeOf(doc)].some(value => String(value || '').toLowerCase().includes(term))));

  return <>
    <section className="ins-panel">
      <h2 className="ins-title"><Upload size={18} />Store a file <small><Lock size={13} /> Finance & Admin only</small></h2>
      <form onSubmit={save}>
        <label className="di-drop" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); pick(event.dataTransfer.files); }}>
          <input ref={inputRef} type="file" multiple aria-label="Choose files" accept=".xlsx,.xlsm,.xls,.csv,.pdf" onChange={event => pick(event.target.files)} />
          <Upload size={24} />
          <b>{files.length ? `${plural(files.length)} chosen` : 'Choose your old Excel files'}</b>
          <small>{files.length ? files.map(file => file.name).join(', ') : `Excel, CSV or PDF, up to ${MAX_FILE_MB} MB each`}</small>
        </label>
        <div className="di-form">
          <label>What is in it?<select value={form.module} onChange={set('module')}><option value="">Choose…</option>{Object.entries(FILE_TYPES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
          <label>Year or period (optional)<input value={form.period} onChange={set('period')} placeholder="e.g. 2023 or Jan–Mar 2024" /></label>
          <label>Note (optional)<input value={form.notes} onChange={set('notes')} placeholder="Anything that helps you find it" /></label>
        </div>
        <div className="ins-actions" style={{ marginTop: 14 }}>
          <button className="ins-btn primary" type="submit" disabled={!files.length || Boolean(saving)}><Archive size={16} />{saving || 'Store file'}</button>
        </div>
      </form>
    </section>

    <section className="ins-panel">
      <h2 className="ins-title"><Archive size={18} />Stored files <small>{plural(all.length)}</small></h2>
      <div className="ins-filters">
        <label className="ins-grow">Search<span className="ins-search"><Search size={16} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="File name, year, note…" /></span></label>
        <label>Type<select aria-label="Type" value={type} onChange={event => setType(event.target.value)}><option value="">All</option>{Object.values(FILE_TYPES).map(label => <option key={label}>{label}</option>)}</select></label>
      </div>
      {docs.isError && <p className="ins-error">{docs.error?.message}</p>}
      {!docs.isLoading && !docs.isError && !shown.length && <p className="ins-empty" style={{ marginTop: 12 }}>{all.length ? 'No files match.' : 'No files stored yet.'}</p>}
      {shown.length > 0 && <div className="ins-table-wrap" style={{ marginTop: 12 }}><table className="ins-table">
        <thead><tr><th>File</th><th>Type</th><th>Period</th><th>Stored</th><th /></tr></thead>
        <tbody>{shown.map(doc => {
          const name = doc.file_name || doc.title;
          return <tr key={doc.id}>
            <td data-label="File"><b className="di-file">{name}</b><small>{[doc.file_size ? fileSize(doc.file_size) : '', doc.record_label].filter(Boolean).join(' · ')}</small>{doc.notes && <small>{doc.notes}</small>}</td>
            <td data-label="Type"><span className="ins-tag">{typeOf(doc)}</span></td>
            <td data-label="Period">{doc.reference || (doc.document_date ? shortDate(doc.document_date) : '—')}</td>
            <td data-label="Stored">{shortDate(doc.created_at)}<small>{doc.uploaded_by?.name || ''}</small></td>
            <td data-label=""><div className="ins-actions">
              {canView(doc) && <button className="ins-btn" disabled={Boolean(busy)} aria-label={`View ${name}`} onClick={() => run(`view-${doc.id}`, () => viewOldFile(doc))}><Eye size={15} />{busy === `view-${doc.id}` ? 'Opening…' : 'View'}</button>}
              <button className="ins-btn" disabled={Boolean(busy)} aria-label={`Download ${name}`} onClick={() => run(`download-${doc.id}`, () => downloadOldFile(doc))}><Download size={15} />{busy === `download-${doc.id}` ? 'Downloading…' : 'Download'}</button>
              {isAdmin && <button className="ins-btn" disabled={Boolean(busy)} aria-label={`Delete ${name}`} onClick={() => remove(doc)}><Trash2 size={15} />Delete</button>}
            </div></td>
          </tr>;
        })}</tbody>
      </table></div>}
      {!isAdmin && all.length > 0 && <p className="ins-hint">Only an admin can delete a file.</p>}
    </section>
  </>;
}
