/** @jest-environment jsdom */
import { jest } from '@jest/globals';
import { isPartLoadError, siteWasUpdated } from '../siteUpdated.js';

const BASE = 'https://site.example/map';
const FILE = 'https://site.example/assets/MapPage-old1.js';
const chrome = new TypeError(`Failed to fetch dynamically imported module: ${FILE}`);
const safari = new TypeError('Importing a module script failed.');
const page = entry => `<!doctype html><script type="module" crossorigin src="/assets/${entry}.js"></script>`;
const doc = new DOMParser().parseFromString(page('index-old'), 'text/html');

/** A site that answers for its start page and for the missing file. */
const site = ({ file = 404, entry = 'index-new', ok = true } = {}) =>
  jest.fn(async (url, options) => options.method === 'HEAD'
    ? { status: file }
    : { ok, status: ok ? 200 : 502, text: async () => page(entry) });
const check = (error, fetchImpl) => siteWasUpdated(error, { fetchImpl, doc, base: BASE });

test.each([
  chrome.message,
  `error loading dynamically imported module: ${FILE}`,
  safari.message,
  'Unable to preload CSS for /assets/MapPage-old1.css',
])('knows a page part that did not load: %s', message => expect(isPartLoadError(new Error(message))).toBe(true));

test.each(['Failed to fetch', 'x is not a function', undefined])(
  'any other error is not one, and asks nothing: %s', async message => {
    const fetchImpl = site();
    expect(await check(message && new Error(message), fetchImpl)).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

test('updated: the file is gone and the site starts from another script', async () => {
  const fetchImpl = site();
  expect(await check(chrome, fetchImpl)).toBe(true);
  expect(fetchImpl.mock.calls.map(([url, { method, cache }]) => [url, method, cache])).toEqual([
    [FILE, 'HEAD', 'no-store'], ['https://site.example/', undefined, 'no-store']]);
});
test('updated: styles named by path', async () =>
  expect(await check(new Error('Unable to preload CSS for /assets/MapPage-old1.css'), site())).toBe(true));
test('updated: Safari names no file, the start page decides', async () => {
  expect(await check(safari, site())).toBe(true);
  expect(await check(safari, site({ entry: 'index-old' }))).toBe(false);
});
test.each([
  ['the file is still there', { file: 200 }],
  ['the server is in trouble', { file: 502 }],
  ['the same version is running', { entry: 'index-old' }],
  ['the start page is an error page', { ok: false }],
])('not updated: %s', async (_, answers) => expect(await check(chrome, site(answers))).toBe(false));
test('not updated: nothing answers', async () =>
  expect(await check(chrome, jest.fn(async () => { throw new TypeError('Failed to fetch'); }))).toBe(false));
test('a file on another site is never asked for', async () => {
  const fetchImpl = site();
  await check(new Error('Failed to fetch dynamically imported module: https://other.example/a.js'), fetchImpl);
  expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual(['https://site.example/']);
});
