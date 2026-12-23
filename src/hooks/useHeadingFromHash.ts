import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * Brings the part of a merged page that the address names (`/policies#privacy`) into view and gives it keyboard
 * focus. The browser cannot do this itself: pages load late and scroll inside `.page-content`, not the window.
 * `ids` are the headings the page has; any other fragment is ignored. Runs on every navigation, so the Back button
 * returns to the part that was open before.
 */
export function useHeadingFromHash(ids: readonly string[]): void {
  const { hash, key } = useLocation();
  const id = ids.find(known => `#${known}` === hash);
  useEffect(() => {
    if (!id) return;
    const heading = document.getElementById(id);
    // jsdom has no scrollIntoView.
    heading?.scrollIntoView?.({ block: 'start' });
    heading?.focus({ preventScroll: true });
  }, [id, key]);
}
