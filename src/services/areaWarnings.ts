import { API_BASE_URL } from './config';

/**
 * Official U.S. National Weather Service warnings for a 0.1 degree square (backend area-warning-routes.ts).
 * No login. The square comes from coarsePathSegment, so no finer position leaves this device. The server
 * hands out no list, so this browser remembers which squares it switched on.
 */
export type Hazard = 'rain' | 'heat' | 'wind';
export interface AreaWarning { event: string; hazard: Hazard; headline: string; office: string; severity: string; startsAt: string | null; endsAt: string }
export interface AreaWarnings {
  square: string; covered: boolean; checkedAt: string; officialUrl: string; warnings: AreaWarning[];
  notify: { webPushPublicKey: string | null; ntfyServer: string | null; checkEveryMinutes: number };
}
export type AreaResult<T> = { ok: true; value: T } | { ok: false; status: number | null; code: string | null };
export type Channel = { channel: 'webpush'; subscription: { endpoint: string; keys: { p256dh: string; auth: string } } } | { channel: 'ntfy'; topic: string };

async function call<T>(path: string, body?: unknown, signal?: globalThis.AbortSignal): Promise<AreaResult<T>> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/area-warnings/${path}`, {
      method: body === undefined ? 'GET' : 'POST', credentials: 'omit', signal,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if ((error as { name?: string })?.name === 'AbortError') throw error;
    return { ok: false, status: null, code: null };
  }
  const payload = await response.json().catch(() => null);
  return response.ok && payload ? { ok: true, value: payload as T } : { ok: false, status: response.status, code: payload?.error?.code ?? null };
}

/** The official page only: never open an address the API might have been tricked into sending. */
export const isOfficialUrl = (url: unknown): url is string => typeof url === 'string' && url.startsWith('https://forecast.weather.gov/');

// Date.parse alone accepts numeric strings and normalizes impossible calendar days.
function isWarningTime(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!match || !Number.isFinite(Date.parse(value))) return false;
  return new Date(match[1] + 'T00:00:00Z').toISOString().slice(0, 10) === match[1];
}

export async function getAreaWarnings(square: string, signal?: globalThis.AbortSignal): Promise<AreaResult<AreaWarnings>> {
  const r = await call<AreaWarnings>(square, undefined, signal);
  // An answer that is not clearly a checked list is a failed check, never "no warnings".
  const [lat, lon] = square.split(',');
  if (r.ok && (
    r.value.square !== square || typeof r.value.covered !== 'boolean' ||
    !isWarningTime(r.value.checkedAt) ||
    !isOfficialUrl(r.value.officialUrl) ||
    r.value.officialUrl !== `https://forecast.weather.gov/MapClick.php?lat=${lat}&lon=${lon}` ||
    !r.value.notify || typeof r.value.notify !== 'object' ||
    (r.value.notify.ntfyServer !== null && typeof r.value.notify.ntfyServer !== 'string') ||
    (r.value.notify.webPushPublicKey !== null && typeof r.value.notify.webPushPublicKey !== 'string') ||
    !Number.isFinite(r.value.notify.checkEveryMinutes) || r.value.notify.checkEveryMinutes <= 0 ||
    !Array.isArray(r.value.warnings) || (!r.value.covered && r.value.warnings.length > 0) || !r.value.warnings.every(w =>
      w && typeof w.event === 'string' && w.event.trim() && typeof w.headline === 'string' &&
      typeof w.office === 'string' && isWarningTime(w.endsAt) && Date.parse(w.endsAt) > Date.parse(r.value.checkedAt))
  )) {
    return { ok: false, status: 200, code: null };
  }
  return r;
}
export const subscribeArea = (square: string, hazards: Hazard[], channel: Channel) =>
  call<{ hazards: Hazard[]; confirmed: boolean | null }>('subscriptions', { square, hazards, ...channel });
export const unsubscribeArea = (square: string, target: { channel: 'webpush'; endpoint: string } | { channel: 'ntfy'; topic: string }) =>
  call<{ removed: number }>('unsubscribe', { square, ...target });

export interface Remembered { square: string; hazards: Hazard[]; channel: 'webpush' | 'ntfy'; topic?: string }
const KEY = 'wrfcoin.areaWarnings.v1';
export function rememberedAreas(): Remembered[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.filter(a => a && typeof a.square === 'string' && Array.isArray(a.hazards) && (a.channel === 'webpush' || (a.channel === 'ntfy' && typeof a.topic === 'string'))) : [];
  } catch { return []; }
}
const same = (a: Remembered, b: Remembered) => a.square === b.square && a.channel === b.channel && a.topic === b.topic;
function write(list: Remembered[]) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage off: warnings still work, this page just forgets */ } }
export const rememberArea = (a: Remembered) => write([...rememberedAreas().filter(b => !same(a, b)), a]);
export const forgetArea = (a: Remembered) => write(rememberedAreas().filter(b => !same(a, b)));
/** Payout notifications and area warnings share this browser's one push subscription. */
export const browserHasAreaWarnings = () => rememberedAreas().some(a => a.channel === 'webpush');
