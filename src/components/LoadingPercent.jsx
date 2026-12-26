import { useEffect, useState } from 'react';

// The browser does not report how much of a page is ready, so this is an
// estimate from the time spent: quick at first, then slower, never past 99%.
// Keep the formula the same as the one in index.html.
const percentAt = ms => Math.min(99, Math.floor(100 * (1 - Math.exp(-ms / 1200))));

/** Loading percentage. `since` is a performance.now() time; 0 = when the site was opened. */
export function LoadingPercent({ since }) {
  const [start] = useState(() => since ?? performance.now());
  const [percent, setPercent] = useState(() => percentAt(performance.now() - start));
  useEffect(() => {
    const timer = window.setInterval(() => setPercent(percentAt(performance.now() - start)), 80);
    return () => window.clearInterval(timer);
  }, [start]);
  return <span className="loading-percent" aria-hidden="true">{percent}%</span>;
}

/** Spinning ring with the percentage in the middle. */
export function PercentSpinner() {
  return <span className="percent-spinner" aria-hidden="true"><span className="page-spinner" /><LoadingPercent /></span>;
}
