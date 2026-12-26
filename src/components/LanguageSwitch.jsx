import { useState, useSyncExternalStore } from 'react';
import { Languages } from 'lucide-react';
import { getLanguage, onLanguageChange, setLanguage } from '../lib/language.js';

/** Switches the app between English and Burmese. Shows the language you switch to. */
export default function LanguageSwitch({ className = '', onError }) {
  const language = useSyncExternalStore(onLanguageChange, getLanguage);
  const [busy, setBusy] = useState(false);
  const burmese = language === 'my';
  const change = async () => {
    setBusy(true);
    try { await setLanguage(burmese ? 'en' : 'my'); }
    catch { onError?.('Could not load the Burmese text. Check your internet connection and try again.'); }
    finally { setBusy(false); }
  };
  const label = burmese ? 'Switch to English' : 'မြန်မာဘာသာသို့ ပြောင်းရန် (Switch to Burmese)';
  return <button type="button" translate="no" lang={burmese ? 'en' : 'my'} className={`language-switch ${className}`.trim()} onClick={change} disabled={busy} aria-label={label} title={label}>
    <Languages size={16} aria-hidden="true" /><span>{burmese ? 'English' : 'မြန်မာ'}</span>
  </button>;
}
