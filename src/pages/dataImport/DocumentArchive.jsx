import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, ExternalLink, FileText, Lock, Search, Trash2, Upload } from 'lucide-react';
import {
  LINKABLE_MODULES, createArchivedDocument, deleteArchivedDocument, listArchivedDocuments, listRecordOptions, uploadArchiveFile,
} from '../../api/client.js';
import { confirmDialog } from '../../components/AskDialog.jsx';
import { MAX_FILE_MB, MODULE_LABELS, fileSize, openArchived, shortDate } from './shared.js';

const CATEGORIES = ['Invoice', 'Receipt', 'Quotation', 'Contract', 'Service report', 'Bank statement', 'Ledger / accounts', 'Staff record', 'Excel file', 'Other'];
const RELATED = ['customers', 'suppliers', 'jobs', 'invoices', 'quotations', 'machines', 'fixed-assets', 'staff', 'inventory', 'expenses', 'cash-entries', 'salary', 'other'];
const EMPTY_FORM = { title: '', category: 'Invoice', module: '', record: '', document_date: '', reference: '', notes: '' };

// Old documents (scanned PDFs, sheets), kept in private storage that only
// Finance and Admin can open, optionally linked to one ERP record.
export default function DocumentArchive({ isAdmin, notify }) {
  const queryClient = useQueryClient();
  const inputRef = useRef(null);
  const [files, setFiles] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const docs = useQuery({ queryKey: ['archived-documents'], queryFn: listArchivedDocuments, staleTime: 20_000 });
  const linkable = LINKABLE_MODULES.includes(form.module);
  const options = useQuery({ queryKey: ['record-options', form.module], queryFn: () => listRecordOptions(form.module), enabled: linkable, staleTime: 60_000 });
  const chosen = linkable && form.record.trim() ? options.data?.find(option => option.label === form.record.trim()) : null;
  const recordProblem = linkable && form.record.trim() && options.data && !chosen;

  const pick = list => {
    const picked = Array.from(list || []);
    const allowed = picked.filter(file => /\.(pdf|xlsx|xlsm|xls|csv)$/i.test(file.name) && file.size <= MAX_FILE_MB * 1048576);
    if (allowed.length < picked.length) notify?.(`Only PDF and Excel files up to ${MAX_FILE_MB} MB can be archived. ${picked.length - allowed.length} file${picked.length - allowed.length === 1 ? ' was' : 's were'} left out.`, 'info');
    setFiles(allowed);
    if (allowed.length === 1 && !form.title) setForm(old => ({ ...old, title: allowed[0].name.replace(/\.[^.]+$/, '') }));
  };
  const set = key => event => setForm(old => ({ ...old, [key]: event.target.value, ...(key === 'module' ? { record: '' } : {}) }));

  const save = async event => {
    event.preventDefault();
    if (!files.length || recordProblem) return;
    let done = 0;
    try {
      for (const file of files) {
        setSaving(`Uploading ${done + 1} of ${files.length}…`);
        const path = await uploadArchiveFile(file);
        await createArchivedDocument({
          title: files.length === 1 && form.title.trim() ? form.title.trim() : file.name.replace(/\.[^.]+$/, ''),
          category: form.category, module: form.module || null, document_date: form.document_date || null,
          reference: form.reference.trim() || null, notes: form.notes.trim() || null,
          record_id: chosen?.id || null, record_label: chosen?.label || null,
          file_url: path, storage_bucket: 'archive', file_name: file.name, file_type: file.type || null, file_size: file.size, source: 'Upload',
        });
        done += 1;
      }
      notify?.(`${done} document${done === 1 ? '' : 's'} saved to the archive${chosen ? ` and linked to ${chosen.label}` : ''}.`);
      setFiles([]);
      setForm(old => ({ ...old, title: '', reference: '', notes: '' }));
      if (inputRef.current) inputRef.current.value = '';
    } catch (error) {
      notify?.(done ? `${done} saved, then: ${error.message}` : error.message, 'error');
    } finally {
      setSaving('');
      queryClient.invalidateQueries({ queryKey: ['archived-documents'] });
      queryClient.invalidateQueries({ queryKey: ['record-documents'] });
    }
  };

  const remove = async doc => {
    if (!await confirmDialog(`Remove "${doc.title}" from the archive?`, { title: 'Remove document', confirmLabel: 'Remove', tone: 'danger' })) return;
    try {
      await deleteArchivedDocument(doc.id);
      notify?.('Document removed.');
      queryClient.invalidateQueries({ queryKey: ['archived-documents'] });
      queryClient.invalidateQueries({ queryKey: ['record-documents'] });
    } catch (error) { notify?.(error.message, 'error'); }
  };

  const all = docs.data || [];
  const term = search.trim().toLowerCase();
  const shown = all.filter(doc => (!category || doc.category === category)
    && (!term || [doc.title, doc.reference, doc.notes, doc.file_name, doc.record_label, MODULE_LABELS[doc.module]].some(value => String(value || '').toLowerCase().includes(term))));

  return <>
    <section className="ins-panel">
      <h2 className="ins-title"><FileText size={18} />Add old documents <small><Lock size={13} /> Finance & Admin only</small></h2>
      <form onSubmit={save}>
        <label className="di-drop small" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); pick(event.dataTransfer.files); }}>
          <input ref={inputRef} type="file" multiple accept=".pdf,.xlsx,.xlsm,.xls,.csv,application/pdf" onChange={event => pick(event.target.files)} />
          <Upload size={24} />
          <b>{files.length ? `${files.length} file${files.length === 1 ? '' : 's'} selected` : 'Choose PDF or Excel files, or drop them here'}</b>
          <small>{files.length ? files.map(file => file.name).join(', ') : `PDF or Excel, up to ${MAX_FILE_MB} MB each`}</small>
        </label>
        <div className="di-form">
          {files.length <= 1 && <label>Title<input value={form.title} onChange={set('title')} placeholder="e.g. Invoice INV-2019-044" /></label>}
          <label>Category<select value={form.category} onChange={set('category')}>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></label>
          <label>Related to<select value={form.module} onChange={set('module')}><option value="">—</option>{RELATED.map(key => <option key={key} value={key}>{MODULE_LABELS[key]}</option>)}</select></label>
          {linkable && <label>{MODULE_LABELS[form.module].replace(/s$/, '')} (optional)
            <input list="di-record-options" value={form.record} onChange={set('record')} placeholder={options.isLoading ? 'Loading…' : 'Type to search'} className={recordProblem ? 'invalid' : ''} />
            <datalist id="di-record-options">{(options.data || []).slice(0, 2000).map(option => <option key={option.id} value={option.label} />)}</datalist>
          </label>}
          <label>Document date<input type="date" value={form.document_date} onChange={set('document_date')} /></label>
          <label>Reference no.<input value={form.reference} onChange={set('reference')} placeholder="Invoice / voucher / contract no." /></label>
          <label className="wide">Notes<input value={form.notes} onChange={set('notes')} placeholder="Customer, period, anything that helps find it later" /></label>
        </div>
        {recordProblem && <p className="ins-error">Pick a {MODULE_LABELS[form.module].replace(/s$/, '').toLowerCase()} from the list, or clear the box.</p>}
        {chosen && <p className="ins-hint">The document will also show on {chosen.label} when you open that record.</p>}
        <div className="ins-actions" style={{ marginTop: 14 }}>
          <button className="ins-btn primary" type="submit" disabled={!files.length || Boolean(saving) || Boolean(recordProblem)}><Archive size={16} />{saving || 'Save to archive'}</button>
        </div>
      </form>
    </section>

    <section className="ins-panel">
      <h2 className="ins-title"><Archive size={18} />Archive <small>{all.length.toLocaleString('en-US')} document{all.length === 1 ? '' : 's'}</small></h2>
      <div className="ins-filters">
        <label className="ins-grow">Search<span className="ins-search"><Search size={16} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Title, reference, customer, notes…" /></span></label>
        <label>Category<select value={category} onChange={event => setCategory(event.target.value)}><option value="">All</option>{[...new Set([...CATEGORIES, ...all.map(doc => doc.category).filter(Boolean)])].map(c => <option key={c}>{c}</option>)}</select></label>
      </div>
      {docs.isError && <p className="ins-error">{/archived_documents|storage_bucket|record_/.test(docs.error?.message || '') ? 'The archive tables are not up to date. Run the newest files in supabase/migrations, then reload.' : docs.error?.message}</p>}
      {!docs.isLoading && !docs.isError && !shown.length && <p className="ins-empty" style={{ marginTop: 12 }}>{all.length ? 'No documents match.' : 'No documents archived yet.'}</p>}
      {shown.length > 0 && <div className="ins-table-wrap" style={{ marginTop: 12 }}><table className="ins-table">
        <thead><tr><th>Document</th><th>Category</th><th>Related to</th><th>Date</th><th>Added</th><th /></tr></thead>
        <tbody>{shown.map(doc => <tr key={doc.id}>
          <td data-label="Document"><b>{doc.title}</b><small>{[doc.reference, doc.file_name, doc.file_size ? fileSize(doc.file_size) : ''].filter(Boolean).join(' · ')}</small>{doc.notes && <small>{doc.notes}</small>}</td>
          <td data-label="Category"><span className="ins-tag">{doc.category}</span>{doc.storage_bucket !== 'archive' && <small title="Uploaded before the private archive existed: any signed-in user with the link can open it. Upload it again and remove this entry to make it private.">shared storage</small>}</td>
          <td data-label="Related to">{MODULE_LABELS[doc.module] || '—'}{doc.record_label && <small>{doc.record_label}</small>}</td>
          <td data-label="Date">{shortDate(doc.document_date)}</td>
          <td data-label="Added">{shortDate(doc.created_at)}<small>{doc.uploaded_by?.name || ''}</small></td>
          <td data-label=""><div className="ins-actions">
            <button className="ins-btn" onClick={() => openArchived(doc, notify)}><ExternalLink size={15} />Open</button>
            {isAdmin && <button className="ins-btn" onClick={() => remove(doc)} aria-label={`Remove ${doc.title}`} title="Remove"><Trash2 size={15} /></button>}
          </div></td>
        </tr>)}</tbody>
      </table></div>}
    </section>
  </>;
}
