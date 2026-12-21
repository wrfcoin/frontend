import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, jest } from '@jest/globals';

const service = {
  getTrustWeights: jest.fn(),
  getTrustRewardImpactTimeline: jest.fn(),
  getTrustRewardImpactSummary: jest.fn(),
  buildTrustWeightProposalPreview: jest.fn(),
};
await jest.unstable_mockModule('../../../services/governanceService', () => ({ governanceService: service }));
let trend = null;
const Pass = ({ children }) => <div>{children}</div>;
await jest.unstable_mockModule('recharts', () => ({
  ResponsiveContainer: Pass, BarChart: Pass, Bar: () => null, XAxis: () => null, YAxis: () => null,
  CartesianGrid: () => null, Tooltip: () => null, Legend: () => null, Line: () => null,
  LineChart: ({ data }) => { trend = data; return null; },
}));
const Panel = (await import('../TrustWeightGovernancePanel')).default;
afterEach(() => { cleanup(); trend = null; });

const weights = { current_policy: {}, ordering_hints: [], bounds: { min: 0, max: 1 } };
const point = (block_height, reveals, recorded = true) => ({
  block_height,
  trust_class_counts: { unverified: reveals, verified_station: 0, trusted_provider: 0 },
  quality_band_counts: { high: reveals, borderline: 0, warning_only: 0, low: 0 },
  ...(recorded && {
    trust_weights: { unverified_weight: 0, verified_station_weight: 1, trusted_provider_weight: 1 },
    quality_reward_multipliers: { high: 1, borderline: 1, warning_only: 1, low: 1 },
  }),
});
const show = async () => { render(<Panel />); await act(async () => {}); };

describe('trust panel claims', () => {
  it('keeps a measured zero, and leaves no-reveal and unrecorded blocks empty', async () => {
    service.getTrustWeights.mockResolvedValue(weights);
    service.getTrustRewardImpactSummary.mockResolvedValue({
      block_count: 0, trust_class_counts: {}, joint_multiplier_preview: [],
    });
    service.getTrustRewardImpactTimeline.mockResolvedValue({
      items: [point(1, 2), point(2, 0), point(3, 2, false)],
    });
    await show();
    expect(trend.map(row => row.effective)).toEqual([0, null, null]);
    expect(screen.getByText('Blocks observed: 0')).toBeInTheDocument();
  });

  it('does not report zero blocks while loading', async () => {
    service.getTrustWeights.mockReturnValue(new Promise(() => {}));
    await show();
    expect(screen.getByText('Blocks observed: Loading')).toBeInTheDocument();
  });

  it('does not report zero blocks when disconnected', async () => {
    service.getTrustWeights.mockRejectedValue(new Error('offline'));
    await show();
    expect(screen.getByText('Blocks observed: Unavailable')).toBeInTheDocument();
  });
});
