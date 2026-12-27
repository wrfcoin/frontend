/**
 * Post-quantum hybrid wallet cryptography (Stage 2C-2) for WRFCoin web wallets.
 *
 * Mirrors `wrfcoin/core4`:
 * - `privacy/src/ml_dsa.rs` (`WRFCOIN_MLDSA_CONTEXT`, BIP-39 -> ML-DSA-65/87 seed derivation)
 * - `shared-protocol/src/crypto/agility.rs` (`CryptoSuiteId`, `TaggedPublicKey`, `TaggedSignature`,
 *   `KeyId`, `addr_v2`, `tagged_signing_preimage_v3`)
 * - `shared-protocol/src/accounts/tagged_key.rs` (`TaggedKeyUpgradePayload`, `tagged_debit_message`,
 *   `tagged_key_auth`)
 *
 * Pinned byte-for-byte against `shared-protocol/tests/fixtures/pq_golden_vectors_v1.json`
 * (`__tests__/pqHybrid.test.ts`).
 */
import { ed25519 } from '@noble/curves/ed25519.js';
import { hmac } from '@noble/hashes/hmac.js';
import { pbkdf2 } from '@noble/hashes/pbkdf2.js';
import { sha512 } from '@noble/hashes/sha2.js';
import { sha3_256 } from '@noble/hashes/sha3.js';
import { ml_dsa65, ml_dsa87 } from '@noble/post-quantum/ml-dsa.js';
import { bytesToHex } from './firstPartyKeys';
import { transparentTransferMessage } from './transferPayload';

const encoder = new TextEncoder();

export const CryptoSuiteId = {
  Ed25519: 0x01,
  HybridEd25519MlDsa65: 0x10,
  HybridEd25519MlDsa87: 0x11,
} as const;

export type HybridPqSuite =
  | typeof CryptoSuiteId.HybridEd25519MlDsa65
  | typeof CryptoSuiteId.HybridEd25519MlDsa87;

export const WRFCOIN_MLDSA_CONTEXT = encoder.encode('wrfcoin.mldsa.v1');
export const ML_DSA_65_SEED_DOMAIN = encoder.encode('wrfcoin.mldsa65.seed.v1');
export const ML_DSA_87_SEED_DOMAIN = encoder.encode('wrfcoin.mldsa87.seed.v1');
export const KEY_ID_DOMAIN = encoder.encode('wrfcoin.key_id.v1');
export const ADDRESS_V2_DOMAIN = encoder.encode('wrfcoin.addr.v2');
export const TAGGED_SIG_PREIMAGE_V3_DOMAIN = encoder.encode('wrfcoin.sig.v3');
export const TAGGED_KEY_UPGRADE_AUTH_DOMAIN = encoder.encode('wrfcoin.tagged_key_upgrade_auth.v1');
export const TAGGED_KEY_UPGRADE_POP_DOMAIN = encoder.encode('wrfcoin.tagged_key_upgrade_pop.v1');
export const TAGGED_KEY_DEBIT_DOMAIN = encoder.encode('wrfcoin.tagged_key_debit.v1');
export const STAKE_AUTH_DOMAIN = encoder.encode('wrfcoin_stake_auth_v2');
export const TAGGED_KEY_AUTH_MEMBER = 'tagged_key_auth';

export const ED25519_PUBKEY_LEN = 32;
export const ED25519_SIG_LEN = 64;
export const ML_DSA_65_PUBKEY_LEN = 1952;
export const ML_DSA_65_SIG_LEN = 3309;
export const ML_DSA_87_PUBKEY_LEN = 2592;
export const ML_DSA_87_SIG_LEN = 4627;

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function u32le(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, true);
  return out;
}

function u64le(value: bigint): Uint8Array {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, value, true);
  return out;
}

function framed32(text: string): Uint8Array {
  const bytes = encoder.encode(text);
  return concat(u32le(bytes.length), bytes);
}

function framed64(bytes: Uint8Array): Uint8Array {
  return concat(u64le(BigInt(bytes.length)), bytes);
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().replace(/^0x/i, '');
  if (!/^(?:[0-9a-fA-F]{2})*$/.test(clean)) {
    throw new Error('Invalid hex string');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function deriveMlDsa65SeedFromMaster(masterSeed: Uint8Array): Uint8Array {
  return sha3_256(concat(ML_DSA_65_SEED_DOMAIN, u64le(BigInt(masterSeed.length)), masterSeed));
}

export function deriveMlDsa87SeedFromMaster(masterSeed: Uint8Array): Uint8Array {
  return sha3_256(concat(ML_DSA_87_SEED_DOMAIN, u64le(BigInt(masterSeed.length)), masterSeed));
}

export function taggedKeyId(taggedPublicKey: Uint8Array): Uint8Array {
  if (taggedPublicKey.length < 2) {
    throw new Error('Tagged public key is too short');
  }
  return sha3_256(concat(KEY_ID_DOMAIN, taggedPublicKey));
}

export function deriveAddressV2(taggedPublicKey: Uint8Array): Uint8Array {
  if (taggedPublicKey.length < 2) {
    throw new Error('Tagged public key is too short');
  }
  return sha3_256(concat(ADDRESS_V2_DOMAIN, taggedPublicKey)).slice(0, 20);
}

export function formatHexAddress(addressBytes: Uint8Array): string {
  if (addressBytes.length !== 20) {
    throw new Error(`Expected 20-byte address, got ${addressBytes.length}`);
  }
  return `0x${bytesToHex(addressBytes)}`;
}

export function parseAddress20(addressHex: string): Uint8Array {
  const bytes = hexToBytes(addressHex);
  if (bytes.length !== 20) {
    throw new Error(`Expected 20-byte address, got ${bytes.length}`);
  }
  return bytes;
}

export function taggedSigningPreimageV3(input: {
  chainId: string;
  networkId: string;
  genesisHash: Uint8Array;
  domainTag: string;
  suite: number;
  canonicalBody: Uint8Array;
}): Uint8Array {
  if (input.genesisHash.length !== 32) {
    throw new Error('genesisHash must be 32 bytes');
  }
  return concat(
    TAGGED_SIG_PREIMAGE_V3_DOMAIN,
    framed32(input.chainId),
    framed32(input.networkId),
    input.genesisHash,
    framed32(input.domainTag),
    Uint8Array.of(input.suite),
    input.canonicalBody,
  );
}

export function upgradeCurrentAuthMessage(input: {
  chainId: string;
  networkId: string;
  account: Uint8Array;
  nonce: bigint;
  currentSuite: number;
  newTaggedPublicKey: Uint8Array;
}): Uint8Array {
  if (input.account.length !== 20) {
    throw new Error('account must be 20 bytes');
  }
  return concat(
    framed64(TAGGED_KEY_UPGRADE_AUTH_DOMAIN),
    framed64(encoder.encode(input.chainId)),
    framed64(encoder.encode(input.networkId)),
    framed64(input.account),
    framed64(u64le(input.nonce)),
    framed64(Uint8Array.of(input.currentSuite)),
    framed64(input.newTaggedPublicKey),
  );
}

export function upgradeNewPopMessage(input: {
  chainId: string;
  networkId: string;
  account: Uint8Array;
  nonce: bigint;
  newTaggedPublicKey: Uint8Array;
}): Uint8Array {
  if (input.account.length !== 20) {
    throw new Error('account must be 20 bytes');
  }
  if (input.newTaggedPublicKey.length < 2) {
    throw new Error('newTaggedPublicKey is too short');
  }
  return concat(
    framed64(TAGGED_KEY_UPGRADE_POP_DOMAIN),
    framed64(encoder.encode(input.chainId)),
    framed64(encoder.encode(input.networkId)),
    framed64(input.account),
    framed64(u64le(input.nonce)),
    framed64(Uint8Array.of(input.newTaggedPublicKey[0])),
    framed64(input.newTaggedPublicKey),
  );
}

export function taggedDebitMessage(suite: HybridPqSuite, innerMessage: Uint8Array): Uint8Array {
  return concat(
    TAGGED_KEY_DEBIT_DOMAIN,
    Uint8Array.of(suite),
    u64le(BigInt(innerMessage.length)),
    innerMessage,
  );
}

export function stakeAuthorizationMessage(input: {
  chainId: string;
  networkId: string;
  account: string;
  amountBaseUnits: bigint;
  isUnstake: boolean;
  nonce: bigint;
}): Uint8Array {
  return concat(
    STAKE_AUTH_DOMAIN,
    framed32(input.chainId),
    framed32(input.networkId),
    framed32(input.account),
    u64le(input.amountBaseUnits),
    Uint8Array.of(input.isUnstake ? 1 : 0),
    u64le(input.nonce),
  );
}

export interface HybridSignOptions {
  /** Optional 32-byte FIPS 204 signing randomness (all-zero = deterministic; omitted = hedged CSPRNG). */
  extraEntropy?: Uint8Array;
}

export interface HybridPqAccount {
  readonly suite: HybridPqSuite;
  readonly ed25519PublicKey: Uint8Array;
  readonly pqPublicKey: Uint8Array;
  readonly taggedPublicKey: Uint8Array;
  readonly keyId: Uint8Array;
  readonly classicalAddress: string;
  readonly addrV2: string;
  signClassicalEd25519(message: Uint8Array): Uint8Array;
  signTagged(message: Uint8Array, opts?: HybridSignOptions): Uint8Array;
  destroy(): void;
}

export function deriveHybridAccountFromSeeds(
  ed25519Seed: Uint8Array,
  pqSeed: Uint8Array,
  suite: HybridPqSuite = CryptoSuiteId.HybridEd25519MlDsa65,
): HybridPqAccount {
  if (ed25519Seed.length !== 32) {
    throw new Error('ed25519Seed must be 32 bytes');
  }
  if (pqSeed.length !== 32) {
    throw new Error('pqSeed must be 32 bytes');
  }
  const edSk = new Uint8Array(ed25519Seed);
  const edPk = ed25519.getPublicKey(edSk);
  const pqSeedCopy = new Uint8Array(pqSeed);
  const pqDsa = suite === CryptoSuiteId.HybridEd25519MlDsa87 ? ml_dsa87 : ml_dsa65;
  const pqKp = pqDsa.keygen(pqSeedCopy);
  pqSeedCopy.fill(0);

  const pqSk = new Uint8Array(pqKp.secretKey);
  const pqPk = new Uint8Array(pqKp.publicKey);
  pqKp.secretKey.fill(0);

  const taggedPublicKey = concat(Uint8Array.of(suite), edPk, pqPk);
  const keyId = taggedKeyId(taggedPublicKey);
  const classicalAddress = formatHexAddress(sha3_256(edPk).slice(0, 20));
  const addrV2 = formatHexAddress(deriveAddressV2(taggedPublicKey));

  let destroyed = false;
  const ensureAlive = () => {
    if (destroyed) {
      throw new Error('Hybrid PQ signer was released');
    }
  };

  return {
    suite,
    ed25519PublicKey: edPk,
    pqPublicKey: pqPk,
    taggedPublicKey,
    keyId,
    classicalAddress,
    addrV2,
    signClassicalEd25519(message: Uint8Array): Uint8Array {
      ensureAlive();
      return ed25519.sign(message, edSk);
    },
    signTagged(message: Uint8Array, opts?: HybridSignOptions): Uint8Array {
      ensureAlive();
      const edSig = ed25519.sign(message, edSk);
      const signOpts =
        opts?.extraEntropy !== undefined
          ? { context: WRFCOIN_MLDSA_CONTEXT, extraEntropy: opts.extraEntropy }
          : { context: WRFCOIN_MLDSA_CONTEXT };
      const pqSig = pqDsa.sign(message, pqSk, signOpts);
      return concat(Uint8Array.of(suite), edSig, pqSig);
    },
    destroy(): void {
      edSk.fill(0);
      pqSk.fill(0);
      destroyed = true;
    },
  };
}

function deriveHybridAccountFromMnemonicInternal(
  mnemonic: string,
  passphrase: string,
  suite: HybridPqSuite,
  lowercaseMnemonic: boolean,
): HybridPqAccount {
  const trimmed = mnemonic.trim();
  const normalizedMnemonic = (lowercaseMnemonic ? trimmed.toLowerCase() : trimmed)
    .replace(/\s+/g, ' ')
    .normalize('NFKD');
  const salt = `mnemonic${passphrase.normalize('NFKD')}`;
  const bip39Seed = pbkdf2(
    sha512,
    encoder.encode(normalizedMnemonic),
    encoder.encode(salt),
    { c: 2048, dkLen: 64 },
  );
  const slip10 = hmac(sha512, encoder.encode('ed25519 seed'), bip39Seed);
  const edSeed = slip10.slice(0, 32);
  const pqSeed =
    suite === CryptoSuiteId.HybridEd25519MlDsa87
      ? deriveMlDsa87SeedFromMaster(bip39Seed)
      : deriveMlDsa65SeedFromMaster(bip39Seed);

  try {
    return deriveHybridAccountFromSeeds(edSeed, pqSeed, suite);
  } finally {
    bip39Seed.fill(0);
    slip10.fill(0);
    edSeed.fill(0);
    pqSeed.fill(0);
  }
}

export function deriveHybridAccountFromMnemonic(
  mnemonic: string,
  passphrase = '',
  suite: HybridPqSuite = CryptoSuiteId.HybridEd25519MlDsa65,
): HybridPqAccount {
  return deriveHybridAccountFromMnemonicInternal(mnemonic, passphrase, suite, true);
}

/** Legacy exact-case hybrid derivation for recovering pre-change mixed-case wallets. */
export function deriveLegacyMixedCaseHybridAccountFromMnemonic(
  mnemonic: string,
  passphrase = '',
  suite: HybridPqSuite = CryptoSuiteId.HybridEd25519MlDsa65,
): HybridPqAccount {
  return deriveHybridAccountFromMnemonicInternal(mnemonic, passphrase, suite, false);
}

/**
 * Derive the hybrid signer matching a previously saved classical wallet address.
 * Tries the canonical lowercased derivation first, falls back to exact-case
 * only when the mnemonic contains uppercase letters and matches `expectedAddress`,
 * and fails closed on mismatch.
 */
export function deriveHybridAccountForAddress(
  mnemonic: string,
  expectedAddress: string,
  passphrase = '',
  suite: HybridPqSuite = CryptoSuiteId.HybridEd25519MlDsa65,
): HybridPqAccount {
  const target = expectedAddress.trim().toLowerCase();
  const canonical = deriveHybridAccountFromMnemonic(mnemonic, passphrase, suite);
  if (canonical.classicalAddress.toLowerCase() === target) {
    return canonical;
  }
  canonical.destroy();

  if (mnemonic !== mnemonic.toLowerCase()) {
    const legacy = deriveLegacyMixedCaseHybridAccountFromMnemonic(mnemonic, passphrase, suite);
    if (legacy.classicalAddress.toLowerCase() === target) {
      return legacy;
    }
    legacy.destroy();
  }
  throw new Error('Derived account does not match the saved wallet address');
}

/**
 * Strict dual-verify for hybrid Ed25519 + ML-DSA-65 (`0x10`) or ML-DSA-87 (`0x11`).
 * Both halves MUST verify; stripping or tampering either half returns `false`.
 */
export function verifyHybridTaggedSignature(
  taggedPublicKey: Uint8Array,
  message: Uint8Array,
  taggedSignature: Uint8Array,
): boolean {
  if (taggedPublicKey.length < 2 || taggedSignature.length < 2) {
    return false;
  }
  const suite = taggedPublicKey[0];
  if (taggedSignature[0] !== suite) {
    return false;
  }
  if (suite === CryptoSuiteId.HybridEd25519MlDsa65) {
    if (
      taggedPublicKey.length !== 1 + ED25519_PUBKEY_LEN + ML_DSA_65_PUBKEY_LEN ||
      taggedSignature.length !== 1 + ED25519_SIG_LEN + ML_DSA_65_SIG_LEN
    ) {
      return false;
    }
    const edPk = taggedPublicKey.subarray(1, 1 + ED25519_PUBKEY_LEN);
    const pqPk = taggedPublicKey.subarray(1 + ED25519_PUBKEY_LEN);
    const edSig = taggedSignature.subarray(1, 1 + ED25519_SIG_LEN);
    const pqSig = taggedSignature.subarray(1 + ED25519_SIG_LEN);
    return (
      ed25519.verify(edSig, message, edPk) &&
      ml_dsa65.verify(pqSig, message, pqPk, { context: WRFCOIN_MLDSA_CONTEXT })
    );
  }
  if (suite === CryptoSuiteId.HybridEd25519MlDsa87) {
    if (
      taggedPublicKey.length !== 1 + ED25519_PUBKEY_LEN + ML_DSA_87_PUBKEY_LEN ||
      taggedSignature.length !== 1 + ED25519_SIG_LEN + ML_DSA_87_SIG_LEN
    ) {
      return false;
    }
    const edPk = taggedPublicKey.subarray(1, 1 + ED25519_PUBKEY_LEN);
    const pqPk = taggedPublicKey.subarray(1 + ED25519_PUBKEY_LEN);
    const edSig = taggedSignature.subarray(1, 1 + ED25519_SIG_LEN);
    const pqSig = taggedSignature.subarray(1 + ED25519_SIG_LEN);
    return (
      ed25519.verify(edSig, message, edPk) &&
      ml_dsa87.verify(pqSig, message, pqPk, { context: WRFCOIN_MLDSA_CONTEXT })
    );
  }
  return false;
}

export interface TaggedKeySpendProofWire {
  public_key: string;
  signature: string;
}

export interface TaggedKeyUpgradePayloadWire {
  account: string;
  nonce: number;
  new_public_key: string;
  current_auth_public_key: string;
  current_auth_signature: string;
  new_key_pop_signature: string;
}

/**
 * Build a dual-authorized `TransactionType::TaggedKeyUpgrade` payload upgrading
 * a classical Ed25519 account to `newAccount`'s hybrid PQ key.
 */
export function buildClassicalToHybridUpgradePayload(
  input: {
    chainId: string;
    networkId: string;
    account: string;
    nonce: bigint;
  },
  account: HybridPqAccount,
  opts?: HybridSignOptions,
): TaggedKeyUpgradePayloadWire {
  const accountBytes = parseAddress20(input.account);
  const authMsg = upgradeCurrentAuthMessage({
    chainId: input.chainId,
    networkId: input.networkId,
    account: accountBytes,
    nonce: input.nonce,
    currentSuite: CryptoSuiteId.Ed25519,
    newTaggedPublicKey: account.taggedPublicKey,
  });
  const popMsg = upgradeNewPopMessage({
    chainId: input.chainId,
    networkId: input.networkId,
    account: accountBytes,
    nonce: input.nonce,
    newTaggedPublicKey: account.taggedPublicKey,
  });
  const currentAuthSig = account.signClassicalEd25519(authMsg);
  const newPopSig = account.signTagged(popMsg, opts);

  return {
    account: input.account,
    nonce: Number(input.nonce),
    new_public_key: bytesToHex(account.taggedPublicKey),
    current_auth_public_key: bytesToHex(account.ed25519PublicKey),
    current_auth_signature: bytesToHex(currentAuthSig),
    new_key_pop_signature: bytesToHex(newPopSig),
  };
}

/**
 * Build a hybrid PQ transparent transfer payload carrying `tagged_key_auth`.
 */
export function buildHybridSignedTransfer(
  input: {
    chainId: string;
    networkId: string;
    from: string;
    to: string;
    amountBaseUnits: bigint;
    nonce: bigint;
  },
  account: HybridPqAccount,
  opts?: HybridSignOptions,
): {
  from: string;
  to: string;
  amount: string;
  nonce: string;
  transparent_opt_out: boolean;
  tagged_key_auth: TaggedKeySpendProofWire;
} {
  const inner = transparentTransferMessage(input);
  const debitMsg = taggedDebitMessage(account.suite, inner);
  const sig = account.signTagged(debitMsg, opts);
  return {
    from: input.from,
    to: input.to,
    amount: input.amountBaseUnits.toString(),
    nonce: input.nonce.toString(),
    transparent_opt_out: true,
    tagged_key_auth: {
      public_key: bytesToHex(account.taggedPublicKey),
      signature: bytesToHex(sig),
    },
  };
}

/**
 * Build a hybrid PQ `Stake` / `Unstake` payload carrying `tagged_key_auth`.
 */
export function buildHybridSignedStake(
  input: {
    chainId: string;
    networkId: string;
    account: string;
    amountBaseUnits: bigint;
    isUnstake: boolean;
    nonce: bigint;
  },
  account: HybridPqAccount,
  opts?: HybridSignOptions,
): {
  account: string;
  amount: string;
  nonce: string;
  tagged_key_auth: TaggedKeySpendProofWire;
} {
  const inner = stakeAuthorizationMessage(input);
  const debitMsg = taggedDebitMessage(account.suite, inner);
  const sig = account.signTagged(debitMsg, opts);
  return {
    account: input.account,
    amount: input.amountBaseUnits.toString(),
    nonce: input.nonce.toString(),
    tagged_key_auth: {
      public_key: bytesToHex(account.taggedPublicKey),
      signature: bytesToHex(sig),
    },
  };
}
