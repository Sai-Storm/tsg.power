import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileSpreadsheet, History, Landmark, Undo2 } from 'lucide-react';
import { listImportBatches, undoImport } from '../api/client.js';
import { confirmDialog } from '../components/AskDialog.jsx';
import { isAdminRole } from '../lib/roles.js';
import OldFiles from './dataImport/OldFiles.jsx';
import OpeningCash from './dataImport/OpeningCash.jsx';
import { FILE_TYPES, shortDate } from './dataImport/shared.js';
import '../insights.css';
import '../dataimport.css';

// Old data files: a store for old Excel files (upload, view, download, delete),
// and the cash and bank balance the ERP starts from.

export default function DataImport({ user, notify }) {
  const isAdmin = isAdminRole(user?.role);
  const [tab, setTab] = useState('files');
  const tabs = [['files', FileSpreadsheet, 'Files'], ['opening', Landmark, 'Opening cash']];
  return <div className="ins-root di-root">
    <div className="page-heading ins-heading">
      <div><div className="eyebrow">MANAGEMENT</div><h1>Old data files</h1><p>Keep your old Excel files here. View, download or delete them any time. They do not change the figures in the ERP.</p></div>
    </div>
    <div className="di-tabs" role="tablist">
      {tabs.map(([key, Icon, label]) => <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}><Icon size={17} />{label}</button>)}
    </div>
    {tab === 'files' && <><OldFiles isAdmin={isAdmin} notify={notify} /><EarlierImports isAdmin={isAdmin} notify={notify} /></>}
    {tab === 'opening' && <OpeningCash isAdmin={isAdmin} notify={notify} />}
  </div>;
}

const IMPORT_LABELS = { ...FILE_TYPES, 'cash-bank': 'Cash & bank', receivables: 'Unpaid invoices', 'opening-stock': 'Opening stock' };
const FINANCE_CAN_UNDO = ['income', 'cash-bank', 'cash-entries', 'expenses', 'petty-cash', 'receivables', 'customers'];

// Records that were imported into the ERP before this page only stored files.
// They still count in the figures, so they can be taken out here. Hidden when there are none.
function EarlierImports({ isAdmin, notify }) {
  const queryClient = useQueryClient();
  const batches = useQuery({ queryKey: ['import-batches'], queryFn: listImportBatches, staleTime: 20_000 });
  const [busy, setBusy] = useState('');
  const list = (batches.data || []).filter(batch => batch.status !== 'Undone' && (batch.status === 'Running' || batch.imported > 0 || batch.updated > 0));
  if (!list.length) return null;

  const undo = async batch => {
    if (!await confirmDialog(`Take the records of ${batch.file_name || 'this import'} out of the ERP?\n\nAdded records move to the recycle bin, changed records get their old values back and opening stock is taken off.`, { title: 'Undo import', confirmLabel: 'Undo import', tone: 'danger' })) return;
    setBusy(batch.id);
    try {
      const outcome = await undoImport(batch.id);
      notify?.(`Import undone: ${outcome?.removed ?? 0} removed, ${outcome?.restored ?? 0} restored.`);
      await Promise.all(['import-batches', 'module', 'cash-board', 'petty-cash', 'petty-cash-claims'].map(key => queryClient.invalidateQueries({ queryKey: [key] })));
    } catch (error) { notify?.(error.message, 'error'); } finally { setBusy(''); }
  };

  return <section className="ins-panel">
    <h2 className="ins-title"><History size={18} />Old records already in the ERP</h2>
    <p className="ins-hint" style={{ marginTop: 0 }}>These were imported before and still count in your figures. Undo takes them out.</p>
    <div className="ins-table-wrap"><table className="ins-table">
      <thead><tr><th>Import</th><th>Type</th><th className="num">Added</th><th className="num">Updated</th><th>When</th><th /></tr></thead>
      <tbody>{list.map(batch => <tr key={batch.id}>
        <td data-label="Import"><b>{batch.file_name || '—'}</b>{batch.sheet && <small>sheet {batch.sheet}</small>}{batch.status === 'Running' && <small>Interrupted</small>}</td>
        <td data-label="Type">{IMPORT_LABELS[batch.target] || batch.target}</td>
        <td data-label="Added" className="num">{batch.imported}</td>
        <td data-label="Updated" className="num">{batch.updated}</td>
        <td data-label="When">{shortDate(batch.created_at)}<small>{batch.by?.name || ''}</small></td>
        <td data-label="">{(isAdmin || FINANCE_CAN_UNDO.includes(batch.target)) && <button className="ins-btn" disabled={busy === batch.id} onClick={() => undo(batch)}><Undo2 size={15} />{busy === batch.id ? 'Undoing…' : 'Undo'}</button>}</td>
      </tr>)}</tbody>
    </table></div>
    <p className="ins-hint">Undo is not possible once other records use them.</p>
  </section>;
}
