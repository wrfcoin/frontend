import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

const positions = new Map<string, number>();
const WAIT_MS = 3000;
/** Pages where the part after the # picks a view of the page and never names a heading: each view is a page of its own. */
const VIEW_PAGES = new Set(['/wallet']);
const TAKES_OVER = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const;

/**
 * Where a page of the public site starts. A new page starts at its top. Back and Forward return to the place you
 * left: the browser tries this itself, but too early, while the page is still loading and too short, so the place is
 * kept here per history entry and tried again until the page is long enough, or until you scroll or press something.
 * An address that names a heading (/policies#privacy) is left to its page (useHeadingFromHash); see VIEW_PAGES.
 */
export function usePagePosition(): void {
  const { key, hash, pathname } = useLocation();
  const namesHeading = Boolean(hash) && !VIEW_PAGES.has(pathname);
  const navigationType = useNavigationType();
  // The history entry being read; null between Back and the next page, when the browser scrolls on its own.
  const reading = useRef<string | null>(key);

  useLayoutEffect(() => { reading.current = key; }, [key]);

  useEffect(() => {
    const keep = () => { if (reading.current !== null) positions.set(reading.current, window.scrollY); };
    const leave = () => { reading.current = null; };
    window.addEventListener('scroll', keep, { passive: true });
    window.addEventListener('popstate', leave, true);
    return () => {
      window.removeEventListener('scroll', keep);
      window.removeEventListener('popstate', leave, true);
    };
  }, []);

  useEffect(() => {
    if (namesHeading) return undefined;
    if (navigationType !== 'POP') {
      window.scrollTo(0, 0);
      return undefined;
    }
    const target = positions.get(key);
    if (target === undefined) return undefined;
    const until = Date.now() + WAIT_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      clearTimeout(timer);
      TAKES_OVER.forEach(type => window.removeEventListener(type, stop));
    };
    const settle = () => {
      const longEnough = document.documentElement.scrollHeight - window.innerHeight >= target;
      if (longEnough) window.scrollTo(0, target);
      if (longEnough || Date.now() > until) stop();
      else timer = setTimeout(settle, 50);
    };
    TAKES_OVER.forEach(type => window.addEventListener(type, stop, { passive: true }));
    settle();
    return stop;
  }, [key, namesHeading, navigationType]);
}
