/**
 * @jest-environment jsdom
 *
 * Get started (/onboarding) in the public build, through the real routes, wallet providers, vault and setup page.
 * Only the sign-in request and the station API are stubbed. Two things matter most: opening wallet setup locks the
 * wallet every time, whichever way it is reached, and nothing else on the page does.
 */
import React from 'react';
import { jest } from '@jest/globals';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { webcrypto, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { MemoryRouter, Routes, useLocation, useNavigate } from 'react-router-dom';
import { createWebLocksStub, installWebLocks } from '../../services/__fixtures__/webLocksStub';

jest.setTimeout(60_000); // real key derivation, as in WebWalletSetup.test.jsx
const restoreLocks = installWebLocks(createWebLocksStub());
Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
globalThis.__VITE_ENV__ = { ...globalThis.__VITE_ENV__, VITE_PUBLIC_READONLY_PATHS: 'true', VITE_FAUCET_OPEN: 'false', VITE_ENABLE_PASSKEY_WALLET: 'true' };
const { sha256 } = await import('ethers');
sha256.register(data => new Uint8Array(createHash('sha256').update(data).digest()));

const vector = JSON.parse(readFileSync('contract-fixtures/wallet-key-scheme-vector.json', 'utf8'));
const password = 'synthetic-browser-password';
const { getAuthToken, setAuthToken, clearAuthToken } = await import('../../services/authTokenStore');
const token = `h.${Buffer.from(JSON.stringify({ sub: vector.address })).toString('base64url')}.s`;
const login = jest.fn(async () => { setAuthToken(token); return { token }; });
await jest.unstable_mockModule('../../services/walletAuthService.ts', () => ({
  clearWalletAuthSession: () => clearAuthToken(), loginWalletWithEd25519: login, loginWalletWithSigner: jest.fn(),
}));
const registerStation = jest.fn(async () => ({ stationId: 'st_test', id: 'st_test' }));
const never = () => new Promise(() => {});
await jest.unstable_mockModule('../../services/apiClient/index.ts', () => ({
  FAUCET_DISCLAIMER: 'Test coins have no value.',
  walletService: { getBalance: async () => ({ balance: '0' }) },
  weatherService: {},
  stationRegistrationService: {
    registerStation,
    verifyStationKey: async () => ({ valid: true, devices: [{ name: 'Fake Garden', mac: 'AA:AA:AA:AA:AA:01', latitude: 10.1, longitude: -20.1 }] }),
    getStationRewardProgress: never, getMyStations: async () => [], getMobileStationStatus: async () => null, getStationChainRegistration: never,
  },
}));
const { walletProviderManager } = await import('../../services/walletProviders/WalletProviderManager.js');
const { saveVault } = await import('../../services/walletVault');
const { default: walletRoutes } = await import('../../routes/walletRoutes');
const { default: earnRoutes } = await import('../../routes/earnRoutes');
await import('../GetStartedPage');
await import('../OnboardingPage');
await import('../ConnectStationPage');

let at;
let go;
function Probe() { at = useLocation(); go = useNavigate(); return null; }
const url = () => `${at.pathname}${at.search}${at.hash}`;
const open = (...entries) => render(
  <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}><Probe /><Routes>{walletRoutes()}{earnRoutes()}</Routes></MemoryRouter>,
);
const move = to => act(async () => { go(to); });
const signer = () => walletProviderManager.getLoginIdentity()?.address ?? null;
const unlock = async () => {
  fireEvent.change(await screen.findByLabelText('Browser password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Unlock Wallet' }));
  await waitFor(() => expect(signer()).toBe(vector.address), { timeout: 20_000 });
};
const locked = async () => {
  await screen.findByRole('button', { name: 'Unlock Wallet' });
  expect(signer()).toBeNull();
  expect(getAuthToken()).toBe('');
};

beforeEach(async () => { await saveVault(vector.mnemonic, vector.address, password); registerStation.mockClear(); });
afterEach(async () => { cleanup(); await walletProviderManager.disconnect(); clearAuthToken(); localStorage.clear(); sessionStorage.clear(); });
afterAll(() => { restoreLocks(); sha256.register(sha256._); });

describe('Get started', () => {
  it('first view: four ways to take part, what a forecaster does and needs, and no promise of pay', async () => {
    open('/onboarding');
    expect(await screen.findByRole('heading', { level: 1, name: 'Get started' })).toBeTruthy();
    expect(screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)).toEqual(['Your wallet', 'Share weather data', 'Become a forecaster', 'Run a node']);
    const href = name => screen.getByRole('link', { name }).getAttribute('href');
    expect(href('Create or open a wallet')).toBe('/onboarding#wallet');
    expect(href('Connect a station')).toBe('/onboarding#station');
    expect(href('Make a forecast')).toBe('/forecast/new');
    const forecaster = within(screen.getByRole('region', { name: 'Become a forecaster' }));
    expect(forecaster.getByText(/12 or 24 recovery words/)).toBeTruthy();
    expect(forecaster.getByText(/practice and are not paid. Pay for forecasting is not guaranteed/)).toBeTruthy();
  });

  it('first view: leaves an open session alone', async () => {
    setAuthToken(token);
    open('/onboarding');
    await screen.findByRole('heading', { level: 1, name: 'Get started' });
    expect(getAuthToken()).toBe(token);
  });

  it.each(['#nonsense', '#Wallet', '#__proto__', '#<img src=x>'])('an unknown part (%s) shows the first view and is not repeated', async hash => {
    open(`/onboarding${hash}`);
    await screen.findByRole('heading', { level: 1, name: 'Get started' });
    expect(document.body.textContent).not.toContain(hash.slice(1));
  });

  it.each([['/connect-station', '/onboarding#station'], ['/earn?from=mail', '/onboarding?from=mail#station']])('%s leads to the station part, and Back leaves it', async (from, to) => {
    open('/onboarding', from);
    await screen.findByRole('heading', { level: 1, name: 'Connect Your Weather Station' });
    expect(url()).toBe(to);
    await move(-1);
    await screen.findByRole('heading', { level: 1, name: 'Get started' });
  });

  it('locked visitor: connect a station, unlock, come back by itself, and finish registering', async () => {
    open('/onboarding#station');
    fireEvent.click(await screen.findByRole('button', { name: 'Unlock phrase wallet' }));
    expect(url()).toBe('/onboarding#wallet');
    expect(url()).not.toMatch(/returnTo|connect/);
    await unlock();
    await screen.findByRole('heading', { level: 1, name: 'Connect Your Weather Station' });
    expect(url()).toBe('/onboarding#station');
    fireEvent.click(await screen.findByRole('button', { name: 'Use this wallet' }));
    fireEvent.click(await screen.findByRole('button', { name: /^(Continue|Skip)/ }));
    fireEvent.change(await screen.findByLabelText('Ambient API Key'), { target: { value: 'fake-api' } });
    fireEvent.change(screen.getByLabelText('Ambient Application Key'), { target: { value: 'fake-app' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify Keys' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Review & Register' }).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Review & Register' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Register/ }));
    await waitFor(() => expect(registerStation).toHaveBeenCalledTimes(1));
    expect(signer()).toBe(vector.address);
  });

  describe('wallet setup locks the wallet every time it opens', () => {
    const unlockedAtStation = async () => {
      open('/onboarding', { pathname: '/onboarding', hash: '#wallet', state: { returnTo: '/onboarding#station' } });
      await unlock();
      await screen.findByRole('button', { name: 'Use this wallet' });
      expect(getAuthToken()).toBe(token);
    };

    it('by a link from the station part', async () => {
      await unlockedAtStation();
      await move('/onboarding#wallet');
      await locked();
    });

    it('by the Back button', async () => {
      await unlockedAtStation();
      await move(-1);
      expect(at.hash).toBe('#wallet');
      await locked();
    });

    it('when it is opened again while it is already open', async () => {
      open('/onboarding#wallet');
      await unlock();
      await move('/onboarding#wallet');
      await locked();
    });

    it('but the first view and the station part keep it unlocked', async () => {
      await unlockedAtStation();
      await move('/onboarding');
      await screen.findByRole('heading', { level: 1, name: 'Get started' });
      expect(signer()).toBe(vector.address);
      await move('/onboarding#station');
      await screen.findByRole('button', { name: 'Use this wallet' });
      expect(signer()).toBe(vector.address);
      expect(getAuthToken()).toBe(token);
    });
  });
});
