import { useEffect } from 'react';

// Cards and panels that fade up as they scroll into view.
export const REVEAL_SELECTOR = [
  '.panel', '.page-header-card', '.metric-card', '.stat-card', '.report-card',
  '.ins-panel', '.cb-panel', '.ts-panel', '.profile-panel', '.advx-section',
].join(',');

const STEP_MS = 70;      // stagger between cards revealed together
const MAX_STEPS = 4;

/** Only the outermost matching blocks animate; nested cards move with their parent. */
export function revealTargets(root, selector = REVEAL_SELECTOR) {
  return [...root.querySelectorAll(selector)].filter(el => !el.parentElement?.closest(selector) || !root.contains(el.parentElement.closest(selector)));
}

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Fade-up on scroll for everything inside the element `ref` points to.
 * Blocks already on screen are left alone (the page transition shows them);
 * blocks below the fold start hidden and fade up when they scroll in. The
 * classes are removed afterwards so no transform is left behind.
 */
export function useScrollReveal(ref, resetKey) {
  useEffect(() => {
    const root = ref.current;
    if (!root || reducedMotion() || typeof IntersectionObserver === 'undefined') return undefined;
    const seen = new WeakSet();

    const finish = el => {
      el.classList.remove('reveal', 'revealed');
      el.style.removeProperty('transition-delay');
    };
    const observer = new IntersectionObserver(entries => {
      const showing = entries.filter(entry => entry.isIntersecting).map(entry => entry.target);
      showing.forEach((el, index) => {
        observer.unobserve(el);
        el.style.transitionDelay = `${Math.min(index, MAX_STEPS) * STEP_MS}ms`;
        el.classList.add('revealed');
        const done = event => {
          if (event && event.target !== el) return;   // a child's transition bubbled up
          el.removeEventListener('transitionend', done);
          finish(el);
        };
        el.addEventListener('transitionend', done);
        window.setTimeout(done, 900 + MAX_STEPS * STEP_MS);   // in case transitionend never fires
      });
      // No share of the block is asked for: one taller than twelve screens would never reach it and stay hidden.
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0 });

    const scan = () => {
      const fold = window.innerHeight;
      for (const el of revealTargets(root)) {
        if (seen.has(el)) continue;
        seen.add(el);
        if (el.getBoundingClientRect().top < fold * 0.92) continue;   // already visible
        el.classList.add('reveal');
        observer.observe(el);
      }
    };
    scan();
    // Pages load their data after the first paint: pick up cards added later.
    let frame = 0;
    const mutations = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(scan);
    });
    mutations.observe(root, { childList: true, subtree: true });

    return () => {
      cancelAnimationFrame(frame);
      mutations.disconnect();
      observer.disconnect();
      root.querySelectorAll('.reveal').forEach(finish);
    };
  }, [ref, resetKey]);
}
