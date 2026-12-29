/** @jest-environment jsdom */
/** What else a browser may hold of a wallet: it is named, never shown, and only deleted when it is exactly that record. */
import { afterAll, beforeAll, beforeEach, expect, it, jest } from '@jest/globals';

const { findWalletLeftovers, leftoverConfirmText, removeWalletLeftover, walletLeftovers } = await import('../walletLeftovers.ts');
const { CANNOT_MAKE_ROOM_MESSAGE, forgetOldRecordInTab, forgetWalletInTab, getSecureWallet, returnOldWalletRecord, setSecureImportedWallet, setSecureWallet } = await import('../secureWalletStorage.ts');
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
  // Seed tab directly without calling returnOldWalletRecord on B first.
  setSecureWallet({ address: C, publicKey: '00' });
  const secret = sessionStorage.getItem('wrfcoin_wallet_session_secret')!;
  const enc = (obj: unknown) => {
    // Use setSecureWallet on an empty destination first, then restore B.
    localStorage.removeItem('wrfcoin_wallet');
    setSecureWallet(obj);
    const out = sessionStorage.getItem('wrfcoin_wallet_secure')!;
    localStorage.setItem('wrfcoin_wallet', rawB);
    return out;
  };
  sessionStorage.setItem('wrfcoin_wallet_secure', enc(JSON.parse(rawA)));
  expect(sessionStorage.getItem('wrfcoin_wallet_session_secret')).not.toBeNull();
  const found = findWalletLeftovers();
  expect(found.map(i => [i.kind, i.name, i.address])).toEqual([
    ['old', 'wrfcoin_wallet', B],
    ['old', 'wrfcoin_wallet_kept_1', A],
  ]);
  expect(localStorage.getItem('wrfcoin_wallet')).toBe(rawB);
  expect(localStorage.getItem('wrfcoin_wallet_kept_1')).toBe(rawA);
  expect(holdsNoPhraseWallet()).toBe(false);
  expect(secret.length).toBeGreaterThan(0);
});

it('preserves three old records under wrfcoin_wallet and wrfcoin_wallet_kept_N without duplicates', async () => {
  const C = `0x${'c3'.repeat(20)}`;
  const rawB = JSON.stringify({ type: 'created', address: B, mnemonic: 'record b' });
  const rawC = JSON.stringify({ type: 'created', address: C, mnemonic: 'record c' });
  const rawA = JSON.stringify({ type: 'imported', address: A, mnemonic: 'record a' });
  setSecureWallet(JSON.parse(rawA));
  const tabA = sessionStorage.getItem('wrfcoin_wallet_secure')!;
  localStorage.setItem('wrfcoin_wallet', rawB);
  localStorage.setItem('wrfcoin_wallet_kept_1', rawC);

  const first = findWalletLeftovers();
  expect(first.map(i => [i.name, i.address])).toEqual([
    ['wrfcoin_wallet', B],
    ['wrfcoin_wallet_kept_1', C],
    ['wrfcoin_wallet_kept_2', A],
  ]);
  // Returning the same record again creates no duplicate.
  sessionStorage.setItem('wrfcoin_wallet_secure', tabA);
  expect(findWalletLeftovers().map(i => i.name)).toEqual([
    'wrfcoin_wallet',
    'wrfcoin_wallet_kept_1',
    'wrfcoin_wallet_kept_2',
  ]);
  // Deleting one kept record clears only that record (and its matching tab copy), leaving B and C intact.
  const kept2 = first.find(i => i.name === 'wrfcoin_wallet_kept_2')!;
  await expect(removeWalletLeftover(kept2)).resolves.toBe(true);
  expect(sessionStorage.getItem('wrfcoin_wallet_secure')).toBeNull();
  expect(localStorage.getItem('wrfcoin_wallet')).toBe(rawB);
  expect(localStorage.getItem('wrfcoin_wallet_kept_1')).toBe(rawC);
  expect(localStorage.getItem('wrfcoin_wallet_kept_2')).toBeNull();
  // Removing wrfcoin_wallet leaves kept_1, and holdsNoPhraseWallet stays false.
  await expect(removeWalletLeftover(first[0])).resolves.toBe(true);
  expect(holdsNoPhraseWallet()).toBe(false);
});

it('refuses to clear or replace tab copy when storage refuses or read-back mismatches', () => {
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
  expect(() => returnOldWalletRecord()).toThrow(CANNOT_MAKE_ROOM_MESSAGE);
  expect(() => setSecureWallet({ address: A, publicKey: '00' })).toThrow(CANNOT_MAKE_ROOM_MESSAGE);
  expect(sessionStorage.getItem('wrfcoin_wallet_secure')).toBe(tabPayload);
  expect(sessionStorage.getItem('wrfcoin_wallet_session_secret')).toBe(secret);
  expect(localStorage.getItem('wrfcoin_wallet')).toBe(rawB);

  // Read-back mismatch is also refused.
  spy.mockImplementation(function (this: Storage, key: string, value: string) {
    if (key.startsWith('wrfcoin_wallet_kept_')) return realSet.call(this, key, 'corrupted');
    return realSet.call(this, key, value);
  });
  expect(() => returnOldWalletRecord()).toThrow(CANNOT_MAKE_ROOM_MESSAGE);
  expect(sessionStorage.getItem('wrfcoin_wallet_secure')).toBe(tabPayload);
  expect(sessionStorage.getItem('wrfcoin_wallet_session_secret')).toBe(secret);
});

it('keeps undecodable tab payloads and session secret untouched across all storage helpers', () => {
  sessionStorage.setItem('wrfcoin_wallet_session_secret', 'wrfcoin_keep_secret');
  sessionStorage.setItem('wrfcoin_wallet_secure', '{broken');
  expect(() => returnOldWalletRecord()).toThrow(CANNOT_MAKE_ROOM_MESSAGE);
  expect(() => setSecureWallet({ address: A, publicKey: '00' })).toThrow(CANNOT_MAKE_ROOM_MESSAGE);
  forgetWalletInTab(A);
  forgetOldRecordInTab(JSON.stringify(OLD));
  expect(sessionStorage.getItem('wrfcoin_wallet_secure')).toBe('{broken');
  expect(sessionStorage.getItem('wrfcoin_wallet_session_secret')).toBe('wrfcoin_keep_secret');

  sessionStorage.removeItem('wrfcoin_wallet_secure');
  sessionStorage.setItem('wrfcoin_wallet_imported_secure', '{broken-imported');
  expect(() => returnOldWalletRecord()).toThrow(CANNOT_MAKE_ROOM_MESSAGE);
  expect(() => setSecureImportedWallet({ address: A, publicKey: '00' })).toThrow(CANNOT_MAKE_ROOM_MESSAGE);
  expect(sessionStorage.getItem('wrfcoin_wallet_imported_secure')).toBe('{broken-imported');
  expect(sessionStorage.getItem('wrfcoin_wallet_session_secret')).toBe('wrfcoin_keep_secret');
});
