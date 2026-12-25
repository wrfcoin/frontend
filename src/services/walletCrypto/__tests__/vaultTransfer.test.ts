/** @jest-environment jsdom */
import { jest, beforeAll, afterAll, beforeEach, it, expect } from '@jest/globals';
import { webcrypto } from 'node:crypto';
import vector from '../../../../contract-fixtures/transparent-transfer-auth-vector-777.json';
import { installWebLocks, createWebLocksStub } from '../../__fixtures__/webLocksStub';
import { saveVault } from '../../walletVault';
import { bytesToHex, deriveAccount, deriveLegacyMixedCaseAccount } from '../firstPartyKeys';
import {
  CryptoSuiteId,
  deriveLegacyMixedCaseHybridAccountFromMnemonic,
  taggedDebitMessage,
  verifyHybridTaggedSignature,
} from '../pqHybrid';
import { transparentTransferMessage } from '../transferPayload';
import { walletManager } from '../../../utils/walletUtils';

(globalThis as any).__VITE_ENV__ = { VITE_WRFCOIN_CHAIN_ID: '777' };
const features = { walletSend: true };
await jest.unstable_mockModule('../../../config/features', () => ({ FEATURES: features }));
const { beginSend, readPendingSend } = await import('../pendingSend');
const { signVaultTransfer, signHybridVaultTransfer, submitVaultTransfer, validatePreview, previewVaultTransfer, QUOTE_CHANGED_MESSAGE, BALANCE_CHANGED_MESSAGE } = await import('../vaultTransfer');
Object.defineProperty(globalThis.crypto, 'subtle', { value: webcrypto.subtle, configurable: true });
let restore: () => void;
beforeAll(() => { restore = installWebLocks(createWebLocksStub()); });
afterAll(() => restore());
const pNoFee = { from: vector.case.from, to: vector.case.to, amountBaseUnits: '150000000', nonce: '7', chainId: '777', networkId: 'testnet' } as const;
// What the backend's nonce answer and balance read return here: no fee in force, plenty of balance.
const FEE0 = '"transfer_fee":{"active":false,"scheduled":false,"base_units":"0"}';
const NONCE7 = `{"nonce":"7",${FEE0}}`;
const BALANCE = '{"balance":"100000000000"}';
const answer = (url: unknown) => String(url).endsWith('/send') ? '{"hash":"h"}' : String(url).endsWith('/nonce') ? NONCE7 : BALANCE;
const p = { ...pNoFee, feeBaseUnits: '0', reviewedBalanceBaseUnits: '100000000000' } as const;
beforeEach(async () => {
  localStorage.clear(); sessionStorage.clear(); features.walletSend = true;
  await saveVault(vector.signer.mnemonic, p.from, 'public test password');
});
it('re-prompts via vault decryption on every signature and matches the CLI/mobile golden vector', async () => {
  const before = localStorage.getItem('wrfcoin_wallet_vault_v1');
  const body = await signVaultTransfer(p, 'public test password');
  expect(body.auth_signature).toBe(vector.case.signature_hex);
  expect(body.auth_pubkey).toBe(vector.signer.ed25519_public_key_hex);
  await expect(signVaultTransfer(p, 'wrong')).rejects.toThrow('Unable to sign');
  expect((await signVaultTransfer(p, 'public test password')).auth_signature).toBe(body.auth_signature);
  expect(localStorage.getItem('wrfcoin_wallet_vault_v1')).toBe(before);
  expect(sessionStorage.length).toBe(0);
}, 30000);
it.each([
  { chainId: '778' }, { networkId: 'mainnet' }, { amountBaseUnits: '0' },
  { amountBaseUnits: '9007199254740992' }, { nonce: '-1' }, { nonce: '18446744073709551616' },
  { to: '0xABC' }, { to: p.to + '/x' },
])('rejects invalid typed fields %j', change => {
  expect(() => validatePreview({ ...p, ...change } as never)).toThrow();
});
it('released signers cannot sign again', () => {
  const account = deriveAccount(vector.signer.mnemonic);
  account.destroy!();
  expect(() => account.sign(new Uint8Array([1]))).toThrow('released');
});
it('signs recovered legacy mixed-case wallets on classical and hybrid paths and refuses unrelated addresses or passphrases', async () => {
  const mixedCase = `Abandon ${vector.signer.mnemonic.slice('abandon '.length).replace('about', 'ABOUT')}`;
  const legacyClassical = deriveLegacyMixedCaseAccount(mixedCase);
  const legacyHybrid = deriveLegacyMixedCaseHybridAccountFromMnemonic(
    mixedCase,
    '',
    CryptoSuiteId.HybridEd25519MlDsa65,
  );
  const legacyAddr = legacyClassical.address.toLowerCase();
  expect(legacyHybrid.classicalAddress.toLowerCase()).toBe(legacyAddr);
  expect(legacyAddr).not.toBe(vector.case.from);

  // Non-empty recovery passphrase is rejected (vault signers only use empty passphrase).
  await expect(walletManager.recoverWalletForAddress(mixedCase, legacyAddr, 'secret')).rejects.toThrow(
    'The first-party wallet scheme requires the empty BIP-39 passphrase',
  );

  // Explicit recovery succeeds for the matching legacy address.
  const recovered = await walletManager.recoverWalletForAddress(mixedCase, legacyAddr);
  expect(recovered.address.toLowerCase()).toBe(legacyAddr);

  // Save recovered legacy wallet into the vault and sign via BOTH paths.
  localStorage.clear();
  await saveVault(recovered.mnemonic!, recovered.address, 'public test password');
  const legacyPreview = { ...p, from: legacyAddr } as const;

  const classicalBody = await signVaultTransfer(legacyPreview, 'public test password');
  expect(classicalBody.auth_pubkey).toBe(bytesToHex(legacyClassical.publicKey));
  expect(classicalBody.from).toBe(legacyAddr);

  const hybridBody = await signHybridVaultTransfer(
    legacyPreview,
    'public test password',
    CryptoSuiteId.HybridEd25519MlDsa65,
  );
  expect(hybridBody.tagged_key_auth.public_key).toBe(bytesToHex(legacyHybrid.taggedPublicKey));
  const hybridSig = Uint8Array.from(
    hybridBody.tagged_key_auth.signature.match(/.{2}/g)!.map(b => Number.parseInt(b, 16)),
  );
  const preimage = taggedDebitMessage(
    CryptoSuiteId.HybridEd25519MlDsa65,
    transparentTransferMessage({
      ...legacyPreview,
      amountBaseUnits: BigInt(legacyPreview.amountBaseUnits),
      nonce: BigInt(legacyPreview.nonce),
    }),
  );
  expect(verifyHybridTaggedSignature(legacyHybrid.taggedPublicKey, preimage, hybridSig)).toBe(true);

  // An unrelated saved address fails closed on both signing paths.
  const unrelatedAddr = `0x${'2'.repeat(40)}`;
  localStorage.clear();
  await saveVault(mixedCase, unrelatedAddr, 'public test password');
  const unrelatedPreview = { ...p, from: unrelatedAddr } as const;
  await expect(signVaultTransfer(unrelatedPreview, 'public test password')).rejects.toThrow('Unable to sign');
  await expect(
    signHybridVaultTransfer(unrelatedPreview, 'public test password', CryptoSuiteId.HybridEd25519MlDsa65),
  ).rejects.toThrow('Unable to sign');

  legacyClassical.destroy?.();
  legacyHybrid.destroy();
}, 30000);
it('reads the same-origin quote and balance and submits only the signed body once', async () => {
  const fetch = jest.fn<typeof globalThis.fetch>();
  globalThis.fetch = fetch;
  fetch.mockResolvedValueOnce(new Response(NONCE7, { status: 200 }));
  fetch.mockResolvedValueOnce(new Response(BALANCE, { status: 200 }));
  expect(await previewVaultTransfer(p.from, p.to, '1.50000000')).toEqual(p);
  fetch.mockResolvedValueOnce(new Response(NONCE7, { status: 200 }));
  fetch.mockResolvedValueOnce(new Response(BALANCE, { status: 200 }));
  fetch.mockResolvedValueOnce(new Response('{"hash":"test-submission","settled":false}', { status: 202 }));
  expect(await submitVaultTransfer(p, 'public test password')).toEqual({ txHash: 'test-submission', status: 'submitted' });
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([`/api/wallet/${p.from}/nonce`, `/api/wallet/${p.from}`, `/api/wallet/${p.from}/nonce`, `/api/wallet/${p.from}`, '/api/wallet/send']);
  expect(JSON.parse(fetch.mock.calls[4][1]!.body as string)).toEqual({ from: p.from, to: p.to, amount: p.amountBaseUnits, nonce: p.nonce,
    auth_pubkey: vector.signer.ed25519_public_key_hex, auth_signature: vector.case.signature_hex });
}, 30000);
it('changed nonce (rechecked after the KDF, before submit) and gate-off never post', async () => {
  const fetch = jest.fn<typeof globalThis.fetch>(); globalThis.fetch = fetch;
  fetch.mockResolvedValueOnce(new Response(`{"nonce":"8",${FEE0}}`, { status: 200 }));
  await expect(submitVaultTransfer(p, 'public test password')).rejects.toThrow('nonce changed');
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls.map(([url]) => url)).not.toContain('/api/wallet/send');
  features.walletSend = false;
  await expect(submitVaultTransfer(p, 'public test password')).rejects.toThrow('UNAVAILABLE');
  expect(fetch).toHaveBeenCalledTimes(1);
  features.walletSend = true;
});
it('reads the nonce AFTER the KDF unlock, not before it', async () => {
  const events: string[] = [];
  const fetch = jest.fn<typeof globalThis.fetch>(async (url) => {
    events.push(String(url)); return new Response(answer(url), { status: 200 });
  });
  globalThis.fetch = fetch;
  const realDerive = webcrypto.subtle.deriveKey.bind(webcrypto.subtle);
  const derive = jest.spyOn(webcrypto.subtle, 'deriveKey').mockImplementation((async (...args: unknown[]) => {
    events.push('kdf'); return (realDerive as any)(...args);
  }) as any);
  await submitVaultTransfer(p, 'public test password');
  derive.mockRestore();
  expect(events).toEqual(['kdf', `/api/wallet/${p.from}/nonce`, `/api/wallet/${p.from}`, '/api/wallet/send']);
}, 30000);
it('submits the immutable values the user confirmed even if the caller mutates its object mid-flight', async () => {
  const fetch = jest.fn<typeof globalThis.fetch>(async (url) =>
    new Response(answer(url), { status: 200 }));
  globalThis.fetch = fetch;
  const mutable = { ...p } as { -readonly [K in keyof typeof p]: string };
  const pending = submitVaultTransfer(mutable as any, 'public test password');
  mutable.to = '0x' + '9'.repeat(40); mutable.amountBaseUnits = '999999999';
  await pending;
  const sent = JSON.parse(fetch.mock.calls.find(([u]) => String(u) === '/api/wallet/send')![1]!.body as string);
  expect(sent.to).toBe(p.to); expect(sent.amount).toBe(p.amountBaseUnits);
}, 30000);
it('known legacy destination cannot preview, sign a forged preview, or submit; no nonce read or POST occurs', async () => {
  const fetch = jest.fn<typeof globalThis.fetch>(); globalThis.fetch = fetch;
  const legacy = '0x465230af3383c16d024c5f4b87ed2d1b595be148';
  const forged = { ...p, to: legacy };
  await expect(previewVaultTransfer(p.from, legacy, '1')).rejects.toThrow('Ordinary Send is blocked');
  // A wrong password is intentional: recipient refusal must precede vault access.
  await expect(signVaultTransfer(forged, 'wrong')).rejects.toThrow('Ordinary Send is blocked');
  await expect(submitVaultTransfer(forged, 'wrong')).rejects.toThrow('Ordinary Send is blocked');
  expect(fetch).not.toHaveBeenCalled();
});

it('POST /api/wallet/send carries exactly Content-Type: application/json (edge 404s anything else)', async () => {
  const fetch = jest.fn<typeof globalThis.fetch>(async (url) =>
    new Response(answer(url), { status: 200 }));
  globalThis.fetch = fetch;
  await submitVaultTransfer(p, 'public test password');
  const call = fetch.mock.calls.find(([u]) => String(u) === '/api/wallet/send')!;
  expect(call[1]!.method).toBe('POST');
  const headers = new Headers(call[1]!.headers);
  expect(headers.get('content-type')).toBe('application/json');
  expect(headers.get('content-type')).not.toMatch(/charset/i);
}, 30000);
it('mixed-case own address is lowercased: nonce URL is canonical and signing matches lowercase', async () => {
  const fetch = jest.fn<typeof globalThis.fetch>(async url => new Response(answer(url), { status: 200 }));
  globalThis.fetch = fetch;
  const mixed = '0x' + p.from.slice(2).split('').map((c, i) => (i % 2 ? c.toUpperCase() : c)).join('');
  expect(mixed).not.toBe(p.from);
  const preview = await previewVaultTransfer(mixed, p.to, '1.50000000');
  expect(preview).toEqual(p);
  expect(String(fetch.mock.calls[0][0])).toMatch(/^\/api\/wallet\/0x[0-9a-f]{40}\/nonce$/);
  expect(await signVaultTransfer(preview, 'public test password'))
    .toEqual(await signVaultTransfer(p, 'public test password'));
}, 30000);

it('network fee: carries the burned fee from the nonce answer into the preview, display only', async () => {
  const fetch = jest.fn<typeof globalThis.fetch>();
  globalThis.fetch = fetch;
  fetch.mockResolvedValueOnce(new Response(JSON.stringify({
    nonce: '7', transfer_fee: { active: true, scheduled: true, base_units: '5000', wrf: '0.00005', burned: true },
  }), { status: 200 }));
  fetch.mockResolvedValueOnce(new Response(BALANCE, { status: 200 }));
  const preview = await previewVaultTransfer(p.from, p.to, '1.50000000');
  expect(preview).toEqual({ ...p, feeBaseUnits: '5000' });
  // The signed body is the same with or without a fee: the node declares and charges it.
  expect(await signVaultTransfer(preview, 'public test password')).toEqual(await signVaultTransfer(p, 'public test password'));
}, 30000);

it.each([
  ['active with zero', { active: true, scheduled: true, base_units: '0' }],
  ['inactive with a figure', { active: false, scheduled: false, base_units: '5000' }],
  ['a number', { active: true, scheduled: true, base_units: 5000 }],
  ['no flags', { base_units: '5000' }],
])('network fee: a malformed transfer_fee (%s) is left out, never read as zero', async (_label, fee) => {
  const fetch = jest.fn<typeof globalThis.fetch>();
  globalThis.fetch = fetch;
  fetch.mockResolvedValueOnce(new Response(JSON.stringify({ nonce: '7', transfer_fee: fee }), { status: 200 }));
  expect(await previewVaultTransfer(p.from, p.to, '1.50000000')).toEqual(pNoFee);
});

it('Codex repro 2: a fee that activated after review stops the send before anything is posted', async () => {
  const fetch = jest.fn<typeof globalThis.fetch>(async (url) => new Response(
    String(url).endsWith('/nonce') ? '{"nonce":"7","transfer_fee":{"active":true,"scheduled":true,"base_units":"5000"}}' : answer(url),
    { status: 200 }));
  globalThis.fetch = fetch;
  await expect(submitVaultTransfer(p, 'public test password')).rejects.toThrow(QUOTE_CHANGED_MESSAGE);
  expect(fetch.mock.calls.map(([u]) => String(u))).not.toContain('/api/wallet/send');
}, 30000);

it('a review without a fee quote, an unreadable fee, or a balance that no longer covers amount + fee never posts', async () => {
  const fetch = jest.fn<typeof globalThis.fetch>(async (url) => new Response(answer(url), { status: 200 }));
  globalThis.fetch = fetch;
  await expect(submitVaultTransfer(pNoFee, 'public test password')).rejects.toThrow(QUOTE_CHANGED_MESSAGE);
  fetch.mockImplementation(async (url) => new Response(String(url).endsWith('/nonce') ? '{"nonce":"7","transfer_fee":null}' : answer(url), { status: 200 }));
  await expect(submitVaultTransfer(p, 'public test password')).rejects.toThrow(QUOTE_CHANGED_MESSAGE);
  fetch.mockImplementation(async (url) => new Response(String(url).endsWith('/nonce') ? NONCE7 : String(url).endsWith('/send') ? '{"hash":"h"}' : '{"balance":"149999999"}', { status: 200 }));
  await expect(submitVaultTransfer(p, 'public test password')).rejects.toThrow(BALANCE_CHANGED_MESSAGE);
  expect(fetch.mock.calls.map(([u]) => String(u))).not.toContain('/api/wallet/send');
}, 30000);

it('Codex repro 3: a fee that activates during the security-key prompt stops the send before POST', async () => {
  let fee = '0';
  const fetch = jest.fn<typeof globalThis.fetch>(async (url) => new Response(
    String(url).endsWith('/nonce')
      ? `{"nonce":"7","transfer_fee":{"active":${fee !== '0'},"scheduled":true,"base_units":"${fee}"}}`
      : String(url).endsWith('/send') ? '{"hash":"h"}' : '{"balance":"150000000"}',
    { status: 200 }));
  globalThis.fetch = fetch;
  const reviewed = { ...p, feeBaseUnits: '0', reviewedBalanceBaseUnits: '150000000' };
  const coSign = jest.fn(async () => { fee = '5000'; return { assertion: 'x' }; });
  await expect(submitVaultTransfer(reviewed, 'public test password', coSign)).rejects.toThrow(QUOTE_CHANGED_MESSAGE);
  expect(coSign).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls.map(([u]) => String(u))).not.toContain('/api/wallet/send');
}, 30000);

it('retains the large decimal balance stress case with a one-unit recheck',async()=>{
  let amount='9007199254745992';
  const fetch=jest.fn<typeof globalThis.fetch>(async url=>new Response(
      String(url).endsWith('/nonce') ? NONCE7 : JSON.stringify({balance:amount})));
  globalThis.fetch=fetch;
  const reviewed=await previewVaultTransfer(p.from,p.to,'1.5');
  expect(reviewed.reviewedBalanceBaseUnits).toBe(amount);
  amount='9007199254745993';
  await expect(submitVaultTransfer(reviewed,'public test password')).rejects.toThrow(BALANCE_CHANGED_MESSAGE);
  expect(fetch.mock.calls.map(([u])=>String(u))).not.toContain('/api/wallet/send');
},30000);

it('a review stops while the last send waits, and once more when the chain has moved past it', async () => {
  let nonce = '7';
  globalThis.fetch = jest.fn<typeof globalThis.fetch>(async url => new Response(String(url).endsWith('/nonce') ? `{"nonce":"${nonce}",${FEE0}}` : BALANCE, { status: 200 }));
  beginSend(p.from, '7');
  await expect(previewVaultTransfer(p.from, p.to, '1.5')).rejects.toMatchObject({ name: 'SendWaitsError' });
  nonce = '8';
  await expect(previewVaultTransfer(p.from, p.to, '1.5')).rejects.toMatchObject({ name: 'SendWaitsError' });
  expect(readPendingSend(p.from)?.state).toBe('passed');
  await expect(previewVaultTransfer(p.from, p.to, '1.5')).resolves.toMatchObject({ nonce: '8' });
});
