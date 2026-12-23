// An old record goes back to where it was and never signs in beside an encrypted wallet. A wallet of today must not
// count as one: its owner would be locked out of the tab.
import { describe, expect, it } from '@jest/globals';
import { isOldWalletRecord } from '../oldWalletRecord';

const address = `0x${'44'.repeat(20)}`;

describe('isOldWalletRecord', () => {
  it.each(['created', 'imported', 'imported-mnemonic', 'imported-private'])('type "%s", address only: old', type => {
    expect(isOldWalletRecord({ type, address })).toBe(true);
  });
  it.each([
    ['words', { mnemonic: 'invented words' }], ['encrypted words', { encryptedMnemonic: { data: 'x' } }], ['a key', { privateKey: '0xinvented' }],
  ])('%s without a type: old', (_name, secret) => {
    expect(isOldWalletRecord({ address, ...secret })).toBe(true);
  });
  it.each([
    ['what wallet setup writes', { address, publicKey: 'ab'.repeat(32) }],
    ['the social sign-in', { address, type: 'social-google', created: '2026-01-01T00:00:00.000Z' }],
    ['the social sign-in', { address, type: 'social-apple', created: '2026-01-01T00:00:00.000Z' }],
    ['a word that only starts alike', { address, type: 'importedly' }],
    ['a type that is no text', { address, type: 1 }],
    ['nothing', null],
  ])('%s: not old', (_name, record) => {
    expect(isOldWalletRecord(record)).toBe(false);
  });
});
