/** Where an earlier version of the site saved a wallet. The record can be the only copy there is. */
export const OLD_RECORD_KEY = 'wrfcoin_wallet';

/**
 * A wallet record made by an earlier version of the site: created there, or holding recovery words or a key in any
 * form. What the site keeps in the tab today is an address and a public key, nothing else.
 */
export function isOldWalletRecord(record: unknown): boolean {
  if (!record || typeof record !== 'object') return false;
  const r = record as Record<string, unknown>;
  return r.type === 'created' || Boolean(r.mnemonic || r.encryptedMnemonic || r.privateKey);
}
