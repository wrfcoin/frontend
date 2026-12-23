/**
 * @jest-environment jsdom
 */
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { BrowserRouter, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { usePagePosition } from '../usePagePosition';

let go;
let pageHeight;
function Site() { go = useNavigate(); usePagePosition(); return null; }
const scrolled = y => { window.scrollY = y; window.dispatchEvent(new Event('scroll')); };
/** Back as a browser does it: the address changes, then the browser scrolls as far as the page it is leaving allows. */
const back = async clampedTo => {
  await act(async () => {
    const popped = new Promise(resolve => window.addEventListener('popstate', () => { Promise.resolve().then(() => { scrolled(clampedTo); resolve(); }); }, { capture: true, once: true }));
    window.history.back();
    await popped;
  });
};

beforeEach(() => {
  window.history.replaceState(null, '', '/start');
  window.innerHeight = 800;
  pageHeight = 3000;
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, get: () => pageHeight });
  window.scrollTo = jest.fn((_x, y) => scrolled(y));
  render(<BrowserRouter><Site /></BrowserRouter>);
});
afterEach(() => { cleanup(); delete document.documentElement.scrollHeight; });
const wait = ms => act(() => new Promise(resolve => setTimeout(resolve, ms)));

it('a new page starts at its top', () => {
  scrolled(900);
  act(() => go('/next'));
  expect(window.scrollY).toBe(0);
});

it('Back returns to the place, once the page has loaded enough to reach it', async () => {
  act(() => go('/long'));
  scrolled(900);
  act(() => go('/short'));
  pageHeight = 1200;
  await back(400);
  await wait(120);
  expect(window.scrollY).toBe(400);
  pageHeight = 3000;
  await wait(120);
  expect(window.scrollY).toBe(900);
});

it('Forward still has the place of the page that Back left', async () => {
  act(() => go('/one'));
  act(() => go('/two'));
  scrolled(700);
  await back(0);
  await wait(20);
  await act(async () => {
    const popped = new Promise(resolve => window.addEventListener('popstate', () => setTimeout(resolve, 0), { once: true }));
    window.history.forward();
    await popped;
  });
  await wait(20);
  expect(window.scrollY).toBe(700);
});

it('stops trying as soon as you scroll yourself', async () => {
  act(() => go('/long'));
  scrolled(900);
  act(() => go('/short'));
  pageHeight = 1200;
  await back(400);
  window.dispatchEvent(new Event('wheel'));
  scrolled(150);
  pageHeight = 3000;
  await wait(120);
  expect(window.scrollY).toBe(150);
});

it('a named heading is left to its page', () => {
  window.scrollTo.mockClear();
  act(() => go('/policies#privacy'));
  expect(window.scrollTo).not.toHaveBeenCalled();
});

it('the two wallets on /wallet are views, not headings: each starts at its top, and Back returns to the place', async () => {
  act(() => go('/wallet'));
  scrolled(294);
  act(() => go('/wallet#passkey'));
  expect(window.scrollY).toBe(0);
  scrolled(120);
  act(() => go('/wallet'));
  expect(window.scrollY).toBe(0);
  scrolled(294);
  act(() => go('/wallet#passkey'));
  expect(window.scrollY).toBe(0);
  await back(0);
  await wait(20);
  expect(window.scrollY).toBe(294);
  await back(0);
  await wait(20);
  expect(window.scrollY).toBe(120);
});

it.each(['/onboarding#wallet', '/onboarding#station', '/policies#privacy'])('%s is left to its page', address => {
  window.scrollTo.mockClear();
  act(() => go(address));
  expect(window.scrollTo).not.toHaveBeenCalled();
});
