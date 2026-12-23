/** @jest-environment jsdom */
/**
 * /map holds two views of one map: the stations, and the cells where stations are scarce (epic 17 "fill the gap";
 * /coverage leads there). Switching keeps the map. The coverage view shows only cell centres and counts, from one
 * anonymous read of GET /api/weather/coverage-zones, never asks for the visitor's location, and says "unavailable"
 * instead of a guessed rule when the read fails.
 */
import React from 'react';
import { jest } from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router-dom';

const flags = { publicReadonly: true, fullStudio: false };
await jest.unstable_mockModule('../../config/features', () => ({ FEATURES: flags, default: flags }));
const map = { mounts: 0, setView: jest.fn(), fitBounds: jest.fn() };
await jest.unstable_mockModule('react-leaflet', () => {
  const Element = ({ children }) => <div>{children}</div>;
  const leaflet = { setView: map.setView, fitBounds: map.fitBounds, invalidateSize() {}, zoomIn() {}, zoomOut() {}, getContainer: () => document.createElement('div') };
  return {
    MapContainer: ({ children }) => { React.useEffect(() => { map.mounts += 1; }, []); return <div data-testid="leaflet">{children}</div>; },
    TileLayer: () => null,
    Marker: ({ title, children }) => <div data-testid="marker" title={title}>{children}</div>,
    Rectangle: ({ children }) => <div data-testid="map-cell">{children}</div>,
    Popup: Element, Tooltip: Element, useMap: () => leaflet,
  };
});
const { default: WeatherMapPage } = await import('../WeatherMapPage');
const { default: DeprecatedRedirect } = await import('../../components/common/DeprecatedRedirect');

const STATIONS = [{ stationId: 'station-1', id: 'station-1', name: 'Hilltop station', status: 'active', latitude: 45.123456, longitude: -93.987654 }];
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
let stations;
const getCurrentPosition = jest.fn();
const coverageReads = () => globalThis.fetch.mock.calls.filter(([url]) => String(url).includes('/coverage-zones'));
beforeEach(() => {
  answer = { status: 200, body: BODY };
  stations = STATIONS;
  map.mounts = 0; map.setView.mockClear(); map.fitBounds.mockClear();
  globalThis.fetch = jest.fn(async url => {
    const { status, body } = String(url).includes('/coverage-zones') ? answer
      : { status: 200, body: { stations, total: stations.length, hasMore: false, nextCursor: null, source: 'wrfcoin-contributors' } };
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  });
  Object.defineProperty(globalThis.navigator, 'geolocation', { value: { getCurrentPosition, watchPosition: getCurrentPosition }, configurable: true });
  getCurrentPosition.mockClear();
});
afterEach(() => { cleanup(); globalThis.history.replaceState(null, '', '/'); });

const url = () => `${globalThis.location.pathname}${globalThis.location.search}${globalThis.location.hash}`;
const open = path => {
  globalThis.history.replaceState(null, '', path);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}><BrowserRouter><Routes>
      <Route path="/map" element={<WeatherMapPage />} />
      <Route path="/coverage" element={<DeprecatedRedirect to="/map#coverage" keepQuery />} />
    </Routes></BrowserRouter></QueryClientProvider>,
  );
};
const renderPage = () => open('/map#coverage');
const pressed = () => within(screen.getByRole('group', { name: 'Map view' })).getAllByRole('button').filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.textContent);

it('/map opens on the stations, without the coverage text', async () => {
  open('/map');
  expect(await screen.findByTestId('marker')).toHaveAttribute('title', 'Hilltop station');
  expect(pressed()).toEqual(['Stations']);
  expect(screen.getByRole('heading', { level: 1, name: 'Weather Network Map' })).toBeInTheDocument();
  expect(screen.queryByTestId('public-coverage')).toBeNull();
});

it('the old address /coverage opens the coverage view and keeps its query', async () => {
  open('/coverage?from=mail');
  expect(await screen.findByTestId('coverage-lede')).toBeInTheDocument();
  expect(url()).toBe('/map?from=mail#coverage');
  expect(pressed()).toEqual(['Coverage gaps']);
});

it('switching keeps the same map where it was, puts the view in the address, and reads coverage once', async () => {
  open('/map?x=1');
  await screen.findByTestId('marker');
  await waitFor(() => expect(map.setView).toHaveBeenCalledTimes(1));
  const entries = globalThis.history.length;
  fireEvent.click(screen.getByRole('button', { name: 'Coverage gaps' }));
  await waitFor(() => expect(screen.getAllByTestId('map-cell')).toHaveLength(4));
  expect(url()).toBe('/map?x=1#coverage');
  fireEvent.click(screen.getByRole('button', { name: 'Stations' }));
  expect(await screen.findByTestId('marker')).toBeInTheDocument();
  expect(url()).toBe('/map?x=1');
  await act(async () => {});
  expect(map.mounts).toBe(1);
  expect(map.setView).toHaveBeenCalledTimes(1);
  expect(map.fitBounds).not.toHaveBeenCalled();
  // Back leaves the map instead of stepping through the views.
  expect(globalThis.history.length).toBe(entries);
  expect(coverageReads()).toHaveLength(1);
});

it('the coverage view has no station on it: no marker, name or position', async () => {
  renderPage();
  await waitFor(() => expect(screen.getAllByTestId('map-cell')).toHaveLength(4));
  await act(async () => {});
  expect(screen.queryByTestId('marker')).toBeNull();
  expect(document.body.textContent).not.toMatch(/Hilltop|45\.1|93\.9/);
  expect(screen.queryByText('Data Layers')).toBeNull();
  expect(screen.getByTestId('coverage-privacy')).toHaveTextContent('This view shows a cell centre and a station count only, never a station\'s position, and it does not ask where you are.');
});

const lastBounds = () => { const box = map.fitBounds.mock.calls.at(-1)[0]; return [box.getSouth(), box.getWest(), box.getNorth(), box.getEast()]; };

it('arriving on the coverage view brings every shaded cell into view, not one station, and the stations keep that view', async () => {
  open('/coverage');
  await waitFor(() => expect(map.fitBounds).toHaveBeenCalledTimes(1));
  expect(lastBounds()).toEqual([42, -96, 48, -90]);
  fireEvent.click(screen.getByRole('button', { name: 'Stations' }));
  await screen.findByTestId('marker');
  expect(map.fitBounds).toHaveBeenCalledTimes(1);
  expect(map.setView).not.toHaveBeenCalled();
});

it('switching to coverage with no station on the map brings the cells into view', async () => {
  stations = [];
  open('/map');
  await screen.findByText('No stations connected yet.');
  expect(map.fitBounds).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Coverage gaps' }));
  await waitFor(() => expect(map.fitBounds).toHaveBeenCalledTimes(1));
  expect(screen.queryByText('No stations connected yet.')).toBeNull();
});

it('arriving on the coverage view when it cannot be read still shows the area with stations', async () => {
  answer = { status: 503, body: {} };
  renderPage();
  await waitFor(() => expect(map.setView).toHaveBeenCalledTimes(1));
});

it('shows the chain rule and the cells from the one public read, without cookies', async () => {
  renderPage();
  expect(screen.getByRole('heading', { level: 1, name: 'Coverage gaps' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 2, name: 'Where stations are scarce' })).toBeInTheDocument();
  expect(await screen.findByTestId('scarcity-rule')).toHaveTextContent('fewer than 3 active registered stations is paid ×1.5');
  const cells = screen.getAllByTestId('map-cell').map(c => c.textContent);
  expect(cells).toEqual(['×1 paid · 4 active registered stations in this cell', '×1.5 paid · 1 active registered station in this cell', '×1.5 paid · 2 active registered stations in this cell', '×1 paid · 3 active registered stations in this cell']);
  expect(coverageReads()).toHaveLength(1);
  expect(globalThis.fetch).toHaveBeenCalledWith('/api/weather/coverage-zones', expect.objectContaining({ credentials: 'omit' }));
  expect(screen.getByRole('link', { name: 'Connect it' })).toHaveAttribute('href', '/onboarding#station');
});

it('never asks for the visitor\'s location and says so', async () => {
  renderPage();
  await screen.findByTestId('scarcity-rule');
  expect(getCurrentPosition).not.toHaveBeenCalled();
  expect(screen.getByTestId('coverage-privacy')).toHaveTextContent('it does not ask where you are');
  // Only cell centres: no coordinate finer than the cell grid appears on the page.
  // Checked per element: adjacent cells concatenate in body text ("×1.5" + "45°").
  for (const el of document.body.querySelectorAll('p, td, li, text')) expect(el.textContent).not.toMatch(/-?\d+\.\d{2,}°/);
});

it('says the rule is unavailable on a failed read, and shades no cell', async () => {
  answer = { status: 503, body: { error: { code: 'SCARCITY_UNAVAILABLE' } } };
  renderPage();
  expect(await screen.findByTestId('scarcity-unavailable')).toHaveTextContent('No rule is shown rather than a guessed one');
  expect(screen.getByText('Coverage is unavailable right now.')).toBeInTheDocument();
  expect(screen.queryByTestId('map-cell')).toBeNull();
});

const rowFor = (lat, lng) => screen.getByTestId(`scarcity-row-${lat}_${lng}`);

it('names the multiplier as today\'s, never as a promised payout for a new station', async () => {
  renderPage();
  await screen.findByTestId('scarcity-rule');
  expect(document.body.textContent).not.toMatch(/paid more|would be paid|next station .* paid/i);
  expect(screen.getByTestId('coverage-lede')).toHaveTextContent('today\'s multiplier for that cell');
  expect(screen.getByTestId('coverage-lede')).toHaveTextContent('not a promise of payout');
  const legend = screen.getByRole('list', { name: 'Legend' });
  expect(legend).toHaveTextContent('×1.5 today (fewer than 3 active registered stations)');
  expect(legend).toHaveTextContent('×1 today (3 or more)');
});

it('threshold edge: a cell one below the threshold loses the bonus with one more station', async () => {
  renderPage();
  await screen.findByTestId('scarcity-rule');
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
  await screen.findByTestId('scarcity-rule');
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
  for (const cell of screen.getAllByTestId('map-cell')) expect(cell).toHaveTextContent('×1 paid');
  expect(screen.getByTestId('scarcity-rule')).toHaveTextContent('not active until block 90,000');
});

it('active rule: no after-activation columns', async () => {
  renderPage();
  await screen.findByTestId('scarcity-rule');
  expect(screen.getAllByRole('columnheader').map(h => h.textContent)).toEqual(['Cell centre', 'Active stations', 'Today', 'With one more station']);
});

it('no cells yet: no promise that the next station is paid', async () => {
  answer = { status: 200, body: { ...BODY, zones: [] } };
  renderPage();
  expect(await screen.findByTestId('scarcity-empty')).toHaveTextContent('No cell has an active registered station yet');
  expect(screen.getByTestId('scarcity-empty')).not.toHaveTextContent(/would be paid/);
});

it('the coverage picture gets counts only, marks its example cell, and makes no second request', async () => {
  renderPage();
  const picture = await screen.findByRole('region', { name: 'Coverage gap' });
  const tiles = within(picture).getAllByRole('button', { name: /^Tile \d/ }).map(b => b.getAttribute('aria-label'));
  expect(tiles).toEqual(['Tile 1, 0 stations', 'Tile 2, 4 stations', 'Tile 3, 1 station', 'Tile 4, 2 stations', 'Tile 5, 3 stations']);
  expect(picture.outerHTML).not.toMatch(/-93|-91|-95|45°|Hilltop|station-1/);
  expect(screen.getByText(/Tile 1 is an example of an empty cell\./)).toBeInTheDocument();
  expect(picture).toHaveTextContent('This preview does not register a station or guarantee payment.');
  expect(coverageReads()).toHaveLength(1);
});

it('the coverage picture shows no tile when the counts cannot be read', async () => {
  answer = { status: 503, body: {} };
  renderPage();
  expect(await screen.findByText('Coverage counts unavailable.')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Coverage gap' })).toBeNull();
  expect(screen.queryByText(/Tile 1 is an example/)).toBeNull();
});
