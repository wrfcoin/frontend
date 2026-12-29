import { OLD_RECORD_KEY, isKeptOldRecordKey, keptOldRecordKeys } from './oldWalletRecord';
import { forgetOldRecordInTab, returnOldWalletRecord } from './secureWalletStorage';
import { UNREADABLE_COPY_NAME, VAULT_KEY, readUnreadableVault, unreadableCopies, withVaultLock } from './walletVault';

/**
 * Wallet data in this browser besides the saved wallet itself: records of earlier versions of the site, kept copies of
 * records that could not be read, and a saved wallet that cannot be read. Each can be the last trace of a wallet, so
 * nothing here goes away by itself; and each can hold recovery words, readable or encrypted, so a person on a shared
 * computer must be able to see that it is there and delete it. The content is a secret: a page may name the record,
 * its address and its date, never show, send or log what is in it.
 */
export interface WalletLeftover {
  kind: 'old' | 'copy' | 'unreadable';
  /** Its name in localStorage. */
  name: string;
  /** The exact stored text. Only for the comparison when it is deleted. */
  raw: string;
  /** Its address when exactly one can be made out: a hint, nothing proves it. */
  address: string | null;
  /** The day a copy was kept; null for the other kinds. */
  keptOn: string | null;
}

/** Every name an earlier version of the site saved a phrase wallet under. */
export const OLD_RECORD_KEYS = [OLD_RECORD_KEY, 'wrfcoin_wallet_imported', 'wrfcoin_wallet_restored', 'wrfcoin_wallets', 'wrfcoin_accounts'] as const;

/** The one address a record names, also when the record is damaged; null when it names none, or several. */
function addressIn(raw: string): string | null {
  const found = new Set([...raw.matchAll(/"address"\s*:\s*"([0-9a-zA-Z]{8,80})"/g)].map(m => m[1].toLowerCase()));
  return found.size === 1 ? [...found][0] : null;
}

export function walletLeftovers(): WalletLeftover[] {
  const all: WalletLeftover[] = [];
  try {
    const unreadable = readUnreadableVault();
    if (unreadable) all.push({ kind: 'unreadable', name: VAULT_KEY, ...unreadable, keptOn: null });
    for (const name of [...OLD_RECORD_KEYS, ...keptOldRecordKeys()]) {
      const raw = localStorage.getItem(name);
      if (raw !== null) all.push({ kind: 'old', name, raw, address: addressIn(raw), keptOn: null });
    }
    for (const name of unreadableCopies()) {
      const raw = localStorage.getItem(name);
      if (raw !== null) all.push({ kind: 'copy', name, raw, address: addressIn(raw), keptOn: /\d{4}-\d{2}-\d{2}/.exec(name)?.[0] ?? null });
    }
  } catch { /* storage blocked: nothing can be shown or deleted */ }
  return all;
}

/** An old record that only this tab holds goes back to the browser first, so that it can be seen and deleted. */
export function findWalletLeftovers(): WalletLeftover[] {
  try { returnOldWalletRecord(); } catch { /* the browser refuses: the tab keeps it */ }
  return walletLeftovers();
}

/** What a person types to delete it: the last four characters of its address, or a word when it names no address. */
export const leftoverConfirmText = (item: WalletLeftover): string => (item.address ? item.address.slice(-4) : 'delete');

/**
 * Delete one of them, after the person chose exactly that. Nothing happens, and the answer is false, when the stored
 * text is no longer the one they were shown. An old record goes from this tab as well: the tab would put it back.
 * `onlyIf` is one more condition, asked under the same lock right before the record goes.
 */
export function removeWalletLeftover(item: WalletLeftover, onlyIf: () => boolean = () => true): Promise<boolean> {
  const known = item.kind === 'unreadable' ? item.name === VAULT_KEY
    : item.kind === 'copy' ? UNREADABLE_COPY_NAME.test(item.name)
      : (OLD_RECORD_KEYS as readonly string[]).includes(item.name) || isKeptOldRecordKey(item.name);
  if (!known) return Promise.resolve(false);
  return withVaultLock(async () => {
    if (localStorage.getItem(item.name) !== item.raw) return false;
    // Same text, so still the damaged record; a wallet that can be read is never deleted here.
    if (item.kind === 'unreadable' && readUnreadableVault()?.raw !== item.raw) return false;
    if (!onlyIf()) return false;
    if (item.name === OLD_RECORD_KEY || isKeptOldRecordKey(item.name)) forgetOldRecordInTab(item.raw);
    localStorage.removeItem(item.name);
    return true;
  });
}

