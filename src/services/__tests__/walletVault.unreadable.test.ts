/** @jest-environment jsdom */
/** A saved wallet that cannot be read: it may be replaced only after a proven copy, and a good one never. */
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, jest } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';

Object.defineProperty(globalThis.crypto, 'subtle', { value: webcrypto.subtle, configurable: true });
const { mnemonic, address } = JSON.parse(readFileSync('contract-fixtures/wallet-key-scheme-vector.json', 'utf8')) as { mnemonic: string; address: string };
const vault = await import('../walletVault.ts');
const { createWebLocksStub, installWebLocks } = await import('../__fixtures__/webLocksStub.ts');

const KEY = 'wrfcoin_wallet_vault_v1';
const PASSKEY = 'wrfcoin.passkey.credential.v1';
const PASSWORD = 'correct horse 1';
const OTHER = `0x${'22'.repeat(20)}`;
const NOW = new Date('2026-12-23T12:00:00Z');
const COPY = 'wrfcoin_wallet_unreadable_2026-12-23T12-00-00Z';
let good = '';
let uninstall: () => void = () => {};
beforeAll(async () => {
  uninstall = installWebLocks(createWebLocksStub());
  localStorage.clear();
  await vault.saveVault(mnemonic, address, PASSWORD);
  good = localStorage.getItem(KEY) as string;
}, 60_000);
afterAll(() => uninstall());
beforeEach(() => { localStorage.clear(); localStorage.setItem(PASSKEY, 'the other wallet'); });
afterEach(() => { jest.restoreAllMocks(); expect(localStorage.getItem(PASSKEY)).toBe('the other wallet'); });

const without = (part: string) => { const r = JSON.parse(good); delete r[part]; return JSON.stringify(r); };
const damaged = (): Array<[string, string, string | null]> => [
  ['not JSON', '{broken', null], ['cut in half', good.slice(0, good.length >> 1), address.toLowerCase()],
  ['a part missing', without('ct'), address.toLowerCase()], ['empty text', '', null],
];
const seen = () => vault.readUnreadableVault() as NonNullable<ReturnType<typeof vault.readUnreadableVault>>;
const stored = () => Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) as string).sort().map(k => [k, localStorage.getItem(k)]));
/** Storage that refuses some writes, as a full disk does. */
const refuse = (when: (key: string) => boolean) => {
  const real = Storage.prototype.setItem;
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function set(this: Storage, k: string, v: string) {
    if (when(k)) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    real.call(this, k, v);
  });
};

it.each([0, 1, 2, 3])('damage %#: the words restore the wallet and the old record is kept byte for byte', async i => {
  const [, raw, hint] = damaged()[i];
  localStorage.setItem(KEY, raw);
  expect(seen()).toEqual({ raw, address: hint });
  await expect(vault.replaceUnreadableVault(mnemonic, address, PASSWORD, { seen: seen(), now: NOW })).resolves.toBe(COPY);
  expect(localStorage.getItem(COPY)).toBe(raw);
  await expect(vault.unlockVault(PASSWORD)).resolves.toEqual({ mnemonic, address });
  expect(vault.readUnreadableVault()).toBeNull();
  expect(vault.unreadableCopies()).toEqual([COPY]);
}, 60_000);

it('a wallet that is fine, or none at all, is never offered for replacement and never replaced', async () => {
  expect(vault.readUnreadableVault()).toBeNull();
  await expect(vault.replaceUnreadableVault(mnemonic, address, PASSWORD, { seen: { raw: '', address: null } })).rejects.toMatchObject({ code: 'changed' });
  localStorage.setItem(KEY, good);
  expect(vault.readUnreadableVault()).toBeNull();
  const before = stored();
  await expect(vault.replaceUnreadableVault(mnemonic, address, PASSWORD, { seen: { raw: good, address: null }, otherAddressConfirmed: true })).rejects.toMatchObject({ code: 'readable' });
  expect(stored()).toEqual(before);
});

it('another address needs a second yes', async () => {
  localStorage.setItem(KEY, without('ct'));
  const before = stored();
  await expect(vault.replaceUnreadableVault(mnemonic, OTHER, PASSWORD, { seen: seen(), now: NOW })).rejects.toMatchObject({ code: 'other-address' });
  expect(stored()).toEqual(before);
  await expect(vault.replaceUnreadableVault(mnemonic, OTHER, PASSWORD, { seen: seen(), otherAddressConfirmed: true, now: NOW })).resolves.toBe(COPY);
  expect(vault.readVault()?.address).toBe(OTHER);
}, 60_000);

it('full disk: no copy, no replacement', async () => {
  localStorage.setItem(KEY, '{broken');
  const before = stored();
  refuse(key => key.startsWith('wrfcoin_wallet_unreadable_'));
  await expect(vault.replaceUnreadableVault(mnemonic, address, PASSWORD, { seen: seen(), now: NOW })).rejects.toMatchObject({ code: 'no-copy' });
  expect(stored()).toEqual(before);
}, 60_000);

it('a copy that does not read back the same: no replacement', async () => {
  localStorage.setItem(KEY, '{broken');
  const real = Storage.prototype.setItem;
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function set(this: Storage, k: string, v: string) { real.call(this, k, k === COPY ? v.slice(1) : v); });
  await expect(vault.replaceUnreadableVault(mnemonic, address, PASSWORD, { seen: seen(), now: NOW })).rejects.toMatchObject({ code: 'no-copy' });
  expect(localStorage.getItem(KEY)).toBe('{broken');
}, 60_000);

it('room for the copy but not for the wallet: the old record stays, and the next try uses the same copy', async () => {
  localStorage.setItem(KEY, '{broken');
  refuse(key => key === KEY);
  await expect(vault.replaceUnreadableVault(mnemonic, address, PASSWORD, { seen: seen(), now: NOW })).rejects.toMatchObject({ code: 'not-saved' });
  expect(localStorage.getItem(KEY)).toBe('{broken');
  jest.restoreAllMocks();
  await expect(vault.replaceUnreadableVault(mnemonic, address, PASSWORD, { seen: seen(), now: new Date('2026-12-24T00:00:00Z') })).resolves.toBe(COPY);
  expect(vault.unreadableCopies()).toEqual([COPY]);
}, 60_000);

it('two tabs at the same time: one replaces, the other is refused and touches nothing', async () => {
  localStorage.setItem(KEY, '{broken');
  const both = { seen: seen(), now: NOW };
  const results = await Promise.allSettled([
    vault.replaceUnreadableVault(mnemonic, address, PASSWORD, both), vault.replaceUnreadableVault(mnemonic, OTHER, PASSWORD, both),
  ]);
  expect(results[0]).toEqual({ status: 'fulfilled', value: COPY });
  expect((results[1] as PromiseRejectedResult).reason).toMatchObject({ code: 'readable' });
  expect(vault.readVault()?.address).toBe(address);
  expect(vault.unreadableCopies()).toHaveLength(1);
}, 60_000);

it.each([['a good wallet', () => good, 'readable'], ['another damaged record', () => '{other', 'changed']])('%s written by a tab without the lock meanwhile is kept', async (_name, text, code) => {
  localStorage.setItem(KEY, '{broken');
  const pending = vault.replaceUnreadableVault(mnemonic, address, PASSWORD, { seen: seen(), now: NOW });
  setTimeout(() => localStorage.setItem(KEY, text()), 0);
  await expect(pending).rejects.toMatchObject({ code });
  expect(localStorage.getItem(KEY)).toBe(text());
  expect(vault.unreadableCopies()).toEqual([]);
}, 60_000);

it('an earlier, different copy of the same second is never overwritten', async () => {
  localStorage.setItem(COPY, 'an older record');
  localStorage.setItem(KEY, '{broken');
  await expect(vault.replaceUnreadableVault(mnemonic, address, PASSWORD, { seen: seen(), now: NOW })).resolves.toBe(`${COPY}_2`);
  expect(localStorage.getItem(COPY)).toBe('an older record');
}, 60_000);

it('removing a copy is its own step and can only remove a copy', async () => {
  localStorage.setItem(COPY, '{broken');
  localStorage.setItem(KEY, good);
  await vault.removeUnreadableCopy(KEY);
  await vault.removeUnreadableCopy(PASSKEY);
  expect(localStorage.getItem(KEY)).toBe(good);
  await vault.removeUnreadableCopy(COPY);
  expect(vault.unreadableCopies()).toEqual([]);
  expect(localStorage.getItem(KEY)).toBe(good);
});

it('nothing about the record is logged, and no error message quotes it', async () => {
  const raw = '{"words":"SECRET-MARKER one two three"';
  localStorage.setItem(KEY, raw);
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map(name => jest.spyOn(console, name).mockImplementation(() => {}));
  refuse(key => key.startsWith('wrfcoin_wallet_unreadable_'));
  const failure = await vault.replaceUnreadableVault(mnemonic, address, PASSWORD, { seen: seen(), now: NOW }).catch((e: Error) => e);
  expect(String(failure)).toContain('could not be copied');
  expect(String(failure)).not.toContain('SECRET-MARKER');
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
}, 60_000);
