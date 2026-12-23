import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/** How long a heading is held in place while the parts above it are still loading. */
const HOLD_MS = 10_000;
const VISITOR_MOVES = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/**
 * Brings the part of a merged page that the address names (`/policies#privacy`) into view and gives it keyboard
 * focus. The browser cannot do this itself: pages load after the address is read.
 * `ids` are the headings the page has; any other fragment is ignored. Runs on every navigation, so the Back button
 * returns to the part that was open before.
 *
 * When something above the heading arrives later and pushes it down, it is brought back, until the visitor moves.
 */
export function useHeadingFromHash(ids: readonly string[]): void {
  const { hash, key } = useLocation();
  const id = ids.find(known => `#${known}` === hash);
  useEffect(() => {
    const heading = id ? document.getElementById(id) : null;
    if (!heading) return undefined;
    // jsdom has no scrollIntoView.
    const show = () => heading.scrollIntoView?.({ block: 'start' });
    show();
    heading.focus({ preventScroll: true });
    const page = heading.closest('[data-heading-page]');
    if (!page || typeof globalThis.ResizeObserver !== 'function') return undefined;

    const observer = new globalThis.ResizeObserver(show);
    const release = () => {
      observer.disconnect();
      clearTimeout(timer);
      VISITOR_MOVES.forEach(type => window.removeEventListener(type, release, true));
    };
    const timer = setTimeout(release, HOLD_MS);
    VISITOR_MOVES.forEach(type => window.addEventListener(type, release, true));
    observer.observe(page);
    return release;
  }, [id, key]);
}
