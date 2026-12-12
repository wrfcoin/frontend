import { describe, expect, it } from '@jest/globals';
import { countRewardTrail, formatDuration, summarizeRecentReporting } from '../stationReportSummary';
import { isPaidRow, normalizeStationRewardTrail } from '../stationRewardTrail';

const NOW = Date.parse('2026-12-11T12:00:00Z');
const at = (minutesAgo: number) => ({ timestamp: new Date(NOW - minutesAgo * 60_000).toISOString() });

describe('summarizeRecentReporting', () => {
  it('counts readings, the span, the longest gap and the age of the newest, whatever the row order', () => {
    // Newest first as the backend sends it, plus one duplicate and one unreadable time.
    const rows = [at(10), at(15), at(20), at(65), at(70), at(15), { timestamp: 'not a time' }];
    expect(summarizeRecentReporting(rows, NOW)).toEqual({
      status: 'ok',
      // No row says where it came from, so nothing is claimed to be on chain.
      onChain: false,
      futureSkipped: 0,
      readings: 5,
      newestAt: NOW - 10 * 60_000,
      oldestAt: NOW - 70 * 60_000,
      spanMs: 60 * 60_000,
      longestGapMs: 45 * 60_000,
      sinceNewestMs: 10 * 60_000,
      windowMs: 70 * 60_000,
    });
    expect(summarizeRecentReporting([...rows].reverse(), NOW)).toEqual(summarizeRecentReporting(rows, NOW));
  });

  it('says none for no readable rows, and has no gap with one reading', () => {
    expect(summarizeRecentReporting([], NOW)).toEqual({ status: 'none' });
    expect(summarizeRecentReporting([{ timestamp: '' }], NOW)).toEqual({ status: 'none' });
    const one = summarizeRecentReporting([at(5)], NOW);
    expect(one).toMatchObject({ status: 'ok', readings: 1, spanMs: 0, longestGapMs: null, sinceNewestMs: 5 * 60_000 });
  });

  it('claims chain only when every readable row came from the chain', () => {
    const chain = (m: number) => ({ ...at(m), source: 'chain' as const });
    expect(summarizeRecentReporting([chain(5), chain(10), { timestamp: 'bad', source: 'database' as const }], NOW)).toMatchObject({ onChain: true });
    expect(summarizeRecentReporting([chain(5), { ...at(10), source: 'database' as const }], NOW)).toMatchObject({ onChain: false });
  });

    it('leaves readings stamped in the future out of every figure, and counts them', () => {
    // 5 and 20 min old, plus one an hour ahead of the clock.
    const view = summarizeRecentReporting([at(5), at(20), at(-60)], NOW);
    expect(view).toMatchObject({
      status: 'ok', readings: 2, futureSkipped: 1,
      newestAt: NOW - 5 * 60_000, spanMs: 15 * 60_000, longestGapMs: 15 * 60_000, sinceNewestMs: 5 * 60_000,
    });
    expect(summarizeRecentReporting([at(-60), at(-90)], NOW)).toEqual({ status: 'future_only', futureSkipped: 2 });
  });

  it('counts a reading inside the skew allowance as arriving now, for the gap, span, window and age alike', () => {
    expect(summarizeRecentReporting([at(10), at(-4)], NOW)).toMatchObject({
      status: 'ok', readings: 2, futureSkipped: 0,
      newestAt: NOW, oldestAt: NOW - 10 * 60_000,
      spanMs: 10 * 60_000, longestGapMs: 10 * 60_000, sinceNewestMs: 0, windowMs: 10 * 60_000,
    });
    // Two readings both a little ahead stay two readings, with no gap between them once clamped.
    expect(summarizeRecentReporting([at(-2), at(-4)], NOW)).toMatchObject({ readings: 2, longestGapMs: 0, windowMs: 0 });
  });

    it('never reports a negative age for a reading stamped in the future', () => {
    expect(summarizeRecentReporting([at(-3)], NOW)).toMatchObject({ sinceNewestMs: 0 });
  });
});

describe('formatDuration', () => {
  it('reads in whole minutes, hours and days, rounded down', () => {
    expect(formatDuration(0)).toBe('under 1 min');
    expect(formatDuration(59_999)).toBe('under 1 min');
    expect(formatDuration(45 * 60_000)).toBe('45 min');
    expect(formatDuration(120 * 60_000)).toBe('2 h');
    expect(formatDuration(125 * 60_000 + 59_000)).toBe('2 h 5 min');
    expect(formatDuration(3 * 86_400_000)).toBe('3 d');
    expect(formatDuration(3 * 86_400_000 + 4 * 3_600_000 + 59 * 60_000)).toBe('3 d 4 h');
    expect(formatDuration(-5)).toBe('under 1 min');
  });
});

const H = (n: number) => n.toString(16).padStart(64, '0');
const done = { state: 'done' };
const notReached = { state: 'not_reached' };
const ONE = { baseUnits: '100000000', wrf: '1' };
const settled = (n: number) => ({ commitId: H(n), readingHeight: 400 + n, trail: {
  stage: 'in_wallet', unknown: false, submitted: done, accepted: { state: 'done', height: 400 + n },
  eligible: { ...done, amount: ONE }, settled: { state: 'done', height: 410 + n, amount: ONE }, inWallet: done } });
const waiting = { commitId: H(20), readingHeight: 420, trail: {
  stage: 'accepted', unknown: false, submitted: done, accepted: { state: 'done', height: 420 },
  eligible: { state: 'pending', reason: 'no_reward_record' }, settled: notReached, inWallet: notReached } };
const notEligible = { commitId: H(21), readingHeight: 421, trail: {
  stage: 'accepted', unknown: false, submitted: done, accepted: { state: 'done', height: 421 },
  eligible: { state: 'not_eligible', reason: 'provenance_not_reward_eligible' }, settled: notReached, inWallet: notReached } };
// Settled, but the wallet step could not be read: counted as unknown, never as settled.
const settledButUnknown = { commitId: H(22), readingHeight: 422, trail: {
  stage: 'settled', unknown: true, submitted: done, accepted: { state: 'done', height: 422 },
  eligible: { ...done, amount: ONE }, settled: { state: 'done', height: 430, amount: ONE },
  inWallet: { state: 'unknown', reason: 'account_missing' } } };
const trail = (readings: unknown[]) => normalizeStationRewardTrail({
  readings, window: { readings: readings.length, complete: true, scope: 'recent-observations' },
  amountUnits: { denomination: 'WRF', baseUnitDecimals: 8 }, source: 'core4',
});

describe('countRewardTrail', () => {
  it('counts each reading once: settled, waiting, not eligible or unknown', () => {
    expect(countRewardTrail(trail([settled(1), settled(2), waiting, notEligible, settledButUnknown]))).toEqual({
      readings: 5, settled: 2, waiting: 1, notEligible: 1, unknown: 1,
    });
  });

  it('never counts a row the backend marks unknown as paid, even with full evidence', () => {
    const flagged = { ...settled(11), trail: { ...settled(11).trail, unknown: true } };
    expect(countRewardTrail(trail([settled(1), flagged]))).toEqual({ readings: 2, settled: 1, waiting: 0, notEligible: 0, unknown: 1 });
    const view = trail([flagged]);
    expect(view.status === 'ok' && isPaidRow(view.rows[0])).toBe(false);
  });

  it('never counts a settled step without its amount or block as paid', () => {
    const noAmount = { ...settled(9), trail: { ...settled(9).trail, settled: { state: 'done', height: 419 } } };
    const noHeight = { ...settled(10), trail: { ...settled(10).trail, settled: { state: 'done', amount: ONE } } };
    expect(countRewardTrail(trail([settled(1), noAmount, noHeight]))).toEqual({ readings: 3, settled: 1, waiting: 0, notEligible: 0, unknown: 2 });
  });

  it('has nothing to count without a readable trail', () => {
    expect(countRewardTrail(undefined)).toBeNull();
    expect(countRewardTrail({ status: 'not_available', reason: 'x' })).toBeNull();
    expect(countRewardTrail(trail([]))).toBeNull();
  });
});
