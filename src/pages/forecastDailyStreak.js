/**
 * The daily forecast challenge (epic 14), worked out from the signed-in wallet's own forecasts
 * (GET /api/forecasts/mine). Nothing here is read from anywhere else and nothing is paid for it.
 *
 * A day counts when the wallet has at least one forecast issued on that UTC day that the chain has revealed
 * (status `revealed`, or a scored practice score). A commit that is still pending (`committing`, `committed`,
 * `revealing`) does not count yet: it may still fail. A row whose issue time is later than now (clock skew)
 * never counts, even on today's UTC day. Days are UTC days because the backend's "one forecast per station, lead and
 * day" rule uses the UTC day too. A streak is the run of consecutive counted days ending today, or ending
 * yesterday while today is still open (the streak is not lost until today ends without a forecast).
 *
 * The backend sends only the newest MINE_LIMIT rows (website-forecast-store listMine, LIMIT 50). When the list is
 * full, a run that reaches the oldest day in it may go back further, so it is reported as "at least".
 */
export const MINE_LIMIT = 50;

const DAY_MS = 86_400_000;
const PENDING = new Set(['committing', 'committed', 'revealing']);

/** Epoch ms for an ISO string or a Unix time in seconds; null when it cannot be read. */
function instantMs(value) {
  let ms;
  if (typeof value === 'number') ms = Number.isFinite(value) ? value * 1000 : NaN;
  else if (typeof value === 'string' && value.trim() !== '') ms = Date.parse(value);
  else ms = NaN;
  return Number.isFinite(ms) ? ms : null;
}

/** Whole UTC day number for an ISO string or a Unix time in seconds; null when it cannot be read. */
export function utcDayNumber(value) {
  const ms = instantMs(value);
  return ms === null ? null : Math.floor(ms / DAY_MS);
}

/** True when the chain has revealed the forecast (or its practice score is in). Pending commits may still fail. */
export function isRevealed(f) {
  if (!f || f.status === 'failed') return false;
  return f.status === 'revealed' || f.practiceScore?.status === 'scored';
}

/**
 * Days that hold at least one revealed forecast issued at or before `now` (ms), ascending and unique.
 * Without `now`, no time cut is applied.
 */
export function forecastDays(rows, now) {
  const cut = Number.isFinite(now) ? now : Infinity;
  const days = new Set();
  for (const f of Array.isArray(rows) ? rows : []) {
    if (!isRevealed(f)) continue;
    const ms = instantMs(f.issuedAt);
    if (ms === null || ms > cut) continue;
    days.add(Math.floor(ms / DAY_MS));
  }
  return [...days].sort((a, b) => a - b);
}

/**
 * The challenge summary for `now` (ms):
 * - doneToday: a counted forecast on today's UTC day
 * - pendingToday: not done yet, but a forecast sent today is waiting for the chain to reveal it
 * - current: the live streak in days (0 when it has lapsed)
 * - best: the longest run ever, never below current
 * - days: how many UTC days have a counted forecast
 * - msLeftToday: time until today's UTC day ends
 * - practice: counts from the backend's practice score (scored, beat the baseline, beat the NWS forecast)
 */
export function dailyStreak(rows, now = Date.now()) {
  const days = forecastDays(rows, now);
  const today = Math.floor(now / DAY_MS);
  const have = new Set(days);
  const doneToday = have.has(today);

  let current = 0;
  for (let d = doneToday ? today : today - 1; have.has(d); d -= 1) current += 1;

  const truncated = Array.isArray(rows) && rows.length >= MINE_LIMIT;
  const past = days.filter(d => d <= today); // a clock-skewed future day never counts
  const oldest = past.length > 0 ? past[0] : null;

  let best = 0;
  let bestReachesOldest = false;
  let run = 0;
  let prev = null;
  let runStart = null;
  for (const d of past) {
    if (prev !== null && d === prev + 1) run += 1;
    else { run = 1; runStart = d; }
    if (run > best) { best = run; bestReachesOldest = runStart === oldest; }
    prev = d;
  }
  const currentStart = current > 0 ? (doneToday ? today : today - 1) - current + 1 : null;

  // A forecast sent today that the chain has not revealed yet: not done, but on its way.
  const pendingToday = !doneToday && (Array.isArray(rows) ? rows : []).some(f => {
    if (!f || !PENDING.has(f.status) || isRevealed(f)) return false;
    const ms = instantMs(f.issuedAt);
    return ms !== null && ms <= now && Math.floor(ms / DAY_MS) === today;
  });

  const practice = { scored: 0, beatBaseline: 0, beatNws: 0 };
  for (const f of Array.isArray(rows) ? rows : []) {
    const s = f?.practiceScore;
    if (!s || s.status !== 'scored') continue;
    practice.scored += 1;
    if (s.beatBaseline === true) practice.beatBaseline += 1;
    if (s.nws?.result === 'you_beat_nws') practice.beatNws += 1;
  }

  return {
    doneToday,
    pendingToday,
    current,
    best: Math.max(best, current),
    days: past.length,
    truncated,
    // The list is the newest MINE_LIMIT rows only: a run reaching its oldest day may be longer.
    currentAtLeast: truncated && currentStart !== null && currentStart === oldest,
    bestAtLeast: truncated && best > 0 && (bestReachesOldest || (current >= best && currentStart === oldest)),
    msLeftToday: (today + 1) * DAY_MS - now,
    practice,
  };
}

/** "5 h 12 min" / "40 min" until the UTC day ends. */
export function fmtTimeLeft(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '0 min';
  const minutes = Math.max(1, Math.floor(ms / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

const daysWord = n => `${n} day${n === 1 ? '' : 's'}`;

/**
 * Share text with no address, station or location in it: only the streak and the site.
 * Returns null when there is nothing to share yet.
 */
export function streakShareText(summary, siteUrl) {
  if (!summary || summary.current < 1) return null;
  const where = typeof siteUrl === 'string' && siteUrl ? ` ${siteUrl}` : '';
  const atLeast = summary.currentAtLeast ? 'at least ' : '';
  return `I've forecast the weather on the WRFCoin testnet ${atLeast}${daysWord(summary.current)} in a row. Try the daily forecast challenge:${where}`;
}

/** "3 days", or "3+ days" when the list may hide older days of the same run. */
export const runWord = (n, atLeast) => (atLeast ? `${n}+ days` : daysWord(n));

export { daysWord };
