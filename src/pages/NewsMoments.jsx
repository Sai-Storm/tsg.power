import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, ChevronLeft, ChevronRight, ImagePlus, Megaphone, Newspaper, Pencil, Pin, PinOff, Plus, Send, Sparkles, Trash2, X } from 'lucide-react';
import { FieldProblem, MissingSummary, useMissingFields } from '../components/MissingFields.jsx';
import { deleteNews, listNews, PICTURE_MAX_MB, publishNews, resolveAttachmentUrl, uploadPicture } from '../api/client.js';
import { confirmDialog } from '../components/AskDialog.jsx';
import PageHeader from '../components/PageHeader.jsx';
import { isAdminRole } from '../lib/roles.js';
import '../news.css';

const MAX_PICTURES = 12;
const KINDS = [['all', 'All'], ['Newsletter', 'Newsletters'], ['Moment', 'Moments']];

const fmtDate = value => (value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const fmtWhen = value => (value ? new Date(value).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

// Pictures live in private storage: turn the stored link into one that opens.
function useSignedUrl(url) {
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

function Picture({ url, alt, className, onClick, more = 0 }) {
  const src = useSignedUrl(url);
  const content = <>
    {src ? <img src={src} alt={alt} loading="lazy" /> : <span className="news-pic-loading" aria-label="Loading picture" />}
    {more > 0 && <span className="news-more">+{more}</span>}
  </>;
  return onClick
    ? <button type="button" className={`news-pic ${className || ''}`} onClick={onClick} aria-label={`Open ${alt}`}>{content}</button>
    : <span className={`news-pic ${className || ''}`}>{content}</span>;
}

function Gallery({ post, onOpen }) {
  const images = post.images || [];
  if (!images.length) return null;
  const shown = images.slice(0, 5);
  return <div className={`news-gallery count-${Math.min(images.length, 5)}`}>
    {shown.map((url, index) => (
      <Picture key={`${url}-${index}`} url={url} alt={`${post.title}, picture ${index + 1}`} onClick={() => onOpen(index)}
        more={index === shown.length - 1 ? images.length - shown.length : 0} />
    ))}
  </div>;
}

function Lightbox({ post, start, onClose }) {
  const [index, setIndex] = useState(start);
  const images = post.images || [];
  const src = useSignedUrl(images[index]);
  useEffect(() => {
    const key = event => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowRight') setIndex(i => (i + 1) % images.length);
      if (event.key === 'ArrowLeft') setIndex(i => (i - 1 + images.length) % images.length);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [images.length, onClose]);
  return <div className="news-lightbox" role="dialog" aria-label={`${post.title}, pictures`} onMouseDown={event => event.target === event.currentTarget && onClose()}>
    <button type="button" className="news-lightbox-close" onClick={onClose} aria-label="Close"><X size={22} /></button>
    {images.length > 1 && <button type="button" className="news-lightbox-nav prev" onClick={() => setIndex(i => (i - 1 + images.length) % images.length)} aria-label="Previous picture"><ChevronLeft size={28} /></button>}
    <figure>
      {src ? <img key={src} src={src} alt={`${post.title}, picture ${index + 1}`} /> : <span className="news-pic-loading big" />}
      <figcaption><b>{post.title}</b><span>{index + 1} / {images.length}</span></figcaption>
    </figure>
    {images.length > 1 && <button type="button" className="news-lightbox-nav next" onClick={() => setIndex(i => (i + 1) % images.length)} aria-label="Next picture"><ChevronRight size={28} /></button>}
  </div>;
}

function Composer({ post, onClose, onSaved, notify }) {
  const editing = Boolean(post?.id);
  const [kind, setKind] = useState(post?.kind || 'Moment');
  const [title, setTitle] = useState(post?.title || '');
  const [body, setBody] = useState(post?.body || '');
  const [eventDate, setEventDate] = useState(post?.event_date || '');
  const [pinned, setPinned] = useState(Boolean(post?.pinned));
  const [tellEveryone, setTellEveryone] = useState(true);
  // Each picture: { url } once stored, or { file, preview } still to upload.
  const [pictures, setPictures] = useState(() => (post?.images || []).map(url => ({ url })));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const latest = useRef(pictures);
  useEffect(() => { latest.current = pictures; }, [pictures]);
  useEffect(() => () => latest.current.forEach(item => item.preview && URL.revokeObjectURL(item.preview)), []);

  const add = event => {
    const chosen = [...(event.target.files || [])].filter(file => /^image\//.test(file.type));
    event.target.value = '';
    const tooBig = chosen.filter(file => file.size > PICTURE_MAX_MB * 1024 * 1024);
    const files = chosen.filter(file => !tooBig.includes(file));
    const room = MAX_PICTURES - pictures.length;
    const problems = [];
    if (tooBig.length) problems.push(`${tooBig.map(file => file.name).join(', ')} ${tooBig.length === 1 ? 'is' : 'are'} larger than ${PICTURE_MAX_MB} MB and ${tooBig.length === 1 ? 'was' : 'were'} not added.`);
    if (files.length > room) problems.push(`Up to ${MAX_PICTURES} pictures per post.${room > 0 ? ` Only the first ${room} were added.` : ''}`);
    setError(problems.join(' '));
    setPictures(old => [...old, ...files.slice(0, Math.max(room, 0)).map(file => ({ file, preview: URL.createObjectURL(file) }))]);
  };
  const remove = index => setPictures(old => {
    if (old[index]?.preview) URL.revokeObjectURL(old[index].preview);
    return old.filter((_, i) => i !== index);
  });
  const move = (index, step) => setPictures(old => {
    const next = [...old];
    const target = index + step;
    if (target < 0 || target >= next.length) return old;
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  });

  const needsPicture = kind === 'Moment' && !pictures.length;
  const toFill = [];
  if (!title.trim()) toFill.push({ key: 'title', label: 'Title', message: 'Required' });
  if (needsPicture) toFill.push({ key: 'pictures', label: 'Pictures', message: 'Add at least one picture' });
  else if (!body.trim() && !pictures.length) toFill.push({ key: 'body', label: 'Newsletter text', message: 'Write the news or add a picture' });
  const missing = useMissingFields(toFill);

  const save = async () => {
    if (busy || !missing.check()) return;
    setError('');
    try {
      const urls = [];
      for (let i = 0; i < pictures.length; i += 1) {
        const item = pictures[i];
        if (item.url) { urls.push(item.url); continue; }
        setBusy(`Uploading picture ${i + 1} of ${pictures.length}…`);
        urls.push(await uploadPicture(item.file));
      }
      setBusy(editing ? 'Saving…' : 'Posting…');
      await publishNews({ id: post?.id || null, kind, title: title.trim(), body: body.trim(), event_date: eventDate || null, pinned, images: urls, notify: !editing && tellEveryone });
      notify?.(editing ? 'Post updated.' : tellEveryone ? 'Posted. Everyone has been notified.' : 'Posted.');
      onSaved();
    } catch (err) {
      setError(err.message || 'Could not save the post.');
      setBusy('');
    }
  };

  return <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && !busy && onClose()}>
    <section className="modal news-composer" ref={missing.root} role="dialog" aria-label={editing ? 'Edit post' : 'New post'}>
      <div className="modal-header">
        <div><div className="eyebrow">NEWS & MOMENTS</div><h2>{editing ? 'Edit post' : 'Share news or a moment'}</h2></div>
        <button className="icon-button" onClick={onClose} disabled={Boolean(busy)} aria-label="Close dialog"><X size={18} /></button>
      </div>
      <div className="record-fields special-fields">
        <fieldset className="wide-field news-kind">
          <legend>What is it?</legend>
          {[['Moment', Sparkles, 'Memory moment', 'Photos of an event or team day'], ['Newsletter', Newspaper, 'Newsletter', 'Company news, with or without pictures']].map(([value, Icon, label, hint]) => (
            <label key={value} className={kind === value ? 'selected' : ''}>
              <input type="radio" name="news-kind" value={value} checked={kind === value} onChange={() => setKind(value)} />
              <Icon size={18} /><span><b>{label}</b><small>{hint}</small></span>
            </label>
          ))}
        </fieldset>
        <label className="wide-field" {...missing.attrs('title')}>Title
          <input value={title} maxLength={140} onChange={event => setTitle(event.target.value)} placeholder={kind === 'Moment' ? 'e.g. Year-end dinner 2026' : 'e.g. December newsletter'} />
          <FieldProblem message={missing.problemFor('title')} />
        </label>
        <label>{kind === 'Moment' ? 'Date of the moment' : 'Issue date'}
          <input type="date" value={eventDate || ''} onChange={event => setEventDate(event.target.value)} />
        </label>
        <label className="wide-field" {...missing.attrs('body')}>{kind === 'Moment' ? 'Caption' : 'Newsletter text'}
          <textarea rows={kind === 'Newsletter' ? 8 : 3} maxLength={4000} value={body} onChange={event => setBody(event.target.value)} placeholder={kind === 'Moment' ? 'A few words about the moment (optional)' : 'Write the news here'} />
          <FieldProblem message={missing.problemFor('body')} />
        </label>

        <div className="wide-field news-upload" {...missing.attrs('pictures')}>
          <div className="news-upload-head">
            <span>Pictures <small>{pictures.length} / {MAX_PICTURES}{kind === 'Moment' ? ' · at least one' : ' · optional'}</small></span>
            {pictures.length < MAX_PICTURES && <label className="secondary-button file-pick"><ImagePlus size={16} />Add pictures<input type="file" accept="image/*" multiple onChange={add} hidden /></label>}
          </div>
          {pictures.length > 0 && <ul className="news-upload-grid">
            {pictures.map((item, index) => <li key={item.url || item.preview}>
              <Picture url={item.url || item.preview} alt={`Picture ${index + 1}`} />
              {index === 0 && <span className="news-cover">Cover</span>}
              <div className="news-upload-tools">
                <button type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label="Move earlier"><ChevronLeft size={15} /></button>
                <button type="button" onClick={() => move(index, 1)} disabled={index === pictures.length - 1} aria-label="Move later"><ChevronRight size={15} /></button>
                <button type="button" className="danger" onClick={() => remove(index)} aria-label="Remove picture"><Trash2 size={15} /></button>
              </div>
            </li>)}
          </ul>}
          <FieldProblem message={missing.problemFor('pictures')} />
        </div>

        <label className="alert-check wide-field"><input type="checkbox" checked={pinned} onChange={event => setPinned(event.target.checked)} />
          <span><b>Pin to the top</b><small>Stays first until you unpin it.</small></span></label>
        {!editing && <label className="alert-check wide-field"><input type="checkbox" checked={tellEveryone} onChange={event => setTellEveryone(event.target.checked)} />
          <span><b>Notify everyone</b><small>Everyone gets a notification with the cover picture.</small></span></label>}
        {error && <p className="form-error wide-field" role="alert">{error}</p>}
      </div>
      <MissingSummary missing={missing} />
      <div className="modal-footer">
        <button className="secondary-button" onClick={onClose} disabled={Boolean(busy)}>Cancel</button>
        <button className="primary-button" disabled={Boolean(busy)} onClick={save}><Send size={15} />{busy || (editing ? 'Save changes' : 'Post')}</button>
      </div>
    </section>
  </div>;
}

export default function NewsMoments({ user, notify }) {
  const isAdmin = isAdminRole(user?.role);
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState('all');
  const [editing, setEditing] = useState(null);        // null | {} (new) | post
  const [viewer, setViewer] = useState(null);          // { post, index }
  const query = useQuery({ queryKey: ['news'], queryFn: listNews, staleTime: 30_000 });
  const posts = (query.data || []).filter(post => filter === 'all' || post.kind === filter);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['news'] });

  const togglePin = async post => {
    try {
      await publishNews({ ...post, pinned: !post.pinned, notify: false });
      refresh();
    } catch (error) { notify?.(error.message, 'error'); }
  };
  const remove = async post => {
    if (!await confirmDialog(`Remove “${post.title}” for everyone? This cannot be undone.`, { title: 'Remove post', confirmLabel: 'Remove', tone: 'danger' })) return;
    try { await deleteNews(post.id); refresh(); notify?.('Post removed.'); } catch (error) { notify?.(error.message, 'error'); }
  };

  return <>
    <PageHeader icon={Megaphone} title="News & moments" subtitle="Company newsletters and photos from our team moments.">
      {isAdmin && <button className="primary-button" onClick={() => setEditing({})}><Plus size={16} />Share news or a moment</button>}
    </PageHeader>

    <div className="news-filters" role="tablist" aria-label="Show">
      {KINDS.map(([value, label]) => <button key={value} role="tab" aria-selected={filter === value} className={filter === value ? 'active' : ''} onClick={() => setFilter(value)}>{label}</button>)}
    </div>

    {query.isError && <p className="form-error">{/v_news_posts|does not exist|schema cache/i.test(query.error?.message || '') ? 'News & moments needs the latest database update.' : query.error?.message}</p>}
    {query.isLoading && <div className="news-feed">{[0, 1].map(i => <div key={i} className="panel news-card news-skeleton" />)}</div>}
    {!query.isLoading && !query.isError && !posts.length && <div className="panel news-empty">
      <Sparkles size={28} />
      <b>{filter === 'Newsletter' ? 'No newsletters yet' : filter === 'Moment' ? 'No moments yet' : 'Nothing here yet'}</b>
      <span>{isAdmin ? 'Share the first newsletter or the photos of a team moment.' : 'Company news and team photos will appear here.'}</span>
    </div>}

    <div className="news-feed">
      {posts.map(post => <article key={post.id} className={`panel news-card ${post.kind === 'Newsletter' ? 'is-newsletter' : 'is-moment'}`}>
        <header>
          <span className={`news-kind-pill ${post.kind === 'Newsletter' ? 'newsletter' : 'moment'}`}>{post.kind === 'Newsletter' ? <Newspaper size={14} /> : <Sparkles size={14} />}{post.kind === 'Newsletter' ? 'Newsletter' : 'Memory moment'}</span>
          {post.pinned && <span className="news-pinned"><Pin size={13} />Pinned</span>}
          {isAdmin && <div className="news-admin">
            <button type="button" onClick={() => togglePin(post)} aria-label={post.pinned ? 'Unpin' : 'Pin to the top'} title={post.pinned ? 'Unpin' : 'Pin to the top'}>{post.pinned ? <PinOff size={16} /> : <Pin size={16} />}</button>
            <button type="button" onClick={() => setEditing(post)} aria-label="Edit" title="Edit"><Pencil size={16} /></button>
            <button type="button" className="danger" onClick={() => remove(post)} aria-label="Remove" title="Remove"><Trash2 size={16} /></button>
          </div>}
        </header>
        <h2>{post.title}</h2>
        <p className="news-meta">
          {post.event_date && <span><CalendarDays size={14} />{fmtDate(post.event_date)}</span>}
          <span>Posted {fmtWhen(post.created_at)}{post.posted_by ? ` by ${post.posted_by}` : ''}</span>
        </p>
        <Gallery post={post} onOpen={index => setViewer({ post, index })} />
        {post.body && <p className="news-body">{post.body}</p>}
      </article>)}
    </div>

    {editing && createPortal(<Composer post={editing.id ? editing : null} notify={notify} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh(); }} />, document.body)}
    {viewer && createPortal(<Lightbox post={viewer.post} start={viewer.index} onClose={() => setViewer(null)} />, document.body)}
  </>;
}
