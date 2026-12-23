/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

const features = { myStations: true };
await jest.unstable_mockModule('../../config/features', () => ({ default: features, FEATURES: features }));
const { StationRegisterAttempt, StationUnclearError, stationAnswerUnclear, SECOND_LOOK_MS, STATION_LIKELY_DONE_MESSAGE, STATION_UNCLEAR_MESSAGE, STATION_UNCLEAR_NO_LIST_MESSAGE } =
  await import('../stationRegisterAttempt');

const row = (n: number, name: string) => ({ alias: `st_${String(n).padStart(12, '0')}`, name, status: null, lastReadingAt: null });
const list = (...stations: ReturnType<typeof row>[]) => ({ stations, truncated: false, passkeyLater: false, dropped: 0 });
const request = { name: 'Garden', latitude: 1, longitude: 2, provider: 'davis' } as any;
const reply = (status: number, message = 'x') => Object.assign(new Error(message), { status });
const lost = () => reply(0, 'Request timed out');
const taken = () => reply(409, 'MAC_TAKEN');

const register = jest.fn<(r: unknown) => Promise<any>>();
const mine = jest.fn<() => Promise<any>>();
const attempt = () => new StationRegisterAttempt({ registerStation: register, getMyStations: mine });
/** Runs `p` past the second look. */
const settle = async <T>(p: Promise<T>) => { const q = p.catch(e => e); await jest.advanceTimersByTimeAsync(SECOND_LOOK_MS); return q; };
beforeEach(() => { jest.useFakeTimers(); features.myStations = true; register.mockReset(); mine.mockReset(); });
afterEach(() => { jest.useRealTimers(); });

describe('registering a station when the answer gets lost', () => {
  it('a normal answer is passed on', async () => {
    mine.mockResolvedValue(list()); register.mockResolvedValue({ stationId: 'pws-1' });
    expect(await settle(attempt().submit(request))).toEqual({ kind: 'registered', result: { stationId: 'pws-1' } });
  });

  it('lost answer, station new on the list: found, and sent only once', async () => {
    mine.mockResolvedValueOnce(list(row(1, 'Old'))).mockResolvedValue(list(row(1, 'Old'), row(2, 'Garden'))); register.mockRejectedValue(lost());
    expect(await settle(attempt().submit(request))).toEqual({ kind: 'found', name: 'Garden' });
    expect(register).toHaveBeenCalledTimes(1);
  });

  it('a slow server: the second look finds it', async () => {
    mine.mockResolvedValueOnce(list()).mockResolvedValueOnce(list()).mockResolvedValue(list(row(2, 'Garden'))); register.mockRejectedValue(reply(502));
    expect(await settle(attempt().submit(request))).toEqual({ kind: 'found', name: 'Garden' });
  });

  it('an older station with the same name is not taken for the new one', async () => {
    mine.mockResolvedValue(list(row(1, 'Garden'))); register.mockRejectedValue(lost());
    const e = await settle(attempt().submit(request));
    expect(e).toBeInstanceOf(StationUnclearError);
    expect((e as Error).message).toBe(STATION_UNCLEAR_MESSAGE);
  });

  it('trying again looks at the list before it sends anything', async () => {
    mine.mockResolvedValue(list()); register.mockRejectedValue(lost());
    const a = attempt(); await settle(a.submit(request));
    mine.mockResolvedValue(list(row(2, 'Garden')));
    expect(await settle(a.submit(request))).toEqual({ kind: 'found', name: 'Garden' });
    expect(register).toHaveBeenCalledTimes(1);
  });

  it('trying again when it is not on the list sends it again', async () => {
    mine.mockResolvedValue(list()); register.mockRejectedValueOnce(lost()).mockResolvedValue({ stationId: 'pws-1' });
    const a = attempt(); await settle(a.submit(request));
    expect(await settle(a.submit(request))).toMatchObject({ kind: 'registered' });
  });

  it.each([['switched off', () => { features.myStations = false; }], ['unreadable', () => { mine.mockRejectedValue(reply(503)); }]])('list %s: never claims it was found', async (_n, setup) => {
    setup(); register.mockRejectedValueOnce(lost()).mockRejectedValueOnce(taken());
    const a = attempt();
    expect(((await settle(a.submit(request))) as Error).message).toBe(STATION_UNCLEAR_NO_LIST_MESSAGE);
    // The device is then reported as taken: that was most likely the first try.
    expect(await settle(a.submit(request))).toMatchObject({ likelyDone: true, message: STATION_LIKELY_DONE_MESSAGE });
    if (!features.myStations) expect(mine).not.toHaveBeenCalled();
  });

  it('a device taken on the first try, and other refusals, are passed on unchanged', async () => {
    mine.mockResolvedValue(list());
    for (const error of [taken(), reply(400, 'INVALID_REQUEST'), reply(429, 'STATION_LIMIT_REACHED'), reply(503, 'SERVICE_UNAVAILABLE')]) {
      register.mockRejectedValueOnce(error);
      expect(await settle(attempt().submit(request))).toBe(error);
    }
  });

  it('what counts as unclear', () => {
    for (const e of [lost(), reply(408), reply(500), reply(502), reply(503), reply(504), new TypeError('Failed to fetch'), new Error('no stationId')]) expect(stationAnswerUnclear(e)).toBe(true);
    for (const e of [reply(400), reply(401), reply(409), reply(429), reply(501), reply(503, 'SERVICE_UNAVAILABLE')]) expect(stationAnswerUnclear(e)).toBe(false);
  });
});
