import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './shell.css';
import './motion.css';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, Bell, Check, ChevronRight, Download, IdCard, Info, DatabaseZap, Menu, Moon, PanelLeftClose, PanelLeftOpen, Search, ShieldCheck, Sun, X } from 'lucide-react';
import { apiRequest, companyDetails, welcomeVoiceSettings } from './api/client.js';
import { getCurrentUser, onAuthStateChange, signInWithGoogle, signInWithPassword, signOut as endSession } from './api/auth.js';
import { isSupabaseConfigured } from './api/supabase.js';
import { navigation } from './data.js';
import { AskHost } from './components/AskDialog.jsx';
import { refreshCompany, setCompanyLoader } from './lib/company.js';
import { setPreviewHost } from './lib/filePreview.js';
import { LoadingPercent, PercentSpinner } from './components/LoadingPercent.jsx';
import LanguageSwitch from './components/LanguageSwitch.jsx';
import NavMenu from './components/NavMenu.jsx';
import ProfileMenu from './components/ProfileMenu.jsx';
import Login, { LoginNotice, SignInSuccess } from './pages/Login.jsx';
import { rememberVoiceSetting, rememberedVoiceSetting, speakWelcome } from './lib/welcomeVoice.js';
import ResetPassword from './pages/ResetPassword.jsx';
import { initials } from './lib/records.js';
import { initialUser, oauthErrorFromUrl } from './lib/session.js';
import { isAdminRole, isFinanceRole } from './lib/roles.js';
import { useSchemaCheck, useUnreadCount } from './lib/useAppStatus.js';
import { useScrollReveal } from './lib/useScrollReveal.js';
import { shownText } from './lib/language.js';
import { useBellRing } from './lib/bell.js';
import { startFloatLabels } from './lib/floatLabels.js';
import { startMotion, switchThemeFrom } from './lib/motion.js';

// App shell: sign-in, sidebar, top bar and routes. Each page is loaded only
// when it is first opened, so the first visit downloads far less code.
const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const ProfilePage = lazy(() => import('./pages/ProfilePage.jsx'));
const ReportsPage = lazy(() => import('./pages/ReportsPage.jsx'));
const JobProfitability = lazy(() => import('./pages/JobProfitability.jsx'));
const TeamSchedule = lazy(() => import('./TeamSchedule.jsx'));
const CashBoard = lazy(() => import('./CashBoard.jsx'));
const Receivables = lazy(() => import('./pages/Receivables.jsx'));
const Purchasing = lazy(() => import('./pages/Purchasing.jsx'));
const ManagementReport = lazy(() => import('./pages/ManagementReport.jsx'));
const DataImport = lazy(() => import('./pages/DataImport.jsx'));
const HistoricalRecords = lazy(() => import('./pages/HistoricalRecords.jsx'));
const SettingsPage = lazy(() => import('./pages/SettingsPage.jsx'));
const LeaveOvertime = lazy(() => import('./pages/LeaveOvertime.jsx'));
const NewsMoments = lazy(() => import('./pages/NewsMoments.jsx'));
const BirthdayHost = lazy(() => import('./components/BirthdayCard.jsx').then(module => ({ default: module.BirthdayHost })));
const MySalary = lazy(() => import('./pages/MySalary.jsx'));
const PettyCash = lazy(() => import('./pages/PettyCash.jsx'));
const Vehicles = lazy(() => import('./pages/Vehicles.jsx'));
const Library = lazy(() => import('./pages/Library.jsx'));
const CelebrationHost = lazy(() => import('./components/Celebrations.jsx').then(module => ({ default: module.CelebrationHost })));
const ModuleRoute = lazy(() => import('./modules/ModulePage.jsx'));
const FilePreview = lazy(() => import('./components/FilePreview.jsx'));
const MyIdCardDialog = lazy(() => import('./components/IdCardDialog.jsx').then(module => ({ default: module.MyIdCardDialog })));

// PDF and Excel exports open here first, with Download and Close.
function FilePreviewHost({ notify }) {
  const [item, setItem] = useState(null);
  const close = useCallback(() => setItem(null), []);
  useEffect(() => setPreviewHost(setItem), []);
  return item && <Suspense fallback={null}><FilePreview item={item} notify={notify} onClose={close} /></Suspense>;
}

const PAGE_TITLES = { '/reports': 'Reports', '/cash-board': 'Cash board', '/job-profitability': 'Job profitability', '/receivables': 'Receivables', '/purchasing': 'Purchasing', '/management-report': 'Management report', '/data-import': 'Import old data' };

// Full-screen loading screen (same look as the one in index.html).
export function AppSplash({ title = 'Loading TSG Power', detail = 'Getting things ready for you' }) {
  return <div className="app-splash" role="status" aria-live="polite">
    <div className="app-splash-mark"><span className="app-splash-ring" /><span className="app-splash-ring slow" /><img src="/tsg-mark.png" alt="TSG Power" /></div>
    <LoadingPercent since={0} />
    <div className="app-splash-text"><b className="app-splash-dots">{title}</b><span>{detail}</span></div>
  </div>;
}

function PageLoading() {
  const [slow, setSlow] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => setSlow(true), 8000); return () => window.clearTimeout(timer); }, []);
  const reload = async () => {
    // Drop the saved app files first, so a stale copy cannot load again.
    try { await Promise.all((await caches.keys()).map(key => caches.delete(key))); } catch { /* no cache */ }
    try { await Promise.all((await navigator.serviceWorker.getRegistrations()).map(item => item.unregister())); } catch { /* no worker */ }
    window.location.reload();
  };
  return <div className="page-loading" role="status" aria-live="polite"><PercentSpinner /><span className="app-splash-dots">Loading page</span>
    {slow && <span>Taking too long. <button type="button" className="secondary-button" onClick={reload}>Reload page</button></span>}
  </div>;
}

export default function App() {
  const [user, setUser] = useState(initialUser);
  // While Supabase restores the session (reload, new tab, Google redirect) show a splash instead of flashing the login page.
  const [authChecking, setAuthChecking] = useState(() => isSupabaseConfigured && !initialUser());
  const [menuOpen, setMenuOpen] = useState(false);
  // Computers: the side menu can be hidden for a wider page. Remembered on this device.
  const [sideHidden, setSideHidden] = useState(() => { try { return localStorage.getItem('tsg-side-hidden') === '1'; } catch { return false; } });
  const [toast, setToast] = useState(null);
  const [loginNotice, setLoginNotice] = useState(null);
  const [welcome, setWelcome] = useState(null);
  const [globalSearch, setGlobalSearch] = useState('');
  const [idCardOpen, setIdCardOpen] = useState(false);
  const pageRef = useRef(null);
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem('tsg-theme') === 'light' ? 'light' : 'dark'; } catch { return 'dark'; } });
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#c6d9fb' : '#0a2353');
    try { localStorage.setItem('tsg-theme', theme); } catch { /* Theme preference is session-only when storage is unavailable. */ }
  }, [theme]);
  useEffect(() => {
    try { localStorage.setItem('tsg-side-hidden', sideHidden ? '1' : '0'); } catch { /* private mode: this visit only */ }
  }, [sideHidden]);
  useEffect(() => startMotion(), []);
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);
  useEffect(() => {
    if (!menuOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const closeOnEscape = event => { if (event.key === 'Escape') setMenuOpen(false); };
    window.addEventListener('keydown', closeOnEscape);
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener('keydown', closeOnEscape); };
  }, [menuOpen]);

  // tone: 'success' (default), 'error' or 'info'. Errors stay longer.
  const notify = (message, tone = 'success') => {
    if (!message) return;
    const id = Date.now() + Math.random();
    setToast({ id, message: String(message), tone });
    window.setTimeout(() => setToast(current => (current?.id === id ? null : current)), tone === 'error' ? 6500 : 3500);
  };
  // Only problems get a pop-up; a successful sign-in just opens the dashboard.
  const showLoginNotice = message => {
    const id = Date.now();
    setLoginNotice({ id, message });
    window.setTimeout(() => setLoginNotice(current => (current?.id === id ? null : current)), LoginNotice.duration);
  };
  // After signing in: open the dashboard and show the success tick over it.
  const openDashboard = signedIn => {
    setLoginNotice(null);
    navigate('/', { replace: true });
    const name = String(signedIn?.name || '').trim().split(/\s+/)[0];
    setWelcome({ id: Date.now(), name: name || 'there' });
    // Spoken greeting, unless the admin switched it off (Settings > Sign-in voice).
    // Uses the setting remembered on this device so it starts at once; the
    // first sign-in on a device waits for the server.
    const remembered = rememberedVoiceSetting();
    if (remembered) {
      if (remembered.enabled) speakWelcome(remembered.text || undefined);
      welcomeVoiceSettings().then(rememberVoiceSetting).catch(() => {});
    } else {
      welcomeVoiceSettings().then(voice => { rememberVoiceSetting(voice); if (voice.enabled) speakWelcome(voice.text); }).catch(() => speakWelcome());
    }
  };
  const closeWelcome = useCallback(() => setWelcome(null), []);
  const login = async credentials => {
    const nextUser = await signInWithPassword(credentials.email, credentials.password);
    sessionStorage.removeItem('tsg_token');
    sessionStorage.removeItem('tsg_refresh_token');
    sessionStorage.setItem('tsg_user', JSON.stringify(nextUser));
    setUser(nextUser);
    openDashboard(nextUser);
  };
  const loginWithGoogle = async () => { sessionStorage.setItem('tsg-login-pending', 'google'); await signInWithGoogle(); };
  const logout = () => {
    endSession().catch(() => {});
    ['tsg_user', 'tsg_token', 'tsg_refresh_token'].forEach(key => sessionStorage.removeItem(key));
    setUser(null);
  };

  useEffect(() => {
    const sync = () => setUser(initialUser());
    window.addEventListener('tsg-user-updated', sync);
    return () => window.removeEventListener('tsg-user-updated', sync);
  }, []);
  useEffect(() => {
    if (user && sessionStorage.getItem('tsg-login-pending') === 'google') {
      sessionStorage.removeItem('tsg-login-pending');
      openDashboard(user);
    }
  }, [user]);
  // Keep the remembered sign-in voice setting up to date on this device.
  const signedInId = user?.id;
  useEffect(() => {
    if (!signedInId) return;
    welcomeVoiceSettings().then(rememberVoiceSetting).catch(() => {});
  }, [signedInId]);
  // Daily reminders and alerts (also scheduled in the database when pg_cron is
  // on). Each one is sent at most once a day, so calling them on login is safe.
  useEffect(() => {
    if (!isFinanceRole(user?.role)) return;
    apiRequest('/alerts/daily', { method: 'POST' }).catch(() => {});
  }, [user?.id, user?.role]);
  // Letterhead, phone numbers, bank details... for printed documents (Settings > Company & lists).
  useEffect(() => { if (user?.id) { setCompanyLoader(companyDetails); refreshCompany().catch(() => {}); } }, [user?.id]);
  const unread = useUnreadCount(user);
  const bellRinging = useBellRing(unread);
  useEffect(() => startFloatLabels(document.body), []);
  // When the browser stops a form because a required box is empty, outline
  // every empty box in that form (not only the first one).
  useEffect(() => {
    const markForm = event => { (event.target.form || event.target.closest?.('form, .modal'))?.classList.add('show-missing'); };
    document.addEventListener('invalid', markForm, true);
    return () => document.removeEventListener('invalid', markForm, true);
  }, []);
  const schemaProblem = useSchemaCheck(user);
  useScrollReveal(pageRef, `${location.pathname}|${user?.id || ''}`);
  useEffect(() => {
    let active = true;
    const redirectError = oauthErrorFromUrl();
    const pendingGoogle = sessionStorage.getItem('tsg-login-pending') === 'google';
    if (redirectError) { sessionStorage.removeItem('tsg-login-pending'); showLoginNotice(redirectError); }
    getCurrentUser().then(nextUser => {
      if (active && nextUser) { sessionStorage.setItem('tsg_user', JSON.stringify(nextUser)); setUser(nextUser); return; }
      if (active && pendingGoogle && !redirectError) { sessionStorage.removeItem('tsg-login-pending'); showLoginNotice('Google sign-in did not complete. Please try again.'); }
    }).catch(() => {
      if (active && pendingGoogle) { sessionStorage.removeItem('tsg-login-pending'); showLoginNotice('Google sign-in could not be completed. Please try again.'); }
    }).finally(() => { if (active) setAuthChecking(false); });
    const listener = onAuthStateChange((nextUser, event) => {
      if (!active) return;
      setAuthChecking(false);
      if (event === 'SIGNED_OUT' || !nextUser) { sessionStorage.removeItem('tsg_user'); setUser(null); return; }
      sessionStorage.setItem('tsg_user', JSON.stringify(nextUser));
      setUser(nextUser);
    });
    return () => { active = false; listener.unsubscribe(); };
  }, []);

  // Opened from the password-reset email: choose a new password first.
  if (location.pathname === '/reset-password') return <ResetPassword onDone={saved => {
    if (!saved) { endSession().catch(() => {}); ['tsg_user', 'tsg_token', 'tsg_refresh_token'].forEach(key => sessionStorage.removeItem(key)); setUser(null); }
    navigate('/', { replace: true });
    if (saved) notify('Password changed.');
  }} />;
  if (!user && authChecking) return <AppSplash title="Checking your sign-in" detail="One moment, please" />;
  if (!user) return <>
    <Login onLogin={login} onGoogleLogin={loginWithGoogle} onLoginError={showLoginNotice} onClearLoginNotice={() => setLoginNotice(null)} notice={loginNotice} />
    <LoginNotice notice={loginNotice} onClose={() => setLoginNotice(null)} />
    <AskHost />
  </>;

  const isAdmin = isAdminRole(user.role);
  const isFinance = isFinanceRole(user.role);
  const currentPage = (navigation.find(item => item.path === location.pathname && item.roles?.includes(user.role)) || navigation.find(item => item.path === location.pathname))?.label || PAGE_TITLES[location.pathname] || (location.pathname.startsWith('/historical-records') ? 'Historical records' : 'Dashboard');
  const matchingModules = navigation.filter(item => item.path && item.roles?.includes(user.role) && `${item.label} ${shownText(item.label)}`.toLowerCase().includes(globalSearch.trim().toLowerCase())).slice(0, 6);
  const financeOnly = element => (isFinance ? element : <Navigate to="/" replace />);
  const adminOnly = element => (isAdmin ? element : <Navigate to="/" replace />);
  const unreadLabel = unread > 99 ? '99+' : String(unread);

  return <div className={`app-shell${sideHidden ? ' side-hidden' : ''}`}>
    <aside id="side-menu" className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
      <div className="brand">
        <img className="brand-logo" src="/tsg-logo.png" alt="TSG Power Engineering Co., Ltd." />
        <button className="icon-button close-menu" onClick={() => setMenuOpen(false)} aria-label="Close menu"><X size={18} /></button>
      </div>
      <Link to="/profile" className="side-profile" onClick={() => setMenuOpen(false)} title="My profile">
        <span className="side-avatar">{user.avatar ? <img src={user.avatar} alt="" /> : initials(user.name)}</span>
        <span className="side-profile-copy"><b>{user.name}</b><small>{user.email || user.username}</small></span>
        <span className="side-role-pill">{user.role}</span>
      </Link>
      {!isAdmin && <button type="button" className="side-idcard" onClick={() => { setIdCardOpen(true); setMenuOpen(false); }}><span className="side-idcard-icon"><IdCard size={19} /></span><span className="side-idcard-text"><b>Download ID card</b><small>Your staff card</small></span><Download size={17} className="side-idcard-go" /></button>}
      <div className="global-module-search side-search">
        <Search size={16} />
        <input aria-label="Search modules" placeholder="Search modules…" value={globalSearch} onChange={event => setGlobalSearch(event.target.value)}
          onKeyDown={event => { if (event.key === 'Escape') setGlobalSearch(''); if (event.key === 'Enter' && matchingModules[0]) { navigate(matchingModules[0].path); setGlobalSearch(''); setMenuOpen(false); } }} />
        {globalSearch && <button aria-label="Clear search" onClick={() => setGlobalSearch('')}><X size={14} /></button>}
        {globalSearch && <div className="module-search-results">
          {matchingModules.length
            ? matchingModules.map(item => <Link key={item.path} to={item.path} onClick={() => { setGlobalSearch(''); setMenuOpen(false); }}><item.icon size={17} /><span>{item.label}</span><ArrowRight size={14} /></Link>)
            : <span>No matching modules</span>}
        </div>}
      </div>
      <nav className="nav-list" aria-label="Main menu">
        <NavMenu navigation={navigation} role={user.role} unread={unread} unreadLabel={unreadLabel} onNavigate={() => setMenuOpen(false)} />
      </nav>
      <div className="sidebar-bottom"><div className="sidebar-version">TSG Management System <span>v1.0.0</span></div></div>
    </aside>
    {menuOpen && <button className="sidebar-scrim" aria-label="Close menu" onClick={() => setMenuOpen(false)} />}

    <main className="main-panel">
      <header className="topbar">
        <div className="topbar-left">
          <button className="icon-button mobile-menu" onClick={() => setMenuOpen(true)} aria-label="Open menu"><Menu size={19} /></button>
          <button type="button" className="top-icon side-toggle" onClick={() => setSideHidden(hidden => !hidden)} aria-expanded={!sideHidden} aria-controls="side-menu"
            aria-label={sideHidden ? 'Show menu' : 'Hide menu'} title={sideHidden ? 'Show menu' : 'Hide menu'}>{sideHidden ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}</button>
          <div className="breadcrumbs"><span>Workspace</span><ChevronRight size={14} /><b>{currentPage}</b></div>
        </div>
        <div className="topbar-right">
          <div className="today-label"><span className="today-dot" />System operational</div>
          <Link to="/notifications" className={`top-icon bell-icon${bellRinging ? ' ringing' : ''}${unread > 0 ? ' has-unread' : ''}`} aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}><Bell size={19} />{unread > 0 && <i className="top-count">{unreadLabel}</i>}</Link>
          <LanguageSwitch onError={message => notify(message, 'error')} />
          <button className="top-icon theme-toggle" onClick={event => {
            const next = theme === 'dark' ? 'light' : 'dark';
            switchThemeFrom(event.currentTarget, () => { document.documentElement.dataset.theme = next; setTheme(next); });
          }} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} appearance`} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} appearance`}>{theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}</button>
          <div className="top-divider" />
          <ProfileMenu user={user} isAdmin={isAdmin} onLogout={logout} notify={notify} />
        </div>
      </header>

      <div className="page-content">
        {schemaProblem && <div className="schema-banner" role="alert">
          <DatabaseZap size={20} />
          <div>
            <b>Database update needed</b>
            {isAdmin
              ? <span>The app was updated but the database was not (database version {schemaProblem.current}, needs {schemaProblem.required}). Run the newest files in <code>supabase/migrations</code> in the Supabase SQL Editor, then reload. Some pages will show errors until then.</span>
              : <span>The system is being updated. Some pages may not work until an admin finishes the update.</span>}
          </div>
        </div>}
        <Suspense fallback={null}><BirthdayHost user={user} showBanner={location.pathname === '/'} notify={notify} /></Suspense>
        <Suspense fallback={null}><CelebrationHost user={user} /></Suspense>
        <div className="page-transition" key={location.pathname} ref={pageRef}>
        <Suspense fallback={<PageLoading />}>
          <Routes>
            <Route path="/" element={<Dashboard user={user} />} />
            <Route path="/profile" element={<ProfilePage user={user} notify={notify} />} />
            <Route path="/schedule" element={<TeamSchedule user={user} />} />
            <Route path="/cash-board" element={financeOnly(<CashBoard user={user} notify={notify} />)} />
            <Route path="/reports" element={financeOnly(<ReportsPage notify={notify} />)} />
            <Route path="/job-profitability" element={financeOnly(<JobProfitability notify={notify} />)} />
            <Route path="/receivables" element={financeOnly(<Receivables notify={notify} />)} />
            <Route path="/purchasing" element={financeOnly(<Purchasing notify={notify} />)} />
            {/* The old staff advances and expense claims were replaced by Petty cash. */}
            {['/my-expense-claims', '/my-claims', '/staff-claims', '/my-advances', '/advances', '/advance-overview'].map(path => <Route key={path} path={path} element={<Navigate to="/petty-cash" replace />} />)}
            <Route path="/management-report" element={financeOnly(<ManagementReport />)} />
            <Route path="/data-import" element={financeOnly(<DataImport user={user} notify={notify} />)} />
            <Route path="/historical-records" element={<Navigate to="/historical-records/income" replace />} />
            <Route path="/historical-records/:module" element={financeOnly(<HistoricalRecords user={user} notify={notify} />)} />
            <Route path="/settings" element={adminOnly(<SettingsPage user={user} notify={notify} />)} />
            <Route path="/company-setup" element={<Navigate to="/settings" replace />} />
            <Route path="/leave-overtime" element={<LeaveOvertime user={user} notify={notify} />} />
            <Route path="/my-salary" element={<MySalary />} />
            <Route path="/news" element={<NewsMoments user={user} notify={notify} />} />
            <Route path="/petty-cash" element={<PettyCash user={user} notify={notify} />} />
            <Route path="/vehicles" element={<Vehicles user={user} notify={notify} />} />
            <Route path="/library" element={<Library user={user} notify={notify} />} />
            <Route path="*" element={<ModuleRoute user={user} notify={notify} />} />
          </Routes>
        </Suspense>
        </div>
        <footer className="page-footer"><span>© 2026 TSG Power Engineering</span><span>Secure operations <ShieldCheck size={13} /></span></footer>
      </div>
    </main>
    <SignInSuccess welcome={welcome} onDone={closeWelcome} />
    <FilePreviewHost notify={notify} />
    <AskHost />
    {idCardOpen && <Suspense fallback={null}><MyIdCardDialog notify={notify} onClose={() => setIdCardOpen(false)} /></Suspense>}
    {toast && createPortal(<div key={toast.id} className={`toast toast-${toast.tone}`} role={toast.tone === 'error' ? 'alert' : 'status'} aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}>
      <span className="toast-icon">{toast.tone === 'error' ? <AlertCircle size={17} /> : toast.tone === 'info' ? <Info size={17} /> : <Check size={17} />}</span>
      <span className="toast-text"><b>{toast.tone === 'error' ? 'Something needs attention' : toast.tone === 'info' ? 'Note' : 'Done'}</b><span>{toast.message}</span></span>
      <button type="button" className="toast-close" aria-label="Dismiss" onClick={() => setToast(null)}><X size={15} /></button>
    </div>, document.body)}
  </div>;
}
