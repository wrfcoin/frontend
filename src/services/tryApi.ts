import { API_BASE_URL } from './config';

/**
 * "Try the API" (/try-the-api): a fixed list of public reads a visitor can send from the page.
 *
 * A request is always built here from an entry of TRY_READS, so nothing outside the list can be sent. It is a
 * plain GET with no credentials and no headers of ours: it does not go through the API client, which adds the
 * visitor's login on its own. Every entry must match an admitted edge matcher (a test holds the two together).
 */
interface Choice { kind: 'choice'; label: string; options: ReadonlyArray<readonly [value: string, label: string]> }
interface BlockNumber { kind: 'block'; label: string }
export interface TryRead {
  id: string;
  title: string;
  /** One plain sentence: what the answer tells you. */
  what: string;
  /** `{}` is replaced by the checked input. */
  path: string;
  input?: Choice | BlockNumber;
}

const PERIOD: Choice = { kind: 'choice', label: 'Period', options: [['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['all', 'All time']] };

export const TRY_READS: readonly TryRead[] = [
  { id: 'chain-status', title: 'Chain status', what: 'The newest block number and whether the node is in step.', path: '/blockchain/status' },
  { id: 'blocks', title: 'Newest blocks', what: 'The latest blocks with their time and number of transactions.', path: '/blockchain/blocks' },
  { id: 'block', title: 'One block', what: 'One block by its number.', path: '/blockchain/blocks/{}', input: { kind: 'block', label: 'Block number' } },
  { id: 'network-status', title: 'Network status', what: 'Block pace, producers online and planned upgrades.', path: '/public/network-status' },
  { id: 'supply', title: 'Supply', what: 'How many WRF exist, as one number.', path: '/public/supply/{}', input: { kind: 'choice', label: 'Which number', options: [['total', 'Total'], ['circulating', 'Circulating'], ['max', 'Maximum']] } },
  { id: 'stations', title: 'Weather stations', what: 'The public stations. Places are rounded to 0.1 degree.', path: '/weather/stations' },
  { id: 'station-board', title: 'Station leaderboard', what: 'The ten stations with the most readings.', path: '/weather/leaderboard?metric=submissions&period={}&limit=10', input: PERIOD },
  { id: 'forecasters', title: 'Forecasters', what: 'The ten best-ranked forecasters.', path: '/forecasters?period={}&limit=10', input: PERIOD },
  { id: 'forecast-check', title: 'Forecast check', what: 'How forecasts on the chain compare with what stations measured.', path: '/forecast-verification/summary' },
  { id: 'competition', title: 'This week\'s competition', what: 'The current weekly forecast competition.', path: '/competitions/current' },
  { id: 'duels', title: 'Forecast duels', what: 'Open and finished duels.', path: '/duels' },
  { id: 'proposals', title: 'Proposals', what: 'The five newest governance proposals.', path: '/governance/proposals?limit=5&offset=0' },
];

/** The value sent when the visitor changed nothing; a block number has to be typed. */
export const firstInput = (read: TryRead): string => (read.input?.kind === 'choice' ? read.input.options[0][0] : '');

/** The path for one listed read, or null when the id is not listed or the input is not allowed. */
export function tryPath(id: string, input = ''): string | null {
  const read = TRY_READS.find(r => r.id === id);
  if (!read) return null;
  if (!read.input) return read.path;
  const allowed = read.input.kind === 'choice'
    ? read.input.options.some(([value]) => value === input)
    : /^(0|[1-9][0-9]{0,9})$/.test(input);
  return allowed ? read.path.replace('{}', input) : null;
}

export const tryUrl = (path: string): string => `${API_BASE_URL}${path}`;
/** The same read for a terminal, with the site's full address. */
export const curlLine = (path: string): string => `curl '${new URL(tryUrl(path), window.location.origin).href}'`;

// ---- The page's own limit --------------------------------------------------------------------------------

/**
 * The site's edge allows 30 reads a minute for one internet address, and normal browsing uses the same 30. This
 * page stops at 10, so trying the API cannot leave the rest of the site without answers. The times are kept in the
 * browser, so a reload or a second tab does not start a new 10.
 */
export const TRY_LIMIT = 10;
export const TRY_WINDOW_MS = 60_000;
const DEFAULT_WAIT_S = 60;
const MAX_WAIT_S = 300;
const KEY = 'wrfcoin.try_api.v1';

interface Spent { times: number[]; until: number }
let memory: Spent = { times: [], until: 0 };

function load(now: number): Spent {
  let kept = memory;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) kept = JSON.parse(raw) as Spent;
  } catch { /* storage blocked or damaged: this tab's own memory still counts */ }
  const times = (Array.isArray(kept?.times) ? kept.times : []).filter(t => Number.isFinite(t) && t <= now && t > now - TRY_WINDOW_MS);
  // A clock set back must not lock the page for longer than a wait can last.
  const until = Number.isFinite(kept?.until) && kept.until <= now + MAX_WAIT_S * 1000 ? kept.until : 0;
  return { times, until };
}

function store(next: Spent): void {
  memory = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* kept in memory */ }
}

export interface TryBudget {
  left: number;
  /** Seconds until the next read may be sent; 0 when one may be sent now. */
  waitSeconds: number;
  /** The site itself asked for a pause (429). */
  paused: boolean;
}

export function tryBudget(now = Date.now()): TryBudget {
  const { times, until } = load(now);
  const paused = until > now;
  const left = Math.max(0, TRY_LIMIT - times.length);
  const next = Math.max(paused ? until : 0, left === 0 ? Math.min(...times) + TRY_WINDOW_MS : 0);
  return { left, paused, waitSeconds: next > now ? Math.ceil((next - now) / 1000) : 0 };
}

// ---- Sending ---------------------------------------------------------------------------------------------

export const MAX_LINES = 200;
const MAX_CHARS = 40_000;
const TIMEOUT_MS = 15_000;

export type TryResult =
  | { kind: 'ok'; text: string; lines: number; cut: boolean; bytes: number; ms: number }
  | { kind: 'empty' }
  | { kind: 'off' }
  | { kind: 'none_yet' }
  | { kind: 'not_sent' }
  | { kind: 'busy' }
  | { kind: 'offline' }
  | { kind: 'error'; status: number };

/**
 * These two reads answer 503 both when they are switched off and when something is wrong for a moment. Only the exact
 * code the backend sends for "switched off" (competition-routes.ts, forecasters-routes.ts) counts as off.
 */
const OFF_CODE: Readonly<Record<string, string>> = { competition: 'COMPETITIONS_DISABLED', forecasters: 'FORECASTERS_DISABLED' };

/** The backend's error code in an answer, or null. */
async function errorCode(response: { text(): Promise<string> }): Promise<string | null> {
  try {
    const code = (JSON.parse(await response.text()) as { error?: { code?: unknown } } | null)?.error?.code;
    return typeof code === 'string' ? code : null;
  } catch { return null; }
}

function shown(body: string): { text: string; lines: number; cut: boolean } {
  let pretty = body;
  try {
    const data: unknown = JSON.parse(body);
    // Laid out only when that changes no value: `1.50` or a very large number is shown exactly as the site sent it.
    if (JSON.stringify(data) === body.trim()) pretty = JSON.stringify(data, null, 2);
  } catch { /* not JSON: shown as it came */ }
  const all = pretty.split('\n');
  const text = all.slice(0, MAX_LINES).join('\n').slice(0, MAX_CHARS);
  return { text, lines: all.length, cut: text.length < pretty.length };
}

/** Sends one listed read, once. Not sent when it is not on the list or the page's own limit is used up. */
export async function sendTry(id: string, input = '', signal?: globalThis.AbortSignal): Promise<TryResult> {
  const path = tryPath(id, input);
  const started = Date.now();
  if (path === null || tryBudget(started).waitSeconds > 0) return { kind: 'not_sent' };
  const spent = load(started);
  store({ ...spent, times: [...spent.times, started] });

  const stop = new globalThis.AbortController();
  const abort = () => stop.abort();
  signal?.addEventListener('abort', abort);
  const timer = setTimeout(abort, TIMEOUT_MS);
  try {
    // `redirect: 'error'`: an answer that points elsewhere is not followed off the list.
    const response = await fetch(tryUrl(path), { method: 'GET', credentials: 'omit', redirect: 'error', cache: 'no-store', signal: stop.signal });
    if (response.status === 429) {
      const named = Number(response.headers.get('Retry-After'));
      const wait = Number.isFinite(named) && named > 0 ? Math.min(named, MAX_WAIT_S) : DEFAULT_WAIT_S;
      const now = Date.now();
      store({ ...load(now), until: now + wait * 1000 });
      return { kind: 'busy' };
    }
    if (id === 'competition' && response.status === 404 && (await errorCode(response)) === 'COMPETITION_NOT_FOUND') return { kind: 'none_yet' };
    if (response.status === 503 && OFF_CODE[id] && (await errorCode(response)) === OFF_CODE[id]) return { kind: 'off' };
    // A site without this read answers 404, or with its own start page.
    if (response.status === 404 || (response.ok && (response.headers.get('Content-Type') ?? '').includes('text/html'))) return { kind: 'off' };
    if (!response.ok) return { kind: 'error', status: response.status };
    const body = await response.text();
    if (!body.trim()) return { kind: 'empty' };
    return { kind: 'ok', ...shown(body), bytes: new Blob([body]).size, ms: Date.now() - started };
  } catch {
    return { kind: 'offline' };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
