import EncryptionService from './encryptionService';
import {
  OLD_RECORD_KEY,
  canonicalRecordKey,
  isOldWalletRecord,
  keptOldRecordKeys,
  newKeptOldRecordKey,
} from './oldWalletRecord';

const WALLET_KEY = 'wrfcoin_wallet_secure';
const IMPORTED_KEY = 'wrfcoin_wallet_imported_secure';
const SESSION_SECRET_KEY = 'wrfcoin_wallet_session_secret';
const ACTIVE_PROVIDER_KEY = 'wrfcoin_active_provider';

export type TabPreserveCode = 'storage-full' | 'unreadable';

export class TabPreserveError extends Error {
  constructor(readonly code: TabPreserveCode, message: string) {
    super(message);
    this.name = 'TabPreserveError';
  }
}

export const TAB_STORAGE_FULL_MESSAGE =
  'This browser could not save the old wallet record from this tab because storage is full or unavailable. Free some browser storage and try again.';

export const TAB_UNREADABLE_MESSAGE =
  'This tab holds wallet data that cannot be read. Leave this tab open, open wrfcoin.com in a new tab (not a duplicate tab), and set up your wallet there.';

function canUseStorage(): boolean {
  return typeof window !== 'undefined' && !!window.sessionStorage;
}

function getSessionSecret(): string {
  if (!canUseStorage()) return 'wrfcoin-fallback-secret';
  const existing = sessionStorage.getItem(SESSION_SECRET_KEY);
  if (existing !== null && existing !== '') return existing;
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
  if (raw === null || !canUseStorage()) return null;
  try {
    const secret = sessionStorage.getItem(SESSION_SECRET_KEY);
    if (secret === null || secret === '') return null;
    const encrypted = JSON.parse(raw);
    return JSON.parse(EncryptionService.decrypt(encrypted, secret)) as T;
  } catch {
    return null;
  }
}

/** True when either tab wallet key is present (including empty string) and cannot be decoded. */
export function hasUnreadableTabWallet(): boolean {
  if (!canUseStorage()) return false;
  try {
    for (const key of [WALLET_KEY, IMPORTED_KEY]) {
      const raw = sessionStorage.getItem(key);
      if (raw !== null && decryptPayload(raw) === null) return true;
    }
    return false;
  } catch {
    return true;
  }
}

/**
 * Durably stores an old wallet record under its own unique UUID key
 * (`wrfcoin_wallet_kept_<uuid>`) and verifies exact read-back so concurrent
 * tabs can never overwrite each other and a concurrent delete of an older copy
 * cannot lose this tab's record.
 *
 * When `allowReuseExisting` is true (inspection only, where the tab copy is
 * NOT cleared or replaced), skips writing a duplicate if an identical canonical
 * record already exists in `localStorage`.
 */
function storeOldRecordDurably(serialized: string, allowReuseExisting: boolean): string {
  try {
    if (allowReuseExisting) {
      for (const key of [OLD_RECORD_KEY, ...keptOldRecordKeys()]) {
        const existing = localStorage.getItem(key);
        if (existing !== null && canonicalRecordKey(existing) === serialized) {
          return key;
        }
      }
    }
    const target = newKeptOldRecordKey();
    localStorage.setItem(target, serialized);
    if (localStorage.getItem(target) !== serialized) {
      throw new TabPreserveError('storage-full', TAB_STORAGE_FULL_MESSAGE);
    }
    return target;
  } catch (err) {
    if (err instanceof TabPreserveError) throw err;
    throw new TabPreserveError('storage-full', TAB_STORAGE_FULL_MESSAGE);
  }
}

function decodeOldRecordInKey(key: string): string | null {
  const rawInTab = sessionStorage.getItem(key);
  if (rawInTab === null) return null;
  const copy = decryptPayload<Record<string, unknown>>(rawInTab);
  if (copy === null) {
    throw new TabPreserveError('unreadable', TAB_UNREADABLE_MESSAGE);
  }
  if (!isOldWalletRecord(copy)) return null;
  return JSON.stringify(copy);
}

function preserveOldRecordInKey(key: string, allowReuseExisting: boolean): void {
  const serialized = decodeOldRecordInKey(key);
  if (serialized === null) return;
  storeOldRecordDurably(serialized, allowReuseExisting);
}

/**
 * Preflights decoding for every listed tab key BEFORE writing any kept copy to
 * `localStorage`, so a corrupt secondary key cannot pile up UUID copies across
 * repeated failed attempts.
 */
function preserveOldRecords(entries: readonly { key: string; allowReuseExisting: boolean }[]): void {
  const pending: { serialized: string; allowReuseExisting: boolean }[] = [];
  for (const { key, allowReuseExisting } of entries) {
    const serialized = decodeOldRecordInKey(key);
    if (serialized !== null) pending.push({ serialized, allowReuseExisting });
  }
  for (const { serialized, allowReuseExisting } of pending) {
    storeOldRecordDurably(serialized, allowReuseExisting);
  }
}

/**
 * Before this file stopped moving it, an old saved wallet record ended up in the tab, sometimes the only copy there
 * is. Writes it to its own unique `wrfcoin_wallet_kept_<uuid>` key and verifies exact read-back. Throws distinct
 * `TabPreserveError` codes (`unreadable` vs `storage-full`) so callers stop before writing a vault or clearing tab data.
 */
export function returnOldWalletRecord({ keepInTab = false } = {}): void {
  if (!canUseStorage()) return;
  preserveOldRecords([
    { key: WALLET_KEY, allowReuseExisting: keepInTab },
    { key: IMPORTED_KEY, allowReuseExisting: keepInTab },
  ]);
}

/**
 * This tab's wallet. An older version of the site saved a wallet in localStorage['wrfcoin_wallet'], sometimes the only
 * copy there is, so neither saving nor reading a wallet here moves, changes or deletes that record. Only the person
 * may remove it.
 */
export function setSecureWallet(payload: unknown): void {
  if (!canUseStorage()) return;
  preserveOldRecords([
    { key: WALLET_KEY, allowReuseExisting: false },
    { key: IMPORTED_KEY, allowReuseExisting: true },
  ]);
  sessionStorage.setItem(WALLET_KEY, encryptPayload(payload));
}

/**
 * This tab's wallet or, when the tab has none, the old saved record: `wrfcoin_wallet`, or when that is absent and
 * there is exactly one unique kept record, that one. `tabOnly` leaves old records out.
 */
export function getSecureWallet<T = Record<string, unknown>>({ tabOnly = false } = {}): T | null {
  if (!canUseStorage()) return null;
  const inSession = sessionStorage.getItem(WALLET_KEY);
  // A present copy (including empty string) that cannot be read is no wallet: never substitute an old record.
  if (inSession !== null) return decryptPayload<T>(inSession);
  if (tabOnly) return null;
  try {
    const base = localStorage.getItem(OLD_RECORD_KEY);
    if (base !== null) return JSON.parse(base) as T | null;
    const uniqueKept = new Map<string, string>();
    for (const key of keptOldRecordKeys()) {
      const raw = localStorage.getItem(key);
      if (raw !== null) {
        const canonical = canonicalRecordKey(raw);
        if (!uniqueKept.has(canonical)) uniqueKept.set(canonical, raw);
      }
    }
    if (uniqueKept.size !== 1) return null;
    const [onlyRaw] = uniqueKept.values();
    return JSON.parse(onlyRaw) as T | null;
  } catch {
    return null;
  }
}

export function setSecureImportedWallet(payload: unknown): void {
  if (!canUseStorage()) return;
  preserveOldRecordInKey(IMPORTED_KEY, false);
  sessionStorage.setItem(IMPORTED_KEY, encryptPayload(payload));
}

export function getSecureImportedWallet<T = Record<string, unknown>>(): T | null {
  if (!canUseStorage()) return null;
  return decryptPayload<T>(sessionStorage.getItem(IMPORTED_KEY));
}

/**
 * A wallet was removed from this browser: its address and public key leave this tab too. Any other wallet stays, and so
 * does an old record with the same address, which may be the only copy: it is saved under a unique kept key, never lost.
 */
export function forgetWalletInTab(address: string): void {
  if (!canUseStorage()) return;
  for (const key of [WALLET_KEY, IMPORTED_KEY]) {
    const raw = sessionStorage.getItem(key);
    if (raw === null) continue;
    const copy = decryptPayload<{ address?: unknown }>(raw);
    if (copy === null) continue; // Undecodable tab payload: keep untouched.
    if (String(copy?.address ?? '').toLowerCase() !== address.toLowerCase()) continue;
    if (!isOldWalletRecord(copy)) sessionStorage.removeItem(key);
    else try { preserveOldRecordInKey(key, true); } catch { /* The browser refuses: the tab keeps it. */ }
  }
}

/**
 * The person deleted the old record `raw`: this tab's copy of it goes too, or the tab would put it back. A copy of
 * another old record stays.
 */
export function forgetOldRecordInTab(raw: string): void {
  if (!canUseStorage()) return;
  const target = canonicalRecordKey(raw);
  for (const key of [WALLET_KEY, IMPORTED_KEY]) {
    const rawInTab = sessionStorage.getItem(key);
    if (rawInTab === null) continue;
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
