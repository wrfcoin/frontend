/** @jest-environment jsdom */
/** An old record with readable words: its wallet gets a password, and the record goes only after that wallet opened. */
import { readFileSync } from 'node:fs';
import { createHash, webcrypto } from 'node:crypto';
import { jest } from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

Object.defineProperty(globalThis.crypto, 'subtle', { value: webcrypto.subtle, configurable: true });
const { default: WalletLeftovers } = await import('../WalletLeftovers');
const { NO_OFFER, PASSWORD_RULE, DELETE_FAILED } = await import('../SaveOldWallet');
const { deleteSavedOldRecord, oldWalletState, saveAndOpenOldWallet } = await import('../../../services/oldWalletSave');
const { walletLeftovers } = await import('../../../services/walletLeftovers');
const { saveVault, unlockVault, VAULT_KEY } = await import('../../../services/walletVault');
const { getSecureWallet, setSecureWallet } = await import('../../../services/secureWalletStorage');
const { createWebLocksStub, installWebLocks } = await import('../../../services/__fixtures__/webLocksStub');
// Loaded on demand by the page; loaded here first, so that no wait in a test depends on it.
const { sha256 } = await import('ethers');
// ethers' Node SHA-256 returns a Buffer of another realm in jsdom; the same hash, copied to this one.
sha256.register(data => new Uint8Array(createHash('sha256').update(data).digest()));
afterAll(() => { sha256.register(sha256._); });
await import('../../../services/walletCrypto/firstPartyKeys');

const own = JSON.parse(readFileSync('contract-fixtures/wallet-key-scheme-vector-24.json', 'utf8'));
const other = JSON.parse(readFileSync('contract-fixtures/wallet-key-scheme-vector.json', 'utf8'));
const OLD = 'wrfcoin_wallet';
const PASSWORD = 'invented password';
// Unusual spacing on purpose: the record must stay the same byte for byte.
const RECORD = `{ "type":"imported",  "address": "${own.address}",\n "mnemonic": "${own.mnemonic}" }`;
const withWords = (mnemonic: string, address?: string) => JSON.stringify({ type: 'created', address, mnemonic });
const stored = () => localStorage.getItem(OLD);

let uninstall = () => {};
let logs: jest.SpiedFunction<typeof console.log>[];
beforeAll(() => { uninstall = installWebLocks(createWebLocksStub()); });
afterAll(() => uninstall());
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  logs = (['log', 'info', 'warn', 'error'] as const).map(name => jest.spyOn(console, name).mockImplementation(() => {}) as unknown as jest.SpiedFunction<typeof console.log>);
});
const noSecrets = () => {
  const values = [...document.querySelectorAll('input')].filter(input => input.type !== 'password').map(input => input.value).join(' ');
  const seen = document.body.innerHTML + values + JSON.stringify(logs.map(spy => spy.mock.calls));
  for (const phrase of [own.mnemonic, other.mnemonic]) {
    const words = phrase.split(' ');
    expect(seen.includes(words.slice(0, 3).join(' '))).toBe(false);
    expect(seen.includes(words.slice(-3).join(' '))).toBe(false);
  }
  expect(seen.includes(PASSWORD)).toBe(false);
};
afterEach(() => { noSecrets(); cleanup(); jest.restoreAllMocks(); });

const type = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });
const openDialog = async () => { render(<WalletLeftovers />); fireEvent.click(await screen.findByTestId(`old-wallet-save-${OLD}`)); await screen.findByTestId('old-wallet-password'); };
const save = async () => {
  await openDialog(); type('old-wallet-password', PASSWORD); type('old-wallet-again', PASSWORD);
  fireEvent.click(screen.getByTestId('old-wallet-confirm'));
  return screen.findByTestId('old-wallet-delete', {}, { timeout: 5000 });
};
const item = () => walletLeftovers().find(entry => entry.name === OLD)!;

it('saves the same wallet with the password, and deletes the record only after the yes', async () => {
  localStorage.setItem(OLD, RECORD);
  const remove = await save();
  noSecrets();
  await expect(unlockVault(PASSWORD)).resolves.toEqual({ mnemonic: own.mnemonic, address: own.address });
  expect(localStorage.getItem(VAULT_KEY)!.includes(own.mnemonic)).toBe(false);
  expect(stored() === RECORD).toBe(true);
  expect(remove).toBeDisabled();
  fireEvent.click(remove);
  expect(stored() === RECORD).toBe(true);
  fireEvent.click(screen.getByTestId('old-wallet-agree'));
  fireEvent.click(remove);
  await waitFor(() => expect(stored()).toBeNull());
  await waitFor(() => expect(screen.queryByTestId('wallet-leftovers')).toBeNull());
  expect((await unlockVault(PASSWORD)).address).toBe(own.address);
});

it.each([
  ['before saving', async () => { await openDialog(); type('old-wallet-password', PASSWORD); fireEvent.click(screen.getByRole('button', { name: 'Cancel' })); }],
  ['after saving', async () => { await save(); fireEvent.click(screen.getByRole('button', { name: 'Keep the old record' })); }],
  ['by closing the page after the yes was ticked', async () => { await save(); fireEvent.click(screen.getByTestId('old-wallet-agree')); cleanup(); }],
])('stopping %s leaves the record byte for byte', async (_, stop) => {
  localStorage.setItem(OLD, RECORD);
  await stop();
  expect(stored() === RECORD).toBe(true);
});

it.each([['short', 'short', 'short'], ['typed differently', PASSWORD, `${PASSWORD}!`]])('a password that is %s saves nothing', async (_, first, second) => {
  localStorage.setItem(OLD, RECORD);
  await openDialog(); type('old-wallet-password', first); type('old-wallet-again', second);
  fireEvent.click(screen.getByTestId('old-wallet-confirm'));
  expect(await screen.findByText(PASSWORD_RULE)).toBeInTheDocument();
  expect(localStorage.getItem(VAULT_KEY)).toBeNull();
  type('old-wallet-password', ''); type('old-wallet-again', '');
});

it('the same wallet already saved: its password is checked, and it is never written again', async () => {
  localStorage.setItem(OLD, RECORD);
  await saveVault(own.mnemonic, own.address, PASSWORD);
  const vault = localStorage.getItem(VAULT_KEY);
  await openDialog();
  expect(screen.queryByTestId('old-wallet-again')).toBeNull();
  type('old-wallet-password', 'not the password');
  fireEvent.click(screen.getByTestId('old-wallet-confirm'));
  expect(await screen.findByText('Wrong password. Nothing was changed.', {}, { timeout: 5000 })).toBeInTheDocument();
  expect(screen.queryByTestId('old-wallet-delete')).toBeNull();
  type('old-wallet-password', PASSWORD);
  fireEvent.click(screen.getByTestId('old-wallet-confirm'));
  expect(await screen.findByTestId('old-wallet-delete', {}, { timeout: 5000 })).toBeDisabled();
  expect(localStorage.getItem(VAULT_KEY)).toBe(vault);
  expect(stored() === RECORD).toBe(true);
});

it.each([['another wallet', () => saveVault(other.mnemonic, other.address, PASSWORD)], ['a damaged wallet', async () => localStorage.setItem(VAULT_KEY, '{broken')]])('%s is saved here: nothing is offered, and it is never replaced', async (_, put) => {
  localStorage.setItem(OLD, RECORD);
  await put();
  const vault = localStorage.getItem(VAULT_KEY);
  render(<WalletLeftovers />);
  expect(await screen.findByText(NO_OFFER['other-wallet']!)).toBeInTheDocument();
  expect(screen.queryByTestId(`old-wallet-save-${OLD}`)).toBeNull();
  await expect(saveAndOpenOldWallet(item(), PASSWORD, true)).rejects.toMatchObject({ code: 'other-wallet' });
  expect([localStorage.getItem(VAULT_KEY), stored() === RECORD]).toEqual([vault, true]);
});

it.each([
  ['give another address', withWords(own.mnemonic, other.address)],
  ['name no address', withWords(own.mnemonic)],
  ['fail their checksum', withWords(Array(12).fill('abandon').join(' '), own.address)],
])('words that %s: the notice, and no offer', async (_, record) => {
  localStorage.setItem(OLD, record);
  render(<WalletLeftovers />);
  expect(await screen.findByText(NO_OFFER.unproven!)).toBeInTheDocument();
  expect(screen.getByText(/saved here without a password/)).toBeInTheDocument();
  expect(screen.queryByTestId(`old-wallet-save-${OLD}`)).toBeNull();
  await expect(saveAndOpenOldWallet(item(), PASSWORD, true)).rejects.toMatchObject({ code: 'unproven' });
  expect([localStorage.getItem(VAULT_KEY), stored() === record]).toEqual([null, true]);
});

it('a record without readable words, a kept copy and a damaged wallet get no offer', async () => {
  localStorage.setItem(OLD, `{"type":"created","address":"${own.address}"}`);
  localStorage.setItem(VAULT_KEY, RECORD);
  localStorage.setItem('wrfcoin_wallet_unreadable_2026-12-23T12-00-00Z', RECORD);
  await expect(Promise.all(walletLeftovers().map(oldWalletState))).resolves.toEqual(['no-words', 'no-words', 'no-words']);
});

it.each([['gone', null], ['another one', '{"other":1}']])('the saved wallet is %s before the yes: the old record stays', async (_, now) => {
  localStorage.setItem(OLD, RECORD);
  const remove = await save();
  if (now === null) localStorage.removeItem(VAULT_KEY); else localStorage.setItem(VAULT_KEY, now);
  fireEvent.click(screen.getByTestId('old-wallet-agree'));
  fireEvent.click(remove);
  expect(await screen.findByText(DELETE_FAILED)).toBeInTheDocument();
  expect(stored() === RECORD).toBe(true);
});

it('the browser refuses to save: said so, the record stays', async () => {
  localStorage.setItem(OLD, RECORD);
  await openDialog(); type('old-wallet-password', PASSWORD); type('old-wallet-again', PASSWORD);
  const set = Storage.prototype.setItem;
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
    if (key === VAULT_KEY) throw new Error('QuotaExceededError');
    set.call(this, key, value);
  });
  fireEvent.click(screen.getByTestId('old-wallet-confirm'));
  expect(await screen.findByText(/did not save the wallet/, {}, { timeout: 5000 })).toBeInTheDocument();
  expect(screen.queryByTestId('old-wallet-delete')).toBeNull();
  expect(stored() === RECORD).toBe(true);
});

it('a record that changed is neither saved nor deleted, and this tab\'s copy goes with a deleted one', async () => {
  localStorage.setItem(OLD, RECORD);
  const shown = item();
  localStorage.setItem(OLD, withWords(other.mnemonic, other.address));
  await expect(saveAndOpenOldWallet(shown, PASSWORD, true)).rejects.toMatchObject({ code: 'changed' });
  expect(localStorage.getItem(VAULT_KEY)).toBeNull();
  localStorage.setItem(OLD, RECORD);
  setSecureWallet(JSON.parse(RECORD));
  const opened = await saveAndOpenOldWallet(shown, PASSWORD, true);
  await expect(deleteSavedOldRecord(shown, opened)).resolves.toBe(true);
  expect([stored(), getSecureWallet()]).toEqual([null, null]);
});

it.each([
  ['a second account', { accounts: [{ address: other.address, privateKey: 'invented' }] }],
  ['a second account without an address', { accounts: [{ privateKey: 'invented' }] }],
  ['a key', { privateKey: 'invented' }],
  ['an unknown field', { note: 'invented' }],
  ['another address in a field', { name: `"address":"${other.address}"`, linked: { address: other.address } }],
])('a record that also holds %s: no offer, and it stays', async (_, more) => {
  const record = JSON.stringify({ type: 'created', address: own.address, mnemonic: own.mnemonic, ...more });
  localStorage.setItem(OLD, record);
  render(<WalletLeftovers />);
  expect(await screen.findByText(NO_OFFER['holds-more']!)).toBeInTheDocument();
  expect(screen.queryByTestId(`old-wallet-save-${OLD}`)).toBeNull();
  await expect(saveAndOpenOldWallet(item(), PASSWORD, true)).rejects.toMatchObject({ code: 'holds-more' });
  expect([localStorage.getItem(VAULT_KEY), stored() === record]).toEqual([null, true]);
});

it('the plain fields the early versions wrote do not stand in the way', async () => {
  localStorage.setItem(OLD, JSON.stringify({
    name: 'My wallet', address: own.address, publicKey: '0x01', derivationPath: 'm', type: 'created', encrypted: true,
    sessionId: 's', balance: 0, created: '2025-07-01T00:00:00.000Z', mnemonic: own.mnemonic,
  }));
  await expect(oldWalletState(item())).resolves.toBe('can-save');
});

it('saved or removed by another tab since the page was shown: nothing is saved or opened', async () => {
  localStorage.setItem(OLD, RECORD);
  await expect(saveAndOpenOldWallet(item(), PASSWORD, false)).rejects.toMatchObject({ code: 'changed' });
  expect(localStorage.getItem(VAULT_KEY)).toBeNull();
  await saveVault(own.mnemonic, own.address, PASSWORD);
  await expect(saveAndOpenOldWallet(item(), PASSWORD, true)).rejects.toMatchObject({ code: 'changed' });
  expect(stored() === RECORD).toBe(true);
});

it('a password typed once never becomes a new password', async () => {
  localStorage.setItem(OLD, RECORD);
  await saveVault(own.mnemonic, own.address, PASSWORD);
  await openDialog(); type('old-wallet-password', PASSWORD);
  localStorage.removeItem(VAULT_KEY); // another tab; this one has not heard of it yet
  fireEvent.click(screen.getByTestId('old-wallet-confirm'));
  expect(await screen.findByText(/^Something changed in the meantime/, {}, { timeout: 5000 })).toBeInTheDocument();
  expect(localStorage.getItem(VAULT_KEY)).toBeNull();
  expect(stored() === RECORD).toBe(true);
  type('old-wallet-password', '');
});

it('the words are no React key, and a record that changes closes its dialog', async () => {
  localStorage.setItem(OLD, RECORD);
  await openDialog();
  const row = screen.getByTestId('wallet-leftovers') as unknown as Record<string, unknown>;
  type Fiber = { key: string | null; child: Fiber | null; sibling: Fiber | null };
  const keys: string[] = [];
  const walk = (fiber: Fiber | null) => { for (let f = fiber; f; f = f.sibling) { if (f.key !== null) keys.push(String(f.key)); walk(f.child); } };
  walk((row[Object.keys(row).find(name => name.startsWith('__reactFiber$'))!] as Fiber).child);
  expect(keys.includes(OLD)).toBe(true); // the rows were really looked at
  expect(keys.some(key => key.includes(own.mnemonic.split(' ').slice(0, 3).join(' ')))).toBe(false);
  localStorage.setItem(OLD, `${RECORD} `);
  fireEvent(window, new Event('storage'));
  await waitFor(() => expect(screen.queryByTestId('old-wallet-password')).toBeNull());
  expect(stored() === `${RECORD} `).toBe(true);
});
