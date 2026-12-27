import { sha256 } from '@noble/hashes/sha2.js';
import { WRFCOIN_CHAIN_ID, WRFCOIN_NETWORK_ID, assertSigningNetwork } from '../../config/network';
import { toStationAlias } from '../../utils/stationAlias';
import ApiError from '../../utils/apiError';
import { ApiClient } from '../apiClient/client';
import { readVault, unlockVault } from '../walletVault';
import { bytesToHex, deriveAccountForAddress, type FirstPartyAccount } from './firstPartyKeys';

/**
 * The station owner's yes or no to the permanent public archive (backend station-archive-consent-routes.ts).
 *
 * The owner's wallet signs one message on this device. It binds the exact notice text: the hash is computed here from
 * the paragraphs that are on screen, never taken from the server. The message is built here too, from checked fields,
 * so this never signs bytes it was handed.
 */
export const STATION_ARCHIVE_CONSENT_DOMAIN = 'wrfcoin_station_archive_consent_v1';
/** How long a signed answer may take to arrive. The backend refuses more than 10 minutes. */
export const CONSENT_VALIDITY_SECONDS = 300;

export type ConsentAnswer = 'yes' | 'no';
export type NoticeKind = 'phone' | 'website';

export interface ArchiveConsentView {
  needsNewId: false;
  answer: ConsentAnswer | null;
  /** Unix seconds. */
  answeredAt: number | null;
  archiving: boolean;
  canSayYes: boolean;
  /** One plain sentence when the station itself cannot join, for example because its public position is too exact. */
  cannotJoinBecause: string | null;
  stoppedByHand: boolean;
  stationChanged: boolean;
  /** YYYY-MM-DD, UTC. */
  firstArchivedDay: string | null;
  notice: { kind: NoticeKind; version: string; paragraphs: string[] };
  sign: { stationId: string; ownerAddress: string; counter: number; serverTime: number };
}
export type ArchiveConsentState = ArchiveConsentView | { needsNewId: true };

const encoder = new TextEncoder();
const kindOf = (stationId: string): NoticeKind | null =>
  /^mob-[0-9a-f]{32}$/.test(stationId) ? 'phone' : /^pws-[0-9a-f]{16}$/.test(stationId) ? 'website' : null;
const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;

export const noticeSha256 = (paragraphs: readonly string[]): string => bytesToHex(sha256(encoder.encode(paragraphs.join('\n\n'))));

/** Strict: anything this page does not understand throws, so it never shows or signs a guess. */
export function normalizeArchiveConsent(raw: unknown, stationId: string): ArchiveConsentState {
  const bad = () => new Error('The archive answer is not readable');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- every field is checked below
  const r = raw as Record<string, any> | null;
  if (!r || typeof r !== 'object' || r.success !== true) throw bad();
  if (r.needsNewId === true) return { needsNewId: true };
  const { notice, sign } = r;
  const flags = ['archiving', 'canSayYes', 'stoppedByHand', 'stationChanged'];
  if (r.needsNewId !== false || !notice || !sign || flags.some((key) => typeof r[key] !== 'boolean')) throw bad();
  if (!(r.answer === null ? r.answeredAt === null : (r.answer === 'yes' || r.answer === 'no') && count(r.answeredAt))) throw bad();
  if (r.firstArchivedDay !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(r.firstArchivedDay))) throw bad();
  const reason = r.cannotJoinBecause ?? null; // an older backend does not send it
  if (reason !== null && (typeof reason !== 'string' || reason.trim() === '' || reason.length > 300)) throw bad();
  const paragraphs = notice.paragraphs;
  if (!Array.isArray(paragraphs) || paragraphs.length === 0 || !paragraphs.every((p) => typeof p === 'string' && p.trim() !== '')
    || typeof notice.version !== 'string' || notice.version === '' || notice.sha256 !== noticeSha256(paragraphs)) throw bad();
  // What will be signed must be about this station, this site's network, and a station of the kind the notice is for.
  if (typeof sign.stationId !== 'string' || toStationAlias(sign.stationId) !== toStationAlias(stationId)
    || kindOf(sign.stationId) === null || kindOf(sign.stationId) !== notice.kind
    || sign.chainId !== WRFCOIN_CHAIN_ID || sign.networkId !== WRFCOIN_NETWORK_ID
    || !/^0x[0-9a-f]{40}$/.test(String(sign.ownerAddress)) || !count(sign.counter) || !count(sign.serverTime)) throw bad();
  return {
    needsNewId: false,
    answer: r.answer,
    answeredAt: r.answeredAt,
    archiving: r.archiving,
    canSayYes: r.canSayYes,
    cannotJoinBecause: reason,
    stoppedByHand: r.stoppedByHand,
    stationChanged: r.stationChanged,
    firstArchivedDay: r.firstArchivedDay,
    notice: { kind: notice.kind, version: notice.version, paragraphs: [...paragraphs] },
    sign: { stationId: sign.stationId, ownerAddress: sign.ownerAddress, counter: sign.counter, serverTime: sign.serverTime },
  };
}

function framed(text: string): Uint8Array {
  const bytes = encoder.encode(text);
  const out = new Uint8Array(4 + bytes.length);
  new DataView(out.buffer).setUint32(0, bytes.length, true);
  out.set(bytes, 4);
  return out;
}

function u64(value: number): Uint8Array {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, BigInt(value), true);
  return out;
}

export interface ConsentMessageFields {
  chainId: string;
  networkId: string;
  stationId: string;
  ownerAddress: string;
  answer: ConsentAnswer;
  noticeKind: NoticeKind;
  noticeVersion: string;
  noticeSha256: string;
  counter: number;
  expiresAt: number;
}

/** Byte for byte the backend's buildStationArchiveConsentMessage; a shared known answer is pinned in the tests. */
export function stationArchiveConsentMessage(f: ConsentMessageFields): Uint8Array {
  const parts = [
    encoder.encode(STATION_ARCHIVE_CONSENT_DOMAIN),
    ...[f.chainId, f.networkId, f.stationId, f.ownerAddress, f.answer, f.noticeKind, f.noticeVersion, f.noticeSha256].map(framed),
    u64(f.counter),
    u64(f.expiresAt),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

export interface SignedConsent {
  answer: ConsentAnswer;
  noticeKind: NoticeKind;
  noticeVersion: string;
  noticeSha256: string;
  counter: number;
  expiresAt: number;
  ownerPubkey: string;
  signature: string;
}

export function buildSignedConsent(view: ArchiveConsentView, answer: ConsentAnswer, account: FirstPartyAccount): SignedConsent {
  if (!WRFCOIN_CHAIN_ID) throw new Error('Signing chain is not configured');
  assertSigningNetwork(WRFCOIN_CHAIN_ID, WRFCOIN_NETWORK_ID);
  if (account.address.toLowerCase() !== view.sign.ownerAddress) throw new Error('Not the owner');
  if (answer === 'yes' && !view.canSayYes) throw new Error('A yes is not offered');
  const fields: ConsentMessageFields = {
    chainId: WRFCOIN_CHAIN_ID,
    networkId: WRFCOIN_NETWORK_ID,
    stationId: view.sign.stationId,
    ownerAddress: view.sign.ownerAddress,
    answer,
    noticeKind: view.notice.kind,
    noticeVersion: view.notice.version,
    noticeSha256: noticeSha256(view.notice.paragraphs),
    counter: view.sign.counter,
    expiresAt: view.sign.serverTime + CONSENT_VALIDITY_SECONDS,
  };
  return {
    answer: fields.answer, noticeKind: fields.noticeKind, noticeVersion: fields.noticeVersion, noticeSha256: fields.noticeSha256,
    counter: fields.counter, expiresAt: fields.expiresAt, ownerPubkey: bytesToHex(account.publicKey),
    signature: bytesToHex(account.sign(stationArchiveConsentMessage(fields))),
  };
}

export const ownerWalletIsHere = (view: ArchiveConsentView): boolean => readVault()?.address.toLowerCase() === view.sign.ownerAddress;

/** Unlock the browser vault, sign ONE answer, drop the key. No key, words or password escape. */
export async function signArchiveConsent(view: ArchiveConsentView, answer: ConsentAnswer, password: string): Promise<SignedConsent> {
  if (!ownerWalletIsHere(view)) throw new Error('The wallet saved in this browser does not own this station.');
  let words: Awaited<ReturnType<typeof unlockVault>> | null = null;
  let account: FirstPartyAccount | null = null;
  try {
    words = await unlockVault(password);
    account = deriveAccountForAddress(words.mnemonic, view.sign.ownerAddress);
    return buildSignedConsent(view, answer, account);
  } catch {
    // Never echo a crypto exception, password, mnemonic or key to UI/logs.
    throw new Error('Unable to sign. Check your password and wallet, then try again.');
  } finally {
    if (words) words.mnemonic = '';
    account?.destroy?.();
  }
}

// Same-origin only, and sent once: a configurable service URL or a silent repeat has no place here.
const client = new ApiClient({ baseUrl: '/api', retries: 0 });
const pathOf = (stationId: string) => `/station-archive-consent/${encodeURIComponent(toStationAlias(stationId))}`;

/** Owner only, sent with the wallet session (authScope.ts). 404 = not live here. */
export async function readArchiveConsent(stationId: string): Promise<ArchiveConsentState> {
  return normalizeArchiveConsent(await client.get<unknown>(pathOf(stationId)), stationId);
}

/**
 * Read again right before signing: the owner may have taken a long time over the notice, and the signature's expiry
 * counts from the server's clock. Refuses if anything the owner has on screen is no longer true.
 */
export async function readForSigning(stationId: string, shown: ArchiveConsentView): Promise<ArchiveConsentView> {
  const now = await readArchiveConsent(stationId);
  if (now.needsNewId || JSON.stringify([now.notice, now.answer, now.sign.counter, now.sign.ownerAddress])
    !== JSON.stringify([shown.notice, shown.answer, shown.sign.counter, shown.sign.ownerAddress])) {
    throw new Error('Something on this page has changed. Please load it again and read the notice before you answer.');
  }
  return now;
}

/**
 * Send one signed answer, once. Throws only when the server refused it, so it is certainly not stored. 'unclear' means that
 * it may or may not be stored: no reply, a server or gateway failure, or a reply that is not understood. Only reading the
 * state again can tell, and nothing here ever signs or sends a second time.
 */
export async function sendArchiveConsent(stationId: string, signed: SignedConsent): Promise<'stored' | 'unclear'> {
  try {
    const response = await client.post<{ success?: unknown; answer?: unknown }>(pathOf(stationId), signed);
    return response?.success === true && response.answer === signed.answer ? 'stored' : 'unclear';
  } catch (error) {
    const refused = error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408
      // Another answer took this number. Which one is in force has to be read.
      && error.details?.code !== 'ANSWER_OUT_OF_DATE';
    if (refused) throw error;
    return 'unclear';
  }
}

export interface SentAnswer {
  answer: ConsentAnswer;
  counter: number;
  expiresAt: number;
  /** The server confirmed it. */
  stored: boolean;
  /** The state was read again after it was sent, successfully or not. */
  readAgain: boolean;
}

/** An answer that reached the server just before it expired may need a moment to be stored. */
export const CONSENT_SETTLE_SECONDS = 60;

/**
 * What became of a sent answer, from the state read after it. The counter decides: it moves only when an answer is
 * stored. While it has not moved, a lost answer can still arrive until its signature expires on the server's clock.
 */
export function fateOf(sent: SentAnswer, state: ArchiveConsentState | null): 'in-force' | 'overtaken' | 'stored' | 'may-arrive' | 'lost' | 'unknown' {
  const view = sent.readAgain && state && !state.needsNewId ? state : null;
  if (view && view.sign.counter > sent.counter) return view.answer === sent.answer ? 'in-force' : 'overtaken';
  if (sent.stored) return 'stored';
  if (!view) return 'unknown';
  return view.sign.serverTime > sent.expiresAt + CONSENT_SETTLE_SECONDS ? 'lost' : 'may-arrive';
}
