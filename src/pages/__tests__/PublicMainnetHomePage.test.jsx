/** @jest-environment jsdom */
// The mainnet build (chain 111) home: its own copy, and nothing that invites people to test coins.
import React from 'react';
import { jest, afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Routes } from 'react-router-dom';

const ENV = {
  VITE_WRFCOIN_CHAIN_ID: '111', VITE_WRFCOIN_NETWORK_ID: 'mainnet', VITE_OTHER_NETWORK_URL: 'https://testnet.example.org',
  VITE_FAUCET_OPEN: 'true', VITE_PUBLIC_READONLY_PATHS: 'true', VITE_ENABLE_PASSKEY_WALLET: 'true',
};
Reflect.set(globalThis, '__VITE_ENV__', { ...ENV });
const { default: dashboardRoutes } = await import('../../routes/dashboardRoutes');
const { LAUNCH } = await import('../PublicMainnetLaunchPage');
const { MAINNET_FACTS } = await import('../../config/mainnetFacts');
const { publicNavEntriesFor } = await import('../../config/publicNavigation');

const json = body => Promise.resolve({ ok: true, status: 200, json: async () => body });
const healthy = url => (String(url).includes('/blocks') ? json({ blocks: [{ height: 42, timestamp: '2026-12-01T00:00:00Z' }] })
  : String(url).includes('/coverage') ? json({ zones: [{}, {}] }) : json({ blockHeight: 42 }));
/** The real "/" route, so the test covers which home the build picks. */
const open = async fetchImpl => {
  Reflect.set(globalThis, 'fetch', jest.fn(fetchImpl));
  render(
    <React.Suspense fallback="loading">
      <MemoryRouter><Routes>{dashboardRoutes()}</Routes></MemoryRouter>
    </React.Suspense>,
  );
  return screen.findByTestId('mainnet-home');
};

beforeEach(() => Reflect.set(globalThis, '__VITE_ENV__', { ...ENV }));
afterEach(cleanup);

describe('home page of a mainnet build', () => {
  it.each([['healthy APIs', healthy], ['unavailable APIs', () => Promise.reject(new Error('down'))]])('with %s: mainnet heading, facts and no test coins', async (_, api) => {
    const home = await open(api);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('WRFCoin Mainnet');
    expect(screen.getByTestId('mainnet-home-network')).toHaveTextContent('Mainnet · Chain 111');
    for (const fact of MAINNET_FACTS) expect(screen.getByText(fact)).toBeInTheDocument();
    expect(home.textContent).not.toMatch(/get test coins|test WRF|faucet once|public weather-data testnet|explore the testnet|testnet live|is live/i);
    expect(screen.getByRole('link', { name: 'Status and ways to earn' })).toHaveAttribute('href', '/mainnet');
  });

  it('states launch status only from the reviewed constant, not from chain numbers', async () => {
    await open(healthy);
    expect(await screen.findAllByText('42')).toHaveLength(1);
    expect(screen.getByTestId('mainnet-home-status')).toHaveTextContent(`Status: ${LAUNCH.status}. ${LAUNCH.statusNote}`);
  });

  it('the only link off this site is the labelled one to the testnet site', async () => {
    await open(healthy);
    const external = screen.getAllByRole('link').filter(a => /^https?:/.test(a.getAttribute('href')));
    expect(external.map(a => [a.textContent, a.getAttribute('href')])).toEqual([['Testnet site', 'https://testnet.example.org']]);
  });

  it('links wallet setup and station registration only where those pages are published', async () => {
    Reflect.set(globalThis, '__VITE_ENV__', { ...ENV, VITE_PUBLIC_READONLY_PATHS: '' });
    await open(healthy);
    expect(screen.queryByRole('link', { name: 'Set up a wallet' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Register a station' })).toBeNull();
  });
});

describe('menu descriptions', () => {
  it('never call a mainnet build a testnet or promise pay', () => {
    for (const { path, description } of publicNavEntriesFor(true)) {
      expect(`${path}: ${description.replace('Testnet stations register again here.', '')}`).not.toMatch(/testnet|test coin|paid more|January/i);
    }
  });
  it('are unchanged on a testnet build', () => {
    expect(publicNavEntriesFor(true, false).find(e => e.path === '/wallet/passkey').description).toMatch(/free test coins/);
    expect(publicNavEntriesFor(false, false).find(e => e.path === '/').description).toBe('Testnet overview and live chain numbers.');
  });
});
