/** @jest-environment jsdom */
// With the real API client: the page reads the server's answers at the right depth.
import React from 'react';
import { afterEach, expect, it, jest } from '@jest/globals';
import { render, screen } from '@testing-library/react';

const { default: TreasuryDashboard } = await import('../TreasuryDashboard');
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

it('shows the balance and the ledger from normal server answers', async () => {
  const answer = body => new Response(JSON.stringify({ success: true, ...body }), { status: 200, headers: { 'content-type': 'application/json' } });
  globalThis.fetch = jest.fn(async url => (String(url).includes('/treasury/transactions')
    ? answer({ data: [{ id: 1, description: 'Grant', amount: '1', approvalStatus: 'executed', tokenAddress: 'WRF' }], pagination: { total: 1, page: 1, limit: 10, totalPages: 1, hasNext: false, hasPrev: false } })
    : answer({ data: { balance: '5', totalDeposits: '5', totalWithdrawals: '0', transactionCount: 1, asset: 'WRF' } })));
  render(<TreasuryDashboard />);
  expect(await screen.findByText('5 WRF')).toBeTruthy();
  expect(await screen.findByText('Grant')).toBeTruthy();
});
