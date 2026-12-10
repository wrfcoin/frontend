/** @jest-environment jsdom */
/**
 * Epic 14 daily high (bucket forecasts): public reads of status, questions and the leaderboard; the signed-in
 * wallet saves a spread of chances that must add up to 100 %; closed and settled questions are read-only; no
 * betting or price language anywhere; points only.
 */
import { jest } from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { setAuthToken, clearAuthToken } = await import('../../services/authTokenStore');
const { default: DailyHighPage } = await import('../DailyHighPage');
const { bucketStreak, defaultSpread, evenSpread, fmtChance, nudge, peakIndex, readyToSave, sumProbs } = await import('../dailyHigh');

const A = '0x' + 'a1'.repeat(20);
const b64 = obj => globalThis.btoa(JSON.stringify(obj)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const tokenFor = address => `${b64({ alg: 'HS256' })}.${b64({ sub: address, address, role: 'wallet', wallet_scheme: 'ed25519' })}.sig`;

const NOW = Date.parse('2026-12-10T15:00:00Z');
const ALIAS = 'st_7d29a4c1e0b8';
const ALIAS2 = 'st_0123456789ab';
const BUCKETS = [
  'below 50.0 °F', '50.0 to 51.8 °F', '51.8 to 53.6 °F', '53.6 to 55.4 °F', '55.4 to 57.2 °F', '57.2 to 59.0 °F', '59.0 to 60.8 °F', '60.8 °F or above',
].map((labelF, index) => ({ index, labelF, labelC: `C${index}` }));
const STATUS = { enabled: true, variable: 'daily_high_temperature', bucketWidthC: 1, bucketCount: 8, displayUnit: 'F', walletSchemes: ['ed25519', 'passkey'], closes: 'local_day_start', stations: [ALIAS, ALIAS2], note: 'Points only. Nothing is paid or staked.' };
const question = (over = {}) => ({
  stationAlias: ALIAS, day: '2026-12-11', tab: 'tomorrow', status: 'open', closesAt: '2026-12-11T06:00:00.000Z', entries: 3,
  variable: 'daily_high_temperature', displayUnit: 'F', buckets: BUCKETS, result: null, ...over,
});
const QUESTIONS = [
  question(),
  question({ stationAlias: ALIAS2, entries: 1 }),
  question({ day: '2026-12-10', tab: 'today', closesAt: '2026-12-10T06:00:00.000Z', entries: 5 }),
  question({ stationAlias: ALIAS2, day: '2026-12-09', tab: 'today', status: 'settled', closesAt: '2026-12-09T06:00:00.000Z', result: { highC: '12.5', highF: '54.5', bucket: 3 } }),
];
const LEADERS = { window: 7, minForecasts: 3, note: 'x', leaders: [{ rank: 1, profileKey: 'c_0123456789abcdef01234567', forecasts: 5, meanPoints: 912345 }, { rank: 2, profileKey: 'c_89abcdef0123456789abcdef', forecasts: 3, meanPoints: 700000 }] };
const MINE = [
  { stationAlias: ALIAS2, day: '2026-12-09', probs: [0, 0, 1000, 6000, 3000, 0, 0, 0], submittedAt: '2026-12-08T20:00:00.000Z', closesAt: '2026-12-09T06:00:00.000Z', status: 'settled', buckets: BUCKETS, result: { highC: '12.5', highF: '54.5', bucket: 3, points: 962500, chanceOnOutcome: 6000 } },
  { stationAlias: ALIAS, day: '2026-12-10', probs: [0, 500, 1500, 3000, 3000, 1500, 500, 0], submittedAt: '2026-12-09T20:00:00.000Z', closesAt: '2026-12-10T06:00:00.000Z', status: 'open', buckets: BUCKETS, result: null },
];

let routes;
let posts;
beforeEach(() => {
  posts = [];
  routes = {
    '/api/bucket-forecasts/status': { status: 200, body: STATUS },
    '/api/bucket-forecasts/questions': { status: 200, body: { questions: QUESTIONS, note: 'x' } },
    '/api/bucket-forecasts/leaderboard?window=7': { status: 200, body: LEADERS },
    '/api/bucket-forecasts/leaderboard?window=30': { status: 200, body: { ...LEADERS, window: 30, leaders: [] } },
    '/api/bucket-forecasts/mine': { status: 200, body: { forecasts: MINE, note: 'x' } },
    '/api/bucket-forecasts/forecast': { status: 200, body: { stationAlias: ALIAS, day: '2026-12-11', probs: [], closesAt: '2026-12-11T06:00:00.000Z' } },
  };
  globalThis.fetch = jest.fn(async (url, init = {}) => {
    const path = String(url).replace(/^https?:\/\/[^/]+/, '').replace(/^.*?(\/api\/)/, '/api/');
    if (init.method === 'POST') posts.push({ path, body: JSON.parse(init.body), auth: init.headers?.Authorization });
    const r = routes[path] ?? { status: 404, body: { error: 'Not found' } };
    return { ok: r.status >= 200 && r.status < 300, status: r.status, headers: { get: () => null }, json: async () => r.body };
  });
});
afterEach(() => { cleanup(); clearAuthToken(); });

const renderPage = () => render(<MemoryRouter><DailyHighPage now={NOW} /></MemoryRouter>);
const BETTING = /\b(odds|bet|bets|betting|wager|stake[sd]?|price|prices|market|markets|payout|pays out|trade|trading|volume|buy|sell)\b/i;

describe('helpers', () => {
  it('default spread is centred on bucket count/2 and sums to 100 %', () => {
    const p = defaultSpread(8);
    expect(sumProbs(p)).toBe(10000);
    expect(peakIndex(p)).toBe(4);
    // linear weights 0,1,2,3,4,3,2,1 of 16, rounded to 5 % steps (ties down); the 5 % left over goes to the centre
    expect(p).toEqual([0, 500, 1000, 2000, 3000, 2000, 1000, 500]);
    for (let n = 2; n <= 16; n += 1) {
      const d = defaultSpread(n);
      expect(d.every(x => x >= 0 && x % 500 === 0)).toBe(true);
      expect(d.filter(x => x === Math.max(...d))).toHaveLength(1);
      expect(peakIndex(d)).toBe(Math.floor(n / 2));
    }
    expect(p[3]).toBeLessThan(p[4]);
    for (const n of [2, 3, 5, 8, 16]) { expect(sumProbs(defaultSpread(n))).toBe(10000); expect(sumProbs(evenSpread(n))).toBe(10000); }
    expect(defaultSpread(1)).toEqual([]);
  });

  it('steppers stay within 0..100 % per bucket; only exactly 100 % can be saved', () => {
    expect(nudge([0, 10000], 0, -500)).toEqual([0, 10000]);
    expect(nudge([0, 10000], 1, 500)).toEqual([0, 10000]);
    expect(nudge([5000, 5000], 0, 500)).toEqual([5500, 5000]);
    expect(readyToSave([5000, 5000])).toBe(true);
    expect(readyToSave([5500, 5000])).toBe(false);
    expect(readyToSave([10000])).toBe(false);
    expect(readyToSave([4999.5, 5000.5])).toBe(false);
    expect(fmtChance(1250)).toBe('12.5 %');
    expect(fmtChance(10000)).toBe('100 %');
    expect(fmtChance(5)).toBe('0.05 %');
  });

  it('streak: consecutive question days, live only while the newest is yesterday or later', () => {
    const rows = d => d.map(day => ({ day, status: 'open' }));
    expect(bucketStreak(rows(['2026-12-09', '2026-12-10', '2026-12-11']), NOW)).toMatchObject({ current: 3, best: 3, days: 3 });
    expect(bucketStreak(rows(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-09']), NOW)).toMatchObject({ current: 1, best: 3 });
    expect(bucketStreak(rows(['2026-12-01', '2026-12-02', '2026-12-08']), NOW)).toMatchObject({ current: 0, best: 2 });
    expect(bucketStreak(MINE, NOW)).toMatchObject({ current: 2, settled: 1, average: 962500 });
    expect(bucketStreak(null, NOW)).toMatchObject({ current: 0, best: 0, settled: 0, average: null });
  });
});

describe('<DailyHighPage>', () => {
  it('says it is not open while the backend switch is off', async () => {
    routes['/api/bucket-forecasts/status'] = { status: 404, body: {} };
    renderPage();
    expect(await screen.findByTestId('dh-off')).toHaveTextContent('Daily high forecasts are not open yet');
    expect(screen.queryByTestId('dh-spread')).toBeNull();
  });

  it('signed out: tomorrow\'s station cards, entry counts, a sign-in link instead of steppers, and the leaderboard', async () => {
    renderPage();
    expect(await screen.findByTestId(`dh-tile-${ALIAS}`)).toHaveTextContent('3 forecasts');
    expect(screen.getByTestId(`dh-tile-${ALIAS2}`)).toHaveTextContent('1 forecast');
    expect(screen.getByTestId(`dh-tile-${ALIAS}`)).toHaveTextContent('Open · closes in 15 h 0 min');
    expect(screen.getByRole('link', { name: 'Sign in with your wallet' })).toHaveAttribute('href', '/wallet');
    expect(screen.queryByRole('button', { name: /More on/ })).toBeNull();
    const board = await screen.findByTestId('dh-board');
    expect(within(board).getByRole('link', { name: 'c_01234567…' })).toHaveAttribute('href', '/forecasters/c_0123456789abcdef01234567');
    expect(board).toHaveTextContent('912,345 pts');
    expect(globalThis.fetch.mock.calls.some(([u]) => String(u).includes('/mine'))).toBe(false);
  });

  it('no betting or price language anywhere on the page', async () => {
    setAuthToken(tokenFor(A));
    renderPage();
    await screen.findByTestId('dh-board');
    await screen.findByTestId('dh-stats');
    expect(document.body.textContent).not.toMatch(BETTING);
    fireEvent.click(screen.getByRole('tab', { name: 'Today' }));
    expect(document.body.textContent).not.toMatch(BETTING);
  });

  it('signed in: spread the chances, only 100 % saves, and the POST carries the spread', async () => {
    setAuthToken(tokenFor(A));
    renderPage();
    await screen.findByTestId('dh-spread');
    const total = screen.getByTestId('dh-total');
    expect(total).toHaveTextContent('Total 100 %');
    const save = screen.getByRole('button', { name: 'Save forecast' });
    expect(save).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'More on 53.6 to 55.4 °F' }));
    expect(total).toHaveTextContent('Total 105 % · remove 5 %');
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Less on 57.2 to 59.0 °F' }));
    expect(total).toHaveTextContent('Total 100 %');
    expect(save).toBeEnabled();
    const expected = defaultSpread(8);
    expected[3] += 500;
    expected[5] -= 500;
    fireEvent.click(save);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({ path: '/api/bucket-forecasts/forecast', body: { stationAlias: ALIAS, day: '2026-12-11', probs: expected } });
    expect(posts[0].auth).toBe(`Bearer ${tokenFor(A)}`);
    expect(await screen.findByText('Saved. You can change it until the question closes.')).toBeInTheDocument();
  });

  it('a refused save says why in plain words', async () => {
    setAuthToken(tokenFor(A));
    routes['/api/bucket-forecasts/forecast'] = { status: 409, body: { success: false, error: { code: 'QUESTION_CLOSED', message: 'x' } } };
    renderPage();
    await screen.findByTestId('dh-spread');
    fireEvent.click(screen.getByRole('button', { name: 'Save forecast' }));
    expect(await screen.findByText(/This question has closed/)).toBeInTheDocument();
  });

  it('today: a closed question is read-only with your saved spread; a settled one marks the high and your points', async () => {
    setAuthToken(tokenFor(A));
    renderPage();
    await screen.findByTestId('dh-spread');
    fireEvent.click(screen.getByRole('tab', { name: 'Today' }));
    expect(screen.getByTestId(`dh-tile-${ALIAS}`)).toHaveTextContent('Closed · result after the day ends');
    expect(screen.getByTestId(`dh-tile-${ALIAS}`)).toHaveTextContent('You: 30 % on 53.6 to 55.4 °F');
    expect(screen.queryByRole('button', { name: /More on/ })).toBeNull();
    expect(screen.getByTestId('dh-bucket-3')).toHaveTextContent('30 %');
    fireEvent.click(screen.getByTestId(`dh-tile-${ALIAS2}`));
    expect(screen.getByTestId(`dh-tile-${ALIAS2}`)).toHaveTextContent('High 54.5 °F');
    expect(screen.getByTestId('dh-bucket-3')).toHaveTextContent('the high');
    expect(screen.getByTestId('dh-score')).toHaveTextContent('You gave the high\'s bucket 60 %: 962,500 pts.');
    fireEvent.click(screen.getByRole('tab', { name: '°C' }));
    expect(screen.getByTestId(`dh-tile-${ALIAS2}`)).toHaveTextContent('High 12.5 °C');
    expect(screen.getByTestId('dh-bucket-3')).toHaveTextContent('C3');
  });

  it('your results: streak, best, settled and average points', async () => {
    setAuthToken(tokenFor(A));
    renderPage();
    const stats = await screen.findByTestId('dh-stats');
    expect(stats).toHaveTextContent('Streak2 days');
    expect(stats).toHaveTextContent('Settled1');
    expect(stats).toHaveTextContent('Average962,500 pts');
  });

  it('a slow /mine answer for wallet A that lands after switching to wallet B is dropped, and B starts clean', async () => {
    const B = '0x' + 'b2'.repeat(20);
    // B's own forecast for today at ALIAS: 40 % on 53.6 to 55.4 °F (A's was 30 %).
    const B_ROW = { ...MINE[1], probs: [0, 0, 0, 4000, 4000, 2000, 0, 0] };
    let releaseA;
    const aAnswer = new Promise(resolve => { releaseA = resolve; });
    const base = globalThis.fetch;
    globalThis.fetch = jest.fn(async (url, init = {}) => {
      if (String(url).endsWith('/bucket-forecasts/mine')) {
        if (init.headers?.Authorization === `Bearer ${tokenFor(A)}`) {
          await aAnswer;
          return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ forecasts: MINE, note: 'x' }) };
        }
        return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ forecasts: [B_ROW], note: 'x' }) };
      }
      return base(url, init);
    });
    setAuthToken(tokenFor(A));
    renderPage();
    await screen.findByTestId('dh-spread');
    // Switch wallets while A's list is still on its way.
    act(() => { setAuthToken(tokenFor(B)); });
    await waitFor(() => expect(globalThis.fetch.mock.calls.filter(([u, i]) => String(u).endsWith('/mine') && i?.headers?.Authorization === `Bearer ${tokenFor(B)}`)).toHaveLength(1));
    await act(async () => { releaseA(); await aAnswer; await new Promise(r => setTimeout(r, 0)); });
    // Nothing of A's shows for B, and A's late answer did not overwrite B's own list.
    fireEvent.click(screen.getByRole('tab', { name: 'Today' }));
    expect(screen.getByTestId(`dh-tile-${ALIAS}`)).toHaveTextContent('You: 40 % on 53.6 to 55.4 °F');
    expect(screen.getByTestId(`dh-tile-${ALIAS2}`)).not.toHaveTextContent('You:');
    expect(screen.getByTestId('dh-stats')).toHaveTextContent('Streak1 day');
    expect(screen.getByTestId('dh-stats')).toHaveTextContent('Settled0');
    expect(screen.queryByTestId('dh-score')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Tomorrow' }));
    expect(screen.getByRole('button', { name: 'Save forecast' })).toBeInTheDocument();
    defaultSpread(8).forEach((p, i) => expect(screen.getByTestId(`dh-bucket-${i}`)).toHaveTextContent(fmtChance(p)));
  });

  it('switching wallets clears the previous wallet\'s forecasts at once, before the new list arrives', async () => {
    const B = '0x' + 'b2'.repeat(20);
    setAuthToken(tokenFor(A));
    renderPage();
    fireEvent.click(await screen.findByRole('tab', { name: 'Today' }));
    await waitFor(() => expect(screen.getByTestId(`dh-tile-${ALIAS}`)).toHaveTextContent('You:'));
    let releaseB;
    const bAnswer = new Promise(resolve => { releaseB = resolve; });
    const base = globalThis.fetch;
    globalThis.fetch = jest.fn(async (url, init = {}) => {
      if (String(url).endsWith('/bucket-forecasts/mine')) { await bAnswer; return { ok: true, status: 200, headers: { get: () => null }, json: async () => ({ forecasts: [], note: 'x' }) }; }
      return base(url, init);
    });
    act(() => { setAuthToken(tokenFor(B)); });
    expect(screen.getByTestId(`dh-tile-${ALIAS}`)).not.toHaveTextContent('You:');
    await act(async () => { releaseB(); await bAnswer; });
  });

  it('an unsaved spread does not carry over to the next wallet', async () => {
    const B = '0x' + 'b2'.repeat(20);
    setAuthToken(tokenFor(A));
    renderPage();
    await screen.findByTestId('dh-spread');
    fireEvent.click(screen.getByRole('button', { name: 'More on 53.6 to 55.4 °F' }));
    expect(screen.getByTestId('dh-total')).toHaveTextContent('Total 105 %');
    routes['/api/bucket-forecasts/mine'] = { status: 200, body: { forecasts: [], note: 'x' } };
    act(() => { setAuthToken(tokenFor(B)); });
    await waitFor(() => expect(screen.getByTestId('dh-total')).toHaveTextContent('Total 100 %'));
    defaultSpread(8).forEach((p, i) => expect(screen.getByTestId(`dh-bucket-${i}`)).toHaveTextContent(fmtChance(p)));
  });

  it('reloads the questions when a shown question\'s close time passes (a page left open over a day change)', async () => {
    const { rerender } = render(<MemoryRouter><DailyHighPage now={NOW} /></MemoryRouter>);
    await screen.findByTestId('dh-spread');
    const questionsReads = () => globalThis.fetch.mock.calls.filter(([u]) => String(u).endsWith('/bucket-forecasts/questions')).length;
    expect(questionsReads()).toBe(1);
    rerender(<MemoryRouter><DailyHighPage now={NOW + 60_000} /></MemoryRouter>);
    expect(questionsReads()).toBe(1);
    // 30 minutes after the read, with no boundary passed: read again (the next day's question opens a little
    // after a station's day starts).
    rerender(<MemoryRouter><DailyHighPage now={NOW + 30 * 60_000} /></MemoryRouter>);
    await waitFor(() => expect(questionsReads()).toBe(2));
    rerender(<MemoryRouter><DailyHighPage now={NOW + 31 * 60_000} /></MemoryRouter>);
    expect(questionsReads()).toBe(2);
    // A periodic read 5 minutes before a shown question closes, then the close itself: read again at once.
    const close = Date.parse('2026-12-11T06:00:00Z');
    rerender(<MemoryRouter><DailyHighPage now={close - 5 * 60_000} /></MemoryRouter>);
    await waitFor(() => expect(questionsReads()).toBe(3));
    rerender(<MemoryRouter><DailyHighPage now={close - 60_000} /></MemoryRouter>);
    expect(questionsReads()).toBe(3);
    rerender(<MemoryRouter><DailyHighPage now={close} /></MemoryRouter>);
    await waitFor(() => expect(questionsReads()).toBe(4));
  });

  it('leaderboard window switches to 30 days', async () => {
    renderPage();
    await screen.findByTestId('dh-board');
    fireEvent.click(screen.getByRole('tab', { name: '30 days' }));
    expect(await screen.findByTestId('dh-board-empty')).toHaveTextContent('No one has 3 settled forecasts in the last 30 days yet.');
  });
});
