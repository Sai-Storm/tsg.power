import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, ArrowLeft, ArrowRight, Boxes, CheckCircle2, Download, Eye, EyeOff, KeyRound, LockKeyhole, Mail, ShieldCheck, Wallet, WifiOff, Wrench, X } from 'lucide-react';
import { sendPasswordReset } from '../api/auth.js';
import { AuthBackdrop, AuthInput } from './authParts.jsx';
import './auth.css';

// Server messages -> words people understand, with what to do next.
export function describeLoginError(message = '') {
  const text = String(message);
  if (/invalid login credentials|invalid_credentials|invalid grant/i.test(text)) {
    return { kind: 'credentials', title: 'Wrong email or password', message: 'Check both and try again, or use "Forgot password?" to set a new one.' };
  }
  // Only admins create accounts; Supabase reports a refused new
  // account in one of these ways.
  if (/TSG_NOT_REGISTERED|signups? not allowed|database error saving new user|user not found|not registered/i.test(text)) {
    return { kind: 'account', title: 'Email not registered', message: 'This email does not have an account yet. Ask your admin to create one for you, then sign in again.' };
  }
  if (/deactivated|inactive|banned/i.test(text)) {
    return { kind: 'account', title: 'Account switched off', message: 'This account has been deactivated. Contact your admin to turn it back on.' };
  }
  if (/email not confirmed/i.test(text)) {
    return { kind: 'account', title: 'Email not confirmed', message: 'Open the confirmation email we sent you, then sign in again.' };
  }
  if (/failed to fetch|networkerror|load failed|network request failed|offline/i.test(text)) {
    return { kind: 'network', title: 'No connection', message: 'We could not reach the server. Check your internet connection and try again.' };
  }
  if (/rate limit|too many|over_request/i.test(text)) {
    return { kind: 'wait', title: 'Too many attempts', message: 'For your security, please wait a minute before trying again.' };
  }
  if (/not configured/i.test(text)) {
    return { kind: 'setup', title: 'App not set up', message: text };
  }
  if (/google/i.test(text)) {
    return { kind: 'google', title: 'Google sign-in did not finish', message: text };
  }
  return { kind: 'other', title: 'Could not sign you in', message: text || 'Something went wrong. Please try again.' };
}

const NOTICE_MS = 7000;

export function LoginNotice({ notice, onClose }) {
  if (!notice) return null;
  const info = describeLoginError(notice.message);
  const Icon = info.kind === 'network' ? WifiOff : info.kind === 'credentials' ? KeyRound : AlertTriangle;
  return (
    <div className="login-notice-layer">
      <div key={notice.id} className={`login-notice is-${info.kind}`} role="alert" aria-live="assertive">
        <span className="login-notice-icon"><Icon size={18} /></span>
        <div className="login-notice-copy">
          <b>{info.title}</b>
          <span>{info.message}</span>
        </div>
        <button type="button" className="login-notice-close" aria-label="Dismiss message" onClick={onClose}><X size={16} /></button>
        <span className="login-notice-timer" style={{ animationDuration: `${NOTICE_MS}ms` }} aria-hidden="true" />
      </div>
    </div>
  );
}
LoginNotice.duration = NOTICE_MS;

// Shown over the dashboard right after signing in: an animated tick and a
// welcome line, then it fades away by itself (it never blocks clicks).
const WELCOME_MS = 1800;
export function SignInSuccess({ welcome, onDone }) {
  useEffect(() => {
    if (!welcome) return undefined;
    const timer = window.setTimeout(onDone, WELCOME_MS);
    return () => window.clearTimeout(timer);
  }, [welcome, onDone]);
  if (!welcome) return null;
  // Rendered on <body> so no page layout can draw over it.
  return createPortal(
    <div key={welcome.id} className="signin-success-layer" role="status" aria-live="polite">
      <div className="signin-success-card">
        <svg className="signin-success-tick" viewBox="0 0 52 52" aria-hidden="true">
          <circle className="signin-success-ring" cx="26" cy="26" r="23" fill="none" />
          <path className="signin-success-check" fill="none" d="M15 27.5l7.5 7.5L37.5 19" />
        </svg>
        <b>Signed in</b>
        <span>Welcome back, {welcome.name}</span>
      </div>
    </div>,
    document.body,
  );
}

function useInstallPrompt() {
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const [available, setAvailable] = useState(() => Boolean(window.__tsgInstallPrompt));
  const [installed, setInstalled] = useState(isStandalone);
  useEffect(() => {
    const sync = () => {
      setAvailable(Boolean(window.__tsgInstallPrompt));
      setInstalled(isStandalone());
    };
    const installedHandler = () => {
      setAvailable(false);
      setInstalled(true);
    };
    window.addEventListener('tsg-install-available', sync);
    window.addEventListener('tsg-app-installed', installedHandler);
    return () => {
      window.removeEventListener('tsg-install-available', sync);
      window.removeEventListener('tsg-app-installed', installedHandler);
    };
  }, []);
  const install = async () => {
    const prompt = window.__tsgInstallPrompt;
    if (!prompt) return false;
    prompt.prompt();
    const choice = await prompt.userChoice.catch(() => ({ outcome: 'dismissed' }));
    if (choice.outcome === 'accepted') {
      window.__tsgInstallPrompt = null;
      setAvailable(false);
    }
    return choice.outcome === 'accepted';
  };
  return { canInstall: available, installed, install };
}

export default function Login({ onLogin, onGoogleLogin, onLoginError, onClearLoginNotice, notice }) {
  const [mode, setMode] = useState('signin');           // 'signin' | 'forgot'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [failed, setFailed] = useState(0);
  const [busy, setBusy] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const passwordRef = useRef(null);
  const wrongCredentials = Boolean(notice) && describeLoginError(notice.message).kind === 'credentials';
  const [googleBusy, setGoogleBusy] = useState(false);
  const { canInstall, installed, install } = useInstallPrompt();
  const [installMessage, setInstallMessage] = useState('');

  const submit = async e => {
    e.preventDefault();
    setBusy(true);
    onClearLoginNotice();
    try {
      await onLogin({ email: email.trim(), password });
      // Success: the app opens the dashboard straight away.
    } catch (err) {
      onLoginError(err.message || 'Could not sign in. Check your details and try again.');
      setFailed(count => count + 1);
      setPassword('');
      setBusy(false);
      window.setTimeout(() => passwordRef.current?.focus(), 60);
    }
  };
  const requestReset = async e => {
    e.preventDefault();
    setBusy(true);
    onClearLoginNotice();
    try {
      await sendPasswordReset(email.trim());
      setResetSent(true);
    } catch (err) {
      onLoginError(err.message || 'Could not send the reset email. Try again in a minute.');
    } finally {
      setBusy(false);
    }
  };
  const google = async () => {
    setGoogleBusy(true);
    onClearLoginNotice();
    try {
      await onGoogleLogin();
    } catch (err) {
      onLoginError(err.message || 'Could not start Google sign-in.');
      setGoogleBusy(false);
    }
  };
  const handleInstall = async () => {
    setInstallMessage('');
    if (canInstall) { await install(); return; }
    const iOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    setInstallMessage(iOS
      ? 'On iPhone or iPad: tap Share, then Add to Home Screen.'
      : 'Open your browser menu and choose Install app or Add to Home screen.');
  };
  const switchMode = next => { onClearLoginNotice(); setResetSent(false); setMode(next); };

  // A soft light follows the pointer across the card.
  const spotlight = event => {
    const box = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty('--mx', `${event.clientX - box.left}px`);
    event.currentTarget.style.setProperty('--my', `${event.clientY - box.top}px`);
  };

  return (
    <div className="auth-page">
      <AuthBackdrop />
      <aside className="auth-brand">
        <div className="auth-brand-top">
          <img className="auth-brand-logo" src="/tsg-mark.png" alt="" />
          <div><b>TSG POWER</b><span>Engineering ERP</span></div>
        </div>

        <div className="auth-hero">
          <div className="auth-hero-copy">
            <span className="auth-pill"><i aria-hidden="true" />Operations workspace</span>
            <h1>Power every job,<br /><em>from order <span className="auth-nowrap">to invoice.</span></em></h1>
            <p>Job orders, service reports, stock, assets and finance in one place for the whole TSG team.</p>
            <ul className="auth-features">
              <li style={{ '--i': 0 }}><span><Wrench size={18} /></span><div><b>Job orders &amp; service</b><small>Plan, assign and report every job</small></div></li>
              <li style={{ '--i': 1 }}><span><Boxes size={18} /></span><div><b>Stock &amp; assets</b><small>Know what is on hand, out and back</small></div></li>
              <li style={{ '--i': 2 }}><span><Wallet size={18} /></span><div><b>Finance &amp; payroll</b><small>Invoices, cash, advances and salary</small></div></li>
            </ul>
          </div>

          <div className="auth-orbit" aria-hidden="true">
            <span className="auth-orbit-glow" />
            <span className="auth-orbit-ring auth-orbit-ring-1"><i /></span>
            <span className="auth-orbit-ring auth-orbit-ring-2"><i /></span>
            <span className="auth-orbit-ring auth-orbit-ring-3"><i /></span>
            <img className="auth-orbit-mark" src="/tsg-mark.png" alt="" />
          </div>
        </div>

        <footer className="auth-brand-foot"><ShieldCheck size={15} />Encrypted sign-in · © {new Date().getFullYear()} TSG Power Engineering</footer>
      </aside>

      <main className="auth-main">
        <div className="auth-card" onPointerMove={spotlight}>
          <div className="auth-mobile-brand">
            <img className="auth-mobile-logo" src="/tsg-mark.png" alt="TSG Power Engineering" />
            <div><b>TSG POWER</b><span>Engineering ERP</span></div>
          </div>

          {mode === 'signin' ? <>
            <header className="auth-head">
              <span className="auth-hello">Welcome back <span aria-hidden="true">👋</span></span>
              <h2>Sign in</h2>
              <p>Use the account your admin created for you.</p>
            </header>

            <form onSubmit={submit} key={failed} className={`auth-form${failed ? ' login-form-shake' : ''}`}>
              <AuthInput id="login-email" label="Email" icon={Mail} type="email" required autoComplete="email" inputMode="email"
                value={email} onChange={e => setEmail(e.target.value)} placeholder="name@company.com" />
              <div className="auth-field">
                <AuthInput
                  ref={passwordRef}
                  id="login-password"
                  label="Password"
                  icon={LockKeyhole}
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  invalid={wrongCredentials}
                  aria-describedby={capsLock ? 'login-caps' : undefined}
                  onChange={e => { setPassword(e.target.value); if (notice) onClearLoginNotice(); }}
                  onKeyUp={e => setCapsLock(Boolean(e.getModifierState?.('CapsLock')))}
                  onBlur={() => setCapsLock(false)}
                  placeholder="Enter your password"
                >
                  <button type="button" className="password-toggle" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Hide characters' : 'Show characters'} aria-pressed={showPassword} title={showPassword ? 'Hide password' : 'Show password'}>
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </AuthInput>
                <div className="auth-field-row">
                  {capsLock ? <small id="login-caps" className="login-hint"><AlertTriangle size={13} />Caps Lock is on</small> : <span />}
                  <button type="button" className="auth-link" onClick={() => switchMode('forgot')}>Forgot password?</button>
                </div>
              </div>
              <button className="auth-primary" disabled={busy} aria-busy={busy}>
                {busy ? <><span className="login-spinner" aria-hidden="true" />Signing in…</> : <><span>Sign in</span><ArrowRight size={17} /></>}
              </button>
            </form>

            <div className="auth-divider"><span>or</span></div>
            <button type="button" className="auth-google" onClick={google} disabled={googleBusy}>
              <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.3-.4-3.5z" />
                <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
                <path fill="#4CAF50" d="M24 44c5.2 0 10-2 13.6-5.2l-6.3-5.3C29.2 35.1 26.7 36 24 36c-5.3 0-9.7-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
                <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.1-4.1 5.5l6.3 5.3C37 39.2 44 34 44 24c0-1.3-.1-2.3-.4-3.5z" />
              </svg>
              {googleBusy ? 'Opening Google…' : 'Continue with Google'}
            </button>
          </> : <>
            <header className="auth-head">
              <h2>Reset password</h2>
              <p>Enter your work email. We will send you a link to set a new password.</p>
            </header>
            {resetSent ? (
              <div className="auth-success" role="status">
                <CheckCircle2 size={20} />
                <span className="auth-success-copy"><b>Check your email</b>If <strong>{email.trim()}</strong> has an account, a reset link is on its way. It can take a few minutes; also look in spam.</span>
              </div>
            ) : (
              <form onSubmit={requestReset} className="auth-form">
                <AuthInput id="reset-email" label="Email" icon={Mail} type="email" required autoComplete="email" inputMode="email"
                  value={email} onChange={e => setEmail(e.target.value)} placeholder="name@company.com" />
                <button className="auth-primary" disabled={busy} aria-busy={busy}>
                  {busy ? <><span className="login-spinner" aria-hidden="true" />Sending…</> : <>Send reset link<ArrowRight size={17} /></>}
                </button>
              </form>
            )}
            <button type="button" className="auth-back" onClick={() => switchMode('signin')}><ArrowLeft size={16} />Back to sign in</button>
          </>}

          <footer className="auth-card-foot">
            <span><ShieldCheck size={15} />Accounts are created by your admin.</span>
            {!installed && <button type="button" className="auth-link" onClick={handleInstall}><Download size={15} />Install app</button>}
          </footer>
          {installMessage && <p className="auth-install-note">{installMessage}</p>}
        </div>
      </main>
    </div>
  );
}
