import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, LogOut, Settings, UserRound, Volume2, VolumeX } from 'lucide-react';
import { saveWelcomeVoiceSettings, welcomeVoiceSettings } from '../api/client.js';
import { initials } from '../lib/records.js';
import { rememberVoiceSetting } from '../lib/welcomeVoice.js';

// Top-bar profile button: opens a small menu (profile, settings, sign-in
// voice for admins, sign out) instead of signing out straight away.
export default function ProfileMenu({ user, isAdmin, onLogout, notify }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const button = useRef(null);
  const { pathname } = useLocation();
  const queryClient = useQueryClient();
  const voice = useQuery({ queryKey: ['welcome-voice'], queryFn: welcomeVoiceSettings, enabled: isAdmin && open, staleTime: 60_000 });
  const [savingVoice, setSavingVoice] = useState(false);

  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const outside = event => { if (!box.current?.contains(event.target)) setOpen(false); };
    const key = event => {
      if (event.key === 'Escape') { setOpen(false); button.current?.focus(); }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const items = [...(box.current?.querySelectorAll('[role="menuitem"],[role="menuitemcheckbox"]') || [])];
        if (!items.length) return;
        event.preventDefault();
        const index = items.indexOf(document.activeElement);
        items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', key); };
  }, [open]);

  const toggleVoice = async () => {
    if (!voice.data || savingVoice) return;
    const enabled = !voice.data.enabled;
    setSavingVoice(true);
    try {
      await saveWelcomeVoiceSettings({ enabled });
      queryClient.setQueryData(['welcome-voice'], { ...voice.data, enabled });
      rememberVoiceSetting({ ...voice.data, enabled });
      notify?.(enabled ? 'Sign-in voice is on.' : 'Sign-in voice is off.');
    } catch (error) { notify?.(error.message, 'error'); }
    finally { setSavingVoice(false); }
  };
  const voiceOn = voice.data?.enabled ?? true;
  const avatar = user.avatar ? <img src={user.avatar} alt="" /> : initials(user.name);

  return <div className="profile-menu" ref={box}>
    <button ref={button} type="button" className={`profile-button${open ? ' is-open' : ''}`} onClick={() => setOpen(value => !value)}
      aria-haspopup="menu" aria-expanded={open} aria-label={`Account menu for ${user.name}`} title="Account">
      <div className="avatar">{avatar}</div>
      <div className="profile-copy"><b>{user.name}</b><span>{user.role} account</span></div>
      <ChevronDown size={16} className="profile-chevron" />
    </button>

    {open && <div className="profile-dropdown" role="menu" aria-label="Account">
      <div className="profile-dropdown-head">
        <span className="profile-dropdown-avatar">{avatar}</span>
        <span className="profile-dropdown-who"><b>{user.name}</b><small>{user.email || user.username}</small></span>
        <span className="profile-dropdown-role">{user.role}</span>
      </div>
      <Link role="menuitem" to="/profile" className="profile-dropdown-item"><UserRound size={17} /><span>My profile</span></Link>
      {isAdmin && <Link role="menuitem" to="/settings" className="profile-dropdown-item"><Settings size={17} /><span>Settings</span></Link>}
      {isAdmin && <button type="button" role="menuitemcheckbox" aria-checked={voiceOn} className="profile-dropdown-item" onClick={toggleVoice} disabled={voice.isLoading || savingVoice}>
        {voiceOn ? <Volume2 size={17} /> : <VolumeX size={17} />}
        <span>Sign-in voice<small>{voice.isLoading ? 'Checking…' : voiceOn ? 'Everyone hears the greeting' : 'Off for everyone'}</small></span>
        <i className={`voice-switch small${voiceOn ? ' on' : ''}`} aria-hidden="true"><i /></i>
      </button>}
      <span className="profile-dropdown-divider" />
      <button type="button" role="menuitem" className="profile-dropdown-item danger" onClick={() => { setOpen(false); onLogout(); }}><LogOut size={17} /><span>Sign out</span></button>
    </div>}
  </div>;
}
