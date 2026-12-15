/** @jest-environment jsdom */
import { jest, it, expect } from '@jest/globals';

// A contradictory build: network "mainnet" with the testnet chain 888. Nothing may be signed (Codex #152).
(globalThis as any).__VITE_ENV__ = { VITE_WRFCOIN_CHAIN_ID: '888', VITE_WRFCOIN_NETWORK_ID: 'mainnet' };
const walletService = { getBalance: jest.fn(), getNonce: jest.fn(async () => '3'), sendSignedTransaction: jest.fn() };
await jest.unstable_mockModule('../../../utils/walletUtils.ts', () => ({ walletManager: { currentWallet: null } }));
await jest.unstable_mockModule('../../secureWalletStorage.ts', () => ({ getSecureWallet: jest.fn() }));
await jest.unstable_mockModule('../../apiClient/index.ts', () => ({ walletService }));
const network = await import('../../../config/network');
const { CustomWalletProvider } = await import('../../walletProviders/CustomWalletProvider.js');
const advisory = await import('../advisoryGovernance');
const pq = await import('../pqWalletClient');
const device = await import('../deviceSession');

const OWNER = '0x' + '1'.repeat(40);

it('the build reports the contradiction', () => {
  expect(network.NETWORK_CONFIG_ERROR).toMatch(/testnet chain/);
  expect(() => network.assertSigningNetwork('888', 'mainnet')).toThrow('Wrong signing network');
});

it('advisory governance refuses before any passkey prompt', async () => {
  const record = { credentialId: new Uint8Array(16), publicKeyXY: new Uint8Array(64).fill(7), rpId: 'example.org' };
  const get = jest.fn();
  await expect(advisory.submitWithPasskey({
    record, action: { kind: 'vote', proposalId: 'p1', support: true } as any, nonce: 0n, credentials: { get } as any,
  })).rejects.toThrow('Wrong signing network');
  expect(get).not.toHaveBeenCalled();
});

it('the post-quantum account upgrade refuses before reading the wallet', async () => {
  await expect(pq.submitTaggedKeyUpgrade(OWNER, 'pw')).rejects.toThrow('Wrong signing network');
});

it('device-key registration refuses when the node\'s chain is not this build\'s network', async () => {
  const fetch = jest.fn<typeof globalThis.fetch>(async () => new Response(JSON.stringify({
    owner: OWNER, feature_active: true, next_height: 10, next_registration_nonce: 0, chain_id: '888', session_keys: [],
  }), { status: 200 }));
  globalThis.fetch = fetch;
  await expect(device.registerThisDevice({ owner: OWNER, password: 'pw', recipients: 'anyone' })).rejects.toThrow('Wrong signing network');
  expect(fetch.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'POST')).toBe(false);
});

it('the legacy CustomWalletProvider send refuses on the contradictory build (Codex repro)', async () => {
  const provider = new CustomWalletProvider({ chainId: '888', networkId: 'mainnet' });
  await (provider as any).connect({ address: '0x3f995ceb27e8177077dbed8b1e4f696af74da492', mnemonic: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about' });
  await expect(provider.sendTransaction({ to: '0x' + '2'.repeat(40), amount: '1' })).rejects.toThrow('Wrong signing network');
  expect(walletService.sendSignedTransaction).not.toHaveBeenCalled();
});
