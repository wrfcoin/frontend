/**
 * Pure two-source snapshot comparison utility (ported from WRFCoin Desktop
 * `src/network/account.ts` `reviewPair`). Verifies that two independent views
 * agree on network identity, genesis, height, finality, and optional account
 * fields within a freshness window before trusting a read.
 */

export const DEFAULT_MAX_AGE_MS = 120_000;

export function compareSnapshots(a, b, { nowMs = Date.now(), maxAgeMs = DEFAULT_MAX_AGE_MS } = {}) {
  if (!a || !b) return { ok: false, reason: 'missing_snapshot' };
  if (!a.source || !b.source || a.source === b.source) {
    return { ok: false, reason: 'same_or_missing_source' };
  }
  if (
    !Number.isFinite(a.observedAt) ||
    !Number.isFinite(b.observedAt) ||
    a.observedAt > nowMs ||
    b.observedAt > nowMs ||
    nowMs - a.observedAt > maxAgeMs ||
    nowMs - b.observedAt > maxAgeMs
  ) {
    return { ok: false, reason: 'stale_or_future_clock' };
  }
  if (a.chainId !== b.chainId || a.networkId !== b.networkId) {
    return { ok: false, reason: 'network_mismatch' };
  }
  if (a.genesisHash && b.genesisHash) {
    const norm = h => String(h).toLowerCase().replace(/^0x/, '');
    if (norm(a.genesisHash) !== norm(b.genesisHash)) {
      return { ok: false, reason: 'genesis_mismatch' };
    }
  }
  if (a.tipHeight !== b.tipHeight) {
    return { ok: false, reason: 'tip_mismatch' };
  }
  if ((a.finalizedHeight ?? null) !== (b.finalizedHeight ?? null)) {
    return { ok: false, reason: 'finality_mismatch' };
  }
  if ((a.value ?? null) !== (b.value ?? null)) {
    return { ok: false, reason: 'value_mismatch' };
  }
  if ((a.nonce ?? null) !== (b.nonce ?? null)) {
    return { ok: false, reason: 'nonce_mismatch' };
  }
  return {
    ok: true,
    chainId: a.chainId,
    networkId: a.networkId,
    tipHeight: a.tipHeight,
    finalizedHeight: a.finalizedHeight ?? null,
    sources: [a.source, b.source],
    validUntil: Math.min(a.observedAt, b.observedAt) + maxAgeMs,
  };
}
