/** @jest-environment node */
import { describe, expect, it } from '@jest/globals';
import { compareSnapshots } from '../twoSourceCompare';

const nowMs = 1_000_000;
const view = (overrides = {}) => ({
  source: 'node-a',
  chainId: '888',
  networkId: 'testnet',
  genesisHash: '0x553a3758386d9631037d7469686acb4a121ced81dcf5cde256e2d05667c5f332',
  tipHeight: 64000,
  finalizedHeight: 63999,
  value: '100',
  nonce: '1',
  observedAt: nowMs - 10_000,
  ...overrides,
});

describe('compareSnapshots', () => {
  it('accepts two fresh independent agreeing snapshots', () => {
    const out = compareSnapshots(view(), view({ source: 'node-b' }), { nowMs });
    expect(out.ok).toBe(true);
    expect(out.sources).toEqual(['node-a', 'node-b']);
    expect(out.tipHeight).toBe(64000);
  });

  it('rejects same source, stale readings, future clocks, and disagreements', () => {
    expect(compareSnapshots(view(), view(), { nowMs }).reason).toBe('same_or_missing_source');
    expect(compareSnapshots(view({ observedAt: nowMs - 200_000 }), view({ source: 'b' }), { nowMs }).reason).toBe('stale_or_future_clock');
    expect(compareSnapshots(view({ observedAt: nowMs + 1 }), view({ source: 'b' }), { nowMs }).reason).toBe('stale_or_future_clock');
    expect(compareSnapshots(view(), view({ source: 'b', chainId: '111' }), { nowMs }).reason).toBe('network_mismatch');
    expect(compareSnapshots(view(), view({ source: 'b', genesisHash: '0x' + '0'.repeat(64) }), { nowMs }).reason).toBe('genesis_mismatch');
    expect(compareSnapshots(view(), view({ source: 'b', tipHeight: 64001 }), { nowMs }).reason).toBe('tip_mismatch');
    expect(compareSnapshots(view(), view({ source: 'b', finalizedHeight: 63998 }), { nowMs }).reason).toBe('finality_mismatch');
    expect(compareSnapshots(view(), view({ source: 'b', value: '101' }), { nowMs }).reason).toBe('value_mismatch');
    expect(compareSnapshots(view(), view({ source: 'b', nonce: '2' }), { nowMs }).reason).toBe('nonce_mismatch');
  });
});
