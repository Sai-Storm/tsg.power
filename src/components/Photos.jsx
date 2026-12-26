import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ImagePlus, X } from 'lucide-react';
import { resolveAttachmentUrl, uploadAttachment } from '../api/client.js';

// Pictures and files kept in the app's storage (vehicle photos, library
// pictures, petty cash vouchers): thumbnails, a full-size view and an uploader.

// Phones and tablets can open the camera; on a computer "Take photo" would only
// open the same file window again, so it is not shown there.
export const canUseCamera = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
const fileKey = file => `${file.name}|${file.size}`;

export const isImageLink = url => /\.(png|jpe?g|gif|webp|heic|heif|bmp|avif)(\?|#|$)/i.test(String(url || ''));

export function useSignedUrl(url) {
  const [state, setState] = useState({ from: '', to: '' });
  useEffect(() => {
    let alive = true;
    if (!url || /^(blob:|data:)/.test(url)) return undefined;
    resolveAttachmentUrl(url).then(resolved => alive && setState({ from: url, to: resolved || url })).catch(() => alive && setState({ from: url, to: url }));
    return () => { alive = false; };
  }, [url]);
  if (!url) return '';
  if (/^(blob:|data:)/.test(url)) return url;
  return state.from === url ? state.to : '';
}

function Thumb({ url, label, onOpen, onRemove }) {
  const src = useSignedUrl(url);
  const image = isImageLink(url);
  return <span className="photo-thumb">
    {image
      ? <button type="button" className="photo-thumb-open" onClick={() => onOpen(url)} aria-label={`Open ${label}`}>{src ? <img src={src} alt={label} loading="lazy" /> : <span className="photo-loading" />}</button>
      : <a className="photo-file" href={src || undefined} target="_blank" rel="noreferrer">{decodeURIComponent(String(url).split('/').pop() || 'File').replace(/^\d+-[a-z0-9]+-/, '')}</a>}
    {onRemove && <button type="button" className="photo-remove" aria-label={`Remove ${label}`} onClick={() => onRemove(url)}><X size={12} /></button>}
  </span>;
}

function Viewer({ url, onClose }) {
  const src = useSignedUrl(url);
  return createPortal(<div className="modal-backdrop photo-viewer" onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <button type="button" className="photo-viewer-close" onClick={onClose} aria-label="Close"><X size={20} /></button>
    {src ? <img src={src} alt="" /> : <span className="photo-loading" />}
  </div>, document.body);
}

/** Thumbnails of stored pictures (and links for other files). */
export function PhotoStrip({ urls = [], label = 'Picture', onRemove }) {
  const [open, setOpen] = useState('');
  if (!urls?.length) return null;
  return <div className="photo-strip">
    {urls.map((url, index) => <Thumb key={`${url}-${index}`} url={url} label={`${label} ${index + 1}`} onOpen={setOpen} onRemove={onRemove} />)}
    {open && <Viewer url={open} onClose={() => setOpen('')} />}
  </div>;
}

/** Choose pictures: they are uploaded at once and their links passed to onChange. */
export function PhotoPicker({ urls = [], onChange, label = 'Pictures', accept = 'image/*', max = 8, notify, camera = false }) {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const sent = useRef(new Map());   // file -> its link: the same picture is not uploaded twice
  const add = async files => {
    if (busyRef.current) return;
    const picked = Array.from(files || []);
    const fresh = picked.filter((file, index) => {
      const key = fileKey(file);
      return !(sent.current.has(key) && urls.includes(sent.current.get(key))) && picked.findIndex(other => fileKey(other) === key) === index;
    });
    if (picked.length && !fresh.length) { notify?.('This picture is already added.', 'error'); return; }
    const list = fresh.slice(0, Math.max(0, max - urls.length));
    if (!list.length) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const links = [];
      for (const file of list) {
        if (file.size > 20 * 1024 * 1024) throw new Error(`“${file.name}” is larger than 20 MB.`);
        const link = await uploadAttachment(file);
        sent.current.set(fileKey(file), link);
        links.push(link);
      }
      onChange([...urls, ...links]);
    } catch (error) { notify?.(error.message, 'error'); }
    finally { busyRef.current = false; setBusy(false); }
  };
  return <div className="photo-picker">
    <div className="photo-picker-buttons">
      <label className={`secondary-button file-pick${busy || urls.length >= max ? ' is-disabled' : ''}`}>
        <ImagePlus size={15} />{busy ? 'Uploading…' : `Add ${label.toLowerCase()}`}
        <input type="file" accept={accept} multiple disabled={busy || urls.length >= max} onChange={e => { add(e.target.files); e.target.value = ''; }} />
      </label>
      {camera && canUseCamera() && <label className={`secondary-button file-pick${busy ? ' is-disabled' : ''}`}>
        Take photo<input type="file" accept="image/*" capture="environment" disabled={busy} onChange={e => { add(e.target.files); e.target.value = ''; }} />
      </label>}
      <small>{urls.length}/{max}</small>
    </div>
    <PhotoStrip urls={urls} label={label} onRemove={url => onChange(urls.filter(item => item !== url))} />
  </div>;
}
