/** @jest-environment node */
import { describe, expect, it } from '@jest/globals';
import { SYNC_EXPLAINER, diagnoseNode } from '../networkDiagnosis';

const now = Date.UTC(2026, 11, 20, 12, 0, 0);
const base = {
  tip: 64000,
  final: 63999,
  age: 20,
  peers: 4,
  at: now - 5000,
  ready: true,
  sync: 'complete',
  target: 64000,
  bftReadable: true,
};

describe('diagnoseNode', () => {
  it('classifies healthy tracking state', () => {
    expect(diagnoseNode(base, now).label).toBe('Tracking');
  });

  it('distinguishes pre-activation zero BFT from missing metrics', () => {
    expect(diagnoseNode({ ...base, tip: 100, final: null, bftActivation: 500 }, now).label).toBe('Finality scheduled');
    expect(diagnoseNode({ ...base, tip: 600, final: null, bftActivation: 500 }, now).label).toBe('Awaiting finality');
    expect(diagnoseNode({ ...base, final: null, bftReadable: false }, now).label).toBe('Finality unknown');
  });

  it('catches stale tip, clock mismatch, no peers, rolling download target, lag, and paused finality', () => {
    expect(diagnoseNode({ ...base, age: 400 }, now).label).toBe('Stale data');
    expect(diagnoseNode({ ...base, at: now + 10_000 }, now).label).toBe('Clock mismatch');
    expect(diagnoseNode({ ...base, peers: 0 }, now).label).toBe('No peers');
    expect(diagnoseNode({ ...base, sync: 'downloading', target: 65000 }, now).label).toBe('Catching up');
    expect(diagnoseNode({ ...base, final: 63990 }, now).label).toBe('Finality lag');
    expect(diagnoseNode({ ...base, finalityPaused: true }, now).label).toBe('Finality paused');
    expect(diagnoseNode({ ...base, tip: 100, final: 90, bftActivation: 200 }, now).label).toBe('Inconsistent data');
  });

  it('exposes the shared explainer rows', () => {
    expect(SYNC_EXPLAINER.length).toBeGreaterThanOrEqual(8);
    expect(SYNC_EXPLAINER.map(r => r.label)).toContain('Finality scheduled');
  });
});
