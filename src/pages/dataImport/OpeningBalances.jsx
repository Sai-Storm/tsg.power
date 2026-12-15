import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Boxes, Download, HandCoins, Landmark, Plus, Save, Trash2, Upload } from 'lucide-react';
import { getOpeningCash, setOpeningCash } from '../../api/client.js';
import { confirmDialog } from '../../components/AskDialog.jsx';
import { toNumber } from '../../lib/importSchemas.js';
import { downloadTemplate, money, shortDate } from './shared.js';

// Starting figures for the day the ERP takes over from the old books.
export default function OpeningBalances({ isAdmin, notify, onImport }) {
  const queryClient = useQueryClient();
  const cash = useQuery({ queryKey: ['opening-cash'], queryFn: getOpeningCash, staleTime: 30_000 });
  const [accounts, setAccounts] = useState([{ account: 'Cash in hand', amount: '' }]);
  const [asOf, setAsOf] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!cash.data) return;
    setAsOf(cash.data.asOf || '');
    setAccounts(cash.data.accounts?.length
      ? cash.data.accounts.map(row => ({ account: row.account || '', amount: String(row.amount ?? '') }))
      : [{ account: 'Cash in hand', amount: cash.data.total ? String(cash.data.total) : '' }]);
  }, [cash.data]);

  const rows = accounts.map(row => ({ account: row.account.trim(), amount: toNumber(row.amount) }));
  const invalid = accounts.some(row => String(row.amount).trim() && toNumber(row.amount) == null);
  const total = rows.reduce((sum, row) => sum + (row.amount || 0), 0);
  const edit = (index, key) => event => setAccounts(old => old.map((row, i) => (i === index ? { ...row, [key]: event.target.value } : row)));

  const save = async () => {
    const clean = rows.filter(row => row.account || row.amount);
    if (clean.some(row => !row.account)) { notify?.('Give every amount an account name.', 'error'); return; }
    if (!await confirmDialog(`Set the opening cash and bank balance to ${money(total)}${asOf ? ` as of ${shortDate(asOf)}` : ''}?\n\nThe cash board and cash book start from this figure.`, { title: 'Opening cash and bank', confirmLabel: 'Save' })) return;
    setSaving(true);
    try {
      await setOpeningCash(asOf, clean.map(row => ({ account: row.account, amount: row.amount || 0 })));
      await Promise.all([queryClient.invalidateQueries({ queryKey: ['opening-cash'] }), queryClient.invalidateQueries({ queryKey: ['cash-board'] })]);
      notify?.('Opening balances saved.');
    } catch (error) { notify?.(error.message, 'error'); } finally { setSaving(false); }
  };

  return <>
    <section className="ins-panel">
      <h2 className="ins-title"><Landmark size={18} />Opening cash and bank <small>{cash.data?.updatedAt ? `last saved ${shortDate(cash.data.updatedAt)}` : 'not set yet'}</small></h2>
      <p className="ins-hint" style={{ marginTop: 0 }}>What was in each cash box and bank account on the day you started using the ERP. The cash board and cash book start from the total.</p>
      {cash.isError && <p className="ins-error">{cash.error?.message}</p>}
      <div className="ins-filters" style={{ marginTop: 12 }}>
        <label>Balances as of<input type="date" value={asOf} disabled={!isAdmin} onChange={event => setAsOf(event.target.value)} /></label>
      </div>
      <div className="di-accounts">
        {accounts.map((row, index) => <div className="di-account" key={index}>
          <input aria-label="Account" placeholder="Account, e.g. KBZ current account" value={row.account} disabled={!isAdmin} onChange={edit(index, 'account')} />
          <input aria-label="Amount" placeholder="Amount" inputMode="decimal" value={row.amount} disabled={!isAdmin} onChange={edit(index, 'amount')} className={toNumber(row.amount) == null && String(row.amount).trim() ? 'invalid' : ''} />
          {isAdmin && <button type="button" className="ins-btn" aria-label="Remove account" title="Remove" onClick={() => setAccounts(old => (old.length > 1 ? old.filter((_, i) => i !== index) : [{ account: '', amount: '' }]))}><Trash2 size={15} /></button>}
        </div>)}
      </div>
      <div className="di-total"><span>Total opening balance</span><b>{money(total)}</b></div>
      {isAdmin
        ? <div className="ins-actions" style={{ marginTop: 12 }}>
          <button type="button" className="ins-btn" onClick={() => setAccounts(old => [...old, { account: '', amount: '' }])}><Plus size={16} />Add account</button>
          <button type="button" className="ins-btn primary" disabled={saving || invalid || cash.isLoading} onClick={save}><Save size={16} />{saving ? 'Saving…' : 'Save opening balances'}</button>
        </div>
        : <p className="ins-hint">Only an administrator can change opening balances.</p>}
    </section>

    <div className="ins-two di-cards">
      <section className="ins-panel">
        <h2 className="ins-title"><HandCoins size={18} />Customer receivables</h2>
        <p className="ins-hint" style={{ marginTop: 0 }}>Invoices customers had not fully paid when you started. Each one becomes an issued invoice for the unpaid amount, so Receivables, reminders and customer statements are right from day one.</p>
        <div className="ins-actions" style={{ marginTop: 12 }}>
          <button type="button" className="ins-btn primary" onClick={() => onImport('receivables')}><Upload size={16} />Import unpaid invoices</button>
          <button type="button" className="ins-btn" onClick={() => downloadTemplate('receivables')}><Download size={16} />Template</button>
        </div>
      </section>
      <section className="ins-panel">
        <h2 className="ins-title"><Boxes size={18} />Opening stock</h2>
        <p className="ins-hint" style={{ marginTop: 0 }}>Quantities on the shelf when you started. New items can carry an opening quantity in the inventory import; for items already in the ERP import their quantities here.</p>
        {isAdmin
          ? <div className="ins-actions" style={{ marginTop: 12 }}>
            <button type="button" className="ins-btn primary" onClick={() => onImport('opening-stock')}><Upload size={16} />Import opening stock</button>
            <button type="button" className="ins-btn" onClick={() => downloadTemplate('opening-stock')}><Download size={16} />Template</button>
          </div>
          : <p className="ins-hint">Only an administrator can add stock.</p>}
      </section>
    </div>
  </>;
}
