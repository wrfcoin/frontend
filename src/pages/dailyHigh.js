/**
 * Daily high (epic 14): pure helpers for the bucket forecast page. Chances are whole basis points
 * (10000 = 100 %), as the backend stores and scores them. Points only; nothing is paid.
 */
export const PROB_TOTAL = 10_000;
/** One stepper press: 5 %. */
export const STEP = 500;

/**
 * A starting spread centred on bucket count/2 (where the backend puts the station's last high): linear weights
 * 4, 3, 2, 1 away from the centre, each rounded to whole 5 % steps (ties down), and the remainder on the centre.
 * Always sums to 100 %, and the centre is the single largest bucket.
 */
export function defaultSpread(count) {
  if (!Number.isInteger(count) || count < 2) return [];
  const centre = Math.floor(count / 2);
  const weights = Array.from({ length: count }, (_, i) => Math.max(0, 4 - Math.abs(i - centre)));
  const total = weights.reduce((a, b) => a + b, 0);
  const q = STEP * total;
  // round(PROB_TOTAL·w / total / STEP) with ties down, in integers
  const probs = weights.map(w => Math.floor((2 * PROB_TOTAL * w + q - 1) / (2 * q)) * STEP);
  probs[centre] += PROB_TOTAL - probs.reduce((a, b) => a + b, 0);
  return probs;
}

/** The same chance in every bucket; the remainder goes to the first buckets, one basis point each. */
export function evenSpread(count) {
  if (!Number.isInteger(count) || count < 1) return [];
  const base = Math.floor(PROB_TOTAL / count);
  const extra = PROB_TOTAL - base * count;
  return Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0));
}

export const sumProbs = probs => (Array.isArray(probs) ? probs.reduce((a, b) => a + b, 0) : 0);

/** Add `delta` basis points to bucket i, kept within 0..100 % for that bucket. The total may leave 100 %. */
export function nudge(probs, i, delta) {
  if (!Array.isArray(probs) || i < 0 || i >= probs.length) return probs;
  const next = probs.slice();
  next[i] = Math.min(PROB_TOTAL, Math.max(0, next[i] + delta));
  return next;
}

/** True when the spread can be saved: whole basis points, each 0..100 %, summing to exactly 100 %. */
export const readyToSave = probs => Array.isArray(probs) && probs.length >= 2
  && probs.every(p => Number.isInteger(p) && p >= 0 && p <= PROB_TOTAL) && sumProbs(probs) === PROB_TOTAL;

/** "35 %", "12.5 %", "0.05 %" (basis points, trailing zeros dropped). */
export function fmtChance(bp) {
  if (!Number.isFinite(bp)) return '—';
  const pct = (bp / 100).toFixed(2).replace(/\.?0+$/, '');
  return `${pct} %`;
}

export const bucketLabel = (bucket, unit) => (unit === 'C' ? bucket.labelC : bucket.labelF);

/** Index of the largest chance (the first one on a tie), or -1. */
export function peakIndex(probs) {
  if (!Array.isArray(probs) || probs.length === 0) return -1;
  let best = 0;
  for (let i = 1; i < probs.length; i += 1) if (probs[i] > probs[best]) best = i;
  return best;
}

const dayNumber = iso => {
  const ms = Date.parse(`${iso}T00:00:00Z`);
  return Number.isFinite(ms) ? Math.round(ms / 86_400_000) : null;
};

/**
 * The wallet's run of consecutive question days with a forecast (any station), from /mine rows.
 * - current: the run ending on the newest day, counted only while that day is today or later (UTC date of `now`
 *   minus one, since questions are a station's local day and close at its start)
 * - best: the longest run
 * - settled / average: settled forecasts and their mean points (display only)
 */
export function bucketStreak(rows, now = Date.now()) {
  const days = [...new Set((Array.isArray(rows) ? rows : []).map(r => dayNumber(r?.day)).filter(d => d !== null))].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  for (let i = 0; i < days.length; i += 1) {
    run = i > 0 && days[i] === days[i - 1] + 1 ? run + 1 : 1;
    best = Math.max(best, run);
  }
  const today = Math.floor(now / 86_400_000);
  const live = days.length > 0 && days[days.length - 1] >= today - 1;
  const current = live ? run : 0;
  const settled = (Array.isArray(rows) ? rows : []).filter(r => r?.status === 'settled' && Number.isFinite(r?.result?.points));
  const average = settled.length > 0 ? Math.round(settled.reduce((a, r) => a + r.result.points, 0) / settled.length) : null;
  return { current, best, days: days.length, settled: settled.length, average };
}

/** Points as "812,000 pts" (display only; the leaderboard order comes from the server's exact score). */
export const fmtPoints = n => (Number.isFinite(n) ? `${Math.round(n).toLocaleString('en-US')} pts` : '—');
