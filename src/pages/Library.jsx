import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, ChevronDown, ChevronUp, Pencil, Plus, Search, Trash2, Wrench } from 'lucide-react';
import { deleteLibraryEntry, listLibrary, saveLibraryEntry } from '../api/client.js';
import { confirmDialog } from '../components/AskDialog.jsx';
import { PhotoPicker, PhotoStrip } from '../components/Photos.jsx';
import { isAdminRole } from '../lib/roles.js';
import '../insights.css';
import '../hr.css';
import '../operations.css';

// TSG Library: the team's troubleshooting history. Anyone writes down a machine,
// the issue and how it was solved (with pictures); everyone can search it.
// The writer (or the admin) can change or delete an entry.

const blank = () => ({ machine_name: '', issue: '', solution: '', photos: [] });
const fmt = value => (value ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

export default function Library({ user, notify }) {
  const admin = isAdminRole(user?.role);
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['library'], queryFn: listLibrary });
  const [form, setForm] = useState(null);
  const [search, setSearch] = useState('');
  const [machine, setMachine] = useState('');
  const [open, setOpen] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key, value) => setForm(old => ({ ...old, [key]: value }));
  const entries = query.data || [];
  const machines = [...new Set(entries.map(entry => entry.machine_name).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const term = search.trim().toLowerCase();
  const rows = entries.filter(entry => (!machine || entry.machine_name === machine)
    && (!term || [entry.machine_name, entry.issue, entry.solution, entry.author].some(value => String(value || '').toLowerCase().includes(term))));

  const save = async event => {
    event.preventDefault();
    if (!form.machine_name.trim() || !form.issue.trim() || !form.solution.trim()) { notify?.('Fill in the machine, the issue and the solution.', 'error'); return; }
    setBusy(true);
    try {
      await saveLibraryEntry(form);
      await client.invalidateQueries({ queryKey: ['library'] });
      notify?.('Saved in the TSG Library. Thank you for sharing!');
      setForm(null);
    } catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(false); }
  };
  const remove = async entry => {
    if (!await confirmDialog(`Delete "${entry.issue}" from the library?`, { title: 'Delete entry', confirmLabel: 'Delete', tone: 'danger' })) return;
    try { await deleteLibraryEntry(entry.id); await client.invalidateQueries({ queryKey: ['library'] }); notify?.('Entry deleted.'); }
    catch (error) { notify?.(error.message, 'error'); }
  };

  return <div className="ins-root">
    <div className="page-heading ins-heading">
      <div><div className="eyebrow">KNOWLEDGE</div><h1>TSG Library</h1>
        <p>Troubleshooting history: the machine, the issue and how it was solved. Search it before you start a repair.</p></div>
    </div>
    <section className="ins-panel">
      <div className="ins-filters">
        <label className="ops-search"><Search size={15} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search machine, issue or solution" aria-label="Search the library" /></label>
        <label>Machine<select value={machine} onChange={e => setMachine(e.target.value)}><option value="">All machines</option>{machines.map(name => <option key={name}>{name}</option>)}</select></label>
        <span className="ins-grow" />
        <button className="primary-button" onClick={() => setForm(blank())}><Plus size={15} />Add troubleshooting</button>
      </div>
      {form && <form className="hr-form" onSubmit={save}>
        <label className="hr-field">Machine name<input required maxLength={120} list="library-machines" value={form.machine_name} onChange={e => set('machine_name', e.target.value)} placeholder="e.g. Cummins C150D5 generator" />
          <datalist id="library-machines">{machines.map(name => <option key={name} value={name} />)}</datalist></label>
        <label className="hr-field hr-wide">Issue<input required maxLength={200} value={form.issue} onChange={e => set('issue', e.target.value)} placeholder="e.g. Engine stops after 10 minutes, low oil pressure alarm" /></label>
        <label className="hr-field hr-wide">Detailed solution<textarea required rows={6} maxLength={5000} value={form.solution} onChange={e => set('solution', e.target.value)} placeholder={'1. What you checked\n2. What was wrong\n3. What you did to fix it, parts used, readings after'} /></label>
        <div className="hr-field hr-wide">Pictures<PhotoPicker urls={form.photos || []} onChange={urls => set('photos', urls)} label="Pictures" max={10} notify={notify} camera /></div>
        <div className="hr-wide hr-form-actions"><button type="button" className="secondary-button" onClick={() => setForm(null)}>Close</button><button className="primary-button" disabled={busy}>{busy ? 'Saving…' : 'Save in the library'}</button></div>
      </form>}
      {query.isError && <p className="ins-error">{/library|schema cache/i.test(query.error?.message || '') ? 'The TSG Library needs the latest database update.' : query.error?.message}</p>}
      {!query.isLoading && !rows.length && <p className="ins-empty" style={{ marginTop: 12 }}>{entries.length ? 'Nothing matches your search.' : 'The library is empty. Add the first troubleshooting story.'}</p>}
      <div className="ops-list">
        {rows.map(entry => {
          const expanded = open === entry.id;
          const mine = entry.created_by === user?.id;
          return <article key={entry.id} className="ops-entry">
            <button type="button" className="ops-entry-head" aria-expanded={expanded} onClick={() => setOpen(expanded ? '' : entry.id)}>
              <span className="ops-card-icon"><Wrench size={16} /></span>
              <span className="ops-entry-title"><b>{entry.issue}</b><small><BookOpen size={12} /> {entry.machine_name} · {entry.author || 'Staff'} · {fmt(entry.created_at)}{entry.photos?.length ? ` · ${entry.photos.length} picture(s)` : ''}</small></span>
              {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {expanded && <div className="ops-entry-body">
              <p className="ops-solution">{entry.solution}</p>
              <PhotoStrip urls={entry.photos || []} label="Picture" />
              {(mine || admin) && <div className="ins-actions">
                <button className="ins-btn" onClick={() => setForm({ ...blank(), ...entry, photos: entry.photos || [] })}><Pencil size={14} />Edit</button>
                <button className="ins-btn danger" onClick={() => remove(entry)}><Trash2 size={14} />Delete</button>
              </div>}
            </div>}
          </article>;
        })}
      </div>
    </section>
  </div>;
}
