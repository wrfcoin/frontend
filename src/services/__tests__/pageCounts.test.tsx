/** @jest-environment jsdom */
/** Private page counts: one listed word and nothing about the visitor; silent when off or when tracking is refused. */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, render } from '@testing-library/react';
import edge from '../../routes/__fixtures__/public-edge-allowlist.json';

const load = async (flag: string | undefined, network = 'testnet') => {
  jest.resetModules();
  Object.assign(globalThis, { __VITE_ENV__: { VITE_WRFCOIN_NETWORK_ID: network, VITE_WRFCOIN_CHAIN_ID: network === 'mainnet' ? '111' : '888', ...(flag === undefined ? {} : { VITE_PAGE_COUNTS: flag }) } });
  // Fresh copies of everything: the page and the renderer must share one React.
  // One after the other: they share modules, and jest's loader fails when two imports ask for one at the same time.
  const react = await import('react');
  const dom = await import('@testing-library/react/pure');
  const router = await import('react-router-dom');
  const counts = await import('../pageCounts');
  const page = await import('../../pages/PublicPolicyPage');
  const privacy = () => dom.render(react.createElement(router.MemoryRouter, { initialEntries: ['/policies#privacy'] }, react.createElement(page.default))).container.textContent ?? '';
  return { counts, privacy };
};
const { countPage, pageWord, SETTLE_MS, usePageCount } = await import('../pageCounts');
const calls = () => (globalThis.fetch as jest.Mock).mock.calls as Array<[string, RequestInit]>;
const ask = (name: string, value: unknown) => Object.defineProperty(navigator, name, { configurable: true, value });
beforeEach(() => { jest.useFakeTimers(); globalThis.fetch = jest.fn(async () => ({ ok: true })) as never; document.cookie = 'id=secret'; localStorage.setItem('x', 'secret'); });
afterEach(() => { cleanup(); jest.useRealTimers(); ask('doNotTrack', null); ask('globalPrivacyControl', undefined); });

it('counts a page that leads on to another only once, under the page it ends on', () => {
  const Shell = ({ path }: { path: string }) => { usePageCount(path, true); return null; };
  const { rerender, unmount } = render(<Shell path="/duels" />);
  jest.advanceTimersByTime(SETTLE_MS - 1);
  rerender(<Shell path="/competitions" />);
  jest.advanceTimersByTime(SETTLE_MS * 5);
  expect(calls().map(c => c[1].body)).toEqual(['competitions']);
  rerender(<Shell path="/map" />);
  unmount();
  jest.advanceTimersByTime(SETTLE_MS * 5);
  expect(calls()).toHaveLength(1);
});

describe('which word', () => {
  it.each([['/', 'home'], ['/map', 'map'], ['/map/', 'map'], ['/weather/station/st_0123456789ab', 'station'], ['/explore/address/0xabc', 'explore-item'], ['/policies', 'legal'], ['/useful-work', 'useful-work']])('%s is %s', (path, word) => expect(pageWord(path)).toBe(word));
  it.each(['/unknown', '/constructor', '/__proto__', '/weather/station/a/b', '/mapx', '/privacy', '/search'])('%s is not counted', path => expect(pageWord(path)).toBeNull());
});

it('sends the word in the body, and nothing that says who or which', () => {
  const Shell = ({ path }: { path: string }) => { usePageCount(path, true); return null; };
  const { rerender } = render(<Shell path="/weather/station/st_0123456789ab" />);
  rerender(<Shell path="/weather/station/st_0123456789ab" />);
  expect(calls()).toHaveLength(0);
  jest.advanceTimersByTime(SETTLE_MS);
  expect(calls()).toHaveLength(1);
  const [url, init] = calls()[0];
  expect(init).toEqual({ method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'station', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', keepalive: true });
  expect(JSON.stringify(calls())).not.toMatch(/st_|secret/);
  const rule = edge.post.find(r => new RegExp(r.path).test(new URL(url, 'https://test.invalid').pathname));
  expect(rule).toMatchObject({ name: 'public_page_counts', contentType: 'text/plain' });
  rerender(<Shell path="/map" />);
  jest.advanceTimersByTime(SETTLE_MS);
  expect(calls().map(c => c[1].body)).toEqual(['station', 'map']);
});

it.each([['doNotTrack', '1'], ['globalPrivacyControl', true]])('sends nothing when the browser says so (%s)', (name, value) => {
  ask(name, value);
  countPage('map', true);
  expect(calls()).toHaveLength(0);
});

it('a failure is silent', async () => {
  globalThis.fetch = jest.fn(async () => { throw new Error('offline'); }) as never;
  countPage('map', true);
  await Promise.resolve();
  globalThis.fetch = jest.fn(() => { throw new Error('blocked'); }) as never;
  expect(() => countPage('map', true)).not.toThrow();
});

describe('the switch and the privacy page go together', () => {
  it.each([[undefined, 'testnet', false], ['false', 'testnet', false], ['true', 'testnet', true], ['true', 'mainnet', false]])('VITE_PAGE_COUNTS=%s on %s: counts and says so = %s', async (flag, network, on) => {
    const { counts, privacy } = await load(flag, network);
    counts.countPage('map');
    expect(calls()).toHaveLength(on ? 1 : 0);
    expect(privacy().includes('We count how often each page is opened per day. We do not record who opened it')).toBe(on);
  });
});
