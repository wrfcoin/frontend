import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { WeatherService } from '../weatherService';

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

    const rows = await new WeatherService(baseUrls).getRecentObservations('st_0123456789ab');
    expect(requested).toEqual(['https://api.test/stations/st_0123456789ab/observations']);
    expect(rows.map((r) => r.timestamp)).toEqual(['2026-12-11T11:55:00Z', '2026-12-11T11:50:00Z']);
    expect(rows[0]).toMatchObject({ commitId: 'ab'.repeat(32), height: 900 });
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
