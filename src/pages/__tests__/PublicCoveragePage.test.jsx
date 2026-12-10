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
  expect(screen.getByRole('heading', { level: 1, name: 'Where a new station is paid more' })).toBeInTheDocument();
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
  expect(document.body.textContent).not.toMatch(/-?\d+\.\d{2,}°/);
});

it('says the rule is unavailable on a failed read, and shows no map', async () => {
  answer = { status: 503, body: { error: { code: 'SCARCITY_UNAVAILABLE' } } };
  renderPage();
  expect(await screen.findByTestId('scarcity-unavailable')).toHaveTextContent('No rule is shown rather than a guessed one');
  expect(screen.queryByTestId('scarcity-map')).toBeNull();
});
