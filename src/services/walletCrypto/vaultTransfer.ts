import { WRFCOIN_CHAIN_ID, WRFCOIN_NETWORK_ID, assertSigningNetwork, type NetworkId } from '../../config/network';
import { deriveAccountForAddress } from './firstPartyKeys';
import {
  buildHybridSignedTransfer,
  deriveHybridAccountForAddress,
  type HybridPqAccount,
  type HybridPqSuite,
} from './pqHybrid';
import { buildSignedTransfer, transparentTransferMessage, wrfToBaseUnits } from './transferPayload';
import { readVault, unlockVault } from '../walletVault';
import { ApiClient } from '../apiClient/client';
import { requireExactBaseUnits } from '../apiClient/number';
import { FEATURES } from '../../config/features';
import { assertOrdinarySendRecipient } from './recipientStatus';
import { assertCanSend } from './pendingSend';
import { postSignedTransfer } from './sendOutcome';

// Public transfers always use the same-origin admitted backend relay. The
// studio's configurable service URLs cannot redirect a signed authorization.
const client = new ApiClient({ baseUrl: '/api' });
function releaseHash(raw: unknown): string | null {
  if (typeof raw !== 'string' || !/^(?:0x)?[a-fA-F0-9]{64}$/.test(raw)) return null;
  const hash = raw.slice(-64).toLowerCase();
  return /^0+$/.test(hash) ? null : hash;
}

function sameRelease(raw: unknown): boolean {
  const chain = raw as Record<string, unknown> | undefined;
  const pin = releaseHash(import.meta.env?.VITE_WRFCOIN_GENESIS_HASH);
  return pin !== null && chain?.chainId === '111' && chain.networkId === 'mainnet'
    && releaseHash(chain.genesisHash) === pin;
}

type Quote = { nonce: string; feeBaseUnits?: string; spendable?: string; next?: number };
async function getNonceAndFee(from: string): Promise<Quote> {
  const response = await client.get<{ nonce: unknown; transfer_fee?: unknown; address?: unknown; chain?: unknown;
     spendable_base_units?: unknown }>(`/wallet/${nativeAddress(from)}/nonce`);
  if (WRFCOIN_NETWORK_ID === 'mainnet') {
    const fee = response.transfer_fee as Record<string, unknown> | undefined;
    const balance = response.spendable_base_units;
    if (!sameRelease(response.chain) || response.address !== from
        || typeof balance !== 'string' || !/^(0|[1-9][0-9]{0,15})$/.test(balance)
        || BigInt(balance) > 2100000000000000n
        || typeof response.nonce !== 'string' || !/^(0|[1-9][0-9]{0,19})$/.test(response.nonce)
        || BigInt(response.nonce) > 18446744073709551615n
        || !fee || fee.feature !== 'transfer_fee_burn' || fee.burned !== true
        || typeof fee.next_height !== 'number' || !Number.isSafeInteger(fee.next_height) || fee.next_height < 2
        || typeof fee.active !== 'boolean' || fee.active !== fee.scheduled || fee.active !== fee.sponsorable
        || fee.base_units !== (fee.active ? '5000' : '0')) throw new Error(QUOTE_CHANGED_MESSAGE);
    return { nonce: response.nonce, feeBaseUnits: fee.active ? '5000' : '0',
      spendable: balance, next: fee.next_height };
  }
  const nonce = requireExactBaseUnits(response.nonce, 'wallet nonce');
  const feeBaseUnits = transferFeeFrom(response);
  return feeBaseUnits === undefined ? { nonce } : { nonce, feeBaseUnits };
}

/** The account's number on the chain now: how many transactions from it are in blocks. */
export async function readAccountNonce(from: string): Promise<string> {
  return (await getNonceAndFee(from)).nonce;
}

/** Confirmation needs a fresh review: the quote (nonce, fee) moved or can no longer be read. */
export const QUOTE_CHANGED_MESSAGE = 'The network fee or nonce changed. Review the transfer again.';
/** Even a change that leaves the transfer affordable would change the displayed remainder. */
export const BALANCE_CHANGED_MESSAGE = 'Your available balance changed or could not be read. Refresh the wallet and review the transfer again.';

/** The spendable balance the backend reads from the node now, exact base units. */
async function getAvailable(from: string, quoted?: string): Promise<bigint> {
  try {
    const response = await client.get<{ balance?: unknown; available?: unknown; address?: unknown; chain?: unknown }>(`/wallet/${nativeAddress(from)}`);
    if (WRFCOIN_NETWORK_ID === 'mainnet' && (response.address !== from || !sameRelease(response.chain)
        || typeof response.balance !== 'string' || response.balance !== quoted)) throw new Error();
    const units = requireExactBaseUnits(response.balance ?? response.available, 'wallet balance');
    if (!/^\d+$/.test(units)) throw new Error();
    return BigInt(units);
  } catch {
    throw new Error(BALANCE_CHANGED_MESSAGE);
  }
}

/**
 * Before submission the nonce, fee and spendable balance must match the review.
 * Neither the balance nor the fee is part of the transfer authorization.
 */
export async function assertReviewedQuoteStillHolds(p: TransferPreview): Promise<void> {
  if (p.feeBaseUnits === undefined) throw new Error(QUOTE_CHANGED_MESSAGE);
  let now: Quote;
  try { now = await getNonceAndFee(p.from); } catch { throw new Error(QUOTE_CHANGED_MESSAGE); }
  if (now.nonce !== p.nonce || now.feeBaseUnits !== p.feeBaseUnits) throw new Error(QUOTE_CHANGED_MESSAGE);
  if (WRFCOIN_NETWORK_ID === 'mainnet' && (!Number.isSafeInteger(p.reviewedNextHeight)
      || p.reviewedNextHeight! < 2 || !now.next || now.next < p.reviewedNextHeight!)) throw new Error(QUOTE_CHANGED_MESSAGE);
  const available = await getAvailable(p.from, now.spendable);
  if (p.reviewedBalanceBaseUnits !== available.toString()
    || BigInt(p.amountBaseUnits) + BigInt(p.feeBaseUnits) > available) {
    throw new Error(BALANCE_CHANGED_MESSAGE);
  }
}

/**
 * The burned network fee (`transfer_fee_burn`) from the backend's nonce answer,
 * in core4's `/network/info` shape: base units as a decimal string, "0" when no
 * fee is in force at the next block. Undefined when the answer has no fee field
 * or the field breaks that shape (never guessed as zero from a bad value).
 * Display and balance check only: the fee is not part of what the wallet signs;
 * the node declares and charges it.
 */
export function transferFeeFrom(response: unknown): string | undefined {
  if (!response || typeof response !== 'object') return undefined;
  const fee = (response as { transfer_fee?: unknown }).transfer_fee;
  if (!fee || typeof fee !== 'object' || Array.isArray(fee)) return undefined;
  const { active, scheduled, base_units: raw } = fee as Record<string, unknown>;
  if (typeof active !== 'boolean' || typeof scheduled !== 'boolean' || (active && !scheduled)) return undefined;
  if (typeof raw !== 'string' || !/^(0|[1-9][0-9]{0,18})$/.test(raw)) return undefined;
  if (BigInt(raw) > 18446744073709551615n || active !== (BigInt(raw) > 0n)) return undefined;
  return raw;
}

export interface TransferPreview {
  readonly from: string;
  readonly to: string;
  readonly amountBaseUnits: string;
  readonly nonce: string;
  readonly chainId: string;
  readonly networkId: NetworkId;
  /** The burned network fee the node will charge, in base units, when the network reported it ("0": none). */
  readonly feeBaseUnits?: string;
  /** Spendable balance for this review only. Absent when the fee is unavailable. */
  readonly reviewedBalanceBaseUnits?: string;
  readonly reviewedNextHeight?: number;
}

// Native addresses have no mixed-case checksum; accept the canonical format
// used by mobile/core4, never EVM checksum or prefix conversion semantics.
export function nativeAddress(value: string): string {
  if (!/^0x[0-9a-f]{40}$/.test(value)) throw new Error('Use a full lowercase 0x address (40 hex digits)');
  return value;
}

export function validatePreview(p: TransferPreview): void {
  nativeAddress(p.from); nativeAddress(p.to);
  assertOrdinarySendRecipient(p.to);
  assertSigningNetwork(p.chainId, p.networkId);
  // Match backend parseSignedTransfer's JSON-safe amount and u64 nonce bounds.
  if (!/^[1-9][0-9]*$/.test(p.amountBaseUnits) || BigInt(p.amountBaseUnits) > 9007199254740991n) {
    throw new Error('Amount must be positive and at most 9007199254740991 base units');
  }
  if (!/^(0|[1-9][0-9]*)$/.test(p.nonce) || BigInt(p.nonce) > 18446744073709551615n) {
    throw new Error('Invalid account nonce');
  }
}

export async function previewVaultTransfer(fromInput: string, to: string, amount: string): Promise<TransferPreview> {
  // Native addresses are canonical lowercase; a checksummed/mixed-case own address is normalised once, here.
  const from = fromInput.toLowerCase();
  nativeAddress(from); nativeAddress(to);
  assertOrdinarySendRecipient(to);
  const amountBaseUnits = wrfToBaseUnits(amount).toString();
  if (!WRFCOIN_CHAIN_ID) throw new Error('Signing chain is not configured');
  assertSigningNetwork(WRFCOIN_CHAIN_ID, WRFCOIN_NETWORK_ID);
  const { nonce, feeBaseUnits, spendable, next } = await getNonceAndFee(from);
  assertCanSend(from, nonce);
  const p = Object.freeze({
    from, to, amountBaseUnits, nonce, chainId: WRFCOIN_CHAIN_ID, networkId: WRFCOIN_NETWORK_ID,
    ...(feeBaseUnits === undefined ? {} : {
      feeBaseUnits,
      reviewedBalanceBaseUnits: (await getAvailable(from, spendable)).toString(),
      ...(next ? {reviewedNextHeight: next} : {}),
    }),
  } as const);
  validatePreview(p);
  return p;
}

export interface VaultTransferOptions {
  /** When set, signs the transfer with hybrid Ed25519 + ML-DSA-65/87 (`tagged_key_auth`). */
  hybridPqSuite?: HybridPqSuite;
}

/** Only typed transfers reach this signer. No account/key/words escape. */
export async function signVaultTransfer(p: TransferPreview, password: string) {
  p = Object.freeze({ ...p });
  validatePreview(p);
  if (p.networkId === 'mainnet') await assertReviewedQuoteStillHolds(p);
  if (readVault()?.address.toLowerCase() !== p.from) throw new Error('Wallet changed; review again');
  let words: Awaited<ReturnType<typeof unlockVault>> | null = null;
  let account: ReturnType<typeof deriveAccountForAddress> | null = null;
  try {
    words = await unlockVault(password);
    password = '';
    if (words.address.toLowerCase() !== p.from) throw new Error('Wallet changed');
    account = deriveAccountForAddress(words.mnemonic, p.from);
    words.mnemonic = '';
    if (account.address.toLowerCase() !== p.from) throw new Error('Derived account does not match wallet address');
    return buildSignedTransfer({ ...p, amountBaseUnits: BigInt(p.amountBaseUnits), nonce: BigInt(p.nonce) }, account);
  } catch {
    // Never echo a crypto exception, password, mnemonic or key to UI/logs.
    throw new Error('Unable to sign. Check your password and wallet, then review again.');
  } finally {
    password = '';
    if (words) words.mnemonic = '';
    account?.destroy?.();
    account = null;
    words = null;
  }
}

/** Signs a typed transfer with hybrid Ed25519 + ML-DSA-65/87 (`tagged_key_auth`, Stage 2D). */
export async function signHybridVaultTransfer(
  p: TransferPreview,
  password: string,
  suite: HybridPqSuite,
) {
  p = Object.freeze({ ...p });
  validatePreview(p);
  if (p.networkId === 'mainnet') await assertReviewedQuoteStillHolds(p);
  if (readVault()?.address.toLowerCase() !== p.from) throw new Error('Wallet changed; review again');
  let words: Awaited<ReturnType<typeof unlockVault>> | null = null;
  let pqAccount: HybridPqAccount | null = null;
  try {
    words = await unlockVault(password);
    if (words.address.toLowerCase() !== p.from) throw new Error('Wallet changed');
    pqAccount = deriveHybridAccountForAddress(words.mnemonic, p.from, '', suite);
    words.mnemonic = '';
    if (pqAccount.classicalAddress.toLowerCase() !== p.from) throw new Error('Derived account does not match wallet address');
    return buildHybridSignedTransfer(
      { ...p, amountBaseUnits: BigInt(p.amountBaseUnits), nonce: BigInt(p.nonce) },
      pqAccount,
    );
  } catch {
    throw new Error('Unable to sign. Check your password and wallet, then review again.');
  } finally {
    if (words) words.mnemonic = '';
    pqAccount?.destroy();
  }
}

/**
 * Co-signs one transfer with a registered security key (`security_key_spend`): given the sender and the
 * exact ed25519 transfer preimage, returns core4's `security_key_auth` assertion.
 */
export type SpendCoSigner = (from: string, debitMessage: Uint8Array) => Promise<unknown>;

export async function submitVaultTransfer(
  input: TransferPreview,
  password: string,
  coSign?: SpendCoSigner,
  options?: VaultTransferOptions,
) {
  if (!FEATURES.walletSend) throw new Error('WALLET_SEND_UNAVAILABLE');
  // Snapshot so later mutation of the caller's object (async edits) cannot change what is signed.
  const p: TransferPreview = Object.freeze({ ...input });
  validatePreview(p);
  // Mainnet checks the release and reviewed quote before unlocking. Recheck after the slow unlock too.
  // a quote that moved during the KDF discards the signed body and needs a fresh review.
  // `p` is frozen and is the exact object the user confirmed; the body is built only from it.
  const body =
    options?.hybridPqSuite !== undefined
      ? await signHybridVaultTransfer(p, password, options.hybridPqSuite)
      : await signVaultTransfer(p, password);
  password = '';
  await assertReviewedQuoteStillHolds(p);
  // A protected classical account also needs the security key's touch over the same preimage.
  // Hybrid PQ spends carry `tagged_key_auth` and never mix with `security_key_auth`.
  const securityKeyAuth =
    coSign && options?.hybridPqSuite === undefined
      ? await coSign(p.from, transparentTransferMessage({ ...p, amountBaseUnits: BigInt(p.amountBaseUnits), nonce: BigInt(p.nonce) }))
      : undefined;
  // The key prompt can wait up to two minutes: check the quote and balance again after it, right before posting.
  if (securityKeyAuth !== undefined) await assertReviewedQuoteStillHolds(p);
  const txHash = await postSignedTransfer(p, () => client.post<{ hash?: string }>(
    '/wallet/send',
    securityKeyAuth ? { ...body, security_key_auth: securityKeyAuth } : body,
  ));
  return { txHash, status: 'submitted' as const };
}
