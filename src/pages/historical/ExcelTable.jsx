import { useMemo, useRef, useState } from 'react';
import { FileSpreadsheet, Table2, X } from 'lucide-react';
import { LEAVE_OUT, MAX_EXCEL_ROWS, buildTable, chooseTarget, firstTargets, isErpFile, missingFields, readTable } from '../../lib/excelTable.js';
import { ownKey, ownTarget } from '../../lib/oldTable.js';
import { readSpreadsheet } from '../../lib/sheetReader.js';
import { MAX_FILE_MB } from '../dataImport/shared.js';

// "Create table from Excel": the ERP makes the same table as the sheet and the
// person says which column is the date, the amount… The file is only read here;
// it is not stored.
export default function ExcelTable({ fields, oneOf, worked, onCreate, onOpen }) {
  const inputRef = useRef(null);
  const [file, setFile] = useState(null);       // { name, sheets }
  const [sheetNo, setSheetNo] = useState(0);
  const [header, setHeader] = useState(undefined);
  const [chosen, setChosen] = useState(null);   // null: as they are found
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const target = ownTarget(fields);

  const sheet = file?.sheets[sheetNo];
  const table = useMemo(() => (sheet ? readTable(sheet, header) : null), [sheet, header]);
  const targets = useMemo(() => chosen || (table ? firstTargets(table.columns, fields, worked) : []), [chosen, table, fields, worked]);
  const erpFile = table && isErpFile(table.columns, fields, worked);
  const left = table ? table.columns.filter((_, i) => targets[i] === LEAVE_OUT).map(column => column.name) : [];
  const missing = table ? missingFields(targets, fields, oneOf) : [];
  const tooMany = table && table.rows.length > MAX_EXCEL_ROWS;

  const open = async picked => {
    if (!picked) return;
    setError(''); setFile(null); onOpen(false); setSheetNo(0); setHeader(undefined); setChosen(null); setBusy(true);
    try {
      if (picked.size > MAX_FILE_MB * 1048576) throw new Error(`This file is bigger than ${MAX_FILE_MB} MB.`);
      const sheets = (await readSpreadsheet(picked)).filter(item => item.rows.some(row => row?.some(cell => cell != null && cell !== '')));
      if (!sheets.length) throw new Error('This file has no filled rows.');
      setFile({ name: picked.name, sheets }); onOpen(true);
    } catch (problem) { setError(problem.message); } finally { setBusy(false); if (inputRef.current) inputRef.current.value = ''; }
  };

  return <div className="hist-excel">
    <input ref={inputRef} type="file" hidden accept=".xlsx,.xlsm,.csv" aria-label="Excel file" onChange={event => open(event.target.files?.[0])} />
    <div className="ins-actions"><button type="button" className="ins-btn" disabled={busy} onClick={() => inputRef.current?.click()}><FileSpreadsheet size={16} />{busy ? 'Reading…' : file ? 'Choose another file' : 'Create table from Excel'}</button>
      {file && <><span className="hist-excel-name">{file.name}</span><button type="button" className="ins-btn" onClick={() => { setFile(null); onOpen(false); }}><X size={15} />Close file</button></>}</div>
    {error && <p className="ins-error">{error}</p>}
    {table && <>
      <div className="hist-excel-from">
        {file.sheets.length > 1 && <label>Sheet<select value={sheetNo} aria-label="Sheet" onChange={event => { setSheetNo(Number(event.target.value)); setHeader(undefined); setChosen(null); }}>{file.sheets.map((item, i) => <option key={i} value={i}>{item.name}</option>)}</select></label>}
        <label>Column names are in row<input type="number" inputMode="numeric" min="1" max={sheet.rows.length} value={table.header + 1} aria-label="Row with the column names"
          onChange={event => { const row = Math.floor(Number(event.target.value)); if (row >= 1 && row <= sheet.rows.length) { setHeader(row - 1); setChosen(null); } }} /></label>
        <b>{table.rows.length.toLocaleString('en-US')} row(s), {table.columns.length} column(s)</b>
      </div>
      <div className="ins-table-wrap"><table className="ins-table hist-excel-table">
        <thead><tr><th>Column in Excel</th><th>First values</th><th>Column in the ERP</th></tr></thead>
        <tbody>{table.columns.map((column, i) => <tr key={column.index} className={targets[i] === LEAVE_OUT ? 'is-out' : ''}>
          <td data-label="Excel column"><b>{column.name}</b></td>
          <td data-label="First values">{column.samples.map(value => (value.length > 40 ? `${value.slice(0, 40)}…` : value)).join(' · ') || '—'}</td>
          <td data-label="ERP column"><select value={targets[i]} aria-label={`${column.name} goes to`} onChange={event => setChosen(chooseTarget(targets, table.columns, i, event.target.value))}>
            <option value={ownKey(column.name)}>My own column</option>
            {fields.map(field => <option key={field.key} value={field.key}>{field.label}{field.required ? ' *' : ''}</option>)}
            <option value={LEAVE_OUT}>Leave out</option>
          </select></td>
        </tr>)}</tbody>
      </table></div>
      {targets.some(key => key.startsWith(ownKey(''))) && <p className="ins-hint">Your own columns are saved inside {target.label}.</p>}
      {left.length > 0 && <p className="ins-hint">Left out: {left.join(', ')}.{erpFile && ' The ERP works these out itself.'}</p>}
      {missing.length > 0 && <p className="ins-banner">The ERP needs: <b>{missing.map(field => field.label).join(oneOf?.includes(missing[0]?.key) && missing.length > 1 && !missing.some(field => field.required) ? ' or ' : ', ')}</b>. Choose the Excel column above, or fill it in by hand later.</p>}
      {tooMany && <p className="ins-error">One table takes {MAX_EXCEL_ROWS.toLocaleString('en-US')} rows. Split this sheet into smaller files.</p>}
      <div className="ins-actions"><button type="button" className="ins-btn primary" disabled={!table.rows.length || tooMany || targets.every(item => item === LEAVE_OUT)}
        onClick={() => onCreate(buildTable(table, targets, fields, oneOf))}><Table2 size={15} />Create table with {table.rows.length.toLocaleString('en-US')} row(s)</button></div>
    </>}
  </div>;
}
