import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { STATION_OBSERVATIONS_UNREADABLE, WeatherService } from '../weatherService';

const baseUrls = {
  api: 'https://api.test', weather: 'https://api.test', earnings: 'https://api.test',
  governance: 'https://api.test', wallet: 'https://api.test', compute: 'https://api.test', validator: 'https://api.test',
};
const json = (body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));

afterEach(() => { jest.restoreAllMocks(); });

describe('station report: recent observations read', () => {
  it('asks the bare observations path (the public edge admits only it and limit=1) and keeps every row', async () => {
    const requested: string[] = [];
    global.fetch = jest.fn(async (input: string | URL | Request) => {
      requested.push(String(input));
      return json({ observations: [
        { timestamp: '2026-12-11T11:55:00Z', temperatureC: 12.5, commitId: 'ab'.repeat(32), height: 900 },
        { timestamp: '2026-12-11T11:50:00Z', temperatureC: 12.4 },
      ], source: 'core4', order: 'descending-height' });
    }) as typeof fetch;

    const { rows } = await new WeatherService(baseUrls).getRecentObservations('st_0123456789ab');
    expect(requested).toEqual(['https://api.test/stations/st_0123456789ab/observations']);
    expect(rows.map((r) => r.timestamp)).toEqual(['2026-12-11T11:55:00Z', '2026-12-11T11:50:00Z']);
    expect(rows[0]).toMatchObject({ commitId: 'ab'.repeat(32), height: 900 });
  });

  it('keeps where each row came from: core4 rows are chain, backend-db rows are not', async () => {
    let body: unknown = { observations: [{ timestamp: '2026-12-11T11:55:00Z' }], source: 'core4' };
    global.fetch = jest.fn(async () => json(body)) as typeof fetch;
    const service = new WeatherService(baseUrls);
    expect((await service.getRecentObservations('st_0123456789ab')).rows[0].source).toBe('chain');
    body = { observations: [{ timestamp: '2026-12-11T11:55:00Z' }], source: 'backend-db', core4Unavailable: 'CORE4_UNREACHABLE' };
    expect((await service.getRecentObservations('st_0123456789ab')).rows[0].source).toBe('database');
    body = { observations: [{ timestamp: '2026-12-11T11:55:00Z' }] };
    expect((await service.getRecentObservations('st_0123456789ab')).rows[0].source).toBeUndefined();
  });

  it('drops a row with an unreadable time and keeps the rest of the window', async () => {
    global.fetch = jest.fn(async () => json({ observations: [
      { timestamp: '2026-12-11T11:55:00Z', temperatureC: 12.5 },
      { timestamp: null, temperatureC: 99 },
      { timestamp: 'not a time' },
      { temperatureC: 1 },
      { timestamp: '2026-12-11T11:45:00Z', temperatureC: 12.1 },
    ], source: 'core4' })) as typeof fetch;
    const { rows } = await new WeatherService(baseUrls).getRecentObservations('st_0123456789ab');
    expect(rows.map((r) => [r.timestamp, r.temperatureC])).toEqual([
      ['2026-12-11T11:55:00Z', 12.5],
      ['2026-12-11T11:45:00Z', 12.1],
    ]);
  });

  it('tells a window with no readable time apart from an empty one', async () => {
    let body: unknown = { observations: [{ timestamp: null }, { timestamp: 'nope' }], source: 'core4' };
    global.fetch = jest.fn(async () => json(body)) as typeof fetch;
    const service = new WeatherService(baseUrls);
    await expect(service.getRecentObservations('st_0123456789ab')).rejects.toThrow(STATION_OBSERVATIONS_UNREADABLE);
    body = { observations: [], source: 'core4' };
    await expect(service.getRecentObservations('st_0123456789ab')).resolves.toEqual({ rows: [], dropped: 0, partial: false });
  });

  it('a missing or malformed observations list is unreadable, not "no readings"', async () => {
    let body: unknown = {};
    global.fetch = jest.fn(async () => json(body)) as typeof fetch;
    const service = new WeatherService(baseUrls);
    for (const bad of [{ source: 'core4' }, { observations: null, source: 'core4' }, { observations: {}, source: 'core4' }, { observations: 'x' }]) {
      body = bad;
      await expect(service.getRecentObservations('st_0123456789ab')).rejects.toThrow(STATION_OBSERVATIONS_UNREADABLE);
    }
    body = { observations: [], source: 'core4' };
    await expect(service.getRecentObservations('st_0123456789ab')).resolves.toEqual({ rows: [], dropped: 0, partial: false });
  });

  it('marks any cut-short scan as partial, with or without rows', async () => {
    let body: unknown = { observations: [], source: 'core4', tail: { fromHeight: 100, toHeight: 164, complete: false } };
    global.fetch = jest.fn(async () => json(body)) as typeof fetch;
    const service = new WeatherService(baseUrls);
    expect(await service.getRecentObservations('st_0123456789ab')).toEqual({ rows: [], dropped: 0, partial: true });
    body = { observations: [{ timestamp: '2026-12-11T11:55:00Z' }], source: 'core4', tail: { complete: false } };
    const partial = await service.getRecentObservations('st_0123456789ab');
    expect(partial.partial).toBe(true);
    expect(partial.rows).toHaveLength(1);
    body = { observations: [{ timestamp: '2026-12-11T11:55:00Z' }], source: 'core4', tail: { complete: true } };
    expect((await service.getRecentObservations('st_0123456789ab')).partial).toBe(false);
    // No tail block (the database fallback): nothing says the scan was cut short.
    body = { observations: [{ timestamp: '2026-12-11T11:55:00Z' }], source: 'backend-db' };
    expect((await service.getRecentObservations('st_0123456789ab')).partial).toBe(false);
  });

  it('reports rows dropped for an unreadable time as their own signal, apart from a cut-short scan', async () => {
    global.fetch = jest.fn(async () => json({ observations: [
      { timestamp: null, temperatureC: 30 },
      { timestamp: '2026-12-11T11:50:00Z', temperatureC: 12 },
      { timestamp: '2026-12-11T11:40:00Z', temperatureC: 11 },
    ], source: 'core4', tail: { complete: true } })) as typeof fetch;
    const win = await new WeatherService(baseUrls).getRecentObservations('st_0123456789ab');
    // The scan itself was complete: `partial` stays false, `dropped` says what was left out.
    expect(win).toMatchObject({ dropped: 1, partial: false });
    expect(win.rows).toHaveLength(2);
  });

  it('the one-row read still fails on an unreadable time, as before', async () => {
    global.fetch = jest.fn(async () => json({ observations: [{ timestamp: null, temperatureC: 1 }], source: 'core4' })) as typeof fetch;
    await expect(new WeatherService(baseUrls).getLatestObservations('st_0123456789ab')).rejects.toThrow(/timestamp is unavailable/);
  });

  it('keeps the one-row read for every other caller', async () => {
    const requested: string[] = [];
    global.fetch = jest.fn(async (input: string | URL | Request) => {
      requested.push(String(input));
      return json({ observations: [], source: 'core4' });
    }) as typeof fetch;
    await new WeatherService(baseUrls).getLatestObservations('st_0123456789ab');
    expect(requested).toEqual(['https://api.test/stations/st_0123456789ab/observations?limit=1']);
  });
});

describe('station uptime read', () => {
  it('asks the bare alias path and reads the counts', async () => {
    const { StationCompareService } = await import('../stationCompareService');
    const requested: string[] = [];
    global.fetch = jest.fn(async (input: string | URL | Request) => {
      requested.push(String(input));
      return json({ status: 'no_samples', windows: [], note: 'x', source: 'backend-sampler' });
    }) as typeof fetch;
    const view = await new StationCompareService(baseUrls).getStationUptime('st_0123456789ab');
    expect(requested).toEqual(['https://api.test/stations/st_0123456789ab/uptime']);
    expect(view).toEqual({ status: 'no_samples' });
  });
});
