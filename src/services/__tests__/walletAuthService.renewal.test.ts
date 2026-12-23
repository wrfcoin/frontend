/** A failed renewal ends the session only when the backend says no; anything else is tried again, with growing pauses. */
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { clearAuthToken, getAuthToken } from '../authTokenStore';
import { WalletAuthService } from '../walletAuthService';

const ADDRESS = '0x1234567890123456789012345678901234567890';
const answer = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200 });
const refused = (status: number) => new Response(JSON.stringify({ success: false, error: { code: 'X', message: 'no' } }), { status });
const session = (n: number) => ({ jwt: `jwt-${n}`, refreshToken: `renewal-${n}`, expiresIn: 900 });
let renew: () => Promise<Response>;
let asked: string[];
let service: WalletAuthService;

beforeEach(async () => {
  jest.useFakeTimers();
  asked = [];
  global.fetch = jest.fn(async (url: unknown, init?: RequestInit) => {
    if (String(url).includes('/auth/nonce/')) return answer({ nonce: 'abc123' });
    if (String(url).endsWith('/auth/wallet-login')) return answer(session(1));
    if (String(url).endsWith('/auth/refresh')) { asked.push(JSON.parse(String(init?.body)).refreshToken); return renew(); }
    return answer({});
  }) as typeof fetch;
  service = new WalletAuthService('/api');
  await service.loginWithSigner(ADDRESS, async () => '0xsigned');
});
afterEach(() => { service.clearSession(); clearAuthToken(); jest.useRealTimers(); });

const FIRST = 840_000; // a minute before the access token ends

it.each([['a 503', async () => refused(503)], ['a 429', async () => refused(429)], ['no connection', async () => { throw new TypeError('Failed to fetch'); }]])(
  'after %s the session stays and the same token is tried again', async (_what, failure) => {
    renew = failure as never;
    await jest.advanceTimersByTimeAsync(FIRST + 1_000);
    expect(asked).toEqual(['renewal-1']);
    expect(getAuthToken()).toBe('jwt-1');
    renew = async () => answer(session(2));
    await jest.advanceTimersByTimeAsync(30_000);
    expect(asked).toEqual(['renewal-1', 'renewal-1']);
    expect(getAuthToken()).toBe('jwt-2');
  });

it('waits longer each time, at most five minutes, and starts small again after a success', async () => {
  const times: number[] = [];
  const start = Date.now();
  renew = async () => { times.push(Math.round((Date.now() - start) / 1000)); return refused(503); };
  await jest.advanceTimersByTimeAsync(FIRST + 1_800_000);
  const pauses = times.slice(1).map((t, i) => t - times[i]);
  expect(pauses.slice(0, 6)).toEqual([30, 60, 120, 240, 300, 300]);
  renew = async () => answer(session(2));
  await jest.advanceTimersByTimeAsync(300_000);
  times.length = 0;
  renew = async () => { times.push(Date.now()); return refused(503); };
  await jest.advanceTimersByTimeAsync(FIRST + 60_000);
  expect(times[1] - times[0]).toBe(30_000);
});

it.each([401, 403, 400])('a %i ends the session, with no further try', async status => {
  renew = async () => refused(status);
  await jest.advanceTimersByTimeAsync(FIRST + 1_000);
  expect(getAuthToken()).toBe('');
  await jest.advanceTimersByTimeAsync(3_600_000);
  expect(asked).toHaveLength(1);
});

it('a sign-out during the pause stops the tries', async () => {
  renew = async () => refused(503);
  await jest.advanceTimersByTimeAsync(FIRST + 1_000);
  service.clearSession();
  await jest.advanceTimersByTimeAsync(3_600_000);
  expect(asked).toHaveLength(1);
  expect(getAuthToken()).toBe('');
});
