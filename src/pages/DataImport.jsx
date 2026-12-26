import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Download, FileSpreadsheet, History, Landmark, Undo2 } from 'lucide-react';
import { listImportBatches, undoImport } from '../api/client.js';
import { confirmDialog } from '../components/AskDialog.jsx';
import { IMPORT_TARGETS } from '../lib/importSchemas.js';
import { isAdminRole } from '../lib/roles.js';
import { HISTORY_MODULES, MODULE_GROUPS, canUseModule } from './HistoricalRecords.jsx';
import DocumentArchive from './dataImport/DocumentArchive.jsx';
import ExcelFiles from './dataImport/ExcelFiles.jsx';
import OpeningBalances from './dataImport/OpeningBalances.jsx';
import { downloadTemplate, shortDate } from './dataImport/shared.js';
import '../insights.css';
import '../dataimport.css';

// Import old data: historical records for every module (typed or pasted from
// Excel, stored in their own module and linked together), old Excel files kept
// and opened inside the ERP, opening balances, and an archive of old documents.

export default function DataImport({ user, notify }) {
  const isAdmin = isAdminRole(user?.role);
  const { state } = useLocation();
  const [tab, setTab] = useState(['history', 'files', 'opening', 'archive'].includes(state?.tab) ? state.tab : 'history');
  const modules = MODULE_GROUPS.flatMap(([, keys]) => keys).filter(key => canUseModule(key, isAdmin)).map(key => [key, HISTORY_MODULES[key].label]);
  const tabs = [['history', History, 'Historical records'], ['files', FileSpreadsheet, 'Excel files'], ['opening', Landmark, 'Opening balances'], ['archive', Archive, 'Document archive']];
  return <div className="ins-root di-root">
    <div className="page-heading ins-heading">
      <div><div className="eyebrow">MANAGEMENT</div><h1>Import old data</h1><p>Bring your old records into the ERP.</p></div>
    </div>
    <div className="di-tabs" role="tablist">
      {tabs.map(([key, Icon, label]) => <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}><Icon size={17} />{label}</button>)}
    </div>
    {tab === 'history' && <HistoryHub isAdmin={isAdmin} notify={notify} />}
    {tab === 'files' && <ExcelFiles modules={modules} isAdmin={isAdmin} notify={notify} />}
    {tab === 'opening' && <OpeningBalances isAdmin={isAdmin} notify={notify} />}
    {tab === 'archive' && <DocumentArchive isAdmin={isAdmin} notify={notify} />}
  </div>;
}

// Every module, grouped: each opens its own historical records.
function HistoryHub({ isAdmin, notify }) {
  const queryClient = useQueryClient();
  const refresh = () => Promise.all(['import-batches', 'historical-batches', 'historical-records', 'module'].map(key => queryClient.invalidateQueries({ queryKey: [key] })));
  return <>
    <section className="ins-panel">
      <h2 className="ins-title">Historical records<small>Pick a module. Start with customers, staff and machines.</small></h2>
      {MODULE_GROUPS.map(([group, keys]) => {
        const allowed = keys.filter(key => canUseModule(key, isAdmin));
        if (!allowed.length) return null;
        return <div key={group} className="di-hist-group"><h3>{group}</h3>
          <div className="di-hist-cards">
            {allowed.map(key => <Link key={key} className="di-card hist-card" to={`/historical-records/${key}`}><History size={20} /><b>{HISTORY_MODULES[key].label}</b></Link>)}
          </div>
        </div>;
      })}
    </section>
    <section className="ins-panel">
      <h2 className="ins-title"><FileSpreadsheet size={18} />Blank Excel sheets<small>The same columns as each module's page. Fill one in, copy it with its column names, and paste it there.</small></h2>
      <div className="di-templates">
        {MODULE_GROUPS.flatMap(([, keys]) => keys).filter(key => canUseModule(key, isAdmin)).map(key => <button key={key} type="button" className="ins-btn" aria-label={`Blank Excel sheet for ${HISTORY_MODULES[key].label}`}
          onClick={() => downloadTemplate(key, HISTORY_MODULES[key]).catch(error => notify?.(error.message, 'error'))}><Download size={15} />{HISTORY_MODULES[key].label}</button>)}
      </div>
    </section>
    <RecentImports isAdmin={isAdmin} notify={notify} onChanged={refresh} />
  </>;
}

// ---------------------------------------------------------------------------
// Recent saves and imports, each one undoable

function RecentImports({ isAdmin, notify, onChanged }) {
  const batches = useQuery({ queryKey: ['import-batches'], queryFn: listImportBatches, staleTime: 20_000 });
  const [busy, setBusy] = useState('');
  const list = batches.data || [];
  if (batches.isError) return <section className="ins-panel"><h2 className="ins-title"><History size={18} />Recent saves</h2><p className="ins-error">{/import_batches/.test(batches.error?.message || '') ? 'The import tables are missing. Run the newest files in supabase/migrations, then reload.' : batches.error?.message}</p></section>;
  if (!list.length) return null;

  const undo = async batch => {
    if (!await confirmDialog(`Undo the import of ${batch.file_name || 'this file'}?\n\nAdded records move to the recycle bin, updated records get their previous values back and opening stock is taken off.`, { title: 'Undo import', confirmLabel: 'Undo import', tone: 'danger' })) return;
    setBusy(batch.id);
    try {
      const outcome = await undoImport(batch.id);
      notify?.(`Import undone: ${outcome?.removed ?? 0} removed, ${outcome?.restored ?? 0} restored.`);
      await onChanged();
    } catch (error) { notify?.(error.message, 'error'); } finally { setBusy(''); }
  };

  return <section className="ins-panel">
    <h2 className="ins-title"><History size={18} />Recent saves</h2>
    <div className="ins-table-wrap"><table className="ins-table">
      <thead><tr><th>Saved</th><th>Module</th><th className="num">Added</th><th className="num">Updated</th><th>When</th><th>Status</th><th /></tr></thead>
      <tbody>{list.map(batch => {
        const schema = IMPORT_TARGETS[batch.target];
        const canUndo = batch.status !== 'Undone' && (batch.status === 'Running' || batch.imported > 0 || batch.updated > 0) && (isAdmin || !schema?.adminOnly);
        return <tr key={batch.id}>
          <td data-label="Saved"><b>{batch.file_name || '—'}</b>{batch.sheet && <small>sheet {batch.sheet}</small>}</td>
          <td data-label="Module">{HISTORY_MODULES[batch.target]?.label || (batch.target === 'cash-entries' ? 'Cash & bank' : schema?.label || batch.target)}</td>
          <td data-label="Added" className="num">{batch.imported}</td>
          <td data-label="Updated" className="num">{batch.updated}</td>
          <td data-label="When">{shortDate(batch.created_at)}<small>{batch.by?.name || ''}</small></td>
          <td data-label="Status"><span className={`ins-tag ${batch.status === 'Undone' ? 'di-tag-undone' : ''}`}>{batch.status === 'Running' ? 'Interrupted' : batch.status}</span>{batch.undone_at && <small>{shortDate(batch.undone_at)}</small>}</td>
          <td data-label="">{canUndo && <button className="ins-btn" disabled={busy === batch.id} onClick={() => undo(batch)}><Undo2 size={15} />{busy === batch.id ? 'Undoing…' : 'Undo'}</button>}</td>
        </tr>;
      })}</tbody>
    </table></div>
    <p className="ins-hint">Undo is not possible once other records use the imported ones.</p>
  </section>;
}
