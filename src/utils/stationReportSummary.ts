/**
 * The station report's summary (Epic 21 item 2): what a visitor can learn about one station from reads the
 * page already makes, in a few plain lines.
 *
 *  - Recent reporting, from GET /api/stations/<alias>/observations with no query: the station's newest
 *    chain readings (up to 25, newest first; backend chain-station-tail.ts reads a few hundred recent
 *    blocks). It says how many readings that window holds, the time they span, the longest gap between
 *    two of them and how long ago the newest one arrived. It is a recent window, never an uptime record:
 *    nothing public keeps a 7- or 30-day history of when a station reported, and this module does not
 *    pretend to.
 *  - Rewards, from the reading trail (stationRewardTrail.ts): how many of the newest readings are settled
 *    on chain, waiting, not eligible or unknown. Counts only. No amount is added up here (owner ruling
 *    2026-11-19: no total on the public page).
 *
 * Nothing here reads or emits a location.
 */
import { isPaidRow, type StationRewardTrailView } from './stationRewardTrail';

export interface RecentReporting {
  status: 'ok';
  /** True only when every counted row says it was read from the chain (core4). */
  onChain: boolean;
  /** Rows stamped more than FUTURE_SKEW_MS ahead of the clock: left out of every figure, only counted. */
  futureSkipped: number;
  /** Readings with a readable time in the window. */
  readings: number;
  newestAt: number;
  oldestAt: number;
  /** newestAt - oldestAt, in ms. */
  spanMs: number;
  /** Longest time between two consecutive readings in the window, in ms; null with fewer than 2. */
  longestGapMs: number | null;
  /** now - newestAt, in ms (0 when the newest reading is stamped in the future). */
  sinceNewestMs: number;
  /** now - oldestAt, in ms, never negative: the "in the last …" window. */
  windowMs: number;
}

export type RecentReportingView = RecentReporting | { status: 'none' } | { status: 'future_only'; futureSkipped: number };

/** Clock slack before a reading counts as "in the future" (the backend's own reveal skew allowance). */
export const FUTURE_SKEW_MS = 5 * 60_000;

/** The one clock-skew rule for the whole station page: a reading stamped further ahead than this is not used. */
export function isFutureReading(row: { timestamp: string }, now: number): boolean {
  return Date.parse(row.timestamp) > now + FUTURE_SKEW_MS;
}

/** Rows may arrive in any order and may repeat a time; unreadable times are skipped. */
export function summarizeRecentReporting(
  rows: ReadonlyArray<{ timestamp: string; source?: 'chain' | 'database' }>,
  now: number,
): RecentReportingView {
  const parsed = rows.map((row) => ({ row, t: Date.parse(row.timestamp) })).filter((p) => Number.isFinite(p.t));
  // A reading stamped in the future is a clock problem, not the newest reading: it is left out and counted.
  const readable = parsed.filter((p) => p.t <= now + FUTURE_SKEW_MS).map((p) => p.row);
  const futureSkipped = parsed.length - readable.length;
  const distinct = Array.from(new Set(readable.map((row) => Date.parse(row.timestamp))));
  if (distinct.length === 0) return futureSkipped > 0 ? { status: 'future_only', futureSkipped } : { status: 'none' };
  // A reading inside the skew allowance is counted as arriving now: every figure below (gap, span, window,
  // age) uses the same clamped times, so none of them reaches past now.
  const times = distinct.map((t) => Math.min(t, now)).sort((a, b) => a - b);
  let longestGapMs: number | null = null;
  for (let i = 1; i < times.length; i += 1) {
    const gap = times[i] - times[i - 1];
    if (longestGapMs === null || gap > longestGapMs) longestGapMs = gap;
  }
  const newestAt = times[times.length - 1];
  const oldestAt = times[0];
  return {
    status: 'ok',
    onChain: readable.every((row) => row.source === 'chain'),
    futureSkipped,
    readings: distinct.length,
    newestAt,
    oldestAt,
    spanMs: newestAt - oldestAt,
    longestGapMs,
    sinceNewestMs: now - newestAt,
    windowMs: now - oldestAt,
  };
}

export interface RewardCounts {
  readings: number;
  /** The settled step is done: core4 says the reward is final and credited. */
  settled: number;
  /** Eligible or accepted but not settled yet. */
  waiting: number;
  notEligible: number;
  unknown: number;
}

/** Counts per reading. A reading the app could not read counts as unknown, never as settled. */
export function countRewardTrail(view: StationRewardTrailView | undefined, shown = Infinity): RewardCounts | null {
  if (!view || view.status !== 'ok' || view.rows.length === 0) return null;
  // Only the rows the trail card lists, so "details below" always matches what is below.
  const rows = view.rows.slice(0, shown);
  const counts: RewardCounts = { readings: rows.length, settled: 0, waiting: 0, notEligible: 0, unknown: 0 };
  for (const row of rows) {
    const states = Object.values(row.steps).map((step) => step.state);
    // "Paid" only by the timeline's rule (isPaidRow). A settled step without its amount or block is not
    // proof of payment: it counts as unknown, never as paid.
    if (isPaidRow(row)) counts.settled += 1;
    else if (row.unknown || states.includes('unknown') || row.steps.settled.state === 'done') counts.unknown += 1;
    else if (states.includes('not_eligible')) counts.notEligible += 1;
    else counts.waiting += 1;
  }
  return counts;
}

/** "45 min", "2 h 5 min", "3 d 4 h". Whole minutes, rounded down; under a minute reads "under 1 min". */
export function formatDuration(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return 'under 1 min';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
  }
  const days = Math.floor(hours / 24);
  const restH = hours % 24;
  return restH === 0 ? `${days} d` : `${days} d ${restH} h`;
}
