/** @jest-environment jsdom */
/**
 * Epic 21 item 2: the station page opens with a station report. Real StationReportPage, real hooks and
 * services, public read-only build; only fetch is faked. The page asks the bare observations read (the
 * newest readings) once per poll instead of the one-row read, and never the earnings read.
 */
import React, { Suspense } from 'react';
import '@testing-library/jest-dom';
import { act, cleanup, configure, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, jest } from '@jest/globals';

// Several tests render the whole page more than once. Under a full parallel test run a 1 s wait is too
// tight, so every wait here gets 5 s and every test 30 s.
configure({ asyncUtilTimeout: 5_000 });
jest.setTimeout(30_000);

const featureFlags = { publicReadonly: true, fullStudio: false };
await jest.unstable_mockModule('../../../config/features', () => ({ FEATURES: featureFlags, default: featureFlags }));
await jest.unstable_mockModule('react-chartjs-2', () => ({ Line: () => null, Bar: () => null }));
const { default: StationReportPage } = await import('../StationReportPage');

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
let requests: string[] = [];

function installBackend(extraRows: Array<Record<string, unknown>> = [], compare: { status: number; body: unknown } | null = null, observationsBody: unknown = null, uptime: { status: number; body: unknown } | null = null) {
  requests = [];
  // Fixed when installed, so every poll returns the same rows (as a station that sends nothing new does).
  // One base time for all rows, so the gaps between them are exact.
  const t0 = Date.now();
  const rows = [...extraRows, ...[5, 10, 15, 50].map((m) => ({ timestamp: new Date(t0 - m * 60_000).toISOString(), temperatureC: 10 }))];
  global.fetch = jest.fn(async (input: Parameters<typeof fetch>[0]) => {
    const url = new URL(String(input), 'https://test.invalid');
    requests.push(url.pathname + url.search);
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (url.pathname === '/api/weather/stations') {
      return json(200, { stations: [{ id: 'st_0123456789ab', name: 'Fixture station', status: 'active' }], total: 1, hasMore: false, nextCursor: null });
    }
    if (url.pathname === '/api/stations/st_0123456789ab/observations') {
      // Only the bare read gets the window; a limit=1 read would get one row.
      if (observationsBody) return json(200, observationsBody);
      return json(200, { observations: url.search === '' ? rows : rows.slice(0, 1), source: 'core4' });
    }
    if (compare && url.pathname === '/api/stations/st_0123456789ab/compare') return json(compare.status, compare.body);
    if (uptime && url.pathname === '/api/stations/st_0123456789ab/uptime') return json(uptime.status, uptime.body);
    if (url.pathname === '/api/stations/st_0123456789ab/reward-trail') {
      return json(200, { readings: [], window: { readings: 0, complete: true, scope: 'recent-observations' }, amountUnits: { denomination: 'WRF', baseUnitDecimals: 8 }, source: 'core4' });
    }
    return json(404, { error: { code: 'NOT_FOUND' } });
  }) as typeof fetch;
}

afterEach(() => { cleanup(); jest.restoreAllMocks(); });

describe('station report summary on the station page', () => {
  it('reads the newest readings with the bare read and sums them up', async () => {
    installBackend();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(React.createElement(QueryClientProvider, { client },
      React.createElement(MemoryRouter, { initialEntries: ['/weather/station/st_0123456789ab'] },
        React.createElement(Suspense, { fallback: null },
          React.createElement(Routes, null,
            React.createElement(Route, { path: '/weather/station/:stationId', element: React.createElement(StationReportPage) }))))));
    await screen.findByText('Fixture station');
    await waitFor(() => expect(screen.getByTestId('station-report-reporting')).toHaveTextContent(/Recent reporting4 readings on chain/));
    expect(screen.getByTestId('station-report-reporting')).toHaveTextContent('longest gap between readings 35 min');
    const observationReads = requests.filter((r) => r.startsWith('/api/stations/st_0123456789ab/observations'));
    expect(observationReads.length).toBeGreaterThan(0);
    expect(new Set(observationReads)).toEqual(new Set(['/api/stations/st_0123456789ab/observations']));
    expect(requests.some((r) => r.includes('/earnings'))).toBe(false);
  });

  it('uses no future-stamped reading anywhere on the page: not the latest values, not the proof link', async () => {
    // An hour ahead of the clock, with its own temperature and a chain commit id.
    installBackend([{ timestamp: ago(-60), temperatureC: 40, commitId: 'ab'.repeat(32), height: 999 }]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(React.createElement(QueryClientProvider, { client },
      React.createElement(MemoryRouter, { initialEntries: ['/weather/station/st_0123456789ab'] },
        React.createElement(Suspense, { fallback: null },
          React.createElement(Routes, null,
            React.createElement(Route, { path: '/weather/station/:stationId', element: React.createElement(StationReportPage) }))))));
    await screen.findByText('Fixture station');
    await waitFor(() => expect(screen.getByTestId('station-report-reporting')).toHaveTextContent(/4 readings on chain/));
    expect(screen.getByTestId('station-report-reporting')).toHaveTextContent('1 reading with a time in the future left out.');
    // 10 °C = 50.0 °F from the past rows; the future row's 40 °C (104.0 °F) is not the latest reading.
    expect(screen.getByText('50.0°F')).toBeInTheDocument();
    expect(screen.queryByText('104.0°F')).toBeNull();
    expect(screen.queryByTestId('station-latest-proof-link')).toBeNull();
  });

  it('the page and the summary leave out the same future readings as the clock moves on', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    try {
      // 6 min ahead: left out now (skew is 5 min); inside the skew once the clock has moved 2 min.
      installBackend([{ timestamp: ago(-6), temperatureC: 20 }]);
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(React.createElement(QueryClientProvider, { client },
        React.createElement(MemoryRouter, { initialEntries: ['/weather/station/st_0123456789ab'] },
          React.createElement(Suspense, { fallback: null },
            React.createElement(Routes, null,
              React.createElement(Route, { path: '/weather/station/:stationId', element: React.createElement(StationReportPage) }))))));
      await screen.findByText('Fixture station');
      await waitFor(() => expect(screen.getByTestId('station-report-reporting')).toHaveTextContent(/4 readings on chain/));
      expect(screen.getByText('50.0°F')).toBeInTheDocument();
      // Same rows on every poll; only the clock moves.
      await act(async () => { jest.advanceTimersByTime(2 * 60_000); });
      await waitFor(() => expect(screen.getByTestId('station-report-reporting')).toHaveTextContent(/5 readings on chain/));
      expect(screen.getByTestId('station-report-reporting').textContent).not.toMatch(/future/);
      // The page agrees: the 20 °C reading is now the latest one.
      expect(screen.getByText('68.0°F')).toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it('names the neighbours comparison only when the compare card really has one', async () => {
    const nowS = Math.floor(Date.now() / 1000);
    const ok = { status: 'ok', observedAt: nowS - 300, nearby: { stations: 3, radiusKm: 100, reason: null },
      nws: { stationIdentifier: 'KAAA', observedAt: nowS - 900, reason: null },
      variables: [{ variable: 'temperature_c', mine: 10, closeWithin: 1.5, nearby: { stations: 3, median: 10.2, lowest: 9.8, highest: 10.6, difference: -0.2, agreement: 'close' }, nws: { value: 10.1, difference: -0.1, agreement: 'close' } }],
      notCompared: [], source: 'core4+nws' };
    const cases: Array<[string, { status: number; body: unknown }, boolean | 'nearby' | 'nws']> = [
      ['server error', { status: 503, body: { error: { code: 'COMPARE_UNAVAILABLE' } } }, false],
      ['no recent reading', { status: 200, body: { status: 'no_recent_reading', reason: 'nothing recent' } }, false],
      // status ok but no reference at all (StationCompareCard.test.tsx "shows the reason when a reference is missing").
      ['ok with nothing to compare', { status: 200, body: { ...ok,
        nearby: { stations: 0, radiusKm: 100, reason: 'Not enough nearby stations: a nearby comparison needs at least 3 other stations within 100 km with a reading from about the same time.' },
        nws: { stationIdentifier: null, observedAt: null, reason: 'The National Weather Service did not answer for this area (it covers the US only).' },
        variables: [{ variable: 'temperature_c', mine: 25, closeWithin: 1.5, nearby: null, nws: null }] } }, false],
      ['a real comparison', { status: 200, body: ok }, true],
      // Only one kind of reference: the line names that one only.
      ['nearby only', { status: 200, body: { ...ok, nws: { stationIdentifier: null, observedAt: null, reason: 'No NWS observation for this area.' },
        variables: [{ ...ok.variables[0], nws: null }] } }, 'nearby'],
      ['NWS only', { status: 200, body: { ...ok, nearby: { stations: 0, radiusKm: 100, reason: 'Not enough nearby stations.' },
        variables: [{ ...ok.variables[0], nearby: null }] } }, 'nws'],
    ];
    for (const [, compare, shown] of cases) {
      installBackend([], compare);
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(React.createElement(QueryClientProvider, { client },
        React.createElement(MemoryRouter, { initialEntries: ['/weather/station/st_0123456789ab'] },
          React.createElement(Suspense, { fallback: null },
            React.createElement(Routes, null,
              React.createElement(Route, { path: '/weather/station/:stationId', element: React.createElement(StationReportPage) }))))));
      await screen.findByText('Fixture station');
      await waitFor(() => expect(requests.some((r) => r.endsWith('/compare'))).toBe(true));
      await waitFor(() => expect(screen.getByTestId('station-compare')).toBeInTheDocument());
      if (shown) await waitFor(() => expect(screen.getByTestId('station-report-neighbours')).toBeInTheDocument());
      else expect(screen.queryByTestId('station-report-neighbours')).toBeNull();
      const line = screen.queryByTestId('station-report-neighbours')?.textContent ?? '';
      if (shown === 'nearby') {
        expect(line).toContain('Compared with nearby stations: see');
        expect(line).not.toMatch(/Weather Service/);
      }
      if (shown === 'nws') {
        expect(line).toContain('Compared with the nearest National Weather Service observation: see');
        expect(line).not.toMatch(/nearby stations/);
      }
      if (shown === true) expect(line).toContain('nearby stations and the nearest National Weather Service observation');
      // The summary and the compare card agree: the line is there exactly when the card has something to compare.
      const nothing = screen.queryByTestId('station-compare-headline')?.textContent?.startsWith('Nothing to compare') ?? false;
      if (screen.queryByTestId('station-compare-headline')) expect(nothing).toBe(!shown);
      cleanup();
    }
  });

  it('says the scan was partial when the backend cut its scan short, and still shows what it found', async () => {
    const nowS = Math.floor(Date.now() / 1000);
    const compareOk = { status: 'ok', observedAt: nowS - 300, nearby: { stations: 3, radiusKm: 100, reason: null },
      nws: { stationIdentifier: 'KAAA', observedAt: nowS - 900, reason: null },
      variables: [{ variable: 'temperature_c', mine: 10, closeWithin: 1.5, nearby: { stations: 3, median: 10.2, lowest: 9.8, highest: 10.6, difference: -0.2, agreement: 'close' }, nws: { value: 10.1, difference: -0.1, agreement: 'close' } }],
      notCompared: [], source: 'core4+nws' };
    // One base time for both readings, so their gap is exactly 20 min (two ago() calls can differ by a ms).
    const t0 = Date.now();
    installBackend([], { status: 200, body: compareOk }, { observations: [{ timestamp: new Date(t0 - 5 * 60_000).toISOString(), temperatureC: 10, humidityPct: 60 }, { timestamp: new Date(t0 - 25 * 60_000).toISOString(), temperatureC: 11 }], source: 'core4', tail: { fromHeight: 100, toHeight: 164, complete: false } });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(React.createElement(QueryClientProvider, { client },
      React.createElement(MemoryRouter, { initialEntries: ['/weather/station/st_0123456789ab'] },
        React.createElement(Suspense, { fallback: null },
          React.createElement(Routes, null,
            React.createElement(Route, { path: '/weather/station/:stationId', element: React.createElement(StationReportPage) }))))));
    await screen.findByText('Fixture station');
    await waitFor(() => expect(screen.getByTestId('station-report-reporting')).toHaveTextContent('Partial scan of recent blocks: the newest readings may be missing. Found 2 readings on chain; longest gap between them 20 min.'));
    expect(screen.getByTestId('station-report-reporting').textContent).not.toMatch(/ ago|in the last/);
    // The rows still feed the page: the latest values are shown (the compare card may show the same value).
    expect(screen.getAllByText('50.0°F').length).toBeGreaterThan(0);
    // No part of the page calls a reading the newest while the scan is partial.
    await waitFor(() => expect(screen.getByTestId('station-compare-headline')).toBeInTheDocument());
    expect(screen.getByText(/Latest reading found:/)).toBeInTheDocument();
    expect(screen.getByText(/Calculated from the latest reading found/)).toBeInTheDocument();
    expect(screen.getByTestId('station-reward-trail')).toHaveTextContent('recent readings found');
    const page = document.body.textContent ?? '';
    expect(page.replace('the newest readings may be missing', '')).not.toMatch(/[Nn]ewest/);
  });

  it('polls the reward trail and the comparison as often as the readings, so the page moves together', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    try {
      installBackend();
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(React.createElement(QueryClientProvider, { client },
        React.createElement(MemoryRouter, { initialEntries: ['/weather/station/st_0123456789ab'] },
          React.createElement(Suspense, { fallback: null },
            React.createElement(Routes, null,
              React.createElement(Route, { path: '/weather/station/:stationId', element: React.createElement(StationReportPage) }))))));
      await screen.findByText('Fixture station');
      const trailReads = () => requests.filter((r) => r === '/api/stations/st_0123456789ab/reward-trail').length;
      const obsReads = () => requests.filter((r) => r === '/api/stations/st_0123456789ab/observations').length;
      const compareReads = () => requests.filter((r) => r === '/api/stations/st_0123456789ab/compare').length;
      await waitFor(() => expect(trailReads()).toBeGreaterThanOrEqual(1));
      const before = trailReads();
      for (let i = 0; i < 2; i += 1) await act(async () => { jest.advanceTimersByTime(30_000); });
      // Two more polls at least, and the three reads settle at the same count (compared once all are in).
      await waitFor(() => expect(trailReads()).toBeGreaterThanOrEqual(before + 2));
      await waitFor(() => {
        expect(trailReads()).toBe(obsReads());
        // The comparison polls with them too.
        expect(compareReads()).toBe(obsReads());
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps the partial flag with the cached rows when a later refresh fails', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    try {
      installBackend();
      // First answer: a cut-short scan with one reading. Every later answer: a server error.
      let calls = 0;
      const base = global.fetch;
      global.fetch = jest.fn(async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const url = new URL(String(input), 'https://test.invalid');
        if (url.pathname === '/api/stations/st_0123456789ab/observations') {
          requests.push(url.pathname + url.search);
          calls += 1;
          if (calls === 1) {
            return new Response(JSON.stringify({ observations: [{ timestamp: ago(5), temperatureC: 10, humidityPct: 60 }], source: 'core4', tail: { complete: false } }), { status: 200, headers: { 'content-type': 'application/json' } });
          }
          return new Response(JSON.stringify({ error: { code: 'STATION_DATA_UNAVAILABLE' } }), { status: 503, headers: { 'content-type': 'application/json' } });
        }
        return base(input, init);
      }) as typeof fetch;
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(React.createElement(QueryClientProvider, { client },
        React.createElement(MemoryRouter, { initialEntries: ['/weather/station/st_0123456789ab'] },
          React.createElement(Suspense, { fallback: null },
            React.createElement(Routes, null,
              React.createElement(Route, { path: '/weather/station/:stationId', element: React.createElement(StationReportPage) }))))));
      await screen.findByText('Fixture station');
      await waitFor(() => expect(screen.getByText(/Latest reading found:/)).toBeInTheDocument());
      // The next poll and its retries all fail.
      // (One poll plus the hook's 3 retries with backoff; step the clock until the read has failed for good.)
      for (let i = 0; i < 30 && !(screen.getByTestId('station-report-reporting').textContent ?? '').includes('cannot be read'); i += 1) {
        await act(async () => { jest.advanceTimersByTime(5_000); });
      }
      expect(calls).toBeGreaterThanOrEqual(2);
      expect(screen.getByTestId('station-report-reporting')).toHaveTextContent('Recent readings cannot be read right now.');
      // The cached reading is still shown, and still not called the newest.
      expect(screen.getByText(/Latest reading found:/)).toBeInTheDocument();
      expect(screen.getByText(/Calculated from the latest reading found/)).toBeInTheDocument();
      expect(screen.queryByText(/Last update:/)).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  }, 30_000);

  it('says "No reading found in this scan" in the header, never the station metadata time, when the scan holds no reading', async () => {
    for (const observationsBody of [
      { observations: [], source: 'core4', tail: { complete: false } },
      { observations: [], source: 'core4', tail: { complete: true } },
    ]) {
      installBackend([], null, observationsBody);
      // The station list carries a metadata time; it must not be shown as a reading.
      const base = global.fetch;
      global.fetch = jest.fn(async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        const url = new URL(String(input), 'https://test.invalid');
        if (url.pathname === '/api/weather/stations') {
          return new Response(JSON.stringify({ stations: [{ id: 'st_0123456789ab', name: 'Fixture station', status: 'active', lastDataUpdate: ago(120) }], total: 1, hasMore: false, nextCursor: null }), { status: 200, headers: { 'content-type': 'application/json' } });
        }
        return base(input, init);
      }) as typeof fetch;
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(React.createElement(QueryClientProvider, { client },
        React.createElement(MemoryRouter, { initialEntries: ['/weather/station/st_0123456789ab'] },
          React.createElement(Suspense, { fallback: null },
            React.createElement(Routes, null,
              React.createElement(Route, { path: '/weather/station/:stationId', element: React.createElement(StationReportPage) }))))));
      await screen.findByText('Fixture station');
      await waitFor(() => expect(screen.getByText('No reading found in this scan')).toBeInTheDocument());
      expect(screen.queryByText(/Last update:|Latest reading found:/)).toBeNull();
      cleanup();
    }
  });

  it('applies the future rule to the compared reading: no neighbours line, and the card never calls it the newest', async () => {
    const nowS = Math.floor(Date.now() / 1000);
    const futureCompare = { status: 'ok', observedAt: nowS + 3600, nearby: { stations: 3, radiusKm: 100, reason: null },
      nws: { stationIdentifier: 'KAAA', observedAt: nowS - 900, reason: null },
      variables: [{ variable: 'temperature_c', mine: 10, closeWithin: 1.5, nearby: { stations: 3, median: 10.2, lowest: 9.8, highest: 10.6, difference: -0.2, agreement: 'close' }, nws: { value: 10.1, difference: -0.1, agreement: 'close' } }],
      notCompared: [], source: 'core4+nws' };
    installBackend([], { status: 200, body: futureCompare });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(React.createElement(QueryClientProvider, { client },
      React.createElement(MemoryRouter, { initialEntries: ['/weather/station/st_0123456789ab'] },
        React.createElement(Suspense, { fallback: null },
          React.createElement(Routes, null,
            React.createElement(Route, { path: '/weather/station/:stationId', element: React.createElement(StationReportPage) }))))));
    await screen.findByText('Fixture station');
    await waitFor(() => expect(screen.getByTestId('station-compare')).toHaveTextContent('Reading compared, with a time in the future'));
    expect(screen.queryByTestId('station-report-neighbours')).toBeNull();
    expect(screen.getByTestId('station-compare').textContent).not.toMatch(/[Nn]ewest/);
  });

  it('does not crash on a compare answer whose time is out of a Date\'s range', async () => {
    const nowS = Math.floor(Date.now() / 1000);
    // Past a Date's limit (8.64e12 s) but still a safe integer, so the API client passes it through.
    const badTime = { status: 'ok', observedAt: 9e13, nearby: { stations: 3, radiusKm: 100, reason: null },
      nws: { stationIdentifier: 'KAAA', observedAt: nowS - 900, reason: null },
      variables: [{ variable: 'temperature_c', mine: 10, closeWithin: 1.5, nearby: { stations: 3, median: 10.2, lowest: 9.8, highest: 10.6, difference: -0.2, agreement: 'close' }, nws: { value: 10.1, difference: -0.1, agreement: 'close' } }],
      notCompared: [], source: 'core4+nws' };
    installBackend([], { status: 200, body: badTime });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(React.createElement(QueryClientProvider, { client },
      React.createElement(MemoryRouter, { initialEntries: ['/weather/station/st_0123456789ab'] },
        React.createElement(Suspense, { fallback: null },
          React.createElement(Routes, null,
            React.createElement(Route, { path: '/weather/station/:stationId', element: React.createElement(StationReportPage) }))))));
    await screen.findByText('Fixture station');
    await waitFor(() => expect(screen.getByTestId('station-compare')).toHaveTextContent('Reading compared.'));
    // The page is still there, and the summary still renders.
    expect(screen.getByTestId('station-report-summary')).toBeInTheDocument();
  });

  it('the compare card never says "newest", even when the readings scan is complete', async () => {
    const nowS = Math.floor(Date.now() / 1000);
    const ok = { status: 'ok', observedAt: nowS - 300, nearby: { stations: 3, radiusKm: 100, reason: null },
      nws: { stationIdentifier: 'KAAA', observedAt: nowS - 900, reason: null },
      variables: [{ variable: 'temperature_c', mine: 10, closeWithin: 1.5, nearby: { stations: 3, median: 10.2, lowest: 9.8, highest: 10.6, difference: -0.2, agreement: 'close' }, nws: { value: 10.1, difference: -0.1, agreement: 'close' } }],
      notCompared: [], source: 'core4+nws' };
    installBackend([], { status: 200, body: ok });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(React.createElement(QueryClientProvider, { client },
      React.createElement(MemoryRouter, { initialEntries: ['/weather/station/st_0123456789ab'] },
        React.createElement(Suspense, { fallback: null },
          React.createElement(Routes, null,
            React.createElement(Route, { path: '/weather/station/:stationId', element: React.createElement(StationReportPage) }))))));
    await screen.findByText('Fixture station');
    await waitFor(() => expect(screen.getByTestId('station-compare')).toHaveTextContent('Reading compared:'));
    expect(screen.getByTestId('station-compare').textContent).not.toMatch(/[Nn]ewest/);
  });

  it('shows uptime when the backend publishes it, and the "not shown yet" line when it is off (404)', async () => {
    const w = (days: number, sampled: number, seen: number) => ({ days, hoursSampled: sampled, hoursWithReading: seen, hoursWithoutReading: sampled - seen, hoursNotSampled: days * 24 - sampled });
    const cases: Array<[{ status: number; body: unknown }, string, string]> = [
      [{ status: 404, body: { error: { code: 'NOT_FOUND', message: 'not found' } } }, 'station-report-limits', 'Uptime and missing hours over 7 or 30 days'],
      [{ status: 200, body: { status: 'no_samples', windows: [w(7, 0, 0), w(30, 0, 0)], note: 'x', source: 'backend-sampler' } }, 'station-report-uptime', 'Not enough hourly checks'],
      [{ status: 200, body: { status: 'ok', windows: [w(7, 160, 150), w(30, 700, 650)], note: 'x', source: 'backend-sampler' } }, 'station-report-uptime', '7 days: 150 of 160 checked hours had a reading'],
    ];
    for (const [uptime, testId, text] of cases) {
      installBackend([], null, null, uptime);
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(React.createElement(QueryClientProvider, { client },
        React.createElement(MemoryRouter, { initialEntries: ['/weather/station/st_0123456789ab'] },
          React.createElement(Suspense, { fallback: null },
            React.createElement(Routes, null,
              React.createElement(Route, { path: '/weather/station/:stationId', element: React.createElement(StationReportPage) }))))));
      await screen.findByText('Fixture station');
      // Wait for the uptime read itself to settle (not loading), so the "not shown yet" line on a 404 is the
      // answer to the 404 and not just the loading state.
      await waitFor(() => {
        const state = client.getQueryState(['weather', 'uptime', 'st_0123456789ab']);
        expect(state?.fetchStatus).toBe('idle');
        expect(state?.status).toBe(uptime.status === 404 ? 'error' : 'success');
      });
      expect(screen.getByTestId(testId)).toHaveTextContent(text);
      // A 404 (switch off) is an answer: asked once, never retried.
      expect(requests.filter((r) => r === '/api/stations/st_0123456789ab/uptime')).toHaveLength(1);
      cleanup();
    }
  });

  it('asks the uptime read at most twice for a server error that does not go away', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    try {
      installBackend([], null, null, { status: 503, body: { error: { code: 'STATION_DATA_UNAVAILABLE' } } });
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(React.createElement(QueryClientProvider, { client },
        React.createElement(MemoryRouter, { initialEntries: ['/weather/station/st_0123456789ab'] },
          React.createElement(Suspense, { fallback: null },
            React.createElement(Routes, null,
              React.createElement(Route, { path: '/weather/station/:stationId', element: React.createElement(StationReportPage) }))))));
      await screen.findByText('Fixture station');
      // Let every retry delay (client and query) run out, well past any backoff.
      for (let i = 0; i < 12; i += 1) await act(async () => { jest.advanceTimersByTime(5_000); });
      await waitFor(() => expect(client.getQueryState(['weather', 'uptime', 'st_0123456789ab'])?.status).toBe('error'));
      const uptimeReads = requests.filter((r) => r === '/api/stations/st_0123456789ab/uptime').length;
      expect(uptimeReads).toBeGreaterThanOrEqual(1);
      expect(uptimeReads).toBeLessThanOrEqual(3);
      expect(uptimeReads).toBe(2);
      expect(screen.getByTestId('station-report-limits')).toBeInTheDocument();
    } finally {
      jest.useRealTimers();
    }
  });

  it('says rows were left out (not "partial scan") when the newest row has an unreadable time, and claims no newest', async () => {
    const t0 = Date.now();
    const rows = [
      { timestamp: 'not a time', temperatureC: 30 },
      { timestamp: new Date(t0 - 10 * 60_000).toISOString(), temperatureC: 10, humidityPct: 60 },
      { timestamp: new Date(t0 - 30 * 60_000).toISOString(), temperatureC: 11 },
    ];
    // A complete chain scan, and the backend's database fallback (no tail block): neither is a partial scan.
    for (const observationsBody of [{ observations: rows, source: 'core4', tail: { complete: true } }, { observations: rows, source: 'backend-db' }]) {
      installBackend([], null, observationsBody);
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(React.createElement(QueryClientProvider, { client },
        React.createElement(MemoryRouter, { initialEntries: ['/weather/station/st_0123456789ab'] },
          React.createElement(Suspense, { fallback: null },
            React.createElement(Routes, null,
              React.createElement(Route, { path: '/weather/station/:stationId', element: React.createElement(StationReportPage) }))))));
      await screen.findByText('Fixture station');
      await waitFor(() => expect(screen.getByTestId('station-report-reporting')).toHaveTextContent('1 reading with an unreadable time was left out. Found 2 readings'));
      const line = screen.getByTestId('station-report-reporting').textContent ?? '';
      expect(line).not.toMatch(/Partial scan|newest \d| ago|in the last/);
      expect(screen.getByText(/Latest reading found:/)).toBeInTheDocument();
      expect(screen.queryByText(/Last update:/)).toBeNull();
      cleanup();
    }
  });
});
