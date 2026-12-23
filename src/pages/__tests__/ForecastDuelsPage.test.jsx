/** @jest-environment jsdom */
/**
 * backend#228/#1424 (demo item 10): free-play forecast duels on the web. Public board and duel reads carry
 * no credential; opening/accepting/linking are wallet calls; the verdict is the server's (from the chain),
 * and nothing anywhere mentions a stake.
 */
import { jest } from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const { setAuthToken, clearAuthToken } = await import('../../services/authTokenStore');
const { default: ForecastDuelsPage, targetHourOptions } = await import('../ForecastDuelsPage');
const { default: ForecastDuelPage } = await import('../ForecastDuelPage');

afterEach(() => { cleanup(); clearAuthToken(); });

const A = '0x' + 'a1'.repeat(20);
const B = '0x' + 'b2'.repeat(20);
const ID = '6f1d2c4e-8a8b-4c1e-9d6a-1f2e3d4c5b6a';
const b64 = obj => globalThis.btoa(JSON.stringify(obj)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const tokenFor = address => `${b64({ alg: 'HS256' })}.${b64({ sub: address, address, role: 'wallet' })}.sig`;
const entry = (address, over = {}) => ({ address, commitId: null, linkedAt: null, recordVerified: false, modelId: null, forecast: null,
  chainReward: null, chainRewardFinalized: false, status: 'no_entry', invalidReason: null, ...over });
const duel = (over = {}) => ({
  id: ID, stationAlias: 'st_7d29a4c1e0b8', targetAt: '2026-11-03T18:00:00.000Z', lockAt: '2026-11-03T12:00:00.000Z', resolveBy: '2026-11-05T18:00:00.000Z',
  status: 'open', phase: 'open', mode: 'free_play', stakes: null, creator: entry(A, { commitId: 'c'.repeat(64), status: 'linked' }), opponent: null,
  invitedOpponent: null, outcome: null, judge: 'The chain', createdAt: '2026-11-02T10:00:00.000Z', matchedAt: null, resolvedAt: null, ...over,
});
function reply(status, body) {
  return Promise.resolve({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: () => Promise.resolve(body) });
}
const renderAt = path => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/duels" element={<ForecastDuelsPage />} />
      <Route path="/duels/:id" element={<ForecastDuelPage />} />
    </Routes>
  </MemoryRouter>,
);

describe('ForecastDuelsPage', () => {
  it('offers target hours only inside the server window (7 h to 7 days, on the hour)', () => {
    const now = Date.parse('2026-11-02T10:20:00Z');
    const options = targetHourOptions(now);
    expect(options[0]).toBe('2026-11-02T18:00:00.000Z');
    expect(options.every(o => Date.parse(o) % 3_600_000 === 0)).toBe(true);
  });

  it('shows the public board with no credential and asks a signed-out visitor to sign in', async () => {
    globalThis.fetch = jest.fn(() => reply(200, { open: [duel()], live: [], finished: [] }));
    renderAt('/duels');
    const card = await screen.findByTestId('duel-card');
    const [url, init] = globalThis.fetch.mock.calls[0];
    expect(url).toBe('/api/duels');
    expect(init.credentials).toBe('omit');
    expect(within(card).getByText('Waiting for an opponent')).toBeInTheDocument();
    expect(within(card).getByText('Open seat')).toBeInTheDocument();
    expect(screen.getByText(/Free play: no stakes/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open your wallet' })).toHaveAttribute('href', '/onboarding#wallet');
    expect(document.body.textContent).not.toMatch(/stake amount|escrow/i);
  });

  it('opens a duel as the signed-in wallet and refuses an unknown station in plain words', async () => {
    setAuthToken(tokenFor(A));
    globalThis.fetch = jest.fn((url, init) => (init?.method === 'POST'
      ? reply(404, { success: false, error: { code: 'UNKNOWN_STATION', message: 'x' } })
      : reply(200, { open: [], live: [], finished: [] })));
    renderAt('/duels');
    await screen.findByText('No open duels right now. Open one above.');
    fireEvent.change(screen.getByLabelText('Station alias'), { target: { value: 'st_7d29a4c1e0b8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open duel' }));
    await waitFor(() => expect(screen.getByText(/No station has that alias/)).toBeInTheDocument());
    const post = globalThis.fetch.mock.calls.find(([, i]) => i?.method === 'POST');
    expect(post[0]).toBe('/api/duels');
    expect(post[1].headers.Authorization).toBe(`Bearer ${tokenFor(A)}`);
    const body = JSON.parse(post[1].body);
    expect(body.stationAlias).toBe('st_7d29a4c1e0b8');
    expect(Date.parse(body.targetAt) % 3_600_000).toBe(0);
    expect(body).not.toHaveProperty('stakeAmount');
  });
});

describe('ForecastDuelPage', () => {
  it('lets another signed-in wallet accept, and shows the chain verdict once decided', async () => {
    setAuthToken(tokenFor(B));
    globalThis.fetch = jest.fn((url, init) => (init?.method === 'POST' ? reply(200, { duel: duel({ status: 'matched', phase: 'committing', opponent: entry(B) }) }) : reply(200, { duel: duel() })));
    renderAt(`/duels/${ID}`);
    fireEvent.click(await screen.findByRole('button', { name: 'Accept this duel' }));
    await waitFor(() => expect(globalThis.fetch.mock.calls.some(([u, i]) => u === `/api/duels/${ID}/accept` && i.method === 'POST')).toBe(true));
    cleanup();
    globalThis.fetch = jest.fn(() => reply(200, { duel: duel({
      status: 'resolved', phase: 'resolved',
      creator: entry(A, { commitId: 'c'.repeat(64), recordVerified: true, forecast: { temperature_c: 4.5 }, chainReward: '100000', chainRewardFinalized: true }),
      opponent: entry(B, { commitId: 'd'.repeat(64), recordVerified: true, forecast: { temperature_c: 6.25 }, chainReward: '100000', chainRewardFinalized: true }),
      outcome: { result: 'draw', winner: null, reason: 'equal_chain_reward', note: 'The chain paid both forecasts the same amount. Without an oracle receipt every forecast earns the 0.1 baseline, so this is a draw.' },
    }) }));
    renderAt(`/duels/${ID}`);
    expect(await screen.findByTestId('duel-outcome')).toHaveTextContent('Draw. The chain paid both forecasts the same amount');
    const sides = screen.getAllByTestId('duel-side');
    expect(sides[0]).toHaveTextContent('4.5 °C');
    expect(sides[1]).toHaveTextContent('You');
    expect(sides[1]).toHaveTextContent('0.00100000 WRF');
  });

  it('a malformed id makes no request; a 404 says no duel', async () => {
    globalThis.fetch = jest.fn(() => reply(404, {}));
    renderAt('/duels/not-a-uuid');
    expect(screen.getByText('No duel here')).toBeInTheDocument();
    expect(globalThis.fetch).not.toHaveBeenCalled();
    cleanup();
    renderAt(`/duels/${ID}`);
    expect(await screen.findByText('No duel here')).toBeInTheDocument();
  });
});

describe('a prediction stays hidden until the duel is judged', () => {
  const SECRET = 7.25;
  const proven = { commitId: 'c'.repeat(64), recordVerified: true, forecast: { temperature_c: SECRET } };
  const nowhere = () => expect(document.documentElement.outerHTML).not.toMatch(/7\.25|7\.3/);
  const show = async (over, page = `/duels/${ID}`) => {
    const d = duel({ status: 'matched', ...over });
    globalThis.fetch = jest.fn(() => reply(200, page === '/duels' ? { open: [], live: [d], finished: [] } : { duel: d }));
    renderAt(page);
    await screen.findByTestId('duel-card');
  };
  // The target hour is long past for this browser: its clock must not decide.
  it.each(['open', 'committing', 'waiting_for_target', 'expired', 'void', 'a_phase_added_later'])('%s: nowhere in the page, even if the server sends it', async phase => {
    await show({ phase, creator: entry(A, proven), opponent: entry(B, proven) });
    nowhere();
    expect(screen.getByTestId('duel-sealed')).toBeInTheDocument();
    cleanup();
    await show({ phase, creator: entry(A, proven), opponent: entry(B, proven) }, '/duels');
    nowhere();
  });

  it.each([
    ['void', 'Not shown'], ['expired', 'Not shown'], ['waiting_for_target', 'Hidden until revealed'], ['judging', '7.3 °C'], ['resolved', '7.3 °C'],
  ])('%s: the temperature line says "%s"', async (phase, words) => {
    await show({ phase, creator: entry(A, proven), opponent: entry(B) });
    const lines = screen.getAllByText('Temperature').map(dt => dt.nextElementSibling.textContent);
    expect(lines).toEqual([words, '—']);
  });

  it.each(['judging', 'resolved'])('%s: hidden while its record is not proven', async phase => {
    await show({ phase, creator: entry(A, { ...proven, recordVerified: false }), opponent: entry(B) });
    nowhere();
    expect(screen.getByTestId('duel-sealed')).toHaveTextContent('Waiting for the forecast to be released');
  });

  it.each([['judging', 'Waiting for an observation'], ['resolved', 'Observation unavailable']])('%s and proven: shown, with no invented observation', async (phase, status) => {
    await show({ phase, creator: entry(A, proven), opponent: entry(B) });
    const scene = screen.getByTestId('duel-sealed');
    expect(scene).toHaveTextContent('The challenger’s forecast');
    expect(scene).toHaveTextContent('7.25 °C');
    expect(scene).toHaveTextContent(status);
    expect(scene).not.toHaveTextContent('Absolute difference');
  });

  it('a player sees their own forecast in the picture; no linked forecast, no picture', async () => {
    setAuthToken(tokenFor(B));
    await show({ phase: 'waiting_for_target', creator: entry(A, proven), opponent: entry(B, { commitId: 'd'.repeat(64) }) });
    expect(screen.getByTestId('duel-sealed')).toHaveTextContent('Your forecast');
    cleanup();
    await show({ phase: 'committing', creator: entry(A, proven), opponent: entry(B) });
    expect(screen.queryByTestId('duel-sealed')).toBeNull();
  });
});

describe('handing in a record', () => {
  const linked = { commitId: 'c'.repeat(64), status: 'linked' };
  const form = () => screen.queryByRole('form', { name: 'Hand in a forecast record' });
  const answer = over => reply(200, { duel: duel({ status: 'matched', creator: entry(A, linked), opponent: entry(B, linked), ...over }) });

  it('before the target hour: no form, and when to come back in the visitor\'s own time', async () => {
    globalThis.fetch = jest.fn(() => answer({ phase: 'waiting_for_target' }));
    renderAt(`/duels/${ID}`);
    const line = await screen.findByTestId('duel-record-later');
    expect(line.querySelector('time')).toHaveAttribute('datetime', '2026-11-03T18:00:00.000Z');
    expect(line).toHaveTextContent(new Date('2026-11-03T18:00:00.000Z').toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }));
    expect(form()).toBeNull();
  });

  it('a page left open asks the server again at the target hour, and then has the form', async () => {
    const targetAt = new Date(Date.now() + 300).toISOString();
    let phase = 'waiting_for_target';
    globalThis.fetch = jest.fn(() => answer({ phase, targetAt }));
    renderAt(`/duels/${ID}`);
    await screen.findByTestId('duel-record-later');
    phase = 'judging';
    await waitFor(() => expect(form()).not.toBeNull(), { timeout: 4_000 });
    expect(screen.queryByTestId('duel-record-later')).toBeNull();
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  });

  describe('a browser clock that runs ahead', () => {
    const pass = ms => act(() => jest.advanceTimersByTimeAsync(ms));
    // Minute by minute: the page sets its next timer only after each answer is drawn.
    const minutes = async n => { for (let i = 0; i < n; i += 1) await pass(60_100); };
    const reads = () => globalThis.fetch.mock.calls.length;
    let visible;
    const look = async to => { visible = to; await act(async () => { document.dispatchEvent(new Event('visibilitychange')); }); await pass(0); };
    let phase;
    beforeEach(() => {
      jest.useFakeTimers({ now: Date.parse('2026-11-03T18:05:00.000Z') });
      visible = true; phase = 'waiting_for_target';
      jest.spyOn(document, 'visibilityState', 'get').mockImplementation(() => (visible ? 'visible' : 'hidden'));
      globalThis.fetch = jest.fn(() => answer({ phase }));
    });
    afterEach(() => { cleanup(); jest.useRealTimers(); jest.restoreAllMocks(); });

    it('asks again each minute until the server says the hour has come', async () => {
      renderAt(`/duels/${ID}`); await pass(0);
      expect(screen.getByTestId('duel-record-later')).toBeInTheDocument();
      await pass(59_000);
      expect(reads()).toBe(1);
      await pass(2_000);
      expect(reads()).toBe(2);
      expect(form()).toBeNull();
      phase = 'judging';
      await pass(60_000);
      expect(form()).not.toBeNull();
      await minutes(60);
      expect(reads()).toBe(3);
    });

    it('a hidden tab asks nothing; back on it, it asks once at once and then goes on', async () => {
      renderAt(`/duels/${ID}`); await pass(0);
      await look(false); await minutes(60);
      expect(reads()).toBe(1);
      await look(true);
      expect(reads()).toBe(2);
      await look(false); await look(true); await look(false); await look(true);
      expect(reads()).toBe(2);
      await pass(60_000);
      expect(reads()).toBe(3);
    });

    it('stops after half an hour and says how to check again', async () => {
      renderAt(`/duels/${ID}`); await pass(0);
      expect(screen.queryByTestId('duel-checks-stopped')).toBeNull();
      await minutes(29);
      expect(reads()).toBe(30);
      expect(screen.queryByTestId('duel-checks-stopped')).toBeNull();
      await minutes(1);
      expect(reads()).toBe(31);
      expect(screen.getByTestId('duel-checks-stopped')).toHaveTextContent('Reload to check again.');
      await minutes(60); await look(false); await look(true);
      expect(reads()).toBe(31);
    });

    it('a check that is refused or fails leaves the page as it is, and the next one still comes', async () => {
      renderAt(`/duels/${ID}`); await pass(0);
      globalThis.fetch.mockImplementationOnce(() => reply(429, {})).mockImplementationOnce(() => Promise.reject(new Error('offline')));
      await pass(60_000);
      expect(screen.getByTestId('duel-card')).toBeInTheDocument();
      await pass(60_000);
      expect(screen.getByTestId('duel-card')).toBeInTheDocument();
      phase = 'judging';
      await pass(60_000);
      expect(form()).not.toBeNull();
    });
  });

  it('the server stays the judge: its BEFORE_TARGET answer is shown in its own words', async () => {
    const message = 'This duel takes records from 18:00 UTC on.';
    globalThis.fetch = jest.fn((url, init) => (init?.method === 'POST' ? reply(409, { error: { code: 'BEFORE_TARGET', message } }) : answer({ phase: 'judging' })));
    renderAt(`/duels/${ID}`);
    fireEvent.change(await screen.findByLabelText('commit.json'), { target: { value: JSON.stringify({ commit_id: 'c'.repeat(64), nonce: 'n', timestamp: 1 }) } });
    fireEvent.change(screen.getByLabelText('data.json'), { target: { value: '{}' } });
    fireEvent.click(screen.getByRole('button', { name: 'Hand in record' }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(form()).not.toBeNull();
  });
});

it('the duel is a second-level heading on its own page, and one below its group in the list', async () => {
  globalThis.fetch = jest.fn(() => reply(200, { duel: duel() }));
  renderAt(`/duels/${ID}`);
  expect(await screen.findByRole('heading', { level: 2, name: /^Station st_/ })).toBeInTheDocument();
  cleanup();
  globalThis.fetch = jest.fn(() => reply(200, { open: [duel()], live: [], finished: [] }));
  renderAt('/duels');
  expect(await screen.findByRole('heading', { level: 3, name: /^Station st_/ })).toBeInTheDocument();
});
