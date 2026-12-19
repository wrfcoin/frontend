/** @jest-environment jsdom */
/**
 * Epic 14 daily forecast challenge: the streak is the run of UTC days with a forecast the chain revealed
 * (failed and still-pending rows never count, nor rows issued after now), it survives until today ends, practice counts come only from scored practice
 * scores, and the share text never carries an address, station or location.
 */
import React from 'react';
import '@testing-library/jest-dom/jest-globals';
import { cleanup, render, screen } from '@testing-library/react';
import ForecastDailyStreak, { STREAK_NOTE } from '../ForecastDailyStreak';
import { MINE_LIMIT, dailyStreak, fmtTimeLeft, forecastDays, streakShareText, utcDayNumber } from '../forecastDailyStreak';

afterEach(cleanup);

// 2026-12-09T15:00:00Z
const NOW = Date.parse('2026-12-09T15:00:00.000Z');
const ALIAS = 'st_7d29a4c1e0b8';
const row = (issuedAt, extra = {}) => ({
  commitId: `${issuedAt}${extra.status ?? 'revealed'}`.padEnd(64, '0'), stationAlias: ALIAS, variable: 'temperature_c', value: 12.3,
  leadHours: 6, issuedAt, validAt: issuedAt, status: 'revealed', failure: null, commitTxHash: null, revealTxHash: null,
  committedAtHeight: null, revealedAtHeight: null, score: null, ...extra,
});

describe('utcDayNumber / forecastDays', () => {
  it('reads ISO strings and Unix seconds on the UTC day, and refuses junk', () => {
    expect(utcDayNumber('2026-12-09T00:00:00.000Z')).toBe(utcDayNumber('2026-12-09T23:59:59.999Z'));
    expect(utcDayNumber('2026-12-09T23:59:59.999Z') + 1).toBe(utcDayNumber('2026-12-10T00:00:00.000Z'));
    expect(utcDayNumber(Date.parse('2026-12-09T12:00:00Z') / 1000)).toBe(utcDayNumber('2026-12-09T01:00:00Z'));
    // A local offset is read as the instant it names, so 23:30-05:00 is already the next UTC day.
    expect(utcDayNumber('2026-12-08T23:30:00-05:00')).toBe(utcDayNumber('2026-12-09T04:30:00Z'));
    for (const bad of [null, undefined, '', 'yesterday', NaN, Infinity, {}]) expect(utcDayNumber(bad)).toBeNull();
  });

  it('drops failed rows, rows not yet revealed, and duplicates', () => {
    const days = forecastDays([
      row('2026-12-08T10:00:00Z'), row('2026-12-08T20:00:00Z'),
      row('2026-12-07T10:00:00Z', { status: 'failed' }),
      row('2026-12-06T10:00:00Z', { status: 'committing' }),
      row('2026-12-05T10:00:00Z', { status: 'committed' }),
      row('2026-12-04T10:00:00Z', { status: 'revealing' }),
      row('2026-12-03T10:00:00Z', { status: 'revealing', practiceScore: { status: 'scored' } }),
      null, { issuedAt: 'nope', status: 'revealed' },
    ]);
    expect(days).toEqual([utcDayNumber('2026-12-03T00:00:00Z'), utcDayNumber('2026-12-08T00:00:00Z')]);
  });
});

describe('dailyStreak', () => {
  it('no rows: nothing done, no streak', () => {
    expect(dailyStreak([], NOW)).toMatchObject({ doneToday: false, current: 0, best: 0, days: 0 });
    expect(dailyStreak(null, NOW)).toMatchObject({ doneToday: false, current: 0, best: 0, days: 0 });
  });

  it('counts a run ending today', () => {
    const s = dailyStreak([row('2026-12-09T01:00:00Z'), row('2026-12-08T22:00:00Z'), row('2026-12-07T05:00:00Z')], NOW);
    expect(s).toMatchObject({ doneToday: true, current: 3, best: 3, days: 3 });
  });

  it('keeps a run ending yesterday alive until today ends', () => {
    const s = dailyStreak([row('2026-12-08T22:00:00Z'), row('2026-12-07T05:00:00Z')], NOW);
    expect(s).toMatchObject({ doneToday: false, current: 2, best: 2 });
    expect(s.msLeftToday).toBe(9 * 3_600_000);
  });

  it('a gap day ends the streak; best remembers the longer old run', () => {
    const s = dailyStreak([
      row('2026-12-07T05:00:00Z'),
      row('2026-12-01T05:00:00Z'), row('2026-12-02T05:00:00Z'), row('2026-12-03T05:00:00Z'), row('2026-12-04T05:00:00Z'),
    ], NOW);
    expect(s).toMatchObject({ doneToday: false, current: 0, best: 4, days: 5 });
  });

  it('a failed forecast today does not count as done or extend the streak', () => {
    const s = dailyStreak([row('2026-12-09T10:00:00Z', { status: 'failed' }), row('2026-12-08T10:00:00Z')], NOW);
    expect(s).toMatchObject({ doneToday: false, current: 1, best: 1, days: 1 });
  });

  it('a pending forecast today is not done until the chain reveals it', () => {
    const pending = [row('2026-12-09T10:00:00Z', { status: 'committing' }), row('2026-12-08T10:00:00Z')];
    expect(dailyStreak(pending, NOW)).toMatchObject({ doneToday: false, current: 1, best: 1, days: 1 });
    for (const status of ['committed', 'revealing']) {
      pending[0] = row('2026-12-09T10:00:00Z', { status });
      expect(dailyStreak(pending, NOW)).toMatchObject({ doneToday: false, current: 1 });
    }
    pending[0] = row('2026-12-09T10:00:00Z', { status: 'revealed' });
    expect(dailyStreak(pending, NOW)).toMatchObject({ doneToday: true, current: 2, best: 2, days: 2 });
  });

  it('a row issued later today (clock skew within the same UTC day) does not count yet', () => {
    const rows = [row('2026-12-09T15:00:01Z'), row('2026-12-08T10:00:00Z')];
    expect(dailyStreak(rows, NOW)).toMatchObject({ doneToday: false, current: 1, days: 1 });
    expect(dailyStreak(rows, Date.parse('2026-12-09T15:00:01Z'))).toMatchObject({ doneToday: true, current: 2, days: 2 });
  });

  it('a future-dated row (clock skew) never counts', () => {
    const s = dailyStreak([row('2026-12-10T01:00:00Z'), row('2026-12-11T01:00:00Z')], NOW);
    expect(s).toMatchObject({ doneToday: false, current: 0, best: 0, days: 0 });
  });

  it('practice counts come only from scored practice scores', () => {
    const s = dailyStreak([
      row('2026-12-09T01:00:00Z', { practiceScore: { status: 'scored', beatBaseline: true, nws: { result: 'you_beat_nws' } } }),
      row('2026-12-08T01:00:00Z', { practiceScore: { status: 'scored', beatBaseline: false, nws: { result: 'nws_beat_you' } } }),
      row('2026-12-07T01:00:00Z', { practiceScore: { status: 'pending', beatBaseline: true, nws: { result: 'you_beat_nws' } } }),
      row('2026-12-06T01:00:00Z', { practiceScore: null, score: { status: 'scored' } }),
    ], NOW);
    expect(s.practice).toEqual({ scored: 2, beatBaseline: 1, beatNws: 1 });
  });
});

describe('dailyStreak with a full list (the backend sends the newest 50 rows only)', () => {
  // 50 forecasts over the last 4 UTC days (Dec 6..9): the run reaches the oldest day in the list.
  const full = Array.from({ length: MINE_LIMIT }, (_, i) => row(`2026-12-0${9 - (i % 4)}T0${i % 10}:00:00Z`));

  it('a run that reaches the oldest listed day is "at least"', () => {
    const s = dailyStreak(full, NOW);
    expect(s).toMatchObject({ truncated: true, current: 4, currentAtLeast: true, best: 4, bestAtLeast: true, days: 4 });
    expect(streakShareText(s, '')).toMatch(/at least 4 days in a row/);
  });

  it('a run that stops before the oldest listed day is exact', () => {
    const rows = [...full.slice(0, MINE_LIMIT - 1).filter(r => !r.issuedAt.startsWith('2026-12-07')), row('2026-12-03T01:00:00Z')];
    while (rows.length < MINE_LIMIT) rows.push(row('2026-12-09T05:00:00Z'));
    const s = dailyStreak(rows, NOW);
    expect(s).toMatchObject({ truncated: true, current: 2, currentAtLeast: false });
  });

  it('a short list is never "at least"', () => {
    const s = dailyStreak(full.slice(0, 10), NOW);
    expect(s).toMatchObject({ truncated: false, currentAtLeast: false, bestAtLeast: false });
  });

  it('the card says so', () => {
    render(<ForecastDailyStreak rows={full} now={NOW} />);
    expect(screen.getByRole('status')).toHaveTextContent('Done for today. 4+ days in a row.');
    expect(screen.getByTestId('ds-current')).toHaveTextContent('4+ days');
    expect(screen.getByTestId('ds-days')).toHaveTextContent('4+');
    expect(screen.getByTestId('ds-truncated')).toHaveTextContent('newest 50 forecasts');
  });
});

describe('fmtTimeLeft / streakShareText', () => {
  it('formats time left', () => {
    expect(fmtTimeLeft(9 * 3_600_000 + 12 * 60_000)).toBe('9 h 12 min');
    expect(fmtTimeLeft(40 * 60_000)).toBe('40 min');
    expect(fmtTimeLeft(10_000)).toBe('1 min');
    expect(fmtTimeLeft(0)).toBe('0 min');
  });

  it('shares only the streak and the site', () => {
    expect(streakShareText({ current: 0 }, 'https://example.test/forecast/new')).toBeNull();
    const text = streakShareText({ current: 3 }, 'https://example.test/forecast/new');
    expect(text).toBe('I\'ve forecast the weather on the WRFCoin testnet 3 days in a row. Try the daily forecast challenge: https://example.test/forecast/new');
    expect(streakShareText({ current: 1 }, '')).toMatch(/1 day in a row\. Try the daily forecast challenge:$/);
  });
});

describe('<ForecastDailyStreak>', () => {
  it('renders nothing until the rows are loaded', () => {
    const { container } = render(<ForecastDailyStreak rows={null} now={NOW} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('first visit: asks for today\'s forecast, no share line', () => {
    render(<ForecastDailyStreak rows={[]} now={NOW} />);
    expect(screen.getByRole('status')).toHaveTextContent('Make one forecast today to start a streak.');
    expect(screen.getByText(/Today \(UTC\) ends in 9 h 0 min/)).toBeInTheDocument();
    expect(screen.queryByTestId('ds-share')).toBeNull();
    expect(screen.getByText(STREAK_NOTE)).toBeInTheDocument();
  });

  it('pending today: not done yet, says it counts once revealed, no share line for today', () => {
    const rows = [row('2026-12-09T10:00:00Z', { status: 'committed' }), row('2026-12-08T10:00:00Z')];
    render(<ForecastDailyStreak rows={rows} now={NOW} />);
    expect(screen.getByRole('status')).toHaveTextContent('Forecast today to keep your 1-day streak.');
    expect(screen.getByTestId('ds-pending')).toHaveTextContent('counts once the reveal is included on chain');
    cleanup();
    render(<ForecastDailyStreak rows={[row('2026-12-09T10:00:00Z', { status: 'failed' })]} now={NOW} />);
    expect(screen.queryByTestId('ds-pending')).toBeNull();
    cleanup();
    render(<ForecastDailyStreak rows={[row('2026-12-09T10:00:00Z')]} now={NOW} />);
    expect(screen.queryByTestId('ds-pending')).toBeNull();
  });

  it('streak at risk: names the streak to keep', () => {
    render(<ForecastDailyStreak rows={[row('2026-12-08T22:00:00Z'), row('2026-12-07T05:00:00Z')]} now={NOW} />);
    expect(screen.getByRole('status')).toHaveTextContent('Forecast today to keep your 2-day streak.');
    expect(screen.getByTestId('ds-current')).toHaveTextContent('2 days');
  });

  it('done today: shows the streak and a share line with no address, station or location', () => {
    const rows = [row('2026-12-09T01:00:00Z'), row('2026-12-08T22:00:00Z'), row('2026-12-07T05:00:00Z')];
    render(<ForecastDailyStreak rows={rows} now={NOW} />);
    expect(screen.getByRole('status')).toHaveTextContent('Done for today. 3 days in a row.');
    expect(screen.queryByText(/Today \(UTC\) ends in/)).toBeNull();
    expect(screen.getByTestId('ds-best')).toHaveTextContent('3 days');
    expect(screen.getByTestId('ds-days')).toHaveTextContent('3');
    const share = screen.getByTestId('ds-share');
    expect(share).toHaveTextContent('3 days in a row');
    expect(share.textContent).not.toContain(ALIAS);
    expect(share.textContent).not.toMatch(/0x[0-9a-f]{6}|st_[0-9a-f]|-?\d+\.\d+\s*,\s*-?\d+\.\d+/i);
    expect(screen.getByRole('button', { name: 'Copy your streak to share' })).toBeInTheDocument();
  });
});
