/** @jest-environment jsdom */
/**
 * Epic 17 (fill the gap): /coverage shows the chain's data-scarcity bonus from the one public read
 * GET /api/weather/coverage-zones (anonymous, no cookies), never asks for the visitor's location, shows only cell
 * centres and counts, and says "unavailable" instead of a guessed rule when the read fails.
 */
import { jest } from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PublicCoveragePage from '../PublicCoveragePage';

const BODY = {
  source: 'chain', observedAtHeight: 44812,
  rule: { gridKm: 222, cellSizeDegrees: 2, minStationDensity: 3, desertBonusMultiplier: 1.5, baselineMultiplier: 1, activationHeight: 3400, active: true },
  zones: [
    { lat: 45, lng: -93, radius: 111, type: 'covered', rewardMultiplier: 1, stationCount: 4 },
    { lat: 45, lng: -91, radius: 111, type: 'sparse', rewardMultiplier: 1.5, stationCount: 1 },
    { lat: 43, lng: -93, radius: 111, type: 'sparse', rewardMultiplier: 1.5, stationCount: 2 },
    { lat: 47, lng: -95, radius: 111, type: 'covered', rewardMultiplier: 1, stationCount: 3 },
  ],
};

let answer;
const getCurrentPosition = jest.fn();
beforeEach(() => {
  answer = { status: 200, body: BODY };
  globalThis.fetch = jest.fn(async () => ({ ok: answer.status === 200, status: answer.status, json: async () => answer.body }));
  Object.defineProperty(globalThis.navigator, 'geolocation', { value: { getCurrentPosition, watchPosition: getCurrentPosition }, configurable: true });
  getCurrentPosition.mockClear();
});
afterEach(cleanup);

const renderPage = () => render(<MemoryRouter><PublicCoveragePage /></MemoryRouter>);

it('shows the chain rule and the cells from the one public read, without cookies', async () => {
  renderPage();
  expect(screen.getByRole('heading', { level: 1, name: 'Where stations are scarce' })).toBeInTheDocument();
  expect(await screen.findByTestId('scarcity-map')).toBeInTheDocument();
  expect(screen.getByTestId('scarcity-rule')).toHaveTextContent('fewer than 3 active registered stations is paid ×1.5');
  expect(screen.getByTestId('scarcity-cell-45_-91')).toHaveAttribute('data-multiplier', '1.5');
  expect(screen.getByTestId('scarcity-cell-45_-93')).toHaveAttribute('data-multiplier', '1');
  expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  expect(globalThis.fetch).toHaveBeenCalledWith('/api/weather/coverage-zones', expect.objectContaining({ credentials: 'omit' }));
  expect(screen.getByRole('link', { name: 'Connect it' })).toHaveAttribute('href', '/connect-station');
});

it('never asks for the visitor\'s location and says so', async () => {
  renderPage();
  await screen.findByTestId('scarcity-map');
  expect(getCurrentPosition).not.toHaveBeenCalled();
  expect(screen.getByTestId('coverage-privacy')).toHaveTextContent('it does not ask where you are');
  // Only cell centres: no coordinate finer than the cell grid appears on the page.
  // Checked per element: adjacent cells concatenate in body text ("×1.5" + "45°").
  for (const el of document.body.querySelectorAll('p, td, li, text')) expect(el.textContent).not.toMatch(/-?\d+\.\d{2,}°/);
});

it('says the rule is unavailable on a failed read, and shows no map', async () => {
  answer = { status: 503, body: { error: { code: 'SCARCITY_UNAVAILABLE' } } };
  renderPage();
  expect(await screen.findByTestId('scarcity-unavailable')).toHaveTextContent('No rule is shown rather than a guessed one');
  expect(screen.queryByTestId('scarcity-map')).toBeNull();
});

const rowFor = (lat, lng) => screen.getByTestId(`scarcity-row-${lat}_${lng}`);

it('names the multiplier as today\'s, never as a promised payout for a new station', async () => {
  renderPage();
  await screen.findByTestId('scarcity-map');
  expect(document.body.textContent).not.toMatch(/paid more|would be paid|next station .* paid/i);
  expect(screen.getByTestId('coverage-lede')).toHaveTextContent('today\'s multiplier for that cell');
  expect(screen.getByTestId('coverage-lede')).toHaveTextContent('not a promise of payout');
  const legend = screen.getByRole('list', { name: 'Legend' });
  expect(legend).toHaveTextContent('×1.5 today (fewer than 3 active registered stations)');
  expect(legend).toHaveTextContent('×1 today (3 or more)');
});

it('threshold edge: a cell one below the threshold loses the bonus with one more station', async () => {
  renderPage();
  await screen.findByTestId('scarcity-map');
  // threshold 3: 1 station → 2 after one more, still below; 2 → 3, not below; 3 → 4.
  expect(rowFor(45, -91)).toHaveTextContent(/1\s*×1\.5\s*×1\.5/);
  expect(rowFor(43, -93)).toHaveTextContent(/2\s*×1\.5\s*×1$/);
  expect(rowFor(47, -95)).toHaveTextContent(/3\s*×1\s*×1$/);
  expect(screen.getByRole('columnheader', { name: 'With one more station' })).toBeInTheDocument();
});

it('inactive rule: the API value is labelled as today\'s; the after-activation columns are computed and labelled as such', async () => {
  // As core4 does while the rule is inactive: every cell reports the baseline multiplier.
  const zones = BODY.zones.map(z => ({ ...z, rewardMultiplier: 1 }));
  answer = { status: 200, body: { ...BODY, zones, rule: { ...BODY.rule, active: false, activationHeight: 90000 } } };
  renderPage();
  await screen.findByTestId('scarcity-map');
  const headers = screen.getAllByRole('columnheader').map(h => h.textContent);
  expect(headers).toEqual(['Cell centre', 'Active stations', 'Today', 'Once active', 'Once active, with one more station']);
  // threshold 3: 1 station → ×1 today, ×1.5 once active, ×1.5 with one more; 2 → ×1, ×1.5, ×1; 4 → ×1, ×1, ×1.
  expect(rowFor(45, -91)).toHaveTextContent(/1\s*×1\s*×1\.5\s*×1\.5$/);
  expect(rowFor(43, -93)).toHaveTextContent(/2\s*×1\s*×1\.5\s*×1$/);
  expect(rowFor(45, -93)).toHaveTextContent(/4\s*×1\s*×1\s*×1$/);
  const legend = screen.getByRole('list', { name: 'Legend' });
  expect(legend).toHaveTextContent('×1 today in every cell: the bonus is not active until block 90,000');
  expect(legend).toHaveTextContent('Once active: ×1.5 in cells with fewer than 3 active registered stations, ×1 otherwise');
  expect(legend).not.toHaveTextContent('×1.5 today');
  expect(screen.getByTestId('scarcity-cell-45_-91')).toHaveAttribute('data-multiplier', '1');
  expect(screen.getByTestId('scarcity-rule')).toHaveTextContent('not active until block 90,000');
});

it('active rule: no after-activation columns', async () => {
  renderPage();
  await screen.findByTestId('scarcity-map');
  expect(screen.getAllByRole('columnheader').map(h => h.textContent)).toEqual(['Cell centre', 'Active stations', 'Today', 'With one more station']);
});

it('no cells yet: no promise that the next station is paid', async () => {
  answer = { status: 200, body: { ...BODY, zones: [] } };
  renderPage();
  expect(await screen.findByTestId('scarcity-empty')).toHaveTextContent('No cell has an active registered station yet');
  expect(screen.getByTestId('scarcity-empty')).not.toHaveTextContent(/would be paid/);
});
