/**
 * Cross-platform PQ hybrid wallet parity tests against `wrfcoin/core4`'s normative
 * fixture `shared-protocol/tests/fixtures/pq_golden_vectors_v1.json` (Stage 2C-2).
 */
import { sha3_256 } from '@noble/hashes/sha3.js';
import vectors from './pq-golden-vectors-v1.json';
import { bytesToHex } from '../firstPartyKeys';
import {
  CryptoSuiteId,
  WRFCOIN_MLDSA_CONTEXT,
  buildClassicalToHybridUpgradePayload,
  buildHybridSignedStake,
  buildHybridSignedTransfer,
  deriveAddressV2,
  deriveHybridAccountFromMnemonic,
  deriveLegacyMixedCaseHybridAccountFromMnemonic,
  deriveHybridAccountFromSeeds,
  deriveMlDsa65SeedFromMaster,
  deriveMlDsa87SeedFromMaster,
  formatHexAddress,
  hexToBytes,
  stakeAuthorizationMessage,
  taggedDebitMessage,
  taggedKeyId,
  taggedSigningPreimageV3,
  upgradeCurrentAuthMessage,
  upgradeNewPopMessage,
  verifyHybridTaggedSignature,
} from '../pqHybrid';
import { transparentTransferMessage } from '../transferPayload';

const u8 = (arr: number[]): Uint8Array => Uint8Array.from(arr);

describe('PQ hybrid wallet crypto parity with core4 (pq_golden_vectors_v1)', () => {
  const bip = vectors.bip39_derivation;
  const masterSeed = u8(bip.master_seed);
  const edSeed = u8(bip.ed25519_seed);
  const genesisHash = u8(vectors.genesis_hash);

  test('context string and BIP-39 -> ML-DSA-65/87 seed derivation match core4 byte-for-byte', () => {
    expect(new TextDecoder().decode(WRFCOIN_MLDSA_CONTEXT)).toBe(vectors.mldsa_context);

    const s65 = deriveMlDsa65SeedFromMaster(masterSeed);
    const s87 = deriveMlDsa87SeedFromMaster(masterSeed);
    expect(Array.from(s65)).toEqual(bip.mldsa65_seed);
    expect(Array.from(s87)).toEqual(bip.mldsa87_seed);

    const acc65 = deriveHybridAccountFromSeeds(edSeed, s65, CryptoSuiteId.HybridEd25519MlDsa65);
    expect(Array.from(acc65.ed25519PublicKey)).toEqual(bip.ed25519_pubkey);
    expect(acc65.classicalAddress).toBe(formatHexAddress(u8(bip.classical_address)));
    expect(acc65.taggedPublicKey.length).toBe(bip.hybrid65_tagged_pubkey_len);
    expect(Array.from(sha3_256(acc65.taggedPublicKey))).toEqual(bip.hybrid65_tagged_pubkey_sha3);
    expect(Array.from(taggedKeyId(acc65.taggedPublicKey))).toEqual(bip.hybrid65_key_id);
    expect(Array.from(deriveAddressV2(acc65.taggedPublicKey))).toEqual(bip.hybrid65_addr_v2);
    expect(acc65.addrV2).toBe(formatHexAddress(u8(bip.hybrid65_addr_v2)));
    acc65.destroy();

    const acc87 = deriveHybridAccountFromSeeds(edSeed, s87, CryptoSuiteId.HybridEd25519MlDsa87);
    expect(acc87.taggedPublicKey.length).toBe(bip.hybrid87_tagged_pubkey_len);
    expect(Array.from(sha3_256(acc87.taggedPublicKey))).toEqual(bip.hybrid87_tagged_pubkey_sha3);
    expect(Array.from(taggedKeyId(acc87.taggedPublicKey))).toEqual(bip.hybrid87_key_id);
    expect(Array.from(deriveAddressV2(acc87.taggedPublicKey))).toEqual(bip.hybrid87_addr_v2);
    acc87.destroy();
  });

  test('deterministic HybridEd25519MlDsa65 (0x10) v3 signing matches core4 byte-for-byte and rejects tamper', () => {
    const v = vectors.hybrid65_v3_sign;
    const preimage = taggedSigningPreimageV3({
      chainId: vectors.chain_id,
      networkId: vectors.network_id,
      genesisHash,
      domainTag: v.domain,
      suite: v.suite_tag,
      canonicalBody: new TextEncoder().encode(v.body_utf8),
    });
    expect(Array.from(preimage)).toEqual(v.preimage_bytes);

    const acc = deriveHybridAccountFromSeeds(
      edSeed,
      u8(bip.mldsa65_seed),
      CryptoSuiteId.HybridEd25519MlDsa65,
    );
    const sig = acc.signTagged(preimage, { extraEntropy: u8(v.signing_rnd) });
    expect(sig.length).toBe(v.signature_len);
    expect(Array.from(sha3_256(sig))).toEqual(v.signature_sha3);
    expect(Array.from(sig.slice(0, 32))).toEqual(v.signature_prefix_32);
    expect(Array.from(sig.slice(sig.length - 32))).toEqual(v.signature_suffix_32);
    expect(verifyHybridTaggedSignature(acc.taggedPublicKey, preimage, sig)).toBe(true);

    // Flip 1 bit in Ed25519 half -> MUST fail.
    const badEd = new Uint8Array(sig);
    badEd[1 + 7] ^= 0x01;
    expect(verifyHybridTaggedSignature(acc.taggedPublicKey, preimage, badEd)).toBe(false);

    // Flip 1 bit in ML-DSA-65 half -> MUST fail.
    const badPq = new Uint8Array(sig);
    badPq[1 + 64 + 19] ^= 0x01;
    expect(verifyHybridTaggedSignature(acc.taggedPublicKey, preimage, badPq)).toBe(false);
    acc.destroy();
  });

  test('deterministic HybridEd25519MlDsa87 (0x11) v3 signing matches core4 byte-for-byte', () => {
    const v = vectors.hybrid87_v3_sign;
    const preimage = taggedSigningPreimageV3({
      chainId: vectors.chain_id,
      networkId: vectors.network_id,
      genesisHash,
      domainTag: v.domain,
      suite: v.suite_tag,
      canonicalBody: new TextEncoder().encode(v.body_utf8),
    });
    expect(Array.from(preimage)).toEqual(v.preimage_bytes);

    const acc = deriveHybridAccountFromSeeds(
      edSeed,
      u8(bip.mldsa87_seed),
      CryptoSuiteId.HybridEd25519MlDsa87,
    );
    const sig = acc.signTagged(preimage, { extraEntropy: u8(v.signing_rnd) });
    expect(sig.length).toBe(v.signature_len);
    expect(Array.from(sha3_256(sig))).toEqual(v.signature_sha3);
    expect(Array.from(sig.slice(0, 32))).toEqual(v.signature_prefix_32);
    expect(Array.from(sig.slice(sig.length - 32))).toEqual(v.signature_suffix_32);
    expect(verifyHybridTaggedSignature(acc.taggedPublicKey, preimage, sig)).toBe(true);
    acc.destroy();
  });

  test('TaggedKeyUpgradePayload preimages and dual signatures match core4 byte-for-byte', () => {
    const u = vectors.tagged_key_upgrade;
    const acc = deriveHybridAccountFromSeeds(
      edSeed,
      u8(bip.mldsa65_seed),
      CryptoSuiteId.HybridEd25519MlDsa65,
    );
    const authMsg = upgradeCurrentAuthMessage({
      chainId: vectors.chain_id,
      networkId: vectors.network_id,
      account: u8(u.account),
      nonce: BigInt(u.nonce),
      currentSuite: CryptoSuiteId.Ed25519,
      newTaggedPublicKey: acc.taggedPublicKey,
    });
    const popMsg = upgradeNewPopMessage({
      chainId: vectors.chain_id,
      networkId: vectors.network_id,
      account: u8(u.account),
      nonce: BigInt(u.nonce),
      newTaggedPublicKey: acc.taggedPublicKey,
    });
    expect(Array.from(authMsg)).toEqual(u.current_auth_message_bytes);
    expect(Array.from(popMsg)).toEqual(u.new_pop_message_bytes);

    const payload = buildClassicalToHybridUpgradePayload(
      {
        chainId: vectors.chain_id,
        networkId: vectors.network_id,
        account: formatHexAddress(u8(u.account)),
        nonce: BigInt(u.nonce),
      },
      acc,
      { extraEntropy: new Uint8Array(32) },
    );
    expect(Array.from(hexToBytes(payload.current_auth_signature))).toEqual(
      u.current_auth_sig_bytes,
    );
    expect(Array.from(sha3_256(hexToBytes(payload.new_key_pop_signature)))).toEqual(
      u.new_pop_sig_sha3,
    );
    acc.destroy();
  });

  test('hybrid Transfer and Stake tagged_key_auth payloads match core4 byte-for-byte', () => {
    const d = vectors.hybrid_debit;
    const fromHex = formatHexAddress(u8(d.from));
    const toHex = formatHexAddress(u8(d.to));
    const acc = deriveHybridAccountFromSeeds(
      edSeed,
      u8(bip.mldsa65_seed),
      CryptoSuiteId.HybridEd25519MlDsa65,
    );

    const transferInner = transparentTransferMessage({
      chainId: vectors.chain_id,
      networkId: vectors.network_id,
      from: fromHex,
      to: toHex,
      amountBaseUnits: BigInt(d.amount),
      nonce: BigInt(d.nonce),
    });
    const transferDebit = taggedDebitMessage(CryptoSuiteId.HybridEd25519MlDsa65, transferInner);
    expect(Array.from(transferInner)).toEqual(d.transfer_inner_bytes);
    expect(Array.from(transferDebit)).toEqual(d.transfer_tagged_debit_bytes);

    const signedTransfer = buildHybridSignedTransfer(
      {
        chainId: vectors.chain_id,
        networkId: vectors.network_id,
        from: fromHex,
        to: toHex,
        amountBaseUnits: BigInt(d.amount),
        nonce: BigInt(d.nonce),
      },
      acc,
      { extraEntropy: new Uint8Array(32) },
    );
    expect(signedTransfer.tagged_key_auth.public_key).toBe(bytesToHex(acc.taggedPublicKey));
    expect(Array.from(sha3_256(hexToBytes(signedTransfer.tagged_key_auth.signature)))).toEqual(
      d.transfer_hybrid_sig_sha3,
    );

    const stakeInner = stakeAuthorizationMessage({
      chainId: vectors.chain_id,
      networkId: vectors.network_id,
      account: fromHex,
      amountBaseUnits: BigInt(d.amount),
      isUnstake: false,
      nonce: BigInt(d.nonce),
    });
    const stakeDebit = taggedDebitMessage(CryptoSuiteId.HybridEd25519MlDsa65, stakeInner);
    expect(Array.from(stakeInner)).toEqual(d.stake_inner_bytes);
    expect(Array.from(stakeDebit)).toEqual(d.stake_tagged_debit_bytes);

    const signedStake = buildHybridSignedStake(
      {
        chainId: vectors.chain_id,
        networkId: vectors.network_id,
        account: fromHex,
        amountBaseUnits: BigInt(d.amount),
        isUnstake: false,
        nonce: BigInt(d.nonce),
      },
      acc,
      { extraEntropy: new Uint8Array(32) },
    );
    expect(Array.from(sha3_256(hexToBytes(signedStake.tagged_key_auth.signature)))).toEqual(
      d.stake_hybrid_sig_sha3,
    );
    acc.destroy();
  });

  test('deriveHybridAccountFromMnemonic produces deterministic keys and fails closed after destroy()', () => {
    const phrase =
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
    const a = deriveHybridAccountFromMnemonic(phrase);
    const b = deriveHybridAccountFromMnemonic(phrase);
    expect(a.classicalAddress).toBe(b.classicalAddress);
    expect(a.addrV2).toBe(b.addrV2);
    expect(bytesToHex(a.taggedPublicKey)).toBe(bytesToHex(b.taggedPublicKey));

    const msg = new TextEncoder().encode('mnemonic-hybrid-sign-check');
    const sig = a.signTagged(msg);
    expect(verifyHybridTaggedSignature(a.taggedPublicKey, msg, sig)).toBe(true);

    a.destroy();
    expect(() => a.signTagged(msg)).toThrow('Hybrid PQ signer was released');
    expect(() => a.signClassicalEd25519(msg)).toThrow('Hybrid PQ signer was released');
    b.destroy();
  });

  test('deriveHybridAccountFromMnemonic normalizes mixed case while legacy helper preserves exact case', () => {
    const phrase =
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
    const mixedCase =
      '  Abandon  abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon ABOUT  ';
    const canonicalLower = deriveHybridAccountFromMnemonic(phrase);
    const canonicalMixed = deriveHybridAccountFromMnemonic(mixedCase);
    const legacyMixed = deriveLegacyMixedCaseHybridAccountFromMnemonic(mixedCase);

    expect(canonicalMixed.classicalAddress).toBe(canonicalLower.classicalAddress);
    expect(canonicalMixed.addrV2).toBe(canonicalLower.addrV2);
    expect(bytesToHex(canonicalMixed.taggedPublicKey)).toBe(bytesToHex(canonicalLower.taggedPublicKey));
    expect(legacyMixed.classicalAddress).not.toBe(canonicalLower.classicalAddress);
    expect(legacyMixed.addrV2).not.toBe(canonicalLower.addrV2);

    canonicalLower.destroy();
    canonicalMixed.destroy();
    legacyMixed.destroy();
  });
});
