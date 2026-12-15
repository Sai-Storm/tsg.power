import { Fragment, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import PageHeader from './components/PageHeader.jsx';
import { apiRequest } from './api/client.js';
import './schedule.css';

// Team schedule: who is free and which jobs each person is on.
// Week view = timeline: one row per person, one column per day, each job a bar
// across the days it covers. Month view = calendar of free/busy counts.
// Click a day (or a bar) for that day's details below.

const pad = n => String(n).padStart(2, '0');
const toKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = key => { const [y, m, d] = String(key).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const startOfWeek = d => addDays(d, -((d.getDay() + 6) % 7));
const today = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
const initials = (name = '') => name.split(' ').filter(Boolean).map(part => part[0]).join('').slice(0, 2).toUpperCase();
const fmt = (d, options) => new Intl.DateTimeFormat('en-GB', options).format(d);
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const isWeekend = d => d.getDay() === 0 || d.getDay() === 6;

// Jobs in these states no longer occupy the people assigned to them.
const isDone = status => /completed|closed|invoice generated|cancel/i.test(String(status || ''));
const tone = status => {
  const s = String(status || '').toLowerCase();
  if (isDone(s)) return 'done';
  if (s === 'in progress') return 'progress';
  if (/hold|waiting/.test(s)) return 'hold';
  if (/assigned|scheduled/.test(s)) return 'planned';
  return 'draft';
};
const TONE_LABEL = { planned: 'Assigned', progress: 'In progress', hold: 'On hold', done: 'Done', draft: 'Not started' };
const TONE_ORDER = ['progress', 'hold', 'planned', 'draft'];

const shortDate = key => fmt(fromKey(key), { day: 'numeric', month: 'short' });
const jobRange = job => {
  const start = job.start_date; const end = job.end_date || job.start_date;
  return start === end ? shortDate(start) : `${shortDate(start)} – ${shortDate(end)}`;
};

function rangeFor(view, anchor) {
  if (view === 'week') { const from = startOfWeek(anchor); return { from, to: addDays(from, 6) }; }
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  return { from: startOfWeek(first), to: addDays(startOfWeek(last), 6) };
}

function JobCard({ job, showRange = true }) {
  const t = tone(job.status);
  return <div className={`ts-job tone-${t}`}>
    <div className="ts-job-top"><b>{job.number}</b><span className={`ts-pill tone-${t}`}>{TONE_LABEL[t]}</span></div>
    <div className="ts-job-title">{job.title || 'Job order'}{job.customer ? <span> · {job.customer}</span> : null}</div>
    {showRange && <div className="ts-job-dates"><CalendarDays size={13} />{jobRange(job)}</div>}
  </div>;
}

export default function TeamSchedule() {
  const [view, setView] = useState('week');
  const [anchor, setAnchor] = useState(today);
  const [selected, setSelected] = useState(() => toKey(today()));
  const [search, setSearch] = useState('');
  const [busyOnly, setBusyOnly] = useState(false);
  const { from, to } = rangeFor(view, anchor);
  const fromK = toKey(from); const toK = toKey(to);

  const query = useQuery({
    queryKey: ['team-schedule', fromK, toK],
    queryFn: () => apiRequest(`/schedule?from=${fromK}&to=${toK}`),
    staleTime: 30_000,
  });
  const data = query.data;

  const days = useMemo(() => { const list = []; for (let d = from; d <= to; d = addDays(d, 1)) list.push(d); return list; }, [fromK, toK]);

  const { staff, byStaffDay, unassignedByDay, jobsByDay, leaveByStaffDay, otByStaffDay } = useMemo(() => {
    const meIds = new Set((data?.me || []).map(String));
    const people = [...(data?.staff || [])].map(person => ({ ...person, id: String(person.id), isMe: meIds.has(String(person.id)) }))
      .sort((a, b) => Number(b.isMe) - Number(a.isMe) || String(a.name).localeCompare(String(b.name)));
    const map = new Map(); const unassigned = new Map(); const perDay = new Map();
    const push = (key, day, job) => { if (!map.has(key)) map.set(key, new Map()); const inner = map.get(key); if (!inner.has(day)) inner.set(day, []); inner.get(day).push(job); };
    const add = (target, key, job) => { if (!target.has(key)) target.set(key, []); target.get(key).push(job); };
    for (const job of data?.jobs || []) {
      if (!job.start_date) continue;
      const start = fromKey(job.start_date); const end = fromKey(job.end_date || job.start_date);
      const ids = (job.staff_ids || []).map(String);
      for (let d = start < from ? from : start; d <= (end > to ? to : end); d = addDays(d, 1)) {
        const dayKey = toKey(d);
        add(perDay, dayKey, job);
        if (!ids.length) add(unassigned, dayKey, job);
        ids.forEach(id => push(id, dayKey, job));
      }
    }
    // Leave (away) and overtime, per staff member and day.
    const leave = new Map(); const overtime = new Map();
    for (const item of data?.leave || []) {
      const start = fromKey(item.start_date); const end = fromKey(item.end_date || item.start_date);
      for (let d = start < from ? from : start; d <= (end > to ? to : end); d = addDays(d, 1)) {
        const key = `${item.staff_id}|${toKey(d)}`;
        if (!leave.has(key)) leave.set(key, item);
      }
    }
    for (const item of data?.overtime || []) {
      const key = `${item.staff_id}|${String(item.date).slice(0, 10)}`;
      overtime.set(key, [...(overtime.get(key) || []), item]);
    }
    return { staff: people, byStaffDay: map, unassignedByDay: unassigned, jobsByDay: perDay, leaveByStaffDay: leave, otByStaffDay: overtime };
  }, [data, fromK, toK]);

  const jobsOn = (id, day) => (byStaffDay.get(id)?.get(day) || []).filter(job => !isDone(job.status));
  const isBusy = (id, day) => jobsOn(id, day).length > 0;
  const leaveOn = (id, day) => leaveByStaffDay.get(`${id}|${day}`);
  const otOn = (id, day) => otByStaffDay.get(`${id}|${day}`) || [];
  const otHours = (id, day) => otOn(id, day).reduce((sum, item) => sum + Number(item.hours || 0), 0);
  const isAway = (id, day) => Boolean(leaveOn(id, day));
  const isFree = (id, day) => !isBusy(id, day) && !isAway(id, day);
  const matches = person => `${person.name} ${person.designation || ''}`.toLowerCase().includes(search.trim().toLowerCase());
  const searchedStaff = staff.filter(matches);
  const weekKeys = days.map(toKey);
  const busyDaysOf = person => weekKeys.filter(key => isBusy(person.id, key)).length;
  const visibleStaff = busyOnly ? searchedStaff.filter(person => busyDaysOf(person) > 0) : searchedStaff;
  const freeCount = day => searchedStaff.filter(person => isFree(person.id, day)).length;
  const awayCount = day => searchedStaff.filter(person => isAway(person.id, day)).length;

  // Consecutive days on the same job become one bar; extra jobs on a day show as "+n".
  const segmentsOf = person => {
    const segments = [];
    weekKeys.forEach((key, index) => {
      const jobs = jobsOn(person.id, key);
      if (!jobs.length) return;
      const last = segments[segments.length - 1];
      const continuing = last && last.end === index - 1 && jobs.find(job => job.id === last.job.id);
      if (continuing) { last.end = index; last.extra = Math.max(last.extra, jobs.length - 1); return; }
      const first = [...jobs].sort((x, y) => TONE_ORDER.indexOf(tone(x.status)) - TONE_ORDER.indexOf(tone(y.status)))[0];
      segments.push({ job: first, start: index, end: index, extra: jobs.length - 1 });
    });
    return segments;
  };
  const pickDayInBar = (event, segment) => {
    const box = event.currentTarget.getBoundingClientRect();
    const span = segment.end - segment.start + 1;
    const offset = Math.min(span - 1, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * span)));
    setSelected(weekKeys[segment.start + offset]);
  };

  const todayKey = toKey(today());
  const shift = dir => setAnchor(a => (view === 'week' ? addDays(a, 7 * dir) : new Date(a.getFullYear(), a.getMonth() + dir, 1)));
  const goToday = () => { setAnchor(today()); setSelected(todayKey); };
  const title = view === 'week'
    ? `${fmt(from, { day: 'numeric', month: 'short' })} – ${fmt(to, { day: 'numeric', month: 'short', year: 'numeric' })}`
    : fmt(anchor, { month: 'long', year: 'numeric' });

  const selectedDate = fromKey(selected);
  const freeOnSelected = searchedStaff.filter(person => isFree(person.id, selected));
  const awayOnSelected = searchedStaff.filter(person => isAway(person.id, selected));
  const otOnSelected = searchedStaff.filter(person => otOn(person.id, selected).length > 0);
  const busyOnSelected = searchedStaff.filter(person => isBusy(person.id, selected));
  const unassignedOnSelected = (unassignedByDay.get(selected) || []).filter(job => !isDone(job.status));
  const total = searchedStaff.length;

  return <div className="ts-root">
    <PageHeader icon={CalendarDays} title="Team schedule" subtitle="Who is free, on leave or on a job, and who worked overtime, day by day.">
      <div className="ts-toggle" role="tablist" aria-label="Calendar view">
        {['week', 'month'].map(option => <button key={option} role="tab" aria-selected={view === option} className={view === option ? 'active' : ''} onClick={() => setView(option)}>{option === 'week' ? 'Week' : 'Month'}</button>)}
      </div>
      <button className="ts-btn" onClick={goToday}><CalendarDays size={16} />Today</button>
    </PageHeader>

    <section className="ts-panel">
      <div className="ts-toolbar">
        <div className="ts-nav">
          <button className="ts-icon" aria-label={`Previous ${view}`} onClick={() => shift(-1)}><ChevronLeft size={20} /></button>
          <h2>{title}</h2>
          <button className="ts-icon" aria-label={`Next ${view}`} onClick={() => shift(1)}><ChevronRight size={20} /></button>
        </div>
        <label className="ts-search"><Search size={16} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Find a staff member" aria-label="Find a staff member" /></label>
        {view === 'week' && <label className="ts-check"><input type="checkbox" checked={busyOnly} onChange={event => setBusyOnly(event.target.checked)} />Only people with jobs</label>}
      </div>

      <div className="ts-legend">
        <span title="No active job that day. Completed, closed and cancelled jobs do not block a day."><i className="free" />Free</span>
        {['progress', 'planned', 'hold', 'draft'].map(t => <span key={t}><i className={`tone-${t}`} />{TONE_LABEL[t]}</span>)}
        <span title="Recorded leave: the person is away and not counted as free."><i className="leave" />On leave</span>
        <span title="Recorded overtime hours that day."><i className="ot" />Overtime</span>
      </div>

      {query.isLoading && <div className="ts-empty">Loading schedule…</div>}
      {query.isError && <div className="ts-empty">Could not load the schedule. {query.error?.message}</div>}
      {data && !staff.length && <div className="ts-empty">No active staff members yet.</div>}

      {data && staff.length > 0 && view === 'week' && <div className="ts-grid-scroll">
        <div className="ts-grid" role="grid" aria-label={`Team schedule, ${title}`}>
          <div className="ts-corner" style={{ gridRow: 1, gridColumn: 1 }}>Staff <small>{visibleStaff.length}</small></div>
          {days.map((day, index) => {
            const key = toKey(day); const free = freeCount(key); const busy = total - free;
            return <button key={key} style={{ gridRow: 1, gridColumn: index + 2 }} aria-pressed={key === selected}
              className={`ts-col-head ${key === selected ? 'selected' : ''} ${key === todayKey ? 'today' : ''} ${isWeekend(day) ? 'weekend' : ''}`}
              onClick={() => setSelected(key)} title={`${free} free · ${busy} busy`}>
              <span className="ts-col-day">{fmt(day, { weekday: 'short' })}</span>
              <b>{day.getDate()}</b>
              <span className="ts-day-bar" aria-hidden="true"><i style={{ width: total ? `${(busy / total) * 100}%` : 0 }} /></span>
              <span className="ts-col-free">{free} free</span>
            </button>;
          })}

          {visibleStaff.map((person, row) => {
            const busyDays = busyDaysOf(person);
            return <Fragment key={person.id}>
              <div className={`ts-row-head ${person.isMe ? 'me' : ''}`} style={{ gridRow: row + 2, gridColumn: 1 }}>
                <span className="ts-avatar small">{initials(person.name)}</span>
                <span className="ts-row-name"><b>{person.name}{person.isMe && <em>You</em>}</b><small>{[busyDays ? `${busyDays}/7 days busy` : 'Free all week', weekKeys.filter(key => isAway(person.id, key)).length ? `${weekKeys.filter(key => isAway(person.id, key)).length} on leave` : ''].filter(Boolean).join(' · ')}</small></span>
              </div>
              {days.map((day, index) => {
                const key = toKey(day); const busy = isBusy(person.id, key); const away = leaveOn(person.id, key); const ot = otHours(person.id, key);
                const state = [busy ? jobsOn(person.id, key).map(job => job.number).join(', ') : away ? '' : 'free', away ? `on ${away.leave_type}` : '', ot ? `${ot} h overtime` : '', busy && away ? 'assigned while on leave' : ''].filter(Boolean).join(', ');
                return <button key={key} style={{ gridRow: row + 2, gridColumn: index + 2 }}
                  className={`ts-cell ${busy ? 'busy' : away ? 'away' : 'free'} ${busy && away ? 'conflict' : ''} ${key === selected ? 'selected' : ''} ${key === todayKey ? 'today' : ''} ${isWeekend(day) ? 'weekend' : ''}`}
                  onClick={() => setSelected(key)} title={state}
                  aria-label={`${person.name}, ${fmt(day, { weekday: 'long', day: 'numeric', month: 'long' })}: ${state}`}>
                  {away && !busy && <span className="ts-cell-tag">{away.leave_type}</span>}
                  {ot > 0 && <span className="ts-ot">OT {ot}h</span>}
                </button>;
              })}
              {segmentsOf(person).map(segment => {
                const t = tone(segment.job.status);
                return <button key={`${segment.job.id}-${segment.start}`} className={`ts-bar tone-${t}`}
                  style={{ gridRow: row + 2, gridColumn: `${segment.start + 2} / ${segment.end + 3}` }}
                  onClick={event => pickDayInBar(event, segment)}
                  title={`${segment.job.number} · ${segment.job.title || 'Job order'}${segment.job.customer ? ` · ${segment.job.customer}` : ''} (${TONE_LABEL[t]}, ${jobRange(segment.job)})`}>
                  <b>{segment.job.number}</b>
                  <span className="ts-bar-title">{segment.job.title || segment.job.customer || ''}</span>
                  {segment.extra > 0 && <em>+{segment.extra}</em>}
                </button>;
              })}
            </Fragment>;
          })}
        </div>
        {!visibleStaff.length && <div className="ts-empty">{search ? `No staff match “${search}”.` : 'Nobody has a job this week.'}</div>}
      </div>}

      {data && staff.length > 0 && view === 'month' && <div className="ts-month">
        {WEEKDAYS.map(name => <div className="ts-month-head" key={name}>{name}</div>)}
        {days.map(day => {
          const key = toKey(day); const free = freeCount(key); const busy = total - free;
          const jobs = (jobsByDay.get(key) || []).filter(job => !isDone(job.status));
          return <button key={key} className={`ts-month-day ${day.getMonth() !== anchor.getMonth() ? 'outside' : ''} ${key === todayKey ? 'today' : ''} ${key === selected ? 'selected' : ''} ${isWeekend(day) ? 'weekend' : ''}`} onClick={() => setSelected(key)} aria-label={`${fmt(day, { weekday: 'long', day: 'numeric', month: 'long' })}: ${free} free, ${busy} busy, ${jobs.length} active jobs`}>
            <span className="ts-month-top"><b>{day.getDate()}</b>{jobs.length > 0 && <span className="ts-month-jobs">{jobs.length} job{jobs.length === 1 ? '' : 's'}</span>}</span>
            <span className="ts-month-free"><strong>{free}</strong>/{total} free{awayCount(key) ? <em className="ts-month-away">{awayCount(key)} on leave</em> : null}</span>
            <span className="ts-day-bar" aria-hidden="true"><i style={{ width: total ? `${(busy / total) * 100}%` : 0 }} /></span>
          </button>;
        })}
      </div>}
    </section>

    {data && staff.length > 0 && <section className="ts-panel ts-detail" aria-live="polite">
      <div className="ts-detail-head">
        <h3>{fmt(selectedDate, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
        <div className="ts-split" role="img" aria-label={`${freeOnSelected.length} free, ${busyOnSelected.length} busy`}>
          <i className="free" style={{ flexGrow: freeOnSelected.length }} />
          <i className="busy" style={{ flexGrow: busyOnSelected.length }} />
        </div>
        <p><strong>{freeOnSelected.length}</strong> free · <strong>{busyOnSelected.length}</strong> busy{awayOnSelected.length ? <> · <strong>{awayOnSelected.length}</strong> on leave</> : null}{unassignedOnSelected.length ? <> · <strong>{unassignedOnSelected.length}</strong> not assigned</> : null}</p>
      </div>
      <div className="ts-detail-cols">
        <div>
          <h4><i className="free" />Free ({freeOnSelected.length})</h4>
          {freeOnSelected.length
            ? <ul className="ts-free-chips">{freeOnSelected.map(person => <li key={person.id} title={person.designation || 'Staff'}><span className="ts-avatar small">{initials(person.name)}</span>{person.name}{person.isMe && ' (you)'}</li>)}</ul>
            : <p className="ts-muted">Everyone is booked on this day.</p>}
        </div>
        <div>
          <h4><i className="busy" />Busy ({busyOnSelected.length})</h4>
          {busyOnSelected.length
            ? busyOnSelected.map(person => <div className="ts-busy" key={person.id}><b>{person.name}{person.isMe && ' (you)'}</b>{isAway(person.id, selected) && <p className="ts-conflict">On {leaveOn(person.id, selected).leave_type} but assigned to a job</p>}{jobsOn(person.id, selected).map(job => <JobCard key={job.id} job={job} />)}</div>)
            : <p className="ts-muted">No one is booked on this day.</p>}
        </div>
        {awayOnSelected.length > 0 && <div>
          <h4><i className="leave" />On leave ({awayOnSelected.length})</h4>
          <ul className="ts-free-chips">{awayOnSelected.map(person => { const item = leaveOn(person.id, selected); return <li key={person.id} title={`${item.number} · ${item.start_date} to ${item.end_date}`}><span className="ts-avatar small">{initials(person.name)}</span>{person.name} · {item.leave_type}</li>; })}</ul>
        </div>}
        {otOnSelected.length > 0 && <div>
          <h4><i className="ot" />Overtime ({otOnSelected.length})</h4>
          <ul className="ts-free-chips">{otOnSelected.map(person => <li key={person.id}><span className="ts-avatar small">{initials(person.name)}</span>{person.name} · {otOn(person.id, selected).map(item => `${item.start_time}–${item.end_time}`).join(', ')} ({otHours(person.id, selected)} h)</li>)}</ul>
        </div>}
        {unassignedOnSelected.length > 0 && <div>
          <h4><i className="tone-draft" />Not yet assigned ({unassignedOnSelected.length})</h4>
          {unassignedOnSelected.map(job => <JobCard key={job.id} job={job} />)}
        </div>}
      </div>
    </section>}
  </div>;
}
