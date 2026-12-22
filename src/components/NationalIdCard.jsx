import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, IdCard, ImagePlus, LockKeyhole, Trash2, X } from 'lucide-react';
import { removeNationalIdSide, saveNationalIdSide, staffDocumentUrl, staffNationalId } from '../api/client.js';
import { confirmDialog } from './AskDialog.jsx';
import '../insights.css';
import '../hr.css';
import '../operations.css';

// National ID card, front and back. Used by every staff member in My profile and
// by the admin in Staff management. The pictures are kept at full quality in a
// private folder: only the person and the admin can open them.

const SIDES = [['front', 'Front'], ['back', 'Back']];
const canUseCamera = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
const fmt = value => (value ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

function Side({ staffId, side, label, path, notify, onSaved }) {
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState(false);
  const url = useQuery({ queryKey: ['national-id-url', path], queryFn: () => staffDocumentUrl(path), enabled: !!path, staleTime: 8 * 60_000 });
  const pick = async files => {
    const file = files?.[0];
    if (!file) return;
    setBusy('upload');
    try { await saveNationalIdSide(staffId, side, file); await onSaved(); notify?.(`${label} of the ID card saved.`); }
    catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(''); }
  };
  const remove = async () => {
    if (!await confirmDialog(`Remove the ${label.toLowerCase()} of the ID card?`, { title: 'Remove picture', confirmLabel: 'Remove', tone: 'danger' })) return;
    setBusy('remove');
    try { await removeNationalIdSide(staffId, side); await onSaved(); notify?.(`${label} of the ID card removed.`); }
    catch (error) { notify?.(error.message, 'error'); }
    finally { setBusy(''); }
  };
  const input = extra => <input type="file" accept="image/*" disabled={!!busy} {...extra} onChange={event => { pick(event.target.files); event.target.value = ''; }} />;
  return <div className={`nid-side${path ? ' has-picture' : ''}`}>
    <span className="nid-side-label">{label}</span>
    {path
      ? <button type="button" className="nid-picture" onClick={() => url.data && setOpen(true)} aria-label={`Open the ${label.toLowerCase()} of the ID card`}>
        {url.data ? <img src={url.data} alt={`ID card ${label.toLowerCase()}`} /> : <span className="photo-loading" />}
      </button>
      : <span className="nid-empty"><IdCard size={30} /><small>No picture yet</small></span>}
    <div className="nid-buttons">
      <label className={`ins-btn file-pick${busy ? ' is-disabled' : ''}`}>
        <ImagePlus size={14} />{busy === 'upload' ? 'Uploading…' : path ? 'Change' : 'Upload'}{input({ 'aria-label': `Upload the ${label.toLowerCase()} of the ID card` })}
      </label>
      {canUseCamera() && <label className={`ins-btn file-pick${busy ? ' is-disabled' : ''}`}><Camera size={14} />Take photo{input({ capture: 'environment', 'aria-label': `Take a photo of the ${label.toLowerCase()}` })}</label>}
      {path && <button type="button" className="ins-btn danger" disabled={!!busy} onClick={remove} aria-label={`Remove the ${label.toLowerCase()}`}><Trash2 size={14} /></button>}
    </div>
    {open && url.data && createPortal(<div className="modal-backdrop photo-viewer" onMouseDown={event => event.target === event.currentTarget && setOpen(false)}>
      <button type="button" className="photo-viewer-close" onClick={() => setOpen(false)} aria-label="Close"><X size={20} /></button>
      <img src={url.data} alt={`ID card ${label.toLowerCase()}`} />
    </div>, document.body)}
  </div>;
}

/** staffId: the staff record. self: the person's own card (wording only). */
export default function NationalIdCard({ staffId, self = false, notify }) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['national-id', staffId], queryFn: () => staffNationalId(staffId), enabled: !!staffId });
  const card = query.data;
  const refresh = async () => {
    await client.invalidateQueries({ queryKey: ['national-id', staffId] });
    await client.invalidateQueries({ queryKey: ['my-staff-record'] });
    await client.invalidateQueries({ queryKey: ['staff'] });
  };
  if (!staffId) return null;
  const done = card?.national_id_front && card?.national_id_back;
  return <section className="nid-card" aria-label="National ID card">
    <div className="nid-head">
      <h3><IdCard size={17} /> National ID card</h3>
      {card && <span className={`hr-pill ${done ? 'ok' : 'wait'}`}>{card.national_id || 'Not stored'}</span>}
    </div>
    <p className="nid-hint"><LockKeyhole size={13} /> {self
      ? 'Add clear pictures of the front and the back of your national ID card (NRC). Only you and the administrator can see them.'
      : 'Front and back of the national ID card (NRC). Only this staff member and the administrator can see them.'}
      {card?.national_id_updated_at ? ` Last changed ${fmt(card.national_id_updated_at)}.` : ''}</p>
    {query.isError && <p className="ins-error">{/national_id|column|schema cache/i.test(query.error?.message || '') ? 'The ID card pictures need the latest database update.' : query.error?.message}</p>}
    {query.isLoading && <p className="ins-empty">Loading…</p>}
    {card && <div className="nid-sides">
      {SIDES.map(([side, label]) => <Side key={side} staffId={staffId} side={side} label={label} notify={notify} onSaved={refresh}
        path={side === 'front' ? card.national_id_front : card.national_id_back} />)}
    </div>}
  </section>;
}
