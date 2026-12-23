/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

Object.assign(globalThis, { __VITE_ENV__: { VITE_WRFCOIN_CHAIN_ID: '888', VITE_WRFCOIN_NETWORK_ID: 'testnet' } });
const {
  assertCanSend, beginSend, dismissPendingSend, notePendingNonce, readPendingSend, subscribePendingSend, PENDING_SEND_LIMIT_MS, SendWaitsError,
} = await import('../pendingSend');

const A = '0x' + 'a'.repeat(40);
const B = '0x' + 'b'.repeat(40);
const KEY = `wrfcoin.pending-send.v1.testnet.888.${A}`;
let now = 1_800_000_000_000;
beforeEach(() => { localStorage.clear(); now = 1_800_000_000_000; jest.spyOn(Date, 'now').mockImplementation(() => now); });
afterEach(() => { jest.restoreAllMocks(); });

describe('the last send of a wallet', () => {
  it('saves only the number, the time and the state, per wallet and chain', () => {
    beginSend(A.toUpperCase().replace('0X', '0x'), '7');
    expect(Object.keys(localStorage)).toEqual([KEY]);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ nonce: '7', at: now, state: 'posted' });
    expect(() => assertCanSend(B, '7')).not.toThrow();
  });

  it('blocks the same number, and a clear refusal lets it be used again at once', () => {
    const send = beginSend(A, '7');
    expect(() => beginSend(A, '7')).toThrow(SendWaitsError);
    send.refused();
    expect(readPendingSend(A)).toBeNull();
    expect(() => beginSend(A, '7')).not.toThrow();
  });

  it('retry after the block: the first try with the next number stops and records that the chain moved on', () => {
    beginSend(A, '7');
    now += 80_000;
    expect(() => assertCanSend(A, '8')).toThrow(SendWaitsError);
    expect(readPendingSend(A)?.state).toBe('passed');
    expect(() => beginSend(A, '8')).not.toThrow();
  });

  it('retry after the block also stops when the time limit is over', () => {
    beginSend(A, '7');
    now += PENDING_SEND_LIMIT_MS * 2;
    expect(() => beginSend(A, '8')).toThrow(SendWaitsError);
    expect(readPendingSend(A)).toMatchObject({ nonce: '7', state: 'passed' });
  });

  it.each([[PENDING_SEND_LIMIT_MS - 1, true], [PENDING_SEND_LIMIT_MS, false], [-1, false]])('unchanged number after %d ms: waits = %s', (ms, waits) => {
    beginSend(A, '7');
    now += ms;
    if (waits) expect(() => assertCanSend(A, '7')).toThrow(SendWaitsError); else expect(() => assertCanSend(A, '7')).not.toThrow();
  });

  it('a refused retry after the limit puts the first send back', () => {
    beginSend(A, '7');
    const first = readPendingSend(A);
    now += PENDING_SEND_LIMIT_MS;
    beginSend(A, '7').refused();
    expect(readPendingSend(A)).toEqual(first);
    expect(() => assertCanSend(A, '8')).toThrow(SendWaitsError);
  });

  it('compares numbers as whole numbers, not as text or floats', () => {
    beginSend(A, '9007199254740993');
    expect(notePendingNonce(A, '9007199254740993')?.state).toBe('posted');
    expect(notePendingNonce(A, '9007199254740994')?.state).toBe('passed');
    beginSend(B, '9');
    expect(notePendingNonce(B, '10')?.state).toBe('passed');
  });

  it('a late answer does not change a record another tab has moved on', () => {
    const send = beginSend(A, '7');
    notePendingNonce(A, '8');
    send.accepted(); send.refused();
    expect(readPendingSend(A)?.state).toBe('passed');
  });

  it('only a send the chain has moved past can be dismissed', () => {
    beginSend(A, '7').accepted();
    dismissPendingSend(A);
    expect(readPendingSend(A)?.state).toBe('accepted');
    notePendingNonce(A, '8'); dismissPendingSend(A);
    expect(readPendingSend(A)).toBeNull();
  });

  it('still blocks in this tab when storage is off', () => {
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    const send = beginSend(A, '7');
    expect(() => beginSend(A, '7')).toThrow(SendWaitsError);
    send.refused();
    expect(() => assertCanSend(A, '7')).not.toThrow();
  });

  it('ignores an unreadable record and tells listeners about changes here and in other tabs', () => {
    localStorage.setItem(KEY, '{"nonce":7}');
    expect(readPendingSend(A)).toBeNull();
    const seen = jest.fn(); const stop = subscribePendingSend(seen);
    beginSend(A, '7'); expect(seen).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new window.StorageEvent('storage', { key: KEY })); expect(seen).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new window.StorageEvent('storage', { key: 'other' })); expect(seen).toHaveBeenCalledTimes(2);
    stop(); dismissPendingSend(A); notePendingNonce(A, '8'); expect(seen).toHaveBeenCalledTimes(2);
  });
});
