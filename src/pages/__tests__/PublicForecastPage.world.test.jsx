/** @jest-environment jsdom */
/** The forecast outside the United States: asked once, only when the National Weather Service has none for the place. */
import React from 'react';
import { jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

globalThis.__VITE_ENV__ = { VITE_ENABLE_WORLD_FORECAST: 'true' };
const { default: PublicForecastPage } = await import('../PublicForecastPage');

const HOUR = 3_600_000;
const world = (more = {}) => {
  const start = Math.floor(Date.now() / (3 * HOUR)) * 3 * HOUR - 6 * HOUR;
  return {
    source: 'NOAA GFS', timeZone: 'Asia/Tokyo', credit: 'Forecast data: NOAA GFS', runTime: new Date(start).toISOString(), ageHours: 7, old: false, point: { distanceKm: 7.2, overWater: false },
    steps: Array.from({ length: 41 }, (_, i) => ({ validTime: new Date(start + i * 3 * HOUR).toISOString(), temperatureC: 12, windKmh: 14, windFromDegrees: 225, rainMm: i === 0 ? null : 0.5 })),
    ...more,
  };
};
let calls;
function answer(byPath) {
  calls = [];
  global.fetch = jest.fn(async input => {
    const url = new URL(String(input), 'https://test.invalid');
    calls.push(`${url.pathname}${url.search}`);
    const [status, body] = byPath(url.pathname);
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  });
}
const outsideUs = (status, body) => path => (path.includes('/weather/world/') ? [status, body] : [404, {}]);
async function search(lat = '35.68123', lon = '139.76712') {
  render(<PublicForecastPage />);
  fireEvent.change(screen.getByLabelText(/Latitude/), { target: { value: lat } });
  fireEvent.change(screen.getByLabelText(/Longitude/), { target: { value: lon } });
  fireEvent.click(screen.getByText('Get forecast'));
  await screen.findByTestId('forecast-cell');
}
afterEach(() => { cleanup(); jest.restoreAllMocks(); });

it('asks once for the rounded place and shows the forecast with its distance and credit', async () => {
  answer(outsideUs(200, world()));
  await search();
  const page = await screen.findByTestId('world-forecast');
  expect(calls).toHaveLength(4);
  expect(calls[3]).toBe('/api/weather/world/35.7,139.8');
  expect(page).toHaveTextContent('12°C');
  expect(page).toHaveTextContent('SW 14 km/h');
  expect(screen.getByTestId('world-point')).toHaveTextContent('The forecast point is about 7 km from the place you chose.');
  expect(page).toHaveTextContent('Forecast data: NOAA GFS, run of');
  expect(page).toHaveTextContent('NOAA does not run or endorse this page');
  expect(page).not.toHaveTextContent('hours old');
  expect(page).toHaveTextContent('endorse this page. Times are local time at this place (Asia/Tokyo). Snow is');
  expect(screen.getByTestId('public-forecast')).toHaveTextContent('and a 5-day model forecast for the rest of the world');
  expect(screen.queryByText(/No forecast is available/)).toBeNull();
});

it('says how old a late forecast is, and that the point is over water', async () => {
  answer(outsideUs(200, world({ old: true, ageHours: 21.4, point: { distanceKm: 13.4, overWater: true } })));
  await search();
  expect(await screen.findByText(/This forecast is 21 hours old/)).toBeInTheDocument();
  expect(screen.getByTestId('world-point')).toHaveTextContent('13 km from the place you chose, over water.');
});

it.each([[0, 'less than 1 km'], [0.9, 'less than 1 km'], [1, 'about 1 km']])('writes a distance of %s km as "%s"', async (distanceKm, text) => {
  answer(outsideUs(200, world({ point: { distanceKm, overWater: true } })));
  await search();
  expect(await screen.findByTestId('world-point')).toHaveTextContent(`The forecast point is ${text} from the place you chose, over water.`);
});

it('says nothing about current conditions, also when the server fails for them', async () => {
  answer(path => (path.includes('/weather/world/') ? [200, world()] : path.includes('/weather/current/') ? [500, {}] : [404, {}]));
  await search();
  await screen.findByTestId('world-forecast');
  expect(screen.getByTestId('public-forecast')).not.toHaveTextContent(/unavailable|current conditions(?!, the next 24 hours)/i);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(calls.filter(c => c.includes('/area-warnings/'))).toEqual([]);
});

it.each([
  ['too old or not there', 503, {}, /world forecast is not available right now/],
  ['an answer it cannot read', 200, { steps: 'x' }, /World forecast unavailable right now/],
  ['too many requests', 429, {}, /Too many forecast requests/],
])('%s', async (_name, status, body, text) => {
  answer(outsideUs(status, body));
  await search();
  expect((await screen.findAllByText(text)).length).toBeGreaterThan(0);
  expect(screen.queryByTestId('world-forecast')).toBeNull();
});

it('looks as before when the server has no world data', async () => {
  answer(outsideUs(404, {}));
  await search();
  expect(await screen.findByRole('region', { name: '7-day outlook' })).toHaveTextContent('No forecast is available for this location.');
  expect(screen.getByTestId('forecast-cell').parentElement).toHaveTextContent('NOAA / National Weather Service');
});

it('shows nothing of a forecast whose steps are all over', async () => {
  answer(outsideUs(200, world({ steps: world().steps.slice(0, 1) })));
  await search();
  expect(await screen.findByText(/too old to show right now/)).toBeInTheDocument();
});

it('does not ask when the National Weather Service has a forecast or is down', async () => {
  answer(path => (path.includes('/forecast/') ? [200, { forecast: { periods: [] } }] : [404, {}]));
  await search();
  cleanup();
  const first = calls;
  answer(() => [500, {}]);
  await search();
  expect([...first, ...calls].filter(c => c.includes('/world/'))).toEqual([]);
});
