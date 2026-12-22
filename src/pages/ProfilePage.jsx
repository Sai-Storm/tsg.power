import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest, myStaffRecord } from '../api/client.js';
import NationalIdCard from '../components/NationalIdCard.jsx';
import { initials } from '../lib/records.js';
import AlertSettings from '../components/AlertSettings.jsx';
import { confirmDialog } from '../components/AskDialog.jsx';
import { FieldProblem, MissingSummary, useMissingFields } from '../components/MissingFields.jsx';

export default function ProfilePage({ user, notify }) {
  const [name, setName] = useState(user.name || '');
  const [username, setUsername] = useState(user.username || '');
  const [phone, setPhone] = useState(user.phone || '');
  const [avatar, setAvatar] = useState(user.avatar || '');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [busy, setBusy] = useState(false);
  const staff = useQuery({ queryKey: ['my-staff-record'], queryFn: myStaffRecord, staleTime: 5 * 60_000 });
  useEffect(() => {
    setName(user.name || '');
    setUsername(user.username || '');
    setPhone(user.phone || '');
    setAvatar(user.avatar || '');
  }, [user.id, user.name, user.username, user.phone, user.avatar]);
  const loadPhoto = file => {
    if (!file) {
      setAvatar('');
      setPhotoError('');
      return;
    }
    if (!/^image\//.test(file.type)) {
      setPhotoError('Choose an image file (JPG, PNG or WebP).');
      return;
    }
    if (file.size > 1.5 * 1024 * 1024) {
      setPhotoError('Choose an image smaller than 1.5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setAvatar(String(reader.result || ''));
      setPhotoError('');
    };
    reader.readAsDataURL(file);
  };
  const problems = [];
  if (name.trim().length < 2) problems.push({ key: 'name', label: 'Full name', message: name.trim() ? 'At least 2 letters' : 'Required' });
  if (username.trim().length < 3) problems.push({ key: 'username', label: 'Username', message: username.trim() ? 'At least 3 characters' : 'Required' });
  if (password !== '' && password.length < 10) problems.push({ key: 'password', label: 'New password', message: 'At least 10 characters' });
  if (password !== '' && password !== passwordConfirm) problems.push({ key: 'password-confirm', label: 'Confirm new password', message: passwordConfirm ? 'Does not match' : 'Type the new password again' });
  if (photoError) problems.push({ key: 'photo', label: 'Profile picture', message: photoError });
  const missing = useMissingFields(problems);
  const say = key => <FieldProblem message={missing.problemFor(key)} />;
  // Remove photo takes effect straight away (no need to press Save profile).
  const removePhoto = async () => {
    if (!user.avatar) { setAvatar(''); setPhotoError(''); return; }   // a new, unsaved picture: just drop it
    if (!await confirmDialog('Remove your profile picture? Your initials will show instead.', { title: 'Remove profile picture', confirmLabel: 'Remove', tone: 'danger' })) return;
    setBusy(true);
    try {
      await apiRequest(`/users/${encodeURIComponent(user.id)}`, { method: 'PUT', body: JSON.stringify({ avatar: '' }) });
      setAvatar('');
      setPhotoError('');
      sessionStorage.setItem('tsg_user', JSON.stringify({ ...user, avatar: '' }));
      window.dispatchEvent(new Event('tsg-user-updated'));
      notify('Profile picture removed.');
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    if (!missing.check()) return;
    setBusy(true);
    try {
      const payload = { name: name.trim(), username: username.trim(), phone: phone.trim(), avatar };
      if (password) payload.password = password;
      {
        const updated = await apiRequest(`/users/${encodeURIComponent(user.id)}`, { method: 'PUT', body: JSON.stringify(payload) });
        const apiUser = updated?.user ? updated : updated || {};
        const nextUser = {
          ...user,
          name: apiUser.user || apiUser.name || payload.name,
          username: apiUser.username || payload.username,
          phone: payload.phone,
          avatar: apiUser.avatar ?? payload.avatar,
        };
        sessionStorage.setItem('tsg_user', JSON.stringify(nextUser));
        window.dispatchEvent(new Event('tsg-user-updated'));
      }
      setPassword('');
      setPasswordConfirm('');
      notify('Profile updated.');
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="page-heading module-heading">
        <div>
          <div className="eyebrow">ACCOUNT</div>
          <h1>My profile</h1>
          <p>Keep your contact details, login name and profile picture up to date.</p>
        </div>
        <button className="primary-button" disabled={busy} onClick={save}>
          {busy ? 'Saving…' : 'Save profile'}
        </button>
      </div>
      <section className="panel profile-panel" ref={missing.root}>
        <div className="profile-summary">
          <span className="account-photo-preview profile-preview">
            {avatar ? <img src={avatar} alt={`${name || 'Your'} profile`} /> : initials(name || user.name)}
          </span>
          <div>
            <h2>{name || user.name}</h2>
            <p>
              {user.role} account · {user.email}
            </p>
            <span className="profile-meta">
              {username ? `@${username}` : 'No username set'}
              {phone ? ` · ${phone}` : ''}
            </span>
          </div>
        </div>
        <div className="record-fields special-fields profile-fields">
          <label {...missing.attrs('name')}>
            Full name
            <input value={name} onChange={event => setName(event.target.value)} placeholder="Your full name" />
            {say('name')}
          </label>
          <label {...missing.attrs('username')}>
            Username
            <input autoComplete="off" value={username} onChange={event => setUsername(event.target.value)} placeholder="Login username" />
            {say('username')}
          </label>
          <label>
            Phone number
            <input type="tel" value={phone} onChange={event => setPhone(event.target.value)} placeholder="Your phone number" />
          </label>
          <label>
            Email
            <input value={user.email || ''} readOnly aria-readonly="true" />
            <small>Your login email is managed by an admin.</small>
          </label>
          <label>
            Role
            <input value={user.role} readOnly aria-readonly="true" />
            <small>Contact an admin to change your role or employment details.</small>
          </label>
          <label {...missing.attrs('password')}>
            New password
            <input
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={event => setPassword(event.target.value)}
              placeholder="Leave blank to keep current"
            />
            {say('password')}
          </label>
          <label {...missing.attrs('password-confirm')}>
            Confirm new password
            <input
              type="password"
              autoComplete="new-password"
              value={passwordConfirm}
              onChange={event => setPasswordConfirm(event.target.value)}
              placeholder="Repeat new password"
            />
            {say('password-confirm')}
          </label>
          <label className="wide-field" {...missing.attrs('photo')}>
            Profile picture
            <input type="file" accept="image/*" onChange={event => loadPhoto(event.target.files?.[0])} />
            <small>JPG, PNG or WebP up to 1.5 MB. A square image works best.</small>
          </label>
          {avatar && (
            <div className="account-photo-field wide-field">
              <span className="account-photo-preview">
                <img src={avatar} alt="Profile preview" />
              </span>
              <button type="button" className="secondary-button" disabled={busy} onClick={removePhoto}>
                Remove photo
              </button>
            </div>
          )}
          {photoError && <p className="form-error wide-field">{photoError}</p>}
          {!missing.shown && password && passwordConfirm && password !== passwordConfirm && <p className="form-error wide-field">Passwords do not match.</p>}
          {!missing.shown && password && password.length < 10 && <p className="form-error wide-field">Use at least 10 characters for the new password.</p>}
        </div>
        <MissingSummary missing={missing} />
        <div className="profile-actions">
          <button className="primary-button" disabled={busy} onClick={save}>
            {busy ? 'Saving…' : 'Save profile'}
          </button>
        </div>
      </section>
      {staff.data?.id && <section className="panel profile-panel" id="national-id"><NationalIdCard staffId={staff.data.id} self notify={notify} /></section>}
      <AlertSettings notify={notify} />
    </>
  );
}
