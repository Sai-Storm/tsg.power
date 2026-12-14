import { useLayoutEffect, useRef, useState } from 'react';

// Long text shown in `lines` lines; a "More" button appears only when the
// text is actually cut off, and "Less" folds it again.
export default function MoreText({ children, lines = 2, className = '', as: Tag = 'span' }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || open) return undefined;
    const check = () => setOverflows(node.scrollHeight - node.clientHeight > 2);
    check();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(check);
    observer.observe(node);
    return () => observer.disconnect();
  }, [children, lines, open]);

  return (
    <Tag className={`more-text ${open ? 'is-open' : ''} ${className}`}>
      <span ref={ref} className="more-text-body" style={open ? undefined : { WebkitLineClamp: lines }}>{children}</span>
      {(overflows || open) && (
        <button type="button" className="more-text-toggle" aria-expanded={open}
          onClick={event => { event.stopPropagation(); setOpen(value => !value); }}>
          {open ? 'Less' : 'More'}
        </button>
      )}
    </Tag>
  );
}
