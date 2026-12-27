/**
 * Post-quantum hybrid account status & upgrade client (`pq_hybrid_sig_v1`, Stage 2D).
 *
 * Relays through the same-origin backend wallet API:
 * - `GET  /api/wallet/:address/tagged-key` -> `core4` `GET  /accounts/{address}/tagged-key`
 * - `POST /api/wallet/tagged-key/upgrade`  -> `core4` `POST /accounts/tagged-key/upgrade`
 */
import { WRFCOIN_CHAIN_ID, WRFCOIN_NETWORK_ID, assertSigningNetwork } from '../../config/network';
import { ApiClient } from '../apiClient/client';
import { readVault, unlockVault } from '../walletVault';
import {
  CryptoSuiteId,
  buildClassicalToHybridUpgradePayload,
  deriveHybridAccountForAddress,
  type HybridPqAccount,
  type HybridPqSuite,
} from './pqHybrid';

const pqClient = new ApiClient({ baseUrl: '/api' });

function nativeAddress(value: string): string {
  if (!/^0x[0-9a-f]{40}$/.test(value)) {
    throw new Error('Use a full lowercase 0x address (40 hex digits)');
  }
  return value;
}

export interface TaggedKeyStatus {
  address: string;
  next_height: number;
  feature_active_at_next_height: boolean;
  next_nonce: number;
  generation: number;
  upgraded: boolean;
  suite_tag: number | null;
  suite_name: string | null;
  key_id: string | null;
  classical_disabled: boolean;
}

const isNonNegInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

export function parseTaggedKeyStatus(raw: unknown): TaggedKeyStatus {
  const r = raw as Partial<TaggedKeyStatus> | null;
  if (
    !r ||
    typeof r.feature_active_at_next_height !== 'boolean' ||
    typeof r.upgraded !== 'boolean' ||
    !isNonNegInt(r.next_height) ||
    !isNonNegInt(r.next_nonce)
  ) {
    throw new Error('Unexpected tagged-key status response');
  }
  return {
    address: String(r.address ?? ''),
    next_height: r.next_height,
    feature_active_at_next_height: r.feature_active_at_next_height,
    next_nonce: r.next_nonce,
    generation: isNonNegInt(r.generation) ? r.generation : 0,
    upgraded: r.upgraded,
    suite_tag: typeof r.suite_tag === 'number' ? r.suite_tag : null,
    suite_name: typeof r.suite_name === 'string' ? r.suite_name : null,
    key_id: typeof r.key_id === 'string' ? r.key_id : null,
    classical_disabled: r.classical_disabled === true,
  };
}

export function suiteFromTaggedKeyStatus(status: TaggedKeyStatus | null): HybridPqSuite | null {
  if (!status?.upgraded) return null;
  if (status.suite_tag === CryptoSuiteId.HybridEd25519MlDsa87) {
    return CryptoSuiteId.HybridEd25519MlDsa87;
  }
  return CryptoSuiteId.HybridEd25519MlDsa65;
}

export async function fetchTaggedKeyStatus(owner: string): Promise<TaggedKeyStatus> {
  const canonical = nativeAddress(owner.toLowerCase());
  const raw = await pqClient.get<unknown>(`/wallet/${canonical}/tagged-key`);
  return parseTaggedKeyStatus(raw);
}

export interface TaggedKeyUpgradeResult {
  txHash: string;
  suiteTag: HybridPqSuite;
  suiteName: string;
  status: 'submitted';
}

/**
 * Unlocks the local 12-word vault with `password`, derives the deterministic
 * hybrid Ed25519 + ML-DSA-65/87 keypair, builds a dual-authorized
 * `TaggedKeyUpgradePayload`, and submits it to `POST /api/wallet/tagged-key/upgrade`.
 */
export async function submitTaggedKeyUpgrade(
  ownerInput: string,
  password: string,
  suite: HybridPqSuite = CryptoSuiteId.HybridEd25519MlDsa65,
): Promise<TaggedKeyUpgradeResult> {
  const owner = nativeAddress(ownerInput.toLowerCase());
  if (!WRFCOIN_CHAIN_ID) {
    throw new Error('Signing chain is not configured');
  }
  assertSigningNetwork(WRFCOIN_CHAIN_ID, WRFCOIN_NETWORK_ID);
  if (readVault()?.address.toLowerCase() !== owner) {
    throw new Error('Wallet changed; refresh and try again.');
  }

  const status = await fetchTaggedKeyStatus(owner);
  if (!status.feature_active_at_next_height) {
    throw new Error('Post-quantum account upgrades are not active on this network yet.');
  }
  if (status.upgraded) {
    throw new Error('This account is already upgraded to post-quantum hybrid signing.');
  }

  let words: Awaited<ReturnType<typeof unlockVault>> | null = null;
  let account: HybridPqAccount | null = null;
  let payload;
  try {
    words = await unlockVault(password);
    account = deriveHybridAccountForAddress(words.mnemonic, owner, '', suite);
    words.mnemonic = '';
    if (
      words.address.toLowerCase() !== owner ||
      account.classicalAddress.toLowerCase() !== owner
    ) {
      throw new Error('Wallet mismatch');
    }
    payload = buildClassicalToHybridUpgradePayload(
      {
        chainId: WRFCOIN_CHAIN_ID,
        networkId: WRFCOIN_NETWORK_ID,
        account: owner,
        nonce: BigInt(status.next_nonce),
      },
      account,
    );
  } catch {
    throw new Error('Unable to sign upgrade. Check your wallet password and try again.');
  } finally {
    if (words) words.mnemonic = '';
    account?.destroy();
  }

  const response = await pqClient.post<{
    hash?: string;
    suite_tag?: number;
    suite_name?: string;
  }>('/wallet/tagged-key/upgrade', payload);
  if (typeof response.hash !== 'string' || !response.hash) {
    throw new Error('No submission identifier returned');
  }
  return {
    txHash: response.hash,
    suiteTag: suite,
    suiteName:
      response.suite_name ??
      (suite === CryptoSuiteId.HybridEd25519MlDsa87
        ? 'HybridEd25519MlDsa87'
        : 'HybridEd25519MlDsa65'),
    status: 'submitted',
  };
}
