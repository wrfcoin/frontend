import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

const service = {
  fetchStakeStatus: jest.fn(),
  fetchContributionStatuses: jest.fn(),
  fetchCommitStatus: jest.fn(),
};
await jest.unstable_mockModule('../../services/fairLaunchService', () => ({ fairLaunchService: service }));
const Page = (await import('../FairLaunchStatusPage')).default;

// Old nodes omit the two booleans; new nodes send them. Everything else is identical.
const absent = {
  stake_required: '0', stake_locked: '0', spendable_balance: '0', earned_balance_total: '0',
  maturity_percent: 100, note: 'Account not initialized in state; returning default stake snapshot',
};
const funded = {
  stake_required: '200', stake_locked: '50', spendable_balance: '7', earned_balance_total: '9',
  maturity_percent: 25, note: 'State-backed account snapshot',
};
const flags = (body, initialized, measured) => ({
  ...body, account_initialized: initialized, maturity_measured: measured,
});

const flush = async () => { await act(async () => {}); };
const panel = () => within(screen.getByRole('heading', { name: 'Stake Maturity' }).closest('section'));
const show = async () => { render(<Page />); await flush(); };
const poll = async () => { await act(async () => { jest.advanceTimersByTime(15000); }); };

beforeEach(() => {
  jest.useFakeTimers();
  service.fetchContributionStatuses.mockReset().mockResolvedValue([]);
  service.fetchStakeStatus.mockReset();
});
afterEach(() => { cleanup(); jest.useRealTimers(); });

describe('stake panel claims', () => {
  it.each([
    ['old node, absent account', absent, 'Not measured: no stake requirement recorded'],
    ['new node, absent account', flags(absent, false, false), 'Not measured: account not initialized'],
    ['new node, no requirement', flags(absent, true, false), 'Not measured: no stake requirement recorded'],
  ])('does not show 100% for %s', async (_name, body, label) => {
    service.fetchStakeStatus.mockResolvedValue(body);
    await show();
    expect(panel().getByText(label)).toBeInTheDocument();
    expect(panel().queryByText('100.0%')).toBeNull();
    expect(panel().queryByRole('progressbar')).toBeNull();
  });

  it.each([
    ['old node', funded],
    ['new node', flags(funded, true, true)],
  ])('keeps the measured percentage from an %s', async (_name, body) => {
    service.fetchStakeStatus.mockResolvedValue(body);
    await show();
    expect(panel().getByRole('progressbar', { name: 'Stake maturity' })).toHaveAttribute('aria-valuenow', '25');
    expect(panel().getByText('25.0%')).toBeInTheDocument();
  });

  it('shows Loading, not zeros, before the first answer', async () => {
    service.fetchStakeStatus.mockReturnValue(new Promise(() => {}));
    service.fetchContributionStatuses.mockReturnValue(new Promise(() => {}));
    await show();
    expect(panel().getAllByText('Loading')).toHaveLength(5);
    expect(screen.queryByText('0')).toBeNull();
    expect(screen.queryByText('0.0%')).toBeNull();
  });

  it('shows Unavailable, not zeros, when disconnected, then recovers', async () => {
    service.fetchStakeStatus.mockRejectedValue(new Error('offline'));
    await show();
    expect(panel().getAllByText('Unavailable')).toHaveLength(5);
    expect(screen.getByRole('alert')).toHaveTextContent('offline');
    service.fetchStakeStatus.mockResolvedValue(funded);
    await poll();
    expect(panel().getByText('25.0%')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('labels the last reading stale when a refresh fails, and keeps it on re-submit', async () => {
    service.fetchStakeStatus.mockResolvedValue(funded);
    await show();
    service.fetchStakeStatus.mockRejectedValue(new Error('offline'));
    await poll();
    expect(panel().getByRole('status')).toHaveTextContent('Stale: the last refresh failed (offline)');
    expect(panel().getByText('25.0%')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Load Stake' }));
    await flush();
    expect(panel().getByRole('status')).toHaveTextContent('Stale');
  });

  it('keeps stake readable when only the queue fails', async () => {
    service.fetchStakeStatus.mockResolvedValue(funded);
    service.fetchContributionStatuses.mockRejectedValue(new Error('queue down'));
    await show();
    expect(panel().getByText('25.0%')).toBeInTheDocument();
    expect(screen.getAllByText('Unavailable')).toHaveLength(4);
  });

  it('still shows readings when every answer is slower than the poll interval', async () => {
    const pending = [];
    service.fetchStakeStatus.mockImplementation(() => new Promise(resolve => pending.push(resolve)));
    await show();
    await poll();
    await act(async () => { pending[0](funded); });
    expect(panel().getByText('25.0%')).toBeInTheDocument();
    await act(async () => { pending[1]({ ...funded, maturity_percent: 30 }); });
    expect(panel().getByText('30.0%')).toBeInTheDocument();
  });

  const ZERO = '0x0000000000000000000000000000000000000000';
  const load = async value => {
    fireEvent.change(screen.getByLabelText('Stake Address'), { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: 'Load Stake' }));
    await flush();
  };

  it('forgets the previous reading on A to B to A while the new reads are pending', async () => {
    service.fetchStakeStatus.mockResolvedValue(funded);
    await show();
    service.fetchStakeStatus.mockRejectedValue(new Error('offline'));
    await poll();
    expect(panel().getByRole('status')).toHaveTextContent('Stale');
    service.fetchStakeStatus.mockImplementation(() => new Promise(() => {}));
    await load('0x1');
    await load(ZERO);
    expect(panel().queryByText('25.0%')).toBeNull();
    expect(panel().getAllByText('Loading')).toHaveLength(5);
    expect(panel().getByRole('status')).not.toHaveTextContent('Stale');
  });

  it.each([
    ['answer', ({ resolve }) => resolve(funded)],
    ['failure', ({ reject }) => reject(new Error('old failure'))],
  ])('ignores a late %s from the first visit to A after returning to A', async (_name, settle) => {
    const reads = [];
    service.fetchStakeStatus.mockImplementation(
      () => new Promise((resolve, reject) => reads.push({ resolve, reject })),
    );
    await show();
    await load('0x1');
    await load(ZERO);
    await act(async () => { settle(reads[0]); });
    expect(panel().getAllByText('Loading')).toHaveLength(5);
    expect(screen.queryByRole('alert')).toBeNull();
    await act(async () => { reads[2].resolve({ ...funded, maturity_percent: 30 }); });
    expect(panel().getByText('30.0%')).toBeInTheDocument();
  });

  it('never shows one address’s reading under another, even if the old answer is late', async () => {
    let releaseOld;
    service.fetchStakeStatus.mockImplementationOnce(() => new Promise(resolve => { releaseOld = resolve; }));
    await show();
    service.fetchStakeStatus.mockResolvedValue(flags(absent, false, false));
    fireEvent.change(screen.getByLabelText('Stake Address'), { target: { value: '0x1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Load Stake' }));
    await flush();
    await act(async () => { releaseOld(funded); });
    expect(panel().getByText('Not measured: account not initialized')).toBeInTheDocument();
    expect(panel().queryByText('25.0%')).toBeNull();
  });
});
