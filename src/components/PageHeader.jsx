import { Children, useEffect, useState } from 'react';
import MoreText from './MoreText.jsx';
import { statusTone } from './Status.jsx';

// Live "Sunday · 12:58 AM" pill; refreshes every 20 seconds.
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 20_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

export function TimePill() {
  const now = useNow();
  return (
    <div className="time-pill" aria-label={now.toLocaleString('en-GB', { weekday: 'long', hour: 'numeric', minute: '2-digit' })}>
      <span className="time-pill-dot" aria-hidden="true" />
      <b>{now.toLocaleDateString('en-GB', { weekday: 'short' })}</b>
      <span className="time-pill-sep" aria-hidden="true" />
      <span>{now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span>
    </div>
  );
}

// Card at the top of a page: icon, title, one-line subtitle (expandable),
// live time and actions.
export default function PageHeader({ icon: Icon, title, subtitle, children }) {
  const hasActions = Children.toArray(children).length > 0;
  return (
    <header className="page-header-card">
      <div className="page-header-main">
        {Icon && <span className="page-header-icon" aria-hidden="true"><Icon size={22} /></span>}
        <div className="page-header-copy">
          <h1>{title}</h1>
          {subtitle && <MoreText as="p" lines={1}>{subtitle}</MoreText>}
        </div>
        <div className="page-header-side">
          <TimePill />
          {hasActions && <div className="page-header-actions">{children}</div>}
        </div>
      </div>
    </header>
  );
}

// Records at a glance: total, a stacked bar of statuses (click a segment or a
// legend chip to filter) and how many rows need the user's action.
export function StatusOverview({ total, loading, segments, needsAction, selected, onSelect, icon: Icon }) {
  const sum = segments.reduce((acc, [, count]) => acc + count, 0);
  return (
    <section className="status-overview" aria-label="Records overview">
      <div className="so-total">
        {Icon && <span className="so-icon" aria-hidden="true"><Icon size={18} /></span>}
        <div><b>{loading ? '…' : total.toLocaleString('en-US')}</b><small>records</small></div>
      </div>
      <div className="so-chart">
        {sum > 0 ? <>
          <div className="so-bar" role="img" aria-label={segments.map(([label, count]) => `${label}: ${count}`).join(', ')}>
            {segments.map(([label, count]) => (
              <button type="button" key={label} className={`so-seg tone-${statusTone(label)} ${selected && selected !== label ? 'dim' : ''}`}
                style={{ flexGrow: count }} title={`${label}: ${count}`} onClick={() => onSelect?.(selected === label ? '' : label)} />
            ))}
          </div>
          <div className="so-legend">
            {segments.map(([label, count]) => (
              <button type="button" key={label} className={`so-chip ${selected === label ? 'selected' : ''}`} onClick={() => onSelect?.(selected === label ? '' : label)}>
                <i className={`tone-${statusTone(label)}`} />{label}<b>{count}</b>
              </button>
            ))}
          </div>
        </> : <span className="so-empty">{loading ? 'Loading…' : 'No status data on this page'}</span>}
      </div>
      {needsAction > 0 && <div className="so-action" title="Rows on this page with an action waiting for you"><b>{needsAction}</b><small>need action</small></div>}
    </section>
  );
}
