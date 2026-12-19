/** @jest-environment jsdom */
import { jest, beforeAll, afterAll, beforeEach, it, expect } from '@jest/globals';
import { webcrypto } from 'node:crypto';
import { ed25519 } from '@noble/curves/ed25519.js';
import vector from '../../../../contract-fixtures/transparent-transfer-auth-vector-777.json';
import { installWebLocks, createWebLocksStub } from '../../__fixtures__/webLocksStub';
import { saveVault } from '../../walletVault';

// A mainnet build (chain "111", network "mainnet"): what the web wallet signs must be bound to it.
(globalThis as any).__VITE_ENV__ = { VITE_WRFCOIN_CHAIN_ID: '111', VITE_WRFCOIN_NETWORK_ID: 'mainnet', VITE_WRFCOIN_GENESIS_HASH: 'ba'.repeat(32) };
const features = { walletSend: true };
await jest.unstable_mockModule('../../../config/features', () => ({ FEATURES: features }));
const { signVaultTransfer, validatePreview, previewVaultTransfer } = await import('../vaultTransfer');
const { transparentTransferMessage } = await import('../transferPayload');
Object.defineProperty(globalThis.crypto, 'subtle', { value: webcrypto.subtle, configurable: true });
let restore: () => void;
beforeAll(() => { restore = installWebLocks(createWebLocksStub()); });
afterAll(() => restore());
const from = vector.case.from;
const to = vector.case.to;
beforeEach(async () => {
  localStorage.clear(); sessionStorage.clear();
  await saveVault(vector.signer.mnemonic, from, 'public test password');
});

const hex = (h: string) => Uint8Array.from(h.match(/../g)!.map(b => parseInt(b, 16)));

it('a mainnet build previews chain 111 / mainnet and signs a transfer that verifies only for mainnet', async () => {
  const pinned = { address: from, nonce:'7', spendable_base_units:'200000000', chain: { chainId:'111', networkId:'mainnet', genesisHash:'ba'.repeat(32) },
    transfer_fee:{ active:true, scheduled:true, burned:true, base_units:'5000', sponsorable:true,
      feature:'transfer_fee_burn', next_height:3 } };
  const fetch = jest.fn<typeof globalThis.fetch>(async (url) => new Response(JSON.stringify(
    String(url).endsWith('/nonce') ? pinned : {address:from,balance:'200000000',chain:pinned.chain}), {status:200}));
  globalThis.fetch = fetch;
  const preview = await previewVaultTransfer(from, to, '1.50000000');
  expect(preview).toEqual({ from, to, amountBaseUnits: '150000000', nonce: '7', chainId: '111', networkId: 'mainnet',
    feeBaseUnits: '5000', reviewedNextHeight:3, reviewedBalanceBaseUnits:'200000000' });

  const body = await signVaultTransfer(preview, 'public test password');
  const signature = hex(body.auth_signature);
  const publicKey = hex(body.auth_pubkey);
  const fields = { from, to, amountBaseUnits: 150000000n, nonce: 7n };
  expect(ed25519.verify(signature, transparentTransferMessage({ ...fields, chainId: '111', networkId: 'mainnet' }), publicKey)).toBe(true);
  // The same signature is worthless on the testnet, or on a chain that reads "111" as anything else.
  expect(ed25519.verify(signature, transparentTransferMessage({ ...fields, chainId: '888', networkId: 'testnet' }), publicKey)).toBe(false);
  expect(ed25519.verify(signature, transparentTransferMessage({ ...fields, chainId: '1', networkId: 'mainnet' }), publicKey)).toBe(false);
  expect(ed25519.verify(signature, transparentTransferMessage({ ...fields, chainId: '111', networkId: 'testnet' }), publicKey)).toBe(false);
}, 30000);

it('a mainnet build refuses to sign a testnet preview', () => {
  const testnetPreview = { from, to, amountBaseUnits: '150000000', nonce: '7', chainId: '888', networkId: 'testnet' } as const;
  expect(() => validatePreview(testnetPreview)).toThrow('Wrong signing network');
  expect(() => validatePreview({ ...testnetPreview, chainId: '111' })).toThrow('Wrong signing network');
});
