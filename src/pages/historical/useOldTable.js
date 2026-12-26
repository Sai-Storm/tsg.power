import { useCallback, useEffect, useState } from 'react';
import { cleanLayout, layoutColumns } from '../../lib/oldTable.js';
import { blankRow } from '../dataImport/shared.js';

// The table being filled in. The chosen columns are remembered on this device;
// the typed rows are kept until the browser tab is closed, so a reload or a
// look at another page does not lose them.
const read = (store, key) => { try { return JSON.parse(window[store].getItem(key)); } catch { return null; } };
const write = (store, key, value) => { try { if (value == null) window[store].removeItem(key); else window[store].setItem(key, JSON.stringify(value)); } catch { /* storage is off */ } };

export default function useOldTable(module, { fields, oneOf }, userId, emptyForm) {
  const layoutKey = `tsg-old-columns-${module}`;
  const draftKey = `tsg-old-draft-${userId || 'me'}-${module}`;
  const [draft] = useState(() => read('sessionStorage', draftKey));
  const [layout, setLayout] = useState(() => cleanLayout(draft?.layout || read('localStorage', layoutKey), fields, oneOf));
  // No rows: the table is not made yet.
  const [rows, setRows] = useState(() => (Array.isArray(draft?.rows) ? draft.rows : []));
  const [form, setForm] = useState(() => ({ ...emptyForm, ...draft?.form }));

  useEffect(() => { write('sessionStorage', draftKey, rows.length ? { layout, rows, form } : null); }, [draftKey, layout, rows, form]);

  const setCell = useCallback((id, key, value) => setRows(old => old.map(row => (row.id === id ? { ...row, [key]: value } : row))), []);
  const addRows = useCallback((count = 1) => setRows(old => [...old, ...Array.from({ length: count }, blankRow)]), []);
  const removeRow = useCallback(id => setRows(old => (old.length > 1 ? old.filter(row => row.id !== id) : [blankRow()])), []);

  /** Makes the table, or changes the columns of the one on screen. */
  const apply = (next, count) => {
    const gone = layout.filter(key => !next.includes(key));
    setLayout(next);
    write('localStorage', layoutKey, next);
    setRows(old => (old.length ? old.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => !gone.includes(key)))) : Array.from({ length: count }, blankRow)));
  };
  /** After saving, or to start again: only the given rows stay. */
  const reset = (keep = []) => {
    if (!keep.length) write('sessionStorage', draftKey, null);   // the page may close before the effect above runs
    setRows(keep);
  };

  return { layout, columns: layoutColumns(layout, fields), rows, form, setForm, setCell, addRows, removeRow, apply, reset, created: rows.length > 0 };
}
