import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bell, ImagePlus, Mail, Search, Send, Trash2, X } from 'lucide-react';
import { FieldProblem, MissingSummary, useMissingFields } from '../../components/MissingFields.jsx';
import { apiRequest, PICTURE_MAX_MB, uploadPicture } from '../../api/client.js';

// Admin writes one message and sends it to all staff, everyone, or chosen
// people: in the app, by email, or both.
export default function SendNotificationDialog({ user, onClose, onConfirm }) {
  const [audience, setAudience] = useState('staff');
  const [chosen, setChosen] = useState([]);
  const [search, setSearch] = useState('');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [relatedTo, setRelatedTo] = useState('');
  const [inApp, setInApp] = useState(true);
  const [byEmail, setByEmail] = useState(true);
  const [picture, setPicture] = useState(null);       // File chosen by the admin
  const [preview, setPreview] = useState('');
  const [sending, setSending] = useState(false);
  const [pictureError, setPictureError] = useState('');
  useEffect(() => {
    if (!picture) { setPreview(''); return undefined; }
    const url = URL.createObjectURL(picture);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [picture]);
  const choosePicture = event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!/^image\//.test(file.type)) { setPictureError('Choose a picture (JPG, PNG or WebP).'); return; }
    if (file.size > PICTURE_MAX_MB * 1024 * 1024) { setPictureError(`That picture is larger than ${PICTURE_MAX_MB} MB.`); return; }
    setPictureError('');
    setPicture(file);
  };
  const send = async () => {
    setSending(true);
    setPictureError('');
    try {
      const imageUrl = picture ? await uploadPicture(picture) : null;
      await onConfirm({ notification: { audience, recipients: audience === 'people' ? chosen : [], title: title.trim(), details: details.trim(), related_to: relatedTo.trim(), in_app: inApp, email: byEmail, image_url: imageUrl } });
    } catch (error) {
      setPictureError(error.message || 'Could not upload the picture.');
    } finally { setSending(false); }
  };

  const people = useQuery({
    queryKey: ['notification-recipients'],
    queryFn: () => apiRequest('/users?limit=500'),
    staleTime: 60_000,
  });
  const everyone = (people.data?.items || []).filter(person => person.is_active !== false && String(person.id) !== String(user?.id));
  const term = search.trim().toLowerCase();
  const shown = everyone.filter(person => !term || `${person.user} ${person.username} ${person.role}`.toLowerCase().includes(term));
  const staffCount = everyone.filter(person => person.role === 'Staff').length;
  const count = audience === 'people' ? chosen.length : audience === 'staff' ? staffCount : everyone.length;
  const toggle = id => setChosen(old => (old.includes(id) ? old.filter(item => item !== id) : [...old, id]));
  const toFill = [];
  if (count <= 0) toFill.push({ key: 'audience', label: 'Send to', message: audience === 'people' ? 'Tick at least one person' : 'No one to send to' });
  if (!inApp && !byEmail) toFill.push({ key: 'channels', label: 'Send by', message: 'Choose In the app or Email' });
  if (!title.trim()) toFill.push({ key: 'title', label: 'Title', message: 'Required' });
  const missing = useMissingFields(toFill);

  return <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <section className="modal send-note-modal" ref={missing.root} role="dialog" aria-label="Send notification">
      <div className="modal-header">
        <div><div className="eyebrow">NOTIFICATIONS</div><h2>Send a notification</h2></div>
        <button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={18} /></button>
      </div>

      <div className="record-fields special-fields">
        <fieldset className="wide-field send-note-audience" {...missing.attrs('audience')}>
          <legend>Send to</legend>
          {[['staff', `All staff (${staffCount})`], ['everyone', `Everyone (${everyone.length})`], ['people', 'Choose people']].map(([value, label]) => <label key={value} className={audience === value ? 'selected' : ''}>
            <input type="radio" name="audience" value={value} checked={audience === value} onChange={() => setAudience(value)} />{label}
          </label>)}
          <FieldProblem message={missing.problemFor('audience')} />
        </fieldset>

        {audience === 'people' && <div className="wide-field send-note-people">
          <div className="search-box"><Search size={15} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search people" /></div>
          {people.isLoading && <p>Loading people…</p>}
          {people.isError && <p className="send-note-error">{people.error?.message}</p>}
          <ul>
            {shown.map(person => <li key={person.id}><label>
              <input type="checkbox" checked={chosen.includes(person.id)} onChange={() => toggle(person.id)} />
              <span><b>{person.user || person.username}</b><small>{person.role}{person.username ? ` · ${person.username}` : ''}</small></span>
            </label></li>)}
            {!people.isLoading && !shown.length && <li className="empty">No one matches.</li>}
          </ul>
        </div>}

        <fieldset className="wide-field send-note-channels" {...missing.attrs('channels')}>
          <legend>Send by</legend>
          <label className={inApp ? 'selected' : ''}><input type="checkbox" checked={inApp} onChange={event => setInApp(event.target.checked)} /><Bell size={15} />In the app</label>
          <label className={byEmail ? 'selected' : ''}><input type="checkbox" checked={byEmail} onChange={event => setByEmail(event.target.checked)} /><Mail size={15} />Email</label>
          {byEmail && <div className="send-note-reach">Each person gets an email at their login address, even if they did not switch on email notifications.</div>}
          <FieldProblem message={missing.problemFor('channels')} />
        </fieldset>

        <label className="wide-field" {...missing.attrs('title')}>Title
          <input value={title} maxLength={120} onChange={event => setTitle(event.target.value)} placeholder="e.g. Submit your petty cash vouchers by Friday" autoFocus />
          <FieldProblem message={missing.problemFor('title')} />
        </label>
        <label className="wide-field">Message
          <textarea rows={4} value={details} maxLength={1000} onChange={event => setDetails(event.target.value)} placeholder="Details (optional)" />
        </label>
        <div className="wide-field send-note-picture">
          <span className="send-note-picture-title">Picture <small>(optional)</small></span>
          {preview
            ? <figure><img src={preview} alt="Picture to send" /><figcaption>{picture?.name}<button type="button" className="row-action-danger" onClick={() => setPicture(null)}><Trash2 size={14} />Remove</button></figcaption></figure>
            : <label className="secondary-button file-pick"><ImagePlus size={16} />Add a picture<input type="file" accept="image/*" onChange={choosePicture} hidden /></label>}
          {pictureError && <p className="send-note-error" role="alert">{pictureError}</p>}
        </div>
        <label className="wide-field">Related to
          <input value={relatedTo} maxLength={80} onChange={event => setRelatedTo(event.target.value)} placeholder="e.g. TSG003 or Petty cash PC-NP-Dec-001 (optional)" />
        </label>
      </div>

      <MissingSummary missing={missing} />
      <div className="modal-footer">
        <button className="secondary-button" onClick={onClose}>Cancel</button>
        <button className="primary-button" disabled={sending} onClick={() => missing.check() && send()}>
          <Send size={15} />{sending ? (picture ? 'Uploading picture…' : 'Sending…') : `Send to ${count} ${count === 1 ? 'person' : 'people'}`}
        </button>
      </div>
    </section>
  </div>;
}
