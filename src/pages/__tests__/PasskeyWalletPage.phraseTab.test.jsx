/**
 * @jest-environment jsdom
 *
 * "Locked" and "Unlocked" on the phrase tab of the passkey page are safety statements. The page has no wallet
 * provider of its own, so the tab must follow the wallet that is really unlocked in this tab. Provider manager, header
 * button and page are real; only server reads are stand-ins.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';

// The public BIP-39 test vector.
const mnemonic = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const ADDRESS = '0x3f995ceb27e8177077dbed8b1e4f696af74da492';

const actualFeatures = await import('../../config/features');
const features = new Proxy(actualFeatures.FEATURES, {
  get: (target, key) => (key === 'multiWallet' || key === 'passkeyWallet' ? true : target[key]),
});
await jest.unstable_mockModule('../../config/features', () => ({ ...actualFeatures, FEATURES: features, default: features }));
const { clearAuthToken, getAuthToken, setAuthToken } = await import('../../services/authTokenStore');
await jest.unstable_mockModule('../../services/walletCrypto/passkeyBalance', () => ({
  getPasskeyPublicBalance: async () => ({ units: '100000000', height: 4209 }),
}));
await jest.unstable_mockModule('../../hooks/usePublicTestnetStats', () => ({ default: () => ({ blockHeight: 4210 }) }));
await jest.unstable_mockModule('../../components/wallet/PasskeyFaucetPanel', () => ({ PasskeyFaucetPanel: () => null }));
await jest.unstable_mockModule('../../components/explorer/NotifyMe', () => ({ default: () => null }));
const { walletProviderManager } = await import('../../services/walletProviders/WalletProviderManager.js');
const { default: HeaderWalletChip } = await import('../../components/wallet/HeaderWalletChip');
const { WALLETS_CHANGED_EVENT } = await import('../../components/wallet/activeWallet');
await jest.unstable_mockModule('../../components/wallet/WalletEarningsPanel', () => ({ default: () => null, AddressQr: () => null }));
await jest.unstable_mockModule('../../components/wallet/VaultSend', () => ({ default: () => null }));
const { default: FirstPartyWalletProvider } = await import('../../components/wallet/FirstPartyWalletProvider');
const { setSecureWallet } = await import('../../services/secureWalletStorage');
const { default: OwnWalletAddress } = await import('../OwnWalletAddress');
const { default: PasskeyWalletPage } = await import('../PasskeyWalletPage');

const VAULT_KEY = 'wrfcoin_wallet_vault_v1';
const b64 = o => globalThis.btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const tokenFor = sub => `${b64({ alg: 'HS256' })}.${b64({ sub })}.sig`;
const tab = () => screen.getByTestId('wallet-switcher-phrase');
const unlock = walletData => walletProviderManager.connect('custom', { walletData });
const open = () => act(async () => {
  render(<MemoryRouter initialEntries={['/wallet#passkey']}><HeaderWalletChip /><PasskeyWalletPage hostname="wrfcoin.com" /></MemoryRouter>);
});

beforeEach(async () => {
  await walletProviderManager.disconnect();
  localStorage.clear(); sessionStorage.clear(); clearAuthToken();
  localStorage.setItem('wrfcoin.passkey.credential.v1', JSON.stringify({ credentialId: '01'.repeat(16), publicKeyXY: '02'.repeat(64), rpId: 'wrfcoin.com' }));
  localStorage.setItem(VAULT_KEY, JSON.stringify({
    v: 1, scheme: 'ed25519-slip10-master-v1', address: ADDRESS,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: 600_000, salt: 'AA==' }, cipher: { name: 'AES-GCM', iv: 'AA==' }, ct: 'AA==',
  }));
});
afterEach(async () => { cleanup(); await walletProviderManager.disconnect(); });

it('nothing unlocked in this tab: Locked', async () => {
  await open();
  expect(tab()).toHaveTextContent(/Locked$/);
});

it('unlocked: says so, and follows at once when the wallet is signed out in the header', async () => {
  await unlock({ address: ADDRESS, mnemonic });
  setAuthToken(tokenFor(ADDRESS));
  await open();
  expect(tab()).toHaveTextContent('Unlocked');
  fireEvent.click(screen.getByTestId('wallet-chip'));
  await act(async () => { fireEvent.click(screen.getByTestId('wallet-chip-sign-out')); });
  await waitFor(() => expect(tab()).toHaveTextContent(/Locked$/));
});

it('locked while the page is open: follows at once', async () => {
  await unlock({ address: ADDRESS, mnemonic });
  await open();
  expect(tab()).toHaveTextContent('Unlocked');
  await act(async () => { await walletProviderManager.disconnect(); });
  expect(tab()).toHaveTextContent(/Locked$/);
});

it('removed: neither, the tab offers to add one', async () => {
  await unlock({ address: ADDRESS, mnemonic });
  await open();
  await act(async () => { localStorage.removeItem(VAULT_KEY); window.dispatchEvent(new Event(WALLETS_CHANGED_EVENT)); });
  expect(tab()).toHaveTextContent('Add');
  expect(tab().textContent).not.toMatch(/locked/i);
});

it('a wallet is held that cannot prove which one it is: says nothing', async () => {
  await unlock({ address: ADDRESS });
  await open();
  expect(tab().textContent).not.toMatch(/locked/i);
});

// The header says who is signed in, the tab says what is locked: two facts, never two answers to one question.
describe('header, phrase page and passkey page about the same wallet at the same moment', () => {
  const PAGES = {
    phrase: () => <FirstPartyWalletProvider><OwnWalletAddress /></FirstPartyWalletProvider>,
    passkey: () => <PasskeyWalletPage hostname="wrfcoin.com" />,
  };
  const states = [
    ['unlocked and signed in', { unlocked: true, session: true }, 'Signed in', 'Unlocked'],
    ['the session ended, the wallet is still unlocked', { unlocked: true, session: false }, 'Not signed in', 'Unlocked'],
    ['locked and signed out', { unlocked: false, session: false }, 'Not signed in', 'Locked'],
  ];
  it.each(states.flatMap(state => Object.keys(PAGES).map(page => [page, ...state])))('%s page, %s', async (page, _name, { unlocked, session }, header, lock) => {
    if (unlocked) {
      await unlock({ address: ADDRESS, mnemonic });
      // What an unlock in wallet setup leaves in this tab.
      setSecureWallet({ address: ADDRESS, publicKey: 'ab'.repeat(32) });
    }
    if (session) setAuthToken(tokenFor(ADDRESS));
    const Page = PAGES[page];
    await act(async () => { render(<MemoryRouter initialEntries={['/wallet']}><HeaderWalletChip /><Page /></MemoryRouter>); });
    await waitFor(() => expect(tab()).toHaveTextContent(new RegExp(`${lock}$`)));
    fireEvent.click(screen.getByTestId('wallet-chip'));
    const row = screen.getByTestId('wallet-chip-row-phrase');
    expect(row).toHaveTextContent(new RegExp(`· ${header}$`));
    expect(row.textContent).not.toMatch(/locked/i);
    // Looking changes neither.
    expect(Boolean(getAuthToken())).toBe(session);
    expect(Boolean(walletProviderManager.getLoginIdentity())).toBe(unlocked);
  });
});
