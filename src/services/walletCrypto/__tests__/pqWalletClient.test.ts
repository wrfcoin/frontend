/**
 * Stage 2D frontend PQ wallet client & hybrid vault transfer tests.
 */
import { jest } from '@jest/globals';
import {
  CryptoSuiteId,
  deriveHybridAccountFromMnemonic,
  hexToBytes,
  parseAddress20,
  taggedDebitMessage,
  upgradeNewPopMessage,
  verifyHybridTaggedSignature,
} from '../pqHybrid';
import { transparentTransferMessage } from '../transferPayload';

const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const TEST_ACCOUNT = deriveHybridAccountFromMnemonic(TEST_MNEMONIC);
const OWNER = TEST_ACCOUNT.classicalAddress;
const TO = '0x2222222222222222222222222222222222222222';
TEST_ACCOUNT.destroy();

jest.unstable_mockModule('../../../config/network', () => ({
  networkIdFrom: (r: unknown) => (r == null || r === '' ? 'testnet' : r === 'testnet' || r === 'mainnet' ? r : null), networkConfigError: () => null, NETWORK_CONFIG_ERROR: null, WRFCOIN_CHAIN_ID: '888',
  WRFCOIN_NETWORK_ID: 'testnet',
  assertSigningNetwork: () => {},
}));
jest.unstable_mockModule('../../../config/features', () => ({
  FEATURES: { walletSend: true },
}));
jest.unstable_mockModule('../../walletVault', () => ({
  readVault: () => ({ address: OWNER }),
  unlockVault: async (pw: string) => {
    if (pw !== 'correct-password') throw new Error('bad password');
    return { address: OWNER, mnemonic: TEST_MNEMONIC };
  },
}));

const { fetchTaggedKeyStatus, submitTaggedKeyUpgrade } = await import('../pqWalletClient');
const { submitVaultTransfer } = await import('../vaultTransfer');

describe('Stage 2D PQ wallet client & hybrid vault transfer', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  test('submitTaggedKeyUpgrade builds a valid dual-signed ML-DSA-65 upgrade and posts to /api/wallet/tagged-key/upgrade', async () => {
    const posted: { url: string; body: Record<string, unknown> }[] = [];
    global.fetch = jest.fn(async (input: unknown, init?: { body?: unknown }) => {
      const url = String(input);
      if (url === `/api/wallet/${OWNER}/tagged-key`) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              address: OWNER,
              next_height: 52100,
              feature_active_at_next_height: true,
              next_nonce: 0,
              generation: 0,
              upgraded: false,
              suite_tag: null,
              suite_name: null,
              key_id: null,
              classical_disabled: false,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url === '/api/wallet/tagged-key/upgrade') {
        posted.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
        return new Response(
          JSON.stringify({
            hash: 'pq-upgrade-tx-99',
            suite_tag: 16,
            suite_name: 'HybridEd25519MlDsa65',
            status: 'submitted',
          }),
          { status: 202, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('not found', { status: 404 });
    }) as unknown as typeof fetch;

    const status = await fetchTaggedKeyStatus(OWNER);
    expect(status.feature_active_at_next_height).toBe(true);
    expect(status.upgraded).toBe(false);

    const res = await submitTaggedKeyUpgrade(OWNER, 'correct-password');
    expect(res).toEqual({
      txHash: 'pq-upgrade-tx-99',
      suiteTag: CryptoSuiteId.HybridEd25519MlDsa65,
      suiteName: 'HybridEd25519MlDsa65',
      status: 'submitted',
    });
    expect(posted).toHaveLength(1);
    const body = posted[0].body;
    expect(body.account).toBe(OWNER);
    expect(body.nonce).toBe(0);

    // Independently verify the posted new-key PoP hybrid signature!
    const newPk = hexToBytes(String(body.new_public_key));
    const newPopSig = hexToBytes(String(body.new_key_pop_signature));
    const popMsg = upgradeNewPopMessage({
      chainId: '888',
      networkId: 'testnet',
      account: parseAddress20(OWNER),
      nonce: 0n,
      newTaggedPublicKey: newPk,
    });
    expect(verifyHybridTaggedSignature(newPk, popMsg, newPopSig)).toBe(true);
  });

  test('submitTaggedKeyUpgrade fails closed when pq_hybrid_sig_v1 is inactive', async () => {
    global.fetch = jest.fn(async () =>
      new Response(
        JSON.stringify({
          success: true,
          data: {
            address: OWNER,
            next_height: 51000,
            feature_active_at_next_height: false,
            next_nonce: 0,
            generation: 0,
            upgraded: false,
            suite_tag: null,
            suite_name: null,
            key_id: null,
            classical_disabled: false,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    ) as typeof fetch;

    await expect(submitTaggedKeyUpgrade(OWNER, 'correct-password')).rejects.toThrow(
      'not active on this network yet',
    );
  });

  test('submitVaultTransfer with hybridPqSuite signs and posts verifiable tagged_key_auth', async () => {
    const sent: Array<{
      auth_pubkey?: string;
      tagged_key_auth?: { public_key: string; signature: string };
    }> = [];
    global.fetch = jest.fn(async (input: unknown, init?: { body?: unknown }) => {
      const url = String(input);
      if (url === `/api/wallet/${OWNER}/nonce`) {
        return new Response(JSON.stringify({ nonce: '4', transfer_fee: { active: false, scheduled: false, base_units: '0' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === `/api/wallet/${OWNER}`) {
        return new Response(JSON.stringify({ balance: '1000000000' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url === '/api/wallet/send') {
        sent.push(
          JSON.parse(String(init?.body)) as {
            auth_pubkey?: string;
            tagged_key_auth?: { public_key: string; signature: string };
          },
        );
        return new Response(JSON.stringify({ hash: 'pq-send-tx-7', status: 'submitted' }), {
          status: 202,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('not found', { status: 404 });
    }) as unknown as typeof fetch;

    const preview = {
      from: OWNER,
      to: TO,
      amountBaseUnits: '100000000',
      nonce: '4',
      chainId: '888',
      networkId: 'testnet' as const,
      feeBaseUnits: '0',
      reviewedBalanceBaseUnits: '1000000000',
    };
    const res = await submitVaultTransfer(preview, 'correct-password', undefined, {
      hybridPqSuite: CryptoSuiteId.HybridEd25519MlDsa65,
    });
    expect(res).toEqual({ txHash: 'pq-send-tx-7', status: 'submitted' });
    expect(sent).toHaveLength(1);
    expect(sent[0].auth_pubkey).toBeUndefined();
    expect(sent[0].tagged_key_auth).toBeDefined();

    const pk = hexToBytes(sent[0].tagged_key_auth!.public_key);
    const sig = hexToBytes(sent[0].tagged_key_auth!.signature);
    const inner = transparentTransferMessage({
      chainId: '888',
      networkId: 'testnet',
      from: OWNER,
      to: TO,
      amountBaseUnits: 100000000n,
      nonce: 4n,
    });
    const debit = taggedDebitMessage(CryptoSuiteId.HybridEd25519MlDsa65, inner);
    expect(verifyHybridTaggedSignature(pk, debit, sig)).toBe(true);
  });
});
