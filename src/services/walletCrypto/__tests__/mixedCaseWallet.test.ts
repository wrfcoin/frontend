/** @jest-environment jsdom */
// A wallet saved long ago with capital letters in its words has the address those exact words gave. Every place that
// signs with the saved words must still find that key, and must refuse words that do not give the saved address.
import { afterAll, beforeAll, beforeEach, expect, it } from '@jest/globals';
import { createHash, webcrypto } from 'node:crypto';
import { sha256 } from 'ethers';
import { createWebLocksStub, installWebLocks } from '../../__fixtures__/webLocksStub';
import { bytesToHex, deriveAccount, deriveLegacyMixedCaseAccount } from '../firstPartyKeys';
import { saveVault } from '../../walletVault';
import type { WalletLeftover } from '../../walletLeftovers';

(globalThis as any).__VITE_ENV__ = { VITE_WRFCOIN_CHAIN_ID: '888' };
const { withOwnerKey } = await import('../deviceSession');
const { signSubmitterKeyAction } = await import('../stationSubmitterKey');
const { oldWalletState, saveAndOpenOldWallet } = await import('../../oldWalletSave');
const { CustomWalletProvider } = await import('../../walletProviders/CustomWalletProvider.js');
Object.defineProperty(globalThis.crypto, 'subtle', { value: webcrypto.subtle, configurable: true });
// ethers' Node SHA-256 returns a Buffer of another realm in jsdom; the same hash, copied to this one.
sha256.register(data => new Uint8Array(createHash('sha256').update(data).digest()));
let uninstall = () => {};
beforeAll(() => { uninstall = installWebLocks(createWebLocksStub()); });
afterAll(() => { uninstall(); sha256.register(sha256._); });

const PASSWORD = 'public test password';
// The public BIP-39 test phrase, never a real wallet.
const plain = `${'abandon '.repeat(11)}about`;
const mixed = `Abandon ${'abandon '.repeat(10)}ABOUT`;
const old = deriveLegacyMixedCaseAccount(mixed);
const today = deriveAccount(plain);
const other = `0x${'2'.repeat(40)}`;
const item = (address: string) => ({ kind: 'old', name: 'wrfcoin_wallet', address, raw: JSON.stringify({ address, mnemonic: mixed }) }) as WalletLeftover;
const connect = (address: string) => new CustomWalletProvider().connect({ address, mnemonic: mixed } as never);

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

it('the two spellings give two addresses', () => {
  expect(old.address).not.toBe(today.address);
});

it('signs in on this device with the key of the saved address', async () => {
  await saveVault(mixed, old.address, PASSWORD);
  expect(await withOwnerKey(old.address, PASSWORD, account => bytesToHex(account.publicKey))).toBe(bytesToHex(old.publicKey));
});

it('changes a station key with the key of the saved address', async () => {
  await saveVault(mixed, old.address, PASSWORD);
  const signed = await signSubmitterKeyAction({ stationId: 'station-relay-1', ownerAddress: old.address, ownerNonce: 4,
    observedAtHeight: 30000, relayPubkey: null }, PASSWORD);
  expect(JSON.stringify(signed)).toContain(bytesToHex(old.publicKey));
});

it('refuses words that do not give the saved address', async () => {
  await saveVault(mixed, other, PASSWORD);
  await expect(withOwnerKey(other, PASSWORD, () => 'signed')).rejects.toThrow();
});

it.each([['capital letters', old.address, mixed], ['lower case', today.address, plain]])(
  'rescues an old record whose address came from %s', async (_name, address, words) => {
    const record = item(address);
    localStorage.setItem(record.name, record.raw);
    expect(await oldWalletState(record)).toBe('can-save');
    await saveAndOpenOldWallet(record, PASSWORD, true);
    expect(await withOwnerKey(address, PASSWORD, account => account.address)).toBe(address);
    expect(words.toLowerCase()).toBe(plain);
  });

it('does not rescue a record that names another address', async () => {
  expect(await oldWalletState(item(other))).toBe('unproven');
});

it('refuses to confirm deletion when the stored vault holds lowercased words that do not match the mixed-case address', async () => {
  const record = item(old.address);
  localStorage.setItem(record.name, record.raw);
  // Simulate a vault that wrongly stored lowercased words for the legacy exact-case address.
  await saveVault(plain, old.address, PASSWORD);
  await expect(saveAndOpenOldWallet(record, PASSWORD, false)).rejects.toMatchObject({ code: 'wrong-password' });
});

it('connects such a wallet as one that can sign, and any other address as receive-only', async () => {
  expect((await connect(old.address)).receiveOnly).toBe(false);
  expect((await connect(other)).receiveOnly).toBe(true);
});
