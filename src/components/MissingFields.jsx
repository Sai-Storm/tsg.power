import { useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';

// "What is left to fill in": instead of a greyed-out save button, the button
// stays clickable; pressing it with something missing highlights every field
// that needs attention, lists them above the buttons (each one jumps to its
// field) and moves to the first one.
//
// A problem is { key, label, message }. Fields are found by data-field="key".

/** Finds a field by key (or the first invalid input) and brings it into view. */
export function jumpToField(root, key) {
  if (!root) return;
  const target = (key && root.querySelector(`[data-field="${CSS.escape(String(key))}"]`))
    || root.querySelector('[data-missing="true"], :invalid, [aria-invalid="true"]');
  if (!target) return;
  target.scrollIntoView({ block: 'center', behavior: 'smooth' });
  const control = target.matches('input, select, textarea, button')
    ? target
    : target.querySelector('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])');
  // Wait for the scroll, but never take the cursor from a field the person has
  // already moved to: their typing would land in the wrong one.
  const before = document.activeElement;
  window.setTimeout(() => {
    const now = document.activeElement;
    if (now === before || now === document.body) control?.focus({ preventScroll: true });
  }, 250);
}

export function useMissingFields(problems) {
  const [shown, setShown] = useState(false);
  const root = useRef(null);
  const byKey = Object.fromEntries(problems.filter(item => item.key).map(item => [item.key, item.message]));
  return {
    root,
    shown: shown && problems.length > 0,
    problems,
    /** Call from the save button: true when everything is filled in. */
    check() {
      if (!problems.length) return true;
      setShown(true);
      window.requestAnimationFrame(() => jumpToField(root.current, problems[0].key));
      return false;
    },
    /** The message for one field, only after the person pressed save. */
    problemFor: key => (shown ? byKey[key] || '' : ''),
    /** Spread onto a field's wrapper: <label {...missing.attrs('amount')}> */
    attrs: key => ({ 'data-field': key, 'data-missing': shown && byKey[key] ? 'true' : undefined }),
    jump: key => jumpToField(root.current, key),
  };
}

/** The small reason under a field. */
export function FieldProblem({ message }) {
  return message ? <small className="field-problem" role="alert">{message}</small> : null;
}

/** "2 things to fill in before saving: Customer · Start date" with jump links. */
export function MissingSummary({ missing }) {
  if (!missing.shown) return null;
  const count = missing.problems.length;
  return <div className="missing-summary" role="alert" aria-live="assertive">
    <AlertCircle size={18} aria-hidden="true" />
    <div>
      <b>{count === 1 ? '1 thing to fill in before saving' : `${count} things to fill in before saving`}</b>
      <div className="missing-chips">
        {missing.problems.map((item, index) => <button type="button" key={`${item.key || item.label}-${index}`} onClick={() => missing.jump(item.key)} title={item.message}>
          {item.label}{item.message && item.message !== 'Required' && <small>{item.message}</small>}
        </button>)}
      </div>
    </div>
  </div>;
}
