import { useCallback, useEffect, useRef, useState } from 'react';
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

  // Saved a moment after typing stops, and at once when the page is left.
  const latest = useRef(null);
  latest.current = rows.length ? { layout, rows, form } : null;
  useEffect(() => {
    const timer = setTimeout(() => write('sessionStorage', draftKey, latest.current), 300);
    return () => clearTimeout(timer);
  }, [draftKey, layout, rows, form]);
  useEffect(() => {
    const save = () => write('sessionStorage', draftKey, latest.current);
    window.addEventListener('pagehide', save);
    return () => { window.removeEventListener('pagehide', save); save(); };
  }, [draftKey]);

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
  /** The table made from an Excel sheet. The columns remembered for tables made by hand stay as they were. */
  const fill = (next, values) => {
    setLayout(cleanLayout(next, fields, oneOf));
    setRows(values.map(value => ({ ...value, ...blankRow() })));
  };
  /** After saving, or to start again: only the given rows stay. */
  const reset = (keep = []) => {
    // Saved rows must not come back when this page closes before the next render.
    if (!keep.length) latest.current = null;
    setRows(keep);
  };

  return { layout, columns: layoutColumns(layout, fields), rows, form, setForm, setCell, addRows, removeRow, apply, fill, reset, created: rows.length > 0 };
}
