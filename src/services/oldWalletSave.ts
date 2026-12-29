import { hasVaultRecord, readVault, saveVault, unlockVault, VAULT_KEY } from './walletVault';
import { removeWalletLeftover, type WalletLeftover } from './walletLeftovers';

/**
 * An early version of the site saved some wallets with their recovery words readable. This makes the encrypted wallet
 * out of such a record, proves that it opens, and only then lets the person delete the record. The words go from the
 * stored text into the encryption and nowhere else: no function here returns, shows or logs them, and no error names them.
 */

/**
 * What the page can offer for a record. 'unproven': readable words that do not demonstrably open its address.
 * 'holds-more': the record may hold something besides this one wallet, which deleting it would lose.
 */
export type OldWalletState = 'no-words' | 'unproven' | 'holds-more' | 'can-save' | 'already-saved' | 'other-wallet';

const COUNTS = [12, 15, 18, 21, 24];
/** Everything the early versions wrote next to the words of one wallet. Anything else could be another account or key. */
const ONE_WALLET_FIELDS = new Set([
  'address', 'mnemonic', 'publicKey', 'type', 'name', 'derivationPath', 'sessionId', 'balance', 'created', 'createdAt',
  'encrypted', 'isEncrypted', 'imported', 'hasWallet', 'wordCount', 'strength',
]);

/** The words and the address of an old record, or null when it does not plainly hold a phrase. */
function readRecord(item: WalletLeftover): { words: string; address: string | null } | null {
  if (item.kind !== 'old') return null;
  try {
    const { mnemonic, address } = JSON.parse(item.raw) as Record<string, unknown>;
    if (typeof mnemonic !== 'string') return null;
    const words = mnemonic.trim().replace(/\s+/g, ' ');
    if (!COUNTS.includes(words.split(' ').length)) return null;
    return { words, address: typeof address === 'string' ? address.toLowerCase() : null };
  } catch {
    return null;
  }
}

/** True only when the record names this one address and has nothing in it but the known plain fields of one wallet. */
function holdsOnlyThisWallet(item: WalletLeftover, address: string): boolean {
  if (item.address !== address) return false;
  return Object.entries(JSON.parse(item.raw) as Record<string, unknown>)
    .every(([field, value]) => ONE_WALLET_FIELDS.has(field) && (value === null || typeof value !== 'object'));
}

export const holdsReadableWords = (item: WalletLeftover): boolean => readRecord(item) !== null;

/** The words and their address, only if the words really give the address the record names. */
async function provenRecord(item: WalletLeftover): Promise<{ words: string; address: string } | null> {
  const record = readRecord(item);
  if (!record?.address) return null;
  const [{ Mnemonic }, { deriveAccountForAddress }] = await Promise.all([import('ethers'), import('./walletCrypto/firstPartyKeys')]);
  const plain = record.words.toLowerCase();
  if (!Mnemonic.isValidMnemonic(plain)) return null;
  // Capital letters are kept only when the address was made from them.
  for (const words of new Set([plain, record.words])) {
    try {
      deriveAccountForAddress(words, record.address).destroy?.();
      return { words, address: record.address };
    } catch { /* these words do not give this address */ }
  }
  return null;
}

export async function oldWalletState(item: WalletLeftover): Promise<OldWalletState> {
  if (!holdsReadableWords(item)) return 'no-words';
  const proven = await provenRecord(item);
  if (!proven) return 'unproven';
  if (!holdsOnlyThisWallet(item, proven.address)) return 'holds-more';
  if (!hasVaultRecord()) return 'can-save';
  return readVault()?.address.toLowerCase() === proven.address ? 'already-saved' : 'other-wallet';
}

export type OldWalletSaveCode = 'changed' | 'other-wallet' | 'unproven' | 'holds-more' | 'wrong-password' | 'not-saved';
export class OldWalletSaveError extends Error {
  constructor(readonly code: OldWalletSaveCode) { super(`Old wallet not saved: ${code}`); this.name = 'OldWalletSaveError'; }
}

/** Proof that the encrypted wallet with this exact stored text opened and holds the record's own words. */
export interface OpenedWallet { readonly vault: string }

/**
 * Encrypt the record's wallet under `password` when no wallet is saved here, then open the saved one with it. A wallet
 * that is already saved is never written again, only opened. The old record is not touched. `isNew` is what the person
 * was shown: a new password (typed twice) or the one of the saved wallet. If that is no longer so, nothing happens.
 */
export async function saveAndOpenOldWallet(item: WalletLeftover, password: string, isNew: boolean): Promise<OpenedWallet> {
  if (localStorage.getItem(item.name) !== item.raw) throw new OldWalletSaveError('changed');
  const proven = await provenRecord(item);
  if (!proven) throw new OldWalletSaveError('unproven');
  if (!holdsOnlyThisWallet(item, proven.address)) throw new OldWalletSaveError('holds-more');
  if (hasVaultRecord() && readVault()?.address.toLowerCase() !== proven.address) throw new OldWalletSaveError('other-wallet');
  if (hasVaultRecord() === isNew) throw new OldWalletSaveError('changed');
  if (isNew) {
    try { await saveVault(proven.words, proven.address, password); } catch {
      throw new OldWalletSaveError(hasVaultRecord() ? 'other-wallet' : 'not-saved');
    }
  }
  const vault = localStorage.getItem(VAULT_KEY);
  if (vault === null || readVault()?.address.toLowerCase() !== proven.address) throw new OldWalletSaveError('other-wallet');
  let same: boolean;
  try {
    const opened = await unlockVault(password);
    const { walletManager } = await import('../utils/walletUtils');
    const recovered = await walletManager.recoverWalletForAddress(opened.mnemonic, proven.address);
    same = recovered.address.toLowerCase() === proven.address
      && opened.mnemonic.trim().replace(/\s+/g, ' ') === proven.words;
  } catch {
    throw new OldWalletSaveError(isNew ? 'not-saved' : 'wrong-password');
  }
  if (!same || localStorage.getItem(VAULT_KEY) !== vault) throw new OldWalletSaveError('changed');
  return { vault };
}

/** Delete the old record, only while the wallet that was opened is still saved here exactly as it was. */
export const deleteSavedOldRecord = (item: WalletLeftover, { vault }: OpenedWallet): Promise<boolean> =>
  removeWalletLeftover(item, () => localStorage.getItem(VAULT_KEY) === vault);
