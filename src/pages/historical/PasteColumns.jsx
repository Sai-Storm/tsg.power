import { useMemo, useState } from 'react';
import { ClipboardPaste } from 'lucide-react';
import { parseGrid } from '../../lib/gridPaste.js';
import { missingColumns } from '../../lib/historyFields.js';

// "Paste from Excel": the pasted columns are matched to the ERP's columns, and
// every match is shown and can be changed before the rows go into the table.
export default function PasteColumns({ fields, pasteFields, needs, initialText = '', reason, onAdd, onClose }) {
  const [text, setText] = useState(initialText);
  const [chosen, setChosen] = useState({});
  const [header, setHeader] = useState(undefined);
  const parsed = useMemo(() => parseGrid(text, fields, { pasteFields, header, columns: chosen }), [text, fields, pasteFields, header, chosen]);
  const keys = parsed.columns.map(field => field?.key || '');
  const missing = parsed.body.length ? missingColumns(fields, needs, keys) : [];
  const all = [...fields, ...(pasteFields || [])];

  const choose = (column, key) => setChosen(old => {
    const next = { ...old, [column]: key };
    keys.forEach((other, i) => { if (key && i !== column && other === key) next[i] = ''; });   // one column each
    return next;
  });

  return <div className="hist-paste" data-no-float>
    {reason && <p className="ins-banner">{reason}</p>}
    <textarea rows={6} value={text} aria-label="Rows copied from Excel" placeholder={`Paste rows copied from Excel here, with their column names.\nColumns: ${fields.map(field => field.label).join(' · ')}`}
      onChange={event => { setText(event.target.value); setChosen({}); setHeader(undefined); }} />
    {parsed.body.length > 0 && <div className="hist-match">
      <p className="ins-hint"><b>Check the columns.</b> {parsed.body.length} row(s) found{parsed.removed ? `, ${parsed.removed} total or heading line(s) left out` : ''}. Change a column if it is wrong.</p>
      <label className="hist-match-head"><input type="checkbox" checked={parsed.header} onChange={event => { setHeader(event.target.checked); setChosen({}); }} />My rows start with column names</label>
      <div className="ins-table-wrap"><table className="ins-table hist-match-table">
        <thead><tr><th>Column in Excel</th><th>First values</th><th>Goes into</th></tr></thead>
        <tbody>{parsed.columns.map((field, column) => (parsed.samples[column].length || parsed.headers[column]) ? <tr key={column} className={field ? '' : 'is-out'}>
          <td data-label="Column in Excel"><b>{parsed.headers[column] || `Column ${column + 1}`}</b></td>
          <td data-label="First values">{parsed.samples[column].map(value => (value.length > 40 ? `${value.slice(0, 40)}…` : value)).join(' · ') || '—'}</td>
          <td data-label="Goes into"><select value={field?.key || ''} aria-label={`${parsed.headers[column] || `Column ${column + 1}`} goes into`} onChange={event => choose(column, event.target.value)}>
            <option value="">Leave out</option>{all.map(item => <option key={item.key} value={item.key}>{item.label}{item.required ? ' *' : ''}</option>)}
          </select></td>
        </tr> : null)}</tbody>
      </table></div>
      {missing.length > 0 && <p className="ins-error">No column for: {missing.join(', ')}. Choose it above, or fill it in the table after adding.</p>}
    </div>}
    <div className="ins-actions"><button className="ins-btn primary" disabled={!parsed.body.length || !keys.some(Boolean)} onClick={() => onAdd(parsed)}><ClipboardPaste size={15} />Add {parsed.body.length || 'these'} row(s)</button><button className="ins-btn" onClick={onClose}>Close</button></div>
  </div>;
}
