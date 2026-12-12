import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import { supabase } from '../api/supabase.js';
import { updatePassword } from '../api/auth.js';
import './auth.css';

// Opened from the "reset password" email. Supabase signs the person in from
// the link; here they choose a new password.
export default function ResetPassword({ onDone }) {
  const [state, setState] = useState('checking');   // checking | ready | invalid | saved
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!supabase) { setState('invalid'); return undefined; }
    let active = true;
    const linkError = new URLSearchParams(window.location.search).get('error_description')
      || new URLSearchParams(window.location.hash.slice(1)).get('error_description');
    if (linkError) { setState('invalid'); return undefined; }
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (active && session && (event === 'PASSWORD_RECOVERY' || event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) setState('ready');
    });
    // The link is exchanged for a session in the background; give it a moment.
    const timer = window.setTimeout(async () => {
      const { data: current } = await supabase.auth.getSession();
      if (active) setState(value => (value === 'checking' ? (current.session ? 'ready' : 'invalid') : value));
    }, 2500);
    return () => { active = false; window.clearTimeout(timer); data.subscription.unsubscribe(); };
  }, []);

  const tooShort = password.length > 0 && password.length < 8;
  const mismatch = confirm.length > 0 && confirm !== password;

  const save = async e => {
    e.preventDefault();
    setError('');
    if (password.length < 8) { setError('Use at least 8 characters.'); return; }
    if (password !== confirm) { setError('The two passwords do not match.'); return; }
    setBusy(true);
    try {
      await updatePassword(password);
      setState('saved');
    } catch (err) {
      setError(/same/i.test(err.message) ? 'Choose a password different from your old one.' : (err.message || 'Could not save the password.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page auth-page-single">
      <main className="auth-main">
        <div className="auth-card">
          <img className="auth-mobile-logo auth-logo-always" src="/tsg-logo.png" alt="TSG Power Engineering Co., Ltd." />

          {state === 'checking' && <header className="auth-head"><h2>Checking your link…</h2><p>One moment.</p></header>}

          {state === 'invalid' && <>
            <header className="auth-head">
              <h2>Link expired</h2>
              <p>This reset link is no longer valid. Links work once, for a limited time, in the same browser where you asked for them.</p>
            </header>
            <button type="button" className="auth-primary" onClick={() => onDone(false)}><ArrowLeft size={17} />Back to sign in</button>
          </>}

          {state === 'ready' && <>
            <header className="auth-head">
              <h2>Set a new password</h2>
              <p>Choose a password you have not used here before. At least 8 characters.</p>
            </header>
            <form className="auth-form" onSubmit={save}>
              <div className="auth-field">
                <label htmlFor="new-password">New password</label>
                <span className={`password-field${tooShort ? ' is-invalid' : ''}`}>
                  <input id="new-password" type={show ? 'text' : 'password'} autoComplete="new-password" required minLength={8}
                    value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 8 characters" />
                  <button type="button" className="password-toggle" onClick={() => setShow(value => !value)} aria-label={show ? 'Hide characters' : 'Show characters'} aria-pressed={show}>
                    {show ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </span>
              </div>
              <div className="auth-field">
                <label htmlFor="confirm-password">Repeat new password</label>
                <span className={`password-field${mismatch ? ' is-invalid' : ''}`}>
                  <input id="confirm-password" type={show ? 'text' : 'password'} autoComplete="new-password" required
                    value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="Type it again" />
                </span>
              </div>
              {error && <p className="auth-error" role="alert"><AlertTriangle size={15} />{error}</p>}
              <button className="auth-primary" disabled={busy} aria-busy={busy}>
                {busy ? <><span className="login-spinner" aria-hidden="true" />Saving…</> : <>Save new password<ArrowRight size={17} /></>}
              </button>
            </form>
          </>}

          {state === 'saved' && <>
            <div className="auth-success" role="status">
              <CheckCircle2 size={20} />
              <span><b>Password changed</b>Use your new password next time you sign in.</span>
            </div>
            <button type="button" className="auth-primary auth-gap" onClick={() => onDone(true)}>Continue to dashboard<ArrowRight size={17} /></button>
          </>}
        </div>
      </main>
    </div>
  );
}
