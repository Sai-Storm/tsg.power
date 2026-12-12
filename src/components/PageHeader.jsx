import { Children, useEffect, useState } from 'react';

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
      <b>{now.toLocaleDateString('en-GB', { weekday: 'long' })}</b>
      <span className="time-pill-sep" aria-hidden="true" />
      <span>{now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span>
    </div>
  );
}

// Card at the top of a page: icon, title, subtitle, live time and actions.
export default function PageHeader({ icon: Icon, title, subtitle, children }) {
  const hasActions = Children.toArray(children).length > 0;
  return (
    <header className="page-header-card">
      <div className="page-header-main">
        {Icon && <span className="page-header-icon" aria-hidden="true"><Icon size={22} /></span>}
        <div className="page-header-copy">
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <div className="page-header-side">
          <TimePill />
          {hasActions && <div className="page-header-actions">{children}</div>}
        </div>
      </div>
    </header>
  );
}

// A row of summary cards under the header.
export function SummaryCards({ items }) {
  return (
    <div className="summary-cards">
      {items.map(({ icon: Icon, label, value, note, tone = 'blue' }) => (
        <div key={label} className={`summary-card tone-${tone}`}>
          <span className="summary-icon" aria-hidden="true"><Icon size={20} /></span>
          <div>
            <small>{label}</small>
            <b>{value}</b>
            {note && <em>{note}</em>}
          </div>
        </div>
      ))}
    </div>
  );
}
