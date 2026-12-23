/** @jest-environment jsdom */
import React from 'react';
import { jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/jest-globals';
import ErrorBoundary from '../ErrorBoundary';
import { postSignedTransfer } from '../../../services/walletCrypto/sendOutcome';

const UPDATED = 'The website was updated. Reload the page.';
const OUTAGE = 'Cannot reach the WRFCoin backend. Check that all services are running.';
const page = entry => `<!doctype html><script type="module" src="/assets/${entry}.js"></script>`;
const lost = message => () => { throw new TypeError(message); };
const GONE = `Failed to fetch dynamically imported module: ${window.location.origin}/assets/Map-old1.js`;

let entry;
beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  entry = document.createElement('script');
  entry.type = 'module';
  entry.setAttribute('src', '/assets/index-old.js');
  document.head.appendChild(entry);
});
afterEach(() => { entry.remove(); delete globalThis.fetch; jest.restoreAllMocks(); localStorage.clear(); });

const answers = (file, current) => {
  globalThis.fetch = jest.fn(async (url, { method }) => method === 'HEAD'
    ? { status: file } : { ok: true, status: 200, text: async () => page(current) });
};
const show = async (Part, onReload) => {
  await act(async () => { render(<ErrorBoundary onReload={onReload}><Part /></ErrorBoundary>); });
};

test('after a release: says so, and reloads only when asked', async () => {
  answers(404, 'index-new');
  const onReload = jest.fn();
  await show(lost(GONE), onReload);
  expect(await screen.findByRole('heading', { name: UPDATED })).toBeInTheDocument();
  expect(screen.queryByText(OUTAGE)).toBeNull();
  expect(onReload).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
  expect(onReload).toHaveBeenCalledTimes(1);
});

test.each([GONE, 'error loading dynamically imported module: /assets/Map-old1.js', 'Importing a module script failed.'])(
  'network down: keeps the outage words (%s)', async message => {
    globalThis.fetch = jest.fn(async () => { throw new TypeError('Failed to fetch'); });
    await show(lost(message));
    expect(globalThis.fetch).toHaveBeenCalled();
    expect(screen.getByRole('heading', { name: OUTAGE })).toBeInTheDocument();
    expect(screen.queryByText(UPDATED)).toBeNull();
  });

test('a fault in the page itself is neither', async () => {
  answers(404, 'index-new');
  await show(lost('x is not a function'));
  expect(globalThis.fetch).not.toHaveBeenCalled();
  expect(screen.queryByText(UPDATED)).toBeNull();
  expect(screen.queryByText(OUTAGE)).toBeNull();
});

test('while a transfer is being sent, Reload waits for the answer', async () => {
  answers(404, 'index-new');
  let answer;
  const from = `0x${'ab'.repeat(20)}`;
  const sent = postSignedTransfer({ from, nonce: '4' }, () => new Promise(resolve => { answer = resolve; }));
  const onReload = jest.fn();
  await show(lost(GONE), onReload);
  const button = await screen.findByRole('button', { name: 'Reload' });
  expect(button).toBeDisabled();
  expect(screen.getByText(/A transfer is still being sent/)).toBeInTheDocument();
  fireEvent.click(button);
  expect(onReload).not.toHaveBeenCalled();
  await act(async () => { answer({ hash: '0x1' }); await sent; });
  expect(button).toBeEnabled();
});
