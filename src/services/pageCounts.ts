import { useEffect } from 'react';
import { API_BASE_URL } from './config';
import { IS_MAINNET } from '../config/network';

/**
 * Private page counts: when a public page opens, one word such as "map" goes to the backend, which adds one to
 * that page's number for the day (backend page-count-routes.ts). No cookie, id, address, referrer or full path
 * is sent, and nothing is kept in the browser. Nothing is sent when the browser asks not to be tracked.
 *
 * Off unless the build has VITE_PAGE_COUNTS=true. The privacy page shows its sentence in exactly those builds.
 */
export const PAGE_COUNTS_ON = import.meta.env?.VITE_PAGE_COUNTS === 'true' && !IS_MAINNET;

/** Exact public pages and their word. Every word must be on the backend's list; a path not listed is not counted. */
const PAGES = new Map(Object.entries({
  '/': 'home', '/mainnet': 'mainnet', '/downloads': 'downloads', '/policies': 'legal',
  '/onboarding': 'onboarding', '/wallet': 'wallet', '/wallet/passkey': 'wallet-passkey', '/connect-station': 'connect-station', '/earn': 'earn',
  '/explore': 'explore', '/useful-work': 'useful-work', '/map': 'map', '/coverage': 'coverage', '/nodes': 'nodes', '/status': 'status', '/faucet/bond-grants': 'faucet-grants',
  '/weather/forecast': 'forecast', '/forecast/new': 'forecast-new', '/forecast-check': 'forecast-check', '/forecast-skill': 'forecast-skill',
  '/forecast/daily-high': 'forecast-daily-high', '/forecasters': 'forecasters', '/competitions': 'competitions', '/challenges': 'challenges',
  '/duels': 'duels', '/leaderboard/contributors': 'leaderboard', '/governance/public': 'governance',
}));
/** Pages about one thing: only the kind of page is counted, never which one. */
const KINDS: Array<[RegExp, string]> = [
  [/^\/explore\/(tx|address|block)\/[^/]+$/, 'explore-item'], [/^\/weather\/station\/[^/]+$/, 'station'], [/^\/proof\/[^/]+$/, 'proof'],
  [/^\/contributor\/[^/]+$/, 'contributor'], [/^\/forecasters\/[^/]+$/, 'forecaster'], [/^\/governance\/public\/[^/]+$/, 'governance'],
  [/^\/challenges\/[^/]+$/, 'challenges'], [/^\/duels\/[^/]+$/, 'duels'],
];
export function pageWord(pathname: string): string | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return PAGES.get(path) ?? KINDS.find(([re]) => re.test(path))?.[1] ?? null;
}

/** Do Not Track or Global Privacy Control. */
export function asksNotToBeTracked(): boolean {
  const n = navigator as Navigator & { doNotTrack?: string | null; globalPrivacyControl?: boolean };
  return n.doNotTrack === '1' || n.globalPrivacyControl === true;
}

/** Sends one word and never waits for the answer or shows a failure. */
export function countPage(word: string, on: boolean = PAGE_COUNTS_ON): void {
  if (!on || asksNotToBeTracked()) return;
  try {
    void fetch(`${API_BASE_URL}/page-counts`, {
      method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: word,
      credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', keepalive: true,
    }).catch(() => undefined);
  } catch { /* counting must never disturb a page */ }
}

/** A page counts once it has stayed open this long, so an old address that only leads on to another page never does. */
export const SETTLE_MS = 1000;

/** One line in the app shell: counts the page each time the path changes. */
export function usePageCount(pathname: string, on: boolean = PAGE_COUNTS_ON): void {
  useEffect(() => {
    const word = pageWord(pathname);
    if (!word || !on) return undefined;
    const timer = setTimeout(() => countPage(word, on), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [pathname, on]);
}
