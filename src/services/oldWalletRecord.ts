/** Where an earlier version of the site saved a wallet. The record can be the only copy there is. */
export const OLD_RECORD_KEY = 'wrfcoin_wallet';

/** Separate unique keys used when preserving old records from a tab without overwriting any other tab's copy. */
export const KEPT_OLD_RECORD_PREFIX = 'wrfcoin_wallet_kept_';
export const KEPT_OLD_RECORD_NAME =
  /^wrfcoin_wallet_kept_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isKeptOldRecordKey = (name: string): boolean => KEPT_OLD_RECORD_NAME.test(name);

/** Generates a unique kept old-record key using `crypto.randomUUID()`. */
export function newKeptOldRecordKey(): string {
  const randomUUID = globalThis.crypto?.randomUUID;
  if (typeof randomUUID !== 'function') {
    throw new Error('crypto.randomUUID is unavailable');
  }
  return `${KEPT_OLD_RECORD_PREFIX}${randomUUID.call(globalThis.crypto)}`;
}

/** Canonical comparison key for deduplicating identical JSON records while preserving raw non-JSON text. */
export function canonicalRecordKey(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw));
  } catch {
    return raw;
  }
}

/** Lists every kept old-record key currently present in `localStorage`. */
export function keptOldRecordKeys(): string[] {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const name = localStorage.key(i);
      if (name && isKeptOldRecordKey(name)) keys.push(name);
    }
    return keys.sort();
  } catch {
    return [];
  }
}

/** `type` of a record made by an earlier version. Not every type: the social sign-in of internal builds writes one today. */
const OLD_TYPE = /^(created|imported(-.+)?)$/;

/**
 * A wallet record made by an earlier version of the site: created or imported there, or holding recovery words or a
 * key in any form. What the site keeps in the tab today is an address and a public key, nothing else.
 */
export function isOldWalletRecord(record: unknown): boolean {
  if (!record || typeof record !== 'object') return false;
  const r = record as Record<string, unknown>;
  return (typeof r.type === 'string' && OLD_TYPE.test(r.type)) || Boolean(r.mnemonic || r.encryptedMnemonic || r.privateKey);
}
