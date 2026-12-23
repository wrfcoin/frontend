import { WRFCOIN_CHAIN_ID, WRFCOIN_NETWORK_ID } from '../../config/network';

/**
 * The last send of each wallet on this chain, kept until the chain has moved past it. The same rule as the
 * phone app's pending send: the account number (nonce) is saved right before the post, so a lost answer, a
 * reload or another tab still knows about it, and a new send waits.
 *
 * Only the number, the time and the state are saved: no key, recipient or amount.
 */

/**
 * How long a send waits with no answer from the chain. As on the phone: a little longer than the node's
 * 10-minute window for the same number.
 */
export const PENDING_SEND_LIMIT_MS = 11 * 60_000;

/** posted: no clear answer yet. accepted: the node took it. passed: the account's number has moved past it. */
export type PendingSendState = 'posted' | 'accepted' | 'passed';
export interface PendingSend { readonly nonce: string; readonly at: number; readonly state: PendingSendState }

/** A new send must wait, or the last one has only now been found to be past. Nothing was sent. */
export class SendWaitsError extends Error {
  constructor() { super('Your last transfer comes first. Nothing new was sent.'); this.name = 'SendWaitsError'; }
}

const PREFIX = 'wrfcoin.pending-send.v1';
const keyFor = (address: string) => `${PREFIX}.${WRFCOIN_NETWORK_ID}.${WRFCOIN_CHAIN_ID ?? 'none'}.${address.toLowerCase()}`;

// Storage can be off (private windows). The lock then still works in this tab until it is reloaded.
const memory = new Map<string, string>();
const listeners = new Set<() => void>();

/** The saved text, for change detection. */
export function pendingSendSnapshot(address: string): string | null {
  const key = keyFor(address);
  if (memory.has(key)) return memory.get(key)!;
  try { return localStorage.getItem(key); } catch { return null; }
}

export function parsePendingSend(raw: string | null): PendingSend | null {
  if (!raw) return null;
  try {
    const { nonce, at, state } = JSON.parse(raw);
    if (typeof nonce !== 'string' || !/^\d{1,20}$/.test(nonce) || typeof at !== 'number' || !Number.isFinite(at)) return null;
    if (state !== 'posted' && state !== 'accepted' && state !== 'passed') return null;
    return { nonce, at, state };
  } catch { return null; }
}

export const readPendingSend = (address: string) => parsePendingSend(pendingSendSnapshot(address));

function write(address: string, send: PendingSend | null): void {
  const key = keyFor(address);
  memory.delete(key);
  try {
    if (send) localStorage.setItem(key, JSON.stringify(send)); else localStorage.removeItem(key);
  } catch { if (send) memory.set(key, JSON.stringify(send)); }
  listeners.forEach(listener => listener());
}

/** False while the browser could not save the last send: this tab knows about it, a reload would not. */
export const pendingSendSaved = (address: string) => !memory.has(keyFor(address));

/** Tells the caller about changes made here and in other tabs. */
export function subscribePendingSend(listener: () => void): () => void {
  const onStorage = ({ key }: { key: string | null }) => { if (key === null || key.startsWith(PREFIX)) listener(); };
  listeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(listener); window.removeEventListener('storage', onStorage); };
}

/** A time in the future means the clock moved: never wait on that. */
export function pendingSendOverdue(send: PendingSend, now = Date.now()): boolean {
  const elapsed = now - send.at;
  return elapsed < 0 || elapsed >= PENDING_SEND_LIMIT_MS;
}

const same = (a: PendingSend | null, b: PendingSend) => a !== null && a.nonce === b.nonce && a.at === b.at;

/** Compares the saved send with the account's number, just read from the chain. */
export function notePendingNonce(address: string, chainNonce: string): PendingSend | null {
  const send = readPendingSend(address);
  if (!send || send.state === 'passed' || BigInt(chainNonce) <= BigInt(send.nonce)) return send;
  const passed: PendingSend = { ...send, state: 'passed' };
  write(address, passed);
  return passed;
}

/**
 * Throws unless a new send may go ahead with `nonce`, the account's number just read from the chain. If the
 * number has moved past the saved send, that is recorded and this attempt stops, so the person sees it first.
 */
export function assertCanSend(address: string, nonce: string): void {
  const before = readPendingSend(address);
  if (!before || before.state === 'passed') return;
  if (notePendingNonce(address, nonce)?.state === 'passed' || !pendingSendOverdue(before)) throw new SendWaitsError();
}

/** Call right before the post. Returns what to do with the answer; with no call the send stays unclear. */
export function beginSend(address: string, nonce: string): { accepted: () => void; refused: () => void } {
  assertCanSend(address, nonce);
  const replaced = readPendingSend(address);
  const send: PendingSend = { nonce, at: Date.now(), state: 'posted' };
  write(address, send);
  // Another tab may have changed the record since; then it is no longer this send's to change.
  const mine = (next: PendingSend | null) => {
    const current = readPendingSend(address);
    if (same(current, send) && current!.state === 'posted') write(address, next);
  };
  return { accepted: () => mine({ ...send, state: 'accepted' }), refused: () => mine(replaced) };
}

/** Removes the note about a send the chain has moved past. One that is still waiting stays. */
export function dismissPendingSend(address: string): void {
  if (readPendingSend(address)?.state === 'passed') write(address, null);
}
