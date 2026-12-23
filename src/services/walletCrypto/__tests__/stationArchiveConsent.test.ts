import { describe, expect, it } from '@jest/globals';
import { ed25519 } from '@noble/curves/ed25519.js';

(globalThis as any).__VITE_ENV__ = { VITE_WRFCOIN_CHAIN_ID: '888' };
const lib = await import('../stationArchiveConsent');
const { deriveAccount, bytesToHex } = await import('../firstPartyKeys');

const STATION = 'pws-0123456789abcdef'; // invented
const ALIAS = 'st_84834b6d03b3';
const WORDS = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const account = deriveAccount(WORDS);
const OWNER = account.address.toLowerCase();
const PARAGRAPHS = ['First.', 'Second.'];

const raw = (over: Record<string, unknown> = {}, sign: Record<string, unknown> = {}, notice: Record<string, unknown> = {}) => ({
  success: true, needsNewId: false, answer: null, answeredAt: null, archiving: false, canSayYes: true, stoppedByHand: false,
  stationChanged: false, firstArchivedDay: null,
  notice: { kind: 'website', version: '2', sha256: lib.noticeSha256(PARAGRAPHS), paragraphs: PARAGRAPHS, ...notice },
  sign: { chainId: '888', networkId: 'testnet', stationId: STATION, ownerAddress: OWNER, counter: 3, maxValiditySeconds: 600, serverTime: 1_800_000_000, ...sign },
  ...over,
});
const view = (over = {}) => lib.normalizeArchiveConsent(raw(over), ALIAS) as import('../stationArchiveConsent').ArchiveConsentView;

describe('the message', () => {
  it('is byte for byte what the backend builds', () => {
    const message = lib.stationArchiveConsentMessage({
      chainId: '888', networkId: 'testnet', stationId: STATION, ownerAddress: `0x${'1a'.repeat(20)}`, answer: 'yes', noticeKind: 'website',
      noticeVersion: '2', noticeSha256: 'ab'.repeat(32), counter: 3, expiresAt: 1_800_000_000,
    });
    // Printed by the backend's own buildStationArchiveConsentMessage for these fields.
    expect(bytesToHex(message)).toBe('777266636f696e5f73746174696f6e5f617263686976655f636f6e73656e745f76310300000038383807000000746573746e6574140000007077732d303132333435363738396162636465662a00000030783161316131613161316131613161316131613161316131613161316131613161316131613161316103000000796573070000007765627369746501000000324000000061626162616261626162616261626162616261626162616261626162616261626162616261626162616261626162616261626162616261626162616261626162030000000000000000d2496b00000000');
  });

  it('is signed over the text on screen, for the answer that was chosen, and expires five minutes after the server time', () => {
    const signed = lib.buildSignedConsent(view(), 'no', account) as Record<string, any>;
    expect(signed).toMatchObject({ answer: 'no', counter: 3, expiresAt: 1_800_000_300, noticeSha256: lib.noticeSha256(PARAGRAPHS) });
    const message = lib.stationArchiveConsentMessage({
      chainId: '888', networkId: 'testnet', stationId: STATION, ownerAddress: OWNER, answer: 'no', noticeKind: 'website', noticeVersion: '2',
      noticeSha256: lib.noticeSha256(PARAGRAPHS), counter: 3, expiresAt: 1_800_000_300,
    });
    const bytes = (hex: string) => Uint8Array.from(hex.match(/../g)!, (b) => parseInt(b, 16));
    expect(ed25519.verify(bytes(signed.signature), message, bytes(signed.ownerPubkey))).toBe(true);
  });

  it('is not signed by another wallet, and a yes is not signed when none is offered', () => {
    const other = { ...account, address: `0x${'b'.repeat(40)}` };
    expect(() => lib.buildSignedConsent(view(), 'no', other)).toThrow('Not the owner');
    expect(() => lib.buildSignedConsent(view({ canSayYes: false }), 'yes', account)).toThrow('A yes is not offered');
    expect(lib.buildSignedConsent(view({ canSayYes: false }), 'no', account)).toMatchObject({ answer: 'no' });
  });
});

describe('the backend answer', () => {
  it('is read for the alias or the raw id of the station', () => {
    expect(view()).toMatchObject({ answer: null, canSayYes: true, notice: { paragraphs: PARAGRAPHS } });
    expect(lib.normalizeArchiveConsent(raw(), STATION)).toMatchObject({ needsNewId: false });
    expect(lib.normalizeArchiveConsent({ success: true, needsNewId: true }, ALIAS)).toEqual({ needsNewId: true });
  });

  it('carries the reason a station cannot join, and copes with a backend that sends none', () => {
    expect(view({ cannotJoinBecause: 'Too exact.' }).cannotJoinBecause).toBe('Too exact.');
    expect(view().cannotJoinBecause).toBeNull();
  });

  it.each<[string, unknown]>([
    ['text that does not match its hash', raw({}, {}, { paragraphs: ['Other.'] })],
    ['no text', raw({}, {}, { paragraphs: [], sha256: lib.noticeSha256([]) })],
    ['the notice for the other kind of station', raw({}, {}, { kind: 'phone' })],
    ['another station', raw({}, { stationId: 'pws-fedcba9876543210' })],
    ['an alias to sign', raw({}, { stationId: ALIAS }, { kind: null })],
    ['another chain', raw({}, { chainId: '777' })],
    ['another network', raw({}, { networkId: 'mainnet' })],
    ['a bad counter', raw({}, { counter: 0 })],
    ['a missing flag', raw({ canSayYes: undefined })],
    ['an answer without a date', raw({ answer: 'yes' })],
    ['an unknown answer', raw({ answer: 'maybe', answeredAt: 5 })],
    ['a reason that is not text', raw({ cannotJoinBecause: { a: 1 } })],
    ['no success', { ...raw(), success: false }],
    ['nothing', null],
  ])('is refused with %s', (_name, body) => {
    expect(() => lib.normalizeArchiveConsent(body, ALIAS)).toThrow('not readable');
  });
});
