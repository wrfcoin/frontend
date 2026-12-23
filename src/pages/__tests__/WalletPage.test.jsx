/**
 * @jest-environment jsdom
 *
 * One wallet page, two wallets: which of them an address opens. The two pages are stand-ins here (each has its own
 * tests); the choice, the routes, the saved records and the wallet provider are real.
 */
import React from 'react';
import { jest } from '@jest/globals';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, useLocation, useNavigate } from 'react-router-dom';

const features = { passkeyWallet: true, multiWallet: true };
await jest.unstable_mockModule('../../config/features', () => ({ FEATURES: features, default: features }));
await jest.unstable_mockModule('../../services/apiClient/index.ts', () => ({ walletService: { getBalance: async () => ({ balance: '0' }) } }));
const { useOptionalWallet } = await import('../../contexts/WalletContext.jsx');
const Stand = ({ kind }) => <p>{kind} {useOptionalWallet()?.connectWallet ? 'inside' : 'outside'} the provider</p>;
await jest.unstable_mockModule('../OwnWalletAddress', () => ({ default: () => <Stand kind="phrase" /> }));
await jest.unstable_mockModule('../PasskeyWalletPage', () => ({ default: () => <Stand kind="passkey" /> }));
const { default: walletRoutes } = await import('../../routes/walletRoutes');
const { setSecureWallet, setSecureImportedWallet } = await import('../../services/secureWalletStorage');
const { holdsNoPhraseWallet } = await import('../../services/walletVault');
// The first mount would wait for this lazy page: that can take longer than waitFor's 1 s default on a busy machine.
beforeAll(async () => { await import('../WalletPage'); }, 30_000);
const { setAuthToken, clearAuthToken } = await import('../../services/authTokenStore');

const PHRASE = `0x${'a1'.repeat(20)}`;
const VAULT = JSON.stringify({
  v: 1, scheme: 'ed25519-slip0010', address: PHRASE, createdAt: 1,
  kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: 10_000_000, salt: 'AA==' }, cipher: { name: 'AES-GCM', iv: 'AA==' }, ct: 'AA==',
});
const PASSKEY = JSON.stringify({ credentialId: '01'.repeat(16), publicKeyXY: '02'.repeat(64), rpId: 'wrfcoin.com' });
const save = ({ phrase, passkey }) => {
  if (phrase) localStorage.setItem('wrfcoin_wallet_vault_v1', phrase);
  if (passkey) localStorage.setItem('wrfcoin.passkey.credential.v1', passkey);
};

let at;
let go;
function Probe() { at = useLocation(); go = useNavigate(); return null; }
const open = (...entries) => render(
  <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}><Probe /><Routes>{walletRoutes()}</Routes></MemoryRouter>,
);
const shows = kind => waitFor(() => expect(screen.getByText(new RegExp(`^${kind} `))).toBeTruthy());
const url = () => `${at.pathname}${at.search}${at.hash}`;

beforeEach(() => { features.passkeyWallet = true; localStorage.clear(); sessionStorage.clear(); });
afterEach(() => { cleanup(); clearAuthToken(); jest.restoreAllMocks(); });

describe('plain /wallet', () => {
  it.each([
    ['both wallets', { phrase: VAULT, passkey: PASSKEY }, 'phrase'],
    ['no wallet', {}, 'phrase'],
    ['only a phrase wallet', { phrase: VAULT }, 'phrase'],
    ['only a passkey wallet', { passkey: PASSKEY }, 'passkey'],
    ['a passkey wallet and a phrase record it cannot read', { phrase: '{broken', passkey: PASSKEY }, 'phrase'],
    ['a passkey record it cannot read', { passkey: '{broken' }, 'phrase'],
  ])('%s: opens the right one', async (_name, saved, kind) => {
    save(saved);
    open('/wallet');
    await shows(kind);
  });

  it('storage that cannot be read: the phrase wallet', async () => {
    save({ passkey: PASSKEY });
    const read = Storage.prototype.getItem;
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(function get(key) {
      if (key === 'wrfcoin_wallet_vault_v1') throw new Error('blocked');
      return read.call(this, key);
    });
    open('/wallet');
    await shows('phrase');
  });

  const OLD = { type: 'created', address: `0x${'b2'.repeat(20)}` };
  it.each([
    ['an old record', () => localStorage.setItem('wrfcoin_wallet', JSON.stringify(OLD))],
    ['a damaged old record', () => localStorage.setItem('wrfcoin_wallet', '{broken')],
    ['an old record only in this tab', () => { setSecureWallet(OLD); expect(localStorage.getItem('wrfcoin_wallet')).toBeNull(); }],
    ['a damaged old record only in this tab', () => sessionStorage.setItem('wrfcoin_wallet_secure', '{broken')],
    ['an old imported wallet', () => localStorage.setItem('wrfcoin_wallet_imported', JSON.stringify(OLD))],
    ['an old imported wallet only in this tab', () => setSecureImportedWallet(OLD)],
    ['a wallet restored from a backup file in 2025', () => localStorage.setItem('wrfcoin_wallet_restored', '{}')],
    ['the wallet list of 2025', () => localStorage.setItem('wrfcoin_wallets', '[{}]')],
    ['the account list of 2025', () => localStorage.setItem('wrfcoin_accounts', '[{}]')],
  ])('%s next to a passkey wallet: the phrase wallet, and the record stays as it is', async (_name, saveOld) => {
    save({ passkey: PASSKEY });
    saveOld();
    const before = JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
    open('/wallet');
    await shows('phrase');
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).toBe(before);
  });

  it('this tab\'s storage cannot be read: not certain, so never "no phrase wallet"', () => {
    save({ passkey: PASSKEY });
    const read = Storage.prototype.getItem;
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(function get(key) {
      if (this === window.sessionStorage) throw new Error('blocked');
      return read.call(this, key);
    });
    expect(holdsNoPhraseWallet()).toBe(false);
  });

  it('never goes by who is signed in: a passkey session with both wallets saved still opens the phrase wallet', async () => {
    save({ phrase: VAULT, passkey: PASSKEY });
    const { readSavedWallets } = await import('../../components/wallet/WalletSwitcher');
    setAuthToken(`h.${Buffer.from(JSON.stringify({ sub: readSavedWallets().passkey })).toString('base64url')}.s`);
    open('/wallet');
    await shows('phrase');
  });

  it('an unknown part after the # counts as none and is not repeated', async () => {
    save({ phrase: VAULT, passkey: PASSKEY });
    open('/wallet#Passkeyz');
    await shows('phrase');
    expect(document.body.textContent).not.toContain('Passkeyz');
  });
});

describe('the passkey wallet', () => {
  it.each([[{ phrase: VAULT, passkey: PASSKEY }], [{ phrase: VAULT }], [{}]])('/wallet/passkey always leads to it, never to the phrase wallet (saved: %j)', async saved => {
    save(saved);
    open('/wallet/passkey?from=mail');
    await shows('passkey');
    expect(url()).toBe('/wallet?from=mail#passkey');
    expect(screen.queryByText(/^phrase /)).toBeNull();
  });

  it('switching between them mounts one at a time, and Back returns', async () => {
    save({ phrase: VAULT, passkey: PASSKEY });
    open('/wallet');
    await shows('phrase');
    await act(async () => go('/wallet#passkey'));
    await shows('passkey');
    expect(screen.queryByText(/^phrase /)).toBeNull();
    await act(async () => go(-1));
    await shows('phrase');
    expect(screen.queryByText(/^passkey /)).toBeNull();
  });

  it('only the phrase wallet gets the wallet provider, as before', async () => {
    open('/wallet');
    await waitFor(() => expect(screen.getByText('phrase inside the provider')).toBeTruthy());
    await act(async () => go('/wallet#passkey'));
    await waitFor(() => expect(screen.getByText('passkey outside the provider')).toBeTruthy());
  });

  it('a wallet added while the page is open does not swap the page', async () => {
    save({ passkey: PASSKEY });
    const view = open('/wallet');
    await shows('passkey');
    save({ phrase: VAULT });
    view.rerender(<MemoryRouter initialEntries={['/wallet']}><Probe /><Routes>{walletRoutes()}</Routes></MemoryRouter>);
    await shows('passkey');
  });

  it('passkeys off: /wallet/passkey is no page, and #passkey or a saved passkey opens the phrase wallet', async () => {
    features.passkeyWallet = false;
    save({ passkey: PASSKEY });
    open('/wallet/passkey');
    expect(screen.queryByText(/provider/)).toBeNull();
    cleanup();
    open('/wallet#passkey');
    await shows('phrase');
    cleanup();
    open('/wallet');
    await shows('phrase');
  });
});
