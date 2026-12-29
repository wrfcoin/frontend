/** @jest-environment jsdom */
/** What else a browser may hold of a wallet: it is named, never shown, and only deleted when it is exactly that record. */
import { afterAll, beforeAll, beforeEach, expect, it, jest } from '@jest/globals';

const { findWalletLeftovers, leftoverConfirmText, removeWalletLeftover, walletLeftovers } = await import('../walletLeftovers.ts');
const {
  TAB_STORAGE_FULL_MESSAGE,
  TAB_UNREADABLE_MESSAGE,
  TabPreserveError,
  forgetOldRecordInTab,
  forgetWalletInTab,
  getSecureWallet,
  hasUnreadableTabWallet,
  returnOldWalletRecord,
  setSecureImportedWallet,
  setSecureWallet,
} = await import('../secureWalletStorage.ts');
const { isKeptOldRecordKey, keptOldRecordKeys } = await import('../oldWalletRecord.ts');
const { holdsNoPhraseWallet } = await import('../walletVault.ts');
const { createWebLocksStub, installWebLocks } = await import('../__fixtures__/webLocksStub.ts');
let uninstall: () => void = () => {};
beforeAll(() => { uninstall = installWebLocks(createWebLocksStub()); });
afterAll(() => uninstall());

const VAULT = 'wrfcoin_wallet_vault_v1';
const COPY = 'wrfcoin_wallet_unreadable_2026-12-23T12-00-00Z';
const A = `0x${'a1'.repeat(20)}`;
const B = `0x${'b2'.repeat(20)}`;
const GOOD = JSON.stringify({ v: 1, scheme: 'ed25519-slip10-master-v1', address: A, kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: 600_000, salt: 'AA==' }, cipher: { name: 'AES-GCM', iv: 'AA==' }, ct: 'AA==' });
const OLD = { type: 'created', address: B, mnemonic: 'invented words, not a wallet' };
beforeEach(() => { jest.restoreAllMocks(); localStorage.clear(); sessionStorage.clear(); });
const names = () => walletLeftovers().map(item => [item.kind, item.name, item.address]);

it('a saved wallet that is fine, a passkey and other settings are never listed', () => {
  localStorage.setItem(VAULT, GOOD);
  localStorage.setItem('wrfcoin.passkey.credential.v1', `{"address":"${B}"}`);
  localStorage.setItem('wrfcoin-theme-mode', 'dark');
  expect(walletLeftovers()).toEqual([]);
});

it('lists a damaged wallet, every old name and every kept copy, each with its own address', () => {
  localStorage.setItem(VAULT, GOOD.slice(0, 120));
  localStorage.setItem('wrfcoin_wallet', JSON.stringify(OLD));
  localStorage.setItem('wrfcoin_wallet_imported', '{broken');
  localStorage.setItem('wrfcoin_wallets', JSON.stringify([{ address: A }, { address: B }]));
  localStorage.setItem(COPY, GOOD.slice(0, 120));
  expect(names()).toEqual([['unreadable', VAULT, A], ['old', 'wrfcoin_wallet', B], ['old', 'wrfcoin_wallet_imported', null], ['old', 'wrfcoin_wallets', null], ['copy', COPY, A]]);
  expect(walletLeftovers().map(leftoverConfirmText)).toEqual(['a1a1', 'b2b2', 'delete', 'delete', 'a1a1']);
  expect(walletLeftovers()[4].keptOn).toBe('2026-12-23');
});

it.each(['wrfcoin_wallet', 'wrfcoin_wallet_imported', 'wrfcoin_wallets', COPY])('deletes %s alone', async name => {
  localStorage.setItem(VAULT, GOOD);
  for (const key of ['wrfcoin_wallet', 'wrfcoin_wallet_imported', 'wrfcoin_wallets', COPY]) localStorage.setItem(key, JSON.stringify(OLD));
  await expect(removeWalletLeftover(walletLeftovers().find(item => item.name === name)!)).resolves.toBe(true);
  expect(localStorage.getItem(name)).toBeNull();
  expect(localStorage).toHaveLength(4);
  expect(localStorage.getItem(VAULT)).toBe(GOOD);
});

it('a record that changed since it was shown stays', async () => {
  localStorage.setItem('wrfcoin_wallet', JSON.stringify(OLD));
  const [item] = walletLeftovers();
  localStorage.setItem('wrfcoin_wallet', JSON.stringify({ ...OLD, address: A }));
  await expect(removeWalletLeftover(item)).resolves.toBe(false);
  expect(localStorage.getItem('wrfcoin_wallet')).toContain(A);
});

it('a damaged wallet can be deleted; one that can be read never, whatever is asked', async () => {
  localStorage.setItem(VAULT, '{broken');
  const [item] = walletLeftovers();
  localStorage.setItem(VAULT, GOOD);
  await expect(removeWalletLeftover(item)).resolves.toBe(false);
  await expect(removeWalletLeftover({ ...item, raw: GOOD })).resolves.toBe(false);
  await expect(removeWalletLeftover({ ...item, kind: 'old', raw: GOOD })).resolves.toBe(false);
  await expect(removeWalletLeftover({ ...item, kind: 'copy', raw: GOOD })).resolves.toBe(false);
  expect(localStorage.getItem(VAULT)).toBe(GOOD);
  localStorage.setItem(VAULT, '{broken');
  await expect(removeWalletLeftover(item)).resolves.toBe(true);
  expect(localStorage.getItem(VAULT)).toBeNull();
});

it('only wallet records can be deleted here, no other key', async () => {
  localStorage.setItem('wrfcoin.passkey.credential.v1', 'x');
  for (const kind of ['old', 'copy', 'unreadable'] as const) await expect(removeWalletLeftover({ kind, name: 'wrfcoin.passkey.credential.v1', raw: 'x', address: null, keptOn: null })).resolves.toBe(false);
  expect(localStorage.getItem('wrfcoin.passkey.credential.v1')).toBe('x');
});

it('an old record that only this tab holds is found, and once deleted the tab does not bring it back', async () => {
  setSecureWallet(OLD);
  expect(walletLeftovers()).toEqual([]);
  const [item] = findWalletLeftovers();
  expect(item).toMatchObject({ kind: 'old', address: B });
  await expect(removeWalletLeftover(item)).resolves.toBe(true);
  setSecureWallet({ address: A, publicKey: 'ab' });
  expect(findWalletLeftovers()).toEqual([]);
  expect(getSecureWallet()).toEqual({ address: A, publicKey: 'ab' });
});

it('deleting one old record leaves a different one that lies in the tab', async () => {
  localStorage.setItem('wrfcoin_wallet', JSON.stringify({ ...OLD, address: A }));
  setSecureWallet(OLD);
  await removeWalletLeftover(walletLeftovers()[0]);
  expect(findWalletLeftovers().map(item => item.address)).toEqual([B]);
});

it('a kept copy counts as a trace of a phrase wallet, so /wallet stays on the page that lists it', () => {
  expect(holdsNoPhraseWallet()).toBe(true);
  localStorage.setItem(COPY, '{broken');
  expect(holdsNoPhraseWallet()).toBe(false);
});

it('keeps both records when the tab holds old record A and wrfcoin_wallet holds different record B', () => {
  const C = `0x${'c3'.repeat(20)}`;
  const rawB = JSON.stringify({ type: 'created', address: B, mnemonic: 'record b words' });
  const rawA = JSON.stringify({ type: 'imported', address: A, mnemonic: 'record a words' });
  localStorage.setItem('wrfcoin_wallet', rawB);
  setSecureWallet({ address: C, publicKey: '00' });
  const secret = sessionStorage.getItem('wrfcoin_wallet_session_secret')!;
  const enc = (obj: unknown) => {
    localStorage.removeItem('wrfcoin_wallet');
    setSecureWallet(obj);
    const out = sessionStorage.getItem('wrfcoin_wallet_secure')!;
    localStorage.setItem('wrfcoin_wallet', rawB);
    return out;
  };
  sessionStorage.setItem('wrfcoin_wallet_secure', enc(JSON.parse(rawA)));
  expect(sessionStorage.getItem('wrfcoin_wallet_session_secret')).not.toBeNull();
  const found = findWalletLeftovers();
  expect(found.map(i => [i.kind, i.address])).toEqual([
    ['old', B],
    ['old', A],
  ]);
  expect(found[0].name).toBe('wrfcoin_wallet');
  expect(isKeptOldRecordKey(found[1].name)).toBe(true);
  expect(localStorage.getItem('wrfcoin_wallet')).toBe(rawB);
  expect(localStorage.getItem(found[1].name)).toBe(rawA);
  expect(holdsNoPhraseWallet()).toBe(false);
  expect(secret.length).toBeGreaterThan(0);
});

it('drops numeric kept keys and only recognizes UUID kept keys', () => {
  expect(isKeptOldRecordKey('wrfcoin_wallet_kept_1')).toBe(false);
  expect(isKeptOldRecordKey('wrfcoin_wallet_kept_123')).toBe(false);
  localStorage.setItem('wrfcoin_wallet_kept_1', JSON.stringify(OLD));
  expect(keptOldRecordKeys()).toEqual([]);
  expect(walletLeftovers()).toEqual([]);
  const uuidKey = 'wrfcoin_wallet_kept_11111111-2222-4333-8444-555555555555';
  expect(isKeptOldRecordKey(uuidKey)).toBe(true);
  localStorage.setItem(uuidKey, JSON.stringify(OLD));
  expect(keptOldRecordKeys()).toEqual([uuidKey]);
});

it.each(['base free', 'base occupied'])('two tabs writing different records (%s) with B completing right before A setItem preserve both', mode => {
  const C = `0x${'c3'.repeat(20)}`;
  const rawBase = JSON.stringify({ type: 'created', address: C, mnemonic: 'base record' });
  const rawA = JSON.stringify({ type: 'imported', address: A, mnemonic: 'tab a record' });
  const rawB = JSON.stringify({ type: 'imported', address: B, mnemonic: 'tab b record' });
  if (mode === 'base occupied') localStorage.setItem('wrfcoin_wallet', rawBase);

  setSecureWallet(JSON.parse(rawA));
  const realSet = Storage.prototype.setItem;
  let injectedB = false;
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
    if (!injectedB && key.startsWith('wrfcoin_wallet_kept_')) {
      injectedB = true;
      // Model Tab B completing its full write and read-back right before Tab A's setItem runs.
      const keyB = 'wrfcoin_wallet_kept_22222222-3333-4444-8555-666666666666';
      realSet.call(this, keyB, rawB);
      expect(this.getItem(keyB)).toBe(rawB);
    }
    realSet.call(this, key, value);
  });

  returnOldWalletRecord();
  expect(injectedB).toBe(true);
  const stored = walletLeftovers().filter(i => i.kind === 'old').map(i => i.address).sort();
  const expected = mode === 'base occupied' ? [A, B, C].sort() : [A, B].sort();
  expect(stored).toEqual(expected);
});

it('concurrent delete of an identical record in another tab right before A clears does not lose A', () => {
  const rawA = JSON.stringify({ type: 'imported', address: A, mnemonic: 'record a words' });
  setSecureWallet(JSON.parse(rawA));
  const realSet = Storage.prototype.setItem;
  const oldKey = 'wrfcoin_wallet_kept_33333333-4444-4555-8666-777777777777';
  realSet.call(localStorage, oldKey, rawA);

  let deleted = false;
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
    if (!deleted && key.startsWith('wrfcoin_wallet_kept_')) {
      deleted = true;
      // Another tab deletes the existing identical record right as Tab A preserves.
      localStorage.removeItem(oldKey);
    }
    realSet.call(this, key, value);
  });

  returnOldWalletRecord();
  sessionStorage.removeItem('wrfcoin_wallet_secure');
  expect(deleted).toBe(true);
  expect(findWalletLeftovers().map(i => [i.kind, i.address])).toEqual([['old', A]]);
});

it('lists identical copies once, deletes all identical copies including this tab, and keeps different records', async () => {
  const C = `0x${'c3'.repeat(20)}`;
  const rawA = JSON.stringify({ type: 'imported', address: A, mnemonic: 'record a' });
  const rawAFormatted = `{ "type": "imported",  "address": "${A}",\n "mnemonic": "record a" }`;
  const rawC = JSON.stringify({ type: 'created', address: C, mnemonic: 'record c' });
  const key1 = 'wrfcoin_wallet_kept_44444444-5555-4666-8777-888888888888';
  const key2 = 'wrfcoin_wallet_kept_55555555-6666-4777-8888-999999999999';
  const keyOther = 'wrfcoin_wallet_kept_66666666-7777-4888-8999-000000000000';
  setSecureWallet(JSON.parse(rawA));
  localStorage.setItem('wrfcoin_wallet', rawAFormatted);
  localStorage.setItem(key1, rawA);
  localStorage.setItem(key2, rawA);
  localStorage.setItem(keyOther, rawC);

  const list = walletLeftovers();
  expect(list.map(i => [i.name, i.address])).toEqual([
    ['wrfcoin_wallet', A],
    [keyOther, C],
  ]);

  await expect(removeWalletLeftover(list[0])).resolves.toBe(true);
  expect(localStorage.getItem('wrfcoin_wallet')).toBeNull();
  expect(localStorage.getItem(key1)).toBeNull();
  expect(localStorage.getItem(key2)).toBeNull();
  expect(sessionStorage.getItem('wrfcoin_wallet_secure')).toBeNull();
  expect(localStorage.getItem(keyOther)).toBe(rawC);
  expect(holdsNoPhraseWallet()).toBe(false);
});

it('getSecureWallet falls back to a single unique kept record when wrfcoin_wallet is absent, and returns null for two distinct kept records', () => {
  const key1 = 'wrfcoin_wallet_kept_77777777-8888-4999-8aaa-bbbbbbbbbbbb';
  const key2 = 'wrfcoin_wallet_kept_88888888-9999-4aaa-8bbb-cccccccccccc';
  const rawA = JSON.stringify({ type: 'imported', address: A, mnemonic: 'record a' });
  const rawB = JSON.stringify({ type: 'imported', address: B, mnemonic: 'record b' });
  localStorage.setItem(key1, rawA);
  expect(getSecureWallet()).toEqual(JSON.parse(rawA));
  // Identical duplicate still resolves uniquely.
  localStorage.setItem(key2, rawA);
  expect(getSecureWallet()).toEqual(JSON.parse(rawA));
  // Two distinct kept records force the person to choose in the list.
  localStorage.setItem(key2, rawB);
  expect(getSecureWallet()).toBeNull();
});

it('refuses to clear or replace tab copy when storage refuses or read-back mismatches with storage-full error', () => {
  const rawB = JSON.stringify({ type: 'created', address: B });
  setSecureWallet(OLD);
  const tabPayload = sessionStorage.getItem('wrfcoin_wallet_secure');
  const secret = sessionStorage.getItem('wrfcoin_wallet_session_secret');
  localStorage.setItem('wrfcoin_wallet', rawB);

  const realSet = Storage.prototype.setItem;
  const spy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
    if (key.startsWith('wrfcoin_wallet_kept_')) throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' });
    realSet.call(this, key, value);
  });
  expect(() => returnOldWalletRecord()).toThrow(TAB_STORAGE_FULL_MESSAGE);
  try {
    setSecureWallet({ address: A, publicKey: '00' });
    throw new Error('should have thrown');
  } catch (err) {
    expect(err).toBeInstanceOf(TabPreserveError);
    expect((err as InstanceType<typeof TabPreserveError>).code).toBe('storage-full');
  }
  expect(sessionStorage.getItem('wrfcoin_wallet_secure')).toBe(tabPayload);
  expect(sessionStorage.getItem('wrfcoin_wallet_session_secret')).toBe(secret);
  expect(localStorage.getItem('wrfcoin_wallet')).toBe(rawB);

  spy.mockImplementation(function (this: Storage, key: string, value: string) {
    if (key.startsWith('wrfcoin_wallet_kept_')) return realSet.call(this, key, 'corrupted');
    return realSet.call(this, key, value);
  });
  expect(() => returnOldWalletRecord()).toThrow(TAB_STORAGE_FULL_MESSAGE);
  expect(sessionStorage.getItem('wrfcoin_wallet_secure')).toBe(tabPayload);
  expect(sessionStorage.getItem('wrfcoin_wallet_session_secret')).toBe(secret);
});

it('keeps undecodable and empty-string tab payloads and session secret untouched with unreadable error', () => {
  for (const bad of ['{broken', '']) {
    sessionStorage.clear();
    sessionStorage.setItem('wrfcoin_wallet_session_secret', 'wrfcoin_keep_secret');
    sessionStorage.setItem('wrfcoin_wallet_secure', bad);
    expect(hasUnreadableTabWallet()).toBe(true);
    expect(getSecureWallet()).toBeNull();
    try {
      returnOldWalletRecord();
      throw new Error('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(TabPreserveError);
      expect((err as InstanceType<typeof TabPreserveError>).code).toBe('unreadable');
      expect((err as Error).message).toBe(TAB_UNREADABLE_MESSAGE);
    }
    expect(() => setSecureWallet({ address: A, publicKey: '00' })).toThrow(TAB_UNREADABLE_MESSAGE);
    forgetWalletInTab(A);
    forgetOldRecordInTab(JSON.stringify(OLD));
    expect(sessionStorage.getItem('wrfcoin_wallet_secure')).toBe(bad);
    expect(sessionStorage.getItem('wrfcoin_wallet_session_secret')).toBe('wrfcoin_keep_secret');
  }

  sessionStorage.clear();
  sessionStorage.setItem('wrfcoin_wallet_session_secret', 'wrfcoin_keep_secret');
  sessionStorage.setItem('wrfcoin_wallet_imported_secure', '{broken-imported');
  expect(hasUnreadableTabWallet()).toBe(true);
  expect(() => returnOldWalletRecord()).toThrow(TAB_UNREADABLE_MESSAGE);
  expect(() => setSecureImportedWallet({ address: A, publicKey: '00' })).toThrow(TAB_UNREADABLE_MESSAGE);
  expect(sessionStorage.getItem('wrfcoin_wallet_imported_secure')).toBe('{broken-imported');
  expect(sessionStorage.getItem('wrfcoin_wallet_session_secret')).toBe('wrfcoin_keep_secret');
});

it('does not pile up duplicate copies when an old record sits in the imported tab key across 5 connects and 5 keepInTab checks', () => {
  setSecureImportedWallet(OLD);
  for (let i = 0; i < 5; i += 1) {
    setSecureWallet({ address: A, publicKey: `ab${i}` });
    returnOldWalletRecord({ keepInTab: true });
    forgetWalletInTab(B);
  }
  expect(keptOldRecordKeys()).toHaveLength(1);
  expect(localStorage.getItem(keptOldRecordKeys()[0])).toBe(JSON.stringify(OLD));
  expect(sessionStorage.getItem('wrfcoin_wallet_imported_secure')).not.toBeNull();
});

it('writes zero kept copies when the primary tab key is readable and the imported tab key is corrupt (REVIEW-X)', () => {
  setSecureWallet(OLD);
  sessionStorage.setItem('wrfcoin_wallet_imported_secure', '{corrupt-imported');
  for (let i = 0; i < 5; i += 1) {
    expect(() => returnOldWalletRecord()).toThrow(TAB_UNREADABLE_MESSAGE);
    expect(() => setSecureWallet({ address: A, publicKey: `ab${i}` })).toThrow(TAB_UNREADABLE_MESSAGE);
  }
  expect(keptOldRecordKeys()).toHaveLength(0);
  expect(getSecureWallet({ tabOnly: true })).toEqual(OLD);
  expect(sessionStorage.getItem('wrfcoin_wallet_imported_secure')).toBe('{corrupt-imported');
});
