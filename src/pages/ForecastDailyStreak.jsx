import { useEffect, useState } from 'react';
import { WrfCard } from '../components/DesignSystem';
import { CopyButton } from './publicForecastersShared';
import { MINE_LIMIT, dailyStreak, fmtTimeLeft, runWord, streakShareText } from './forecastDailyStreak';

/**
 * The daily forecast challenge card on /forecast/new (epic 14): today's challenge, the wallet's streak of UTC
 * days with a forecast, and its practice tally. Everything comes from the rows of GET /api/forecasts/mine that
 * the page already holds; nothing is paid for a streak. The share text has no address, station or location.
 */
export const STREAK_NOTE = 'Streaks and practice counts are for fun. Nothing is paid for them.';

function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

function headline(s) {
  if (s.doneToday) return s.current > 1 ? `Done for today. ${runWord(s.current, s.currentAtLeast)} in a row.` : 'Done for today. Come back tomorrow to keep it going.';
  if (s.current > 0) return `Forecast today to keep your ${s.current}${s.currentAtLeast ? '+' : ''}-day streak.`;
  return 'Make one forecast today to start a streak.';
}

export default function ForecastDailyStreak({ rows, now: fixedNow }) {
  const tick = useNow();
  const now = fixedNow ?? tick;
  if (!Array.isArray(rows)) return null;
  const s = dailyStreak(rows, now);
  const site = typeof globalThis.location?.origin === 'string' ? `${globalThis.location.origin}/forecast/new` : '';
  const share = streakShareText(s, site);

  return (
    <WrfCard component="section" aria-label="Daily forecast challenge" className="fc-section" noPadding
      header={<div className="fc-section-head"><h2>Daily challenge</h2></div>}>
      <div className="ds" data-testid="forecast-daily-streak">
        <p className={`ds-head ${s.doneToday ? 'ds-head--done' : ''}`} role="status">{headline(s)}</p>
        {s.pendingToday ? <p className="ds-line" data-testid="ds-pending">Your forecast for today is on its way. It counts once the chain reveals it, usually in the next block.</p> : null}
        {!s.doneToday ? <p className="ds-line">Today (UTC) ends in {fmtTimeLeft(s.msLeftToday)}. Any station, variable and lead time counts.</p> : null}
        <dl className="ds-stats">
          <div><dt>Streak</dt><dd data-testid="ds-current">{runWord(s.current, s.currentAtLeast)}</dd></div>
          <div><dt>Best</dt><dd data-testid="ds-best">{runWord(s.best, s.bestAtLeast)}</dd></div>
          <div><dt>Days forecast</dt><dd data-testid="ds-days">{s.truncated ? `${s.days}+` : s.days}</dd></div>
          <div><dt>Practice scored</dt><dd data-testid="ds-scored">{s.practice.scored}</dd></div>
          <div><dt>Beat the baseline</dt><dd data-testid="ds-beat">{s.practice.beatBaseline}</dd></div>
          <div><dt>Beat the NWS</dt><dd data-testid="ds-nws">{s.practice.beatNws}</dd></div>
        </dl>
        {share ? (
          <div className="ds-share" data-testid="ds-share">
            <span className="ds-share-text">{share}</span>
            <CopyButton text={share} label="Copy your streak to share" />
          </div>
        ) : null}
        {s.truncated ? <p className="ds-note" data-testid="ds-truncated">Counted from your newest {MINE_LIMIT} forecasts; older ones may add more.</p> : null}
        <p className="ds-note">{STREAK_NOTE}</p>
      </div>
    </WrfCard>
  );
}
