import { Children, useEffect, useState } from 'react';
import MoreText from './MoreText.jsx';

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
