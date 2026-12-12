/**
 * Station uptime (Epic 21): parse GET /api/stations/<alias>/uptime (backend station-detail-routes.ts, station-uptime.ts).
 * Out of the hours the backend's hourly sampler looked at the station, how many had a chain reading, over 7 and 30
 * days. Counts only. Anything this app cannot read is "not available", never zero.
 */

export interface UptimeWindow {
  days: number;
  hoursSampled: number;
  hoursWithReading: number;
  hoursWithoutReading: number;
  hoursNotSampled: number;
}

export type StationUptimeView =
  | { status: 'ok'; windows: UptimeWindow[] }
  | { status: 'no_samples' }
  | { status: 'not_available' };

const count = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function windowFrom(raw: unknown): UptimeWindow | null {
  if (!isObj(raw)) return null;
  const days = count(raw.days);
  const hoursSampled = count(raw.hoursSampled);
  const hoursWithReading = count(raw.hoursWithReading);
  const hoursWithoutReading = count(raw.hoursWithoutReading);
  const hoursNotSampled = count(raw.hoursNotSampled);
  if (days === null || hoursSampled === null || hoursWithReading === null || hoursWithoutReading === null || hoursNotSampled === null) return null;
  // The counts must add up within the window, or the answer is not trusted.
  if (hoursWithReading + hoursWithoutReading !== hoursSampled || hoursSampled + hoursNotSampled !== days * 24) return null;
  return { days, hoursSampled, hoursWithReading, hoursWithoutReading, hoursNotSampled };
}

export function normalizeStationUptime(raw: unknown): StationUptimeView {
  if (!isObj(raw)) return { status: 'not_available' };
  if (raw.status === 'no_samples') return { status: 'no_samples' };
  if (raw.status !== 'ok' || !Array.isArray(raw.windows)) return { status: 'not_available' };
  const windows = raw.windows.map(windowFrom);
  const byDays = (d: number) => windows.find((w) => w?.days === d) ?? null;
  const w7 = byDays(7);
  const w30 = byDays(30);
  if (!w7 || !w30) return { status: 'not_available' };
  if (w30.hoursSampled === 0) return { status: 'no_samples' };
  return { status: 'ok', windows: [w7, w30] };
}

/** "7 days: 150 of 160 checked hours had a reading" … */
export function uptimeLine(w: UptimeWindow): string {
  if (w.hoursSampled === 0) return `${w.days} days: no hourly checks yet`;
  // Integer first: (29 / 100) * 100 is 28.999… in floating point and would floor to 28.
  const pct = Math.floor((w.hoursWithReading * 100) / w.hoursSampled);
  return `${w.days} days: ${w.hoursWithReading} of ${w.hoursSampled} checked hours had a reading (${pct}%), ${w.hoursWithoutReading} without`;
}
