import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, BriefcaseBusiness, CalendarOff, ClipboardCheck, Download, FileText,
  HandCoins, IdCard, Landmark, LayoutDashboard, PackageCheck, ReceiptText, ShoppingCart, UsersRound, Wallet,
} from 'lucide-react';
import { apiRequest, listPettyCashClaims, myStaffRecord } from '../api/client.js';
import PageHeader from '../components/PageHeader.jsx';
import { moduleInfo } from '../data.js';
import { normalizeList } from '../lib/records.js';
import { isAdminRole, isEmployeeRole } from '../lib/roles.js';
import { formatDelta, moneyText, resolveDashboardMetric } from './dashboard/metrics.js';
import useMyWork from './dashboard/useMyWork.js';
import { MetricCard } from './dashboard/widgets.jsx';
import { AdminCharts, RecentPayments } from './dashboard/AdminPanels.jsx';
import { JobStatusPanel, RecentJobs } from './dashboard/EmployeePanels.jsx';
import '../operations.css';

// Admin sees the company; Staff and Finance see their own work (Finance also
// gets shortcuts to the money pages).

const ADMIN_ACTIONS = [
  ['Cash board', Wallet, '/cash-board'],
  ['Invoice & income', ReceiptText, '/income'],
  ['Team schedule', ClipboardCheck, '/schedule'],
  ['Manage staff', UsersRound, '/staff'],
  ['Petty cash claims', ReceiptText, '/petty-cash'],
];
const STAFF_ACTIONS = [
  ['My job orders', BriefcaseBusiness, '/jobs'],
  ['Team schedule', ClipboardCheck, '/schedule'],
  ['New quotation', FileText, '/quotations', true],
  ['New invoice', ReceiptText, '/invoices', true],
  ['New service report', ClipboardCheck, '/service-reports', true],
  ['Request material', PackageCheck, '/material-requests', true],
  ['My petty cash', Wallet, '/petty-cash'],
  ['TSG Library', FileText, '/library'],
  ['Register leave', CalendarOff, '/leave-overtime', true],
];
const FINANCE_ACTIONS = [
  ['Petty cash', Wallet, '/petty-cash'],
  ['Cash board', Landmark, '/cash-board'],
  ['Receivables', HandCoins, '/receivables'],
  ['Purchasing', ShoppingCart, '/purchasing'],
];

// Waiting items as bars: the longest bar is the biggest queue.
function PendingPanel({ title, total, items }) {
  const max = Math.max(1, ...items.map(([, , , count]) => Number(count) || 0));
  return (
    <section className="panel pending-panel">
      <div className="panel-heading">
        <div><h2>{title}</h2></div>
        <span className="attention-count" title="Total waiting">{total ?? '—'}</span>
      </div>
      <div className="pending-bars">
        {items.map(([label, Icon, to, count]) => (
          <Link to={to} key={label} className="pending-bar-row">
            <span className="pending-bar-label"><Icon size={16} />{label}</span>
            <span className="pending-bar-track"><span style={{ width: `${((Number(count) || 0) / max) * 100}%` }} /></span>
            <b>{count ?? '—'}</b><ArrowRight size={14} />
          </Link>
        ))}
      </div>
    </section>
  );
}

export default function Dashboard({ user }) {
  const isAdmin = isAdminRole(user.role);
  const isEmployee = isEmployeeRole(user.role);
  const dashboardQuery = useQuery({ queryKey: ['dashboard', user.role], queryFn: () => apiRequest('/dashboard'), staleTime: 30_000 });
  const dashboardData = dashboardQuery.data?.data || dashboardQuery.data || {};
  const liveCounts = dashboardData.counts || dashboardData.stats || dashboardData;
  const pettyClaims = useQuery({ queryKey: ['dashboard-petty-claims', user.role], queryFn: () => listPettyCashClaims().catch(() => []), enabled: isAdmin, staleTime: 20_000 });
  const cashQuery = useQuery({ queryKey: ['dashboard-cash', user.role], queryFn: () => apiRequest('/cash-claims?page=1&limit=5'), enabled: isAdmin, staleTime: 20_000 });
  const cashRows = normalizeList(cashQuery.data, moduleInfo['cash-claims'].columns);
  const mine = useMyWork(user, liveCounts, isEmployee);
  const metric = keys => resolveDashboardMetric(liveCounts, keys);
  const outstandingAmount = metric(['outstandingPayments', 'unpaidInvoices', 'unpaidInvoiceTotal', 'invoices.unpaidTotal']);

  const stats = isAdmin ? [
    { label: 'Total revenue', value: metric(['totalRevenue', 'revenue', 'revenueTotal', 'income.total']) ?? '—', delta: dashboardData.comparisons?.revenue, target: '/income', icon: ArrowUpRight, color: 'blue' },
    { label: 'Outstanding payments', value: outstandingAmount ?? '—', delta: dashboardData.comparisons?.outstanding, target: '/receivables', icon: ReceiptText, color: 'amber' },
    { label: 'Total expenses', value: metric(['totalExpenses', 'expenses', 'expenseTotal', 'expense.total']) ?? '—', delta: dashboardData.comparisons?.expenses, target: '/cash-claims', icon: ArrowDownRight, color: 'violet' },
    { label: 'Net cash balance', value: metric(['netCashBalance', 'cashBalance', 'cash_balance', 'cash.netBalance']) ?? '—', delta: dashboardData.comparisons?.cash, target: '/cash-board', icon: Wallet, color: 'green' },
  ] : [
    { label: 'My assigned jobs', value: mine?.assignedJobs ?? 0, target: '/jobs', icon: BriefcaseBusiness, color: 'blue' },
    { label: "Today's schedule", value: mine?.todaysJobs ?? 0, target: '/jobs', icon: ClipboardCheck, color: 'violet' },
    { label: 'Petty cash claims to be repaid', value: mine?.claimsNotRepaid ?? 0, target: '/petty-cash', icon: ReceiptText, color: 'amber' },
    { label: 'Petty cash in hand', value: mine?.pettyInHand ?? 0, target: '/petty-cash', icon: Wallet, color: 'green' },
    { label: 'Pending quotations', value: metric(['pendingQuotations', 'pending_quotations', 'quotations.pending']) ?? '—', target: '/quotations', icon: FileText, color: 'teal' },
  ];
  const pendingItems = [
    !isAdmin && ['Quotations', FileText, '/quotations', metric(['pendingQuotations', 'pending_quotations'])],
    isAdmin && ['Petty cash claims to check', ReceiptText, '/petty-cash', (pettyClaims.data || []).filter(claim => claim.status === 'Submitted').length],
    ['Material requests', PackageCheck, '/material-requests', metric(['pendingMaterialRequests', 'pending_material_requests'])],
  ].filter(Boolean);
  // Everyone with a staff record is asked to store their national ID card once.
  const me = useQuery({ queryKey: ['my-staff-record'], queryFn: myStaffRecord, staleTime: 5 * 60_000 });
  const idMissing = me.data && me.data.national_id && me.data.national_id !== 'Front & back';
  const actions = isAdmin ? ADMIN_ACTIONS : user.role === 'Finance' ? [...FINANCE_ACTIONS, ...STAFF_ACTIONS] : STAFF_ACTIONS;

  return (
    <>
      <PageHeader icon={LayoutDashboard} title={isAdmin ? 'Operations Overview' : 'My work'}
        subtitle={isAdmin ? 'A clear view of service, finance and customer activity.' : 'Your assigned work and items needing attention.'}>
        <button className="secondary-button" onClick={() => window.print()}><Download size={15} />Export overview</button>
      </PageHeader>
      {idMissing && <div className="nid-reminder" role="status"><IdCard size={18} /><span>Please store your national ID card (front and back) in the ERP. {me.data.national_id === 'Not stored' ? 'Nothing is stored yet.' : `${me.data.national_id}.`}</span><Link to="/profile">Add it in My profile</Link></div>}
      {dashboardQuery.isError && <div className="dashboard-api-error" role="status">Live summary is temporarily unavailable. Module data remains available below.</div>}

      <div className="stat-grid">
        {stats.map((stat, index) => (
          <MetricCard key={stat.label} stat={stat} index={index}
            value={moneyText(stat.value, /revenue|payment|expense|cash|claim/i.test(stat.label))}
            delta={formatDelta(stat.delta)} />
        ))}
      </div>

      <div className="dashboard-quick">
        <section className="panel quick-panel">
          <div className="panel-heading"><div><h2>Quick actions</h2></div></div>
          <div className="quick-links">
            {actions.map(([label, Icon, target, openCreate]) => (
              <Link to={target} state={openCreate ? { openCreate: true, form: target.replace(/^\//, '') } : undefined} key={label}>
                <span className="quick-icon"><Icon size={18} /></span><span>{label}</span><ArrowRight size={15} className="quick-arrow" />
              </Link>
            ))}
          </div>
        </section>
      </div>

      <div className={`dash-panels ${isAdmin ? 'dash-admin' : 'dash-staff'}`}>
        {isAdmin ? <>
          <AdminCharts dashboardData={dashboardData} outstandingAmount={outstandingAmount} />
          <RecentPayments cashQuery={cashQuery} cashRows={cashRows} />
        </> : <JobStatusPanel dashboardData={dashboardData} />}
        <PendingPanel title={isAdmin ? 'Pending approvals' : 'My outstanding items'} total={metric(['pendingApprovals', 'pending_approvals', 'approvals.pending'])} items={pendingItems} />
        {!isAdmin && <RecentJobs />}
      </div>
    </>
  );
}
