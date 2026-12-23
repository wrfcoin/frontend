import { normalizeTxHash } from './publicTransaction';
import { normalizeLookupAddress } from './publicAddressBalance';
import { parseBlockHeight } from './publicBlock';

/** Where a search leads: the page that shows the result, or why there is none. */
export type PublicSearch =
  | { kind: 'found'; path: string }
  | { kind: 'empty' }
  /** Digits only, but more than the public API takes. */
  | { kind: 'block-too-large' }
  | { kind: 'unsupported' };

/** A block the page has already read, so its hash can be told from a transaction hash. */
export interface KnownBlock { height: number | null; hash: string | null }

// "44,812" as the site shows it: groups of three with one kind of separator (comma, point, space or apostrophe).
const GROUPED = /^\d{1,3}(?:([,.'\u2019 \u00a0\u202f])\d{3})(?:\1\d{3})*$/;

/** The digits of a block number, plain or grouped the way the site shows it; null when it is not one. */
function blockDigits(query: string): string | null {
  if (/^\d+$/.test(query)) return query;
  return GROUPED.test(query) ? query.replace(/\D/g, '') : null;
}

/**
 * Reads what a visitor typed: a transaction hash, an address (0x or wrf) or a block number. It only picks the page;
 * that page does the lookup. The public API cannot look a block up by its hash, so a hash opens a block only when it
 * is one of `knownBlocks`; any other hash is looked up as a transaction.
 */
export function resolvePublicSearch(input: string, knownBlocks: readonly KnownBlock[] = []): PublicSearch {
  const query = input.trim();
  if (!query) return { kind: 'empty' };
  const hash = normalizeTxHash(query);
  if (hash) {
    const block = knownBlocks.find(known => known.height !== null && known.hash !== null && normalizeTxHash(known.hash) === hash);
    return { kind: 'found', path: block ? `/explore/block/${block.height}` : `/explore/tx/${hash}` };
  }
  const address = normalizeLookupAddress(query);
  if (address) return { kind: 'found', path: `/explore/address/${address}` };
  const digits = blockDigits(query);
  if (digits === null) return { kind: 'unsupported' };
  const height = parseBlockHeight(digits);
  return height === null ? { kind: 'block-too-large' } : { kind: 'found', path: `/explore/block/${height}` };
}
