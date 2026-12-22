import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import '../celebrations.css';
import { ArrowDown, ArrowUp, ListChecks, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { saveGeneralSettings, settingLists } from '../api/client.js';
import { DROPDOWN_GROUPS, DROPDOWN_KEYS, DROPDOWN_LISTS, cleanList, dropdownDefaults } from '../lib/dropdownLists.js';

// Settings > Dropdown lists: every choice list in the forms. Add, rename,
// delete and reorder the choices; Save keeps them for everyone.
// Records saved earlier keep their old value even when it is deleted here.

const LABELS = Object.fromEntries(DROPDOWN_LISTS.map(list => [list.key, `Dropdown: ${list.label}`]));
const same = (a = [], b = []) => a.length === b.length && a.every((item, index) => item === b[index]);

function ListEditor({ list, items, onChange }) {
  const [draft, setDraft] = useState('');
  const add = event => {
    event.preventDefault();
    const value = draft.trim();
    if (!value) return;
    if (items.some(item => item.toLowerCase() === value.toLowerCase())) { setDraft(''); return; }
    onChange([...items, value]);
    setDraft('');
  };
  const move = (index, by) => {
    const next = [...items];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item);
    onChange(next);
  };
  const isDefault = same(items, list.defaults);
  return <div className="dd-list">
    <div className="dd-list-head">
      <b>{list.label}</b>
      <small>{items.length} {items.length === 1 ? 'choice' : 'choices'}</small>
      <button type="button" className="ins-btn" disabled={isDefault} title="Back to the original choices" onClick={() => onChange([...list.defaults])}><RotateCcw size={13} />Original</button>
    </div>
    <ol className="dd-items">
      {items.map((item, index) => <li key={`${index}-${list.key}`}>
        <input aria-label={`${list.label}: choice ${index + 1}`} value={item} onChange={e => onChange(items.map((old, i) => (i === index ? e.target.value : old)))} />
        <button type="button" className="ins-btn" aria-label="Move up" disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={13} /></button>
        <button type="button" className="ins-btn" aria-label="Move down" disabled={index === items.length - 1} onClick={() => move(index, 1)}><ArrowDown size={13} /></button>
        <button type="button" className="ins-btn danger" aria-label={`Delete ${item || 'this choice'}`} onClick={() => onChange(items.filter((_, i) => i !== index))}><Trash2 size={13} /></button>
      </li>)}
      {!items.length && <li className="dd-empty">No choices: the original ones are used until you add one.</li>}
    </ol>
    <form className="dd-add" onSubmit={add}>
      <input aria-label={`New choice for ${list.label}`} value={draft} onChange={e => setDraft(e.target.value)} placeholder="New choice" maxLength={80} />
      <button className="secondary-button" disabled={!draft.trim()}><Plus size={14} />Add</button>
    </form>
  </div>;
}

export default function DropdownListSettings({ notify }) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['setting-lists', 'all-dropdowns'], queryFn: () => settingLists(DROPDOWN_KEYS) });
  const [lists, setLists] = useState(null);
  const [busy, setBusy] = useState(false);
  const savedLists = data => Object.fromEntries(DROPDOWN_KEYS.map(key => [key, data?.[key]?.length ? data[key] : dropdownDefaults(key)]));
  useEffect(() => { if (query.data) setLists(savedLists(query.data)); }, [query.data]);

  const save = async () => {
    const before = savedLists(query.data);
    const cleaned = Object.fromEntries(Object.entries(lists).map(([key, items]) => [key, cleanList(items.join('\n'))]));
    const changed = Object.fromEntries(Object.entries(cleaned).filter(([key, items]) => !same(items, before[key])).map(([key, items]) => [key, items.join('\n')]));
    if (!Object.keys(changed).length) { notify?.('Nothing changed.', 'info'); return; }
    setBusy(true);
    try {
      await saveGeneralSettings(changed, LABELS);
      await client.invalidateQueries({ queryKey: ['setting-lists'] });
      notify?.(`${Object.keys(changed).length} list(s) saved. The forms show the new choices now.`);
    } catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(false); }
  };

  if (query.isError) return <section className="ins-panel"><p className="ins-error">{query.error?.message}</p></section>;
  if (!lists) return <section className="ins-panel"><p className="ins-empty">Loading…</p></section>;
  return <>
    <section className="ins-panel">
      <h2 className="ins-title"><ListChecks size={16} /> How it works</h2>
      <p className="ins-hint">These are the choices in the dropdowns of every form. Type to rename a choice, use the arrows to change the order, the bin to delete it, and “Add” for a new one. Press Save at the bottom.
        Records saved before keep their old value. Statuses (Draft, Approved, Paid…) are not here because the app’s steps depend on their exact words.</p>
    </section>
    {DROPDOWN_GROUPS.map(group => <section key={group.title} className="ins-panel">
      <h2 className="ins-title">{group.title}</h2>
      <div className="dd-grid">
        {group.lists.map(list => <ListEditor key={list.key} list={list} items={lists[list.key] || []} onChange={items => setLists(old => ({ ...old, [list.key]: items }))} />)}
      </div>
    </section>)}
    <div className="hr-savebar settings-static"><button className="primary-button" disabled={busy} onClick={save}><Save size={15} />{busy ? 'Saving…' : 'Save lists'}</button></div>
  </>;
}
