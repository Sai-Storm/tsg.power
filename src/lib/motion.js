import { flushSync } from 'react-dom';

// Motion that CSS alone cannot do (the rest is in motion.css):
//   * the light / dark switch opens as a circle from the button
//   * dialogs and messages fade out instead of vanishing
//   * the highlight of a tab bar slides to the chosen tab
// Everything is skipped for people who prefer reduced motion.

export const EXIT_MS = 170;
const EASE_OUT = 'cubic-bezier(.22,.8,.32,1)';
const LEAVING = '.modal-backdrop, .news-lightbox, .toast';

export const prefersReducedMotion = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/** Runs `change` (which sets the new theme) as a circle growing from `button`. */
export function switchThemeFrom(button, change) {
  const root = document.documentElement;
  if (!document.startViewTransition || prefersReducedMotion()) { change(); return; }
  const box = button?.getBoundingClientRect();
  const x = box ? box.left + box.width / 2 : window.innerWidth / 2;
  const y = box ? box.top + box.height / 2 : 0;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  root.classList.add('theme-switching');   // colours change at once, the circle is the animation
  const transition = document.startViewTransition(() => { flushSync(change); });
  transition.ready.then(() => {
    root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 480, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' });
  }).catch(() => { /* skipped, e.g. the tab is in the background: the theme still changed */ });
  transition.finished.catch(() => {}).finally(() => root.classList.remove('theme-switching'));
}

/** The removed element is shown for a moment longer, fading out. Nobody can click or read it. */
function leave(node) {
  const toast = node.classList.contains('toast');
  if (toast && document.querySelector('.toast')) return;        // a newer message took its place
  if (!toast && document.querySelector('.modal-backdrop:not([data-leaving])')) return;   // one dialog replaced another
  node.dataset.leaving = 'true';
  node.setAttribute('aria-hidden', 'true');
  node.setAttribute('inert', '');
  node.removeAttribute('role');
  document.body.appendChild(node);
  const timing = { duration: EXIT_MS, easing: 'ease-in', fill: 'forwards' };
  node.animate(toast ? { opacity: [1, 0], transform: ['none', 'translateY(10px) scale(.97)'] } : { opacity: [1, 0] }, timing);
  node.querySelector('.modal')?.animate({ transform: ['none', 'translateY(10px) scale(.97)'] }, timing);
  window.setTimeout(() => node.remove(), EXIT_MS);
}

function slideTab(bar, from) {
  const active = bar.querySelector(':scope > button.active');
  if (!active || !from) return;
  const to = active.getBoundingClientRect();
  if (!to.width || (Math.abs(to.left - from.left) < 1 && Math.abs(to.top - from.top) < 1)) return;
  active.animate({
    transform: [`translate(${from.left - to.left}px, ${from.top - to.top}px) scaleX(${from.width / to.width})`, 'none'],
  }, { duration: 280, easing: EASE_OUT, pseudoElement: '::before' });
}

/** Starts the page-wide helpers; returns a function that stops them. */
export function startMotion() {
  const observer = new MutationObserver(records => {
    if (prefersReducedMotion()) return;
    for (const record of records) {
      for (const node of record.removedNodes) {
        if (node.nodeType === 1 && !node.dataset.leaving && !node.isConnected && node.matches(LEAVING)) leave(node);
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  const onClick = event => {
    const button = event.target.closest?.('.cb-toggle > button');
    if (!button || prefersReducedMotion()) return;
    const bar = button.parentElement;
    const from = bar.querySelector(':scope > button.active')?.getBoundingClientRect();
    requestAnimationFrame(() => slideTab(bar, from));   // after React has moved the highlight
  };
  document.addEventListener('click', onClick, true);
  return () => { observer.disconnect(); document.removeEventListener('click', onClick, true); };
}
