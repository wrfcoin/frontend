import EncryptionService from './encryptionService';
import {
  KEPT_OLD_RECORD_PREFIX,
  OLD_RECORD_KEY,
  isOldWalletRecord,
  keptOldRecordKeys,
} from './oldWalletRecord';

const WALLET_KEY = 'wrfcoin_wallet_secure';
const IMPORTED_KEY = 'wrfcoin_wallet_imported_secure';
const SESSION_SECRET_KEY = 'wrfcoin_wallet_session_secret';
const ACTIVE_PROVIDER_KEY = 'wrfcoin_active_provider';

export const CANNOT_MAKE_ROOM_MESSAGE =
  'This browser could not safely keep the old wallet record in this tab, so nothing was cleared or replaced. Free some browser storage and try again.';

function canUseStorage(): boolean {
  return typeof window !== 'undefined' && !!window.sessionStorage;
}

function getSessionSecret(): string {
  if (!canUseStorage()) return 'wrfcoin-fallback-secret';
  const existing = sessionStorage.getItem(SESSION_SECRET_KEY);
  if (existing) return existing;
  const arr = new Uint8Array(16);
  crypto.getRandomValues(arr);
  const generated = 'wrfcoin_' + Array.from(arr, b => b.toString(16).padStart(2, '0')).join('');
  sessionStorage.setItem(SESSION_SECRET_KEY, generated);
  return generated;
}

function encryptPayload(payload: unknown): string {
  const secret = getSessionSecret();
  return JSON.stringify(EncryptionService.encrypt(JSON.stringify(payload), secret));
}

function decryptPayload<T>(raw: string | null): T | null {
  if (!raw || !canUseStorage()) return null;
  try {
    const secret = sessionStorage.getItem(SESSION_SECRET_KEY);
    if (!secret) return null;
    const encrypted = JSON.parse(raw);
    return JSON.parse(EncryptionService.decrypt(encrypted, secret)) as T;
  } catch {
    return null;
  }
}

function canonicalJson(raw: string): string | null {
  try {
    return JSON.stringify(JSON.parse(raw));
  } catch {
    return null;
  }
}

/**
 * Durably stores an old wallet record without overwriting an occupied slot and
 * without duplicating an already-preserved identical record. Verifies exact
 * read-back before returning; throws on any refusal or quota error.
 */
function storeOldRecordDurably(serialized: string): string {
  try {
    const candidates = [OLD_RECORD_KEY, ...keptOldRecordKeys()];
    for (const key of candidates) {
      const existing = localStorage.getItem(key);
      if (existing !== null && (existing === serialized || canonicalJson(existing) === serialized)) {
        return key;
      }
    }
    let target = OLD_RECORD_KEY;
    if (localStorage.getItem(OLD_RECORD_KEY) !== null) {
      // Destination occupied by a different record: keep beside it under a separate listed key.
      let nextIndex = 1;
      while (localStorage.getItem(`${KEPT_OLD_RECORD_PREFIX}${nextIndex}`) !== null) {
        nextIndex += 1;
      }
      target = `${KEPT_OLD_RECORD_PREFIX}${nextIndex}`;
    }
    localStorage.setItem(target, serialized);
    if (localStorage.getItem(target) !== serialized) {
      throw new Error(CANNOT_MAKE_ROOM_MESSAGE);
    }
    return target;
  } catch {
    throw new Error(CANNOT_MAKE_ROOM_MESSAGE);
  }
}

function preserveOldRecordInKey(key: string): void {
  const rawInTab = sessionStorage.getItem(key);
  if (!rawInTab) return;
  const copy = decryptPayload<Record<string, unknown>>(rawInTab);
  if (copy === null) {
    throw new Error(CANNOT_MAKE_ROOM_MESSAGE);
  }
  if (!isOldWalletRecord(copy)) return;
  storeOldRecordDurably(JSON.stringify(copy));
}

/**
 * Before this file stopped moving it, an old saved wallet record ended up in the tab, sometimes the only copy there
 * is. Puts it back durably — into `wrfcoin_wallet` if free, or beside an occupied record under a separate listed
 * `wrfcoin_wallet_kept_N` key. Throws when the tab payload cannot be decoded or storage refuses, and the tab must
 * then keep its copy and session secret.
 */
export function returnOldWalletRecord(): void {
  if (!canUseStorage()) return;
  for (const key of [WALLET_KEY, IMPORTED_KEY]) {
    preserveOldRecordInKey(key);
  }
}

/**
 * This tab's wallet. An older version of the site saved a wallet in localStorage['wrfcoin_wallet'], sometimes the only
 * copy there is, so neither saving nor reading a wallet here moves, changes or deletes that record. Only the person
 * may remove it.
 */
export function setSecureWallet(payload: unknown): void {
  if (!canUseStorage()) return;
  returnOldWalletRecord();
  sessionStorage.setItem(WALLET_KEY, encryptPayload(payload));
}

/**
 * This tab's wallet or, when the tab has none, the old saved record, read where it is. `tabOnly` leaves the old
 * record out: it is for reading, and whoever connects a wallet has to ask for it on purpose (CustomWalletProvider).
 */
export function getSecureWallet<T = Record<string, unknown>>({ tabOnly = false } = {}): T | null {
  if (!canUseStorage()) return null;
  const inSession = sessionStorage.getItem(WALLET_KEY);
  // A copy that cannot be read is no wallet: the old record may be a different one, so it never takes its place.
  if (inSession) return decryptPayload<T>(inSession);
  if (tabOnly) return null;
  try {
    return JSON.parse(localStorage.getItem(OLD_RECORD_KEY) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

export function setSecureImportedWallet(payload: unknown): void {
  if (!canUseStorage()) return;
  preserveOldRecordInKey(IMPORTED_KEY);
  sessionStorage.setItem(IMPORTED_KEY, encryptPayload(payload));
}

export function getSecureImportedWallet<T = Record<string, unknown>>(): T | null {
  if (!canUseStorage()) return null;
  return decryptPayload<T>(sessionStorage.getItem(IMPORTED_KEY));
}

/**
 * A wallet was removed from this browser: its address and public key leave this tab too. Any other wallet stays, and so
 * does an old record with the same address, which may be the only copy: it goes back to where it was, never away.
 */
export function forgetWalletInTab(address: string): void {
  if (!canUseStorage()) return;
  for (const key of [WALLET_KEY, IMPORTED_KEY]) {
    const raw = sessionStorage.getItem(key);
    if (!raw) continue;
    const copy = decryptPayload<{ address?: unknown }>(raw);
    if (copy === null) continue; // Undecodable tab payload: keep untouched.
    if (String(copy?.address ?? '').toLowerCase() !== address.toLowerCase()) continue;
    if (!isOldWalletRecord(copy)) sessionStorage.removeItem(key);
    else try { preserveOldRecordInKey(key); } catch { /* The browser refuses: the tab keeps it. */ }
  }
}

/**
 * The person deleted the old record `raw`: this tab's copy of it goes too, or the tab would put it back. A copy of
 * another old record stays.
 */
export function forgetOldRecordInTab(raw: string): void {
  if (!canUseStorage()) return;
  const target = canonicalJson(raw);
  if (target === null) return;
  for (const key of [WALLET_KEY, IMPORTED_KEY]) {
    const rawInTab = sessionStorage.getItem(key);
    if (!rawInTab) continue;
    const copy = decryptPayload<Record<string, unknown>>(rawInTab);
    if (!isOldWalletRecord(copy)) continue;
    if (target === JSON.stringify(copy)) sessionStorage.removeItem(key);
  }
}

export function setActiveProvider(providerType: string): void {
  if (!canUseStorage()) return;
  sessionStorage.setItem(ACTIVE_PROVIDER_KEY, providerType);
  localStorage.removeItem(ACTIVE_PROVIDER_KEY);
}

export function getActiveProvider(): string | null {
  if (!canUseStorage()) return null;
  const current = sessionStorage.getItem(ACTIVE_PROVIDER_KEY);
  if (current) return current;
  const legacy = localStorage.getItem(ACTIVE_PROVIDER_KEY);
  if (legacy) {
    setActiveProvider(legacy);
    return legacy;
  }
  return null;
}

export function clearActiveProvider(): void {
  if (!canUseStorage()) return;
  sessionStorage.removeItem(ACTIVE_PROVIDER_KEY);
  localStorage.removeItem(ACTIVE_PROVIDER_KEY);
}
