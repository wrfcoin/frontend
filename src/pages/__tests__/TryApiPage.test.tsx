/** @jest-environment jsdom */
/**
 * Try the API in your browser: only the fixed list can be sent, never with a login, and the page stops itself at ten
 * reads a minute, because the site's 30 a minute are shared with normal browsing.
 */
import { jest } from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';
import fs from 'node:fs';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

(globalThis as { __VITE_ENV__?: Record<string, string> }).__VITE_ENV__ = { VITE_PUBLIC_READONLY_PATHS: 'true', VITE_ENABLE_API_TRY: 'true' };
const { default: TryApiPage } = await import('../TryApiPage');
const { curlLine, sendTry, tryBudget, tryPath, TRY_LIMIT, TRY_READS } = await import('../../services/tryApi');
const { clearAuthToken, getAuthToken, setAuthToken } = await import('../../services/authTokenStore');

const edge = JSON.parse(fs.readFileSync(new URL('../../routes/__fixtures__/public-edge-allowlist.json', import.meta.url), 'utf8')) as {
  get: Array<{ name: string; path: string; query: string[] | null; queryPattern?: string; requiresBearer?: boolean }>;
};
const LOGIN = 'header.payload-of-a-signed-in-visitor.sig';
const answer = (status: number, body = '{"height":1000}', headers: Record<string, string> = {}) => ({
  ok: status >= 200 && status < 300, status, text: async () => body,
  headers: { get: (name: string) => headers[name] ?? (name === 'Content-Type' ? 'application/json' : null) },
});
let send: jest.Mock<(url: string, init: globalThis.RequestInit) => Promise<unknown>>;
let now = Date.parse('2026-12-23T12:00:00Z');

/** Every value the page can send for one read. */
const inputsOf = (read: (typeof TRY_READS)[number]) =>
  (!read.input ? [''] : read.input.kind === 'choice' ? read.input.options.map(([value]) => value) : ['0', '1000', '9999999999']);
const everyPath = TRY_READS.flatMap(read => inputsOf(read).map(input => tryPath(read.id, input) as string));

beforeEach(() => {
  now += 3_600_000; // a new hour for every test, so no test inherits used-up tries
  jest.useFakeTimers({ now, doNotFake: ['setTimeout', 'clearTimeout', 'setImmediate', 'clearImmediate', 'queueMicrotask', 'nextTick', 'performance'] });
  localStorage.clear();
  send = jest.fn(async () => answer(200));
  globalThis.fetch = send as unknown as typeof fetch;
  setAuthToken(LOGIN);
});
afterEach(() => { cleanup(); clearAuthToken(); jest.useRealTimers(); });

const open = () => render(<MemoryRouter><TryApiPage /></MemoryRouter>);
const card = (id: string) => within(screen.getByTestId(`try-${id}`));
const tryIt = async (id: string) => { await act(async () => { fireEvent.click(card(id).getByRole('button', { name: /^Try it/ })); }); };

it('every read on the list is one the public edge serves without a login', () => {
  expect(TRY_READS).toHaveLength(12);
  for (const path of everyPath) {
    const [pathname, query = ''] = `/api${path}`.split('?');
    const rule = edge.get.find(r => !r.requiresBearer && new RegExp(r.path).test(pathname)
      && (r.query === null || r.query.includes(query) || Boolean(r.queryPattern && new RegExp(r.queryPattern).test(query))));
    expect({ path, rule: rule?.name ?? 'NOT SERVED' }).not.toEqual({ path, rule: 'NOT SERVED' });
  }
});

it('opening the page sends nothing, and waiting on it sends nothing', async () => {
  open();
  await act(async () => { jest.advanceTimersByTime(180_000); });
  expect(send).not.toHaveBeenCalled();
});

it('a signed-in visitor: no request carries a login or leaves the fixed list', async () => {
  expect(getAuthToken()).toBe(LOGIN);
  const xhr = jest.spyOn(XMLHttpRequest.prototype, 'open');
  open();
  for (const [i, read] of TRY_READS.entries()) {
    if (i === 8) await act(async () => { jest.advanceTimersByTime(61_000); });
    if (read.input?.kind === 'block') fireEvent.change(card(read.id).getByRole('textbox'), { target: { value: '1000' } });
    await tryIt(read.id);
  }
  expect(send).toHaveBeenCalledTimes(TRY_READS.length);
  const allowed = new Set(everyPath.map(path => `/api${path}`));
  for (const [url, init] of send.mock.calls) {
    expect(allowed).toContain(url);
    expect(init.method).toBe('GET');
    expect(init.credentials).toBe('omit');
    expect(init.redirect).toBe('error');
    expect(init.headers).toBeUndefined();
    expect(init.body).toBeUndefined();
    expect(JSON.stringify([url, init])).not.toContain(LOGIN);
  }
  expect(xhr).not.toHaveBeenCalled();
  xhr.mockRestore();
});

it.each([
  ['wallet', ''], ['/wallet/send', ''], ['', ''], ['block', ''], ['block', '-1'], ['block', '1/../../wallet'], ['block', '1?x=1'], ['block', '01'], ['block', '1e3'],
  ['supply', ''], ['supply', 'total/../../auth/refresh'], ['station-board', '7d&limit=30'], ['forecasters', '//evil.example'],
])('%s with the input "%s" is not sent', async (id, input) => {
  expect(tryPath(id, input)).toBeNull();
  await expect(sendTry(id, input)).resolves.toEqual({ kind: 'not_sent' });
  expect(send).not.toHaveBeenCalled();
});

it('the eleventh try in a minute sends nothing, also after a reload; a minute later it works again', async () => {
  const first = open();
  for (let i = 0; i < TRY_LIMIT; i++) await tryIt('chain-status');
  expect(send).toHaveBeenCalledTimes(10);
  expect(card('chain-status').getByRole('button', { name: /^Try it/ })).toBeDisabled();
  await expect(sendTry('blocks')).resolves.toEqual({ kind: 'not_sent' });
  // Kept in the browser, not only in this page's memory: that is what a reload or a second tab reads.
  expect(JSON.parse(localStorage.getItem('wrfcoin.try_api.v1') ?? '{}').times).toHaveLength(10);
  first.unmount();
  open();
  expect(screen.getByTestId('try-budget')).toHaveTextContent('You used all 10 tries. Next try in 60 s');
  fireEvent.submit(card('blocks').getByRole('button', { name: /^Try it/ }).closest('form') as HTMLFormElement);
  await act(async () => { await Promise.resolve(); });
  expect(send).toHaveBeenCalledTimes(10);
  await act(async () => { jest.advanceTimersByTime(61_000); });
  await tryIt('blocks');
  expect(send).toHaveBeenCalledTimes(11);
});

it('the count is read from the browser, so another tab counts too', () => {
  localStorage.setItem('wrfcoin.try_api.v1', JSON.stringify({ times: Array(10).fill(Date.now() - 1000), until: 0 }));
  expect(tryBudget()).toEqual({ left: 0, paused: false, waitSeconds: 59 });
  // A damaged record or one from a wrong clock never locks the page.
  localStorage.setItem('wrfcoin.try_api.v1', '{broken');
  expect(tryBudget().waitSeconds).toBe(0);
  localStorage.setItem('wrfcoin.try_api.v1', JSON.stringify({ times: [Date.now() + 9e9], until: Date.now() + 9e9 }));
  expect(tryBudget()).toEqual({ left: 10, paused: false, waitSeconds: 0 });
});

it('a busy site (429) stops all sending for the time it names', async () => {
  send.mockResolvedValue(answer(429, '', { 'Retry-After': '42' }));
  open();
  await tryIt('duels');
  expect(card('duels').getByText(/busy with reads from your internet address/)).toBeInTheDocument();
  expect(screen.getByTestId('try-budget')).toHaveTextContent('The site asked for a pause. Next try in 42 s');
  await expect(sendTry('blocks')).resolves.toEqual({ kind: 'not_sent' });
  expect(send).toHaveBeenCalledTimes(1);
});

it('says once that the reads count against the same limit as normal browsing', () => {
  open();
  expect(screen.getAllByText(/count against the same limit as normal browsing/)).toHaveLength(1);
});

it.each([
  [answer(404), /does not offer this read/],
  [answer(200, '<!doctype html>', { 'Content-Type': 'text/html' }), /does not offer this read/],
  [answer(200, ''), /the answer is empty/],
  [answer(503), /error 503/],
])('says what happened when there is no data (%#)', async (reply, words) => {
  send.mockResolvedValue(reply);
  open();
  await tryIt('duels');
  await waitFor(() => expect(card('duels').getByText(words)).toBeInTheDocument());
});

const failure = (code: string) => JSON.stringify({ status: 'unavailable', error: { code } });
it.each([
  ['competition', 503, 'COMPETITIONS_DISABLED', /does not offer this read/],
  ['competition', 503, 'COMPETITIONS_UNAVAILABLE', /error 503\). Try again later/],
  ['competition', 404, 'COMPETITION_NOT_FOUND', /no competition for this week yet/],
  ['forecasters', 503, 'FORECASTERS_DISABLED', /does not offer this read/],
  ['forecasters', 503, 'FORECASTERS_UNAVAILABLE', /error 503\). Try again later/],
  // Another read's code, a code that only looks alike, and an answer without one are ordinary failures.
  ['forecasters', 503, 'COMPETITIONS_DISABLED', /error 503\). Try again later/],
  ['duels', 503, 'SOMETHING_DISABLED', /error 503\). Try again later/],
  ['duels', 404, 'COMPETITION_NOT_FOUND', /does not offer this read/],
  ['supply', 404, 'NOT_FOUND', /Supply figures are not published on this site/],
  ['supply', 503, 'UNAVAILABLE', /error 503/],
])('%s answers %s %s', async (id, status, code, words) => {
  send.mockResolvedValue(answer(status, failure(code)));
  open();
  await tryIt(id);
  await waitFor(() => expect(card(id).getByText(words)).toBeInTheDocument());
});

it('keeps an HTML service failure distinct from an unpublished supply figure', async () => {
  send.mockResolvedValue(answer(503, '<!doctype html>', { 'Content-Type': 'text/html' }));
  open();
  await tryIt('supply');
  await waitFor(() => expect(card('supply').getByText(/error 503/)).toBeInTheDocument());
});

it('no connection is said as such', async () => {
  send.mockRejectedValue(new TypeError('failed'));
  open();
  await tryIt('duels');
  expect(card('duels').getByText(/No answer came back/)).toBeInTheDocument();
});

it('shows a long answer shortened, with its full length, and as text', async () => {
  send.mockResolvedValue(answer(200, JSON.stringify(Array.from({ length: 500 }, () => '<img src=x>'))));
  open();
  await tryIt('stations');
  expect(card('stations').getByText(/the first 200 of 502 lines/)).toBeInTheDocument();
  expect(screen.getByTestId('try-stations').querySelector('img')).toBeNull();
});

it.each(['101250.00000000', '{"units":90071992547409931}'])('shows %s exactly as the site sent it', async body => {
  send.mockResolvedValue(answer(200, body));
  open();
  await tryIt('supply');
  expect(card('supply').getByText(body)).toBeInTheDocument();
});

it('the terminal line is the same read at the full address', () => {
  expect(curlLine('/duels')).toBe(`curl '${window.location.origin}/api/duels'`);
});
