/** @jest-environment jsdom */
// On a mainnet build (chain 111) the public read pages name mainnet, with the API answering and with it down.
import React from 'react';
import { jest, afterEach, describe, expect, it } from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

Reflect.set(globalThis, '__VITE_ENV__', { VITE_WRFCOIN_CHAIN_ID: '111', VITE_WRFCOIN_NETWORK_ID: 'mainnet' });
const pages = {
  'Forecast results': (await import('../PublicForecastResultsPage')).default,
  Competitions: (await import('../PublicForecastGamesPage')).default,
  Governance: (await import('../PublicGovernancePage')).default,
  Nodes: (await import('../PublicNetworkNodesPage')).default,
  'Bond grants': (await import('../PublicBondGrantsPage')).default,
  Explore: (await import('../../components/explorer/PublicReadOnlyExplorer')).default,
};
const { default: BondYourNode } = await import('../BondYourNode');
const { default: PublicMainnetLaunchPage } = await import('../PublicMainnetLaunchPage');

const open = async (Page, status) => {
  const fetchMock = jest.fn(async () => new Response('{"competition":{}}', { status, headers: { 'content-type': 'application/json' } }));
  Reflect.set(globalThis, 'fetch', fetchMock);
  await act(async () => { render(<MemoryRouter><Page /></MemoryRouter>); });
  return fetchMock;
};
afterEach(cleanup);

describe.each(Object.entries(pages))('%s', (_, Page) => {
  it.each([200, 503])('names no testnet (API status %d)', async status => {
    await open(Page, status);
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/testnet/i);
  });
});

it('the bond grant list is not read: mainnet has no faucet to grant a bond', async () => {
  const fetchMock = await open(pages['Bond grants'], 200);
  expect(screen.getByText('No bond grants on mainnet')).toBeInTheDocument();
  expect(fetchMock).not.toHaveBeenCalled();
});

it('the bonding steps leave out the faucet grant', () => {
  render(<MemoryRouter><BondYourNode bonded={null} /></MemoryRouter>);
  expect(document.body.textContent).not.toMatch(/faucet|bond grant/i);
  expect(screen.getAllByRole('listitem')).toHaveLength(5);
});

it('/mainnet does not call this site\'s numbers testnet numbers', () => {
  render(<MemoryRouter><PublicMainnetLaunchPage /></MemoryRouter>);
  expect(document.body.textContent).not.toContain('are testnet numbers');
  for (const id of ['mainnet-join-testnet', 'mainnet-testnet-label']) expect(screen.getByTestId(id)).toHaveAttribute('data-network-note', 'testnet');
});

it('the leaderboard does not say that bonded nodes are paid on mainnet', async () => {
  const { NODE_PAYMENT_NOTICE } = await import('../../utils/roleEarnings');
  expect(NODE_PAYMENT_NOTICE).toBe('Mainnet settlement starts at block 2. A bond alone does not guarantee a payout. Check your service receipts and settlement history.');
});

it('does not promise a payment per settlement epoch for a mainnet bond', async () => {
  await open(pages.Nodes, 200);
  const ladder = screen.getByTestId('nodes-ladder');
  expect(ladder).toHaveTextContent('Mainnet settlement starts at block 2. A bond alone does not guarantee a payout. Check your service receipts and settlement history.');
  expect(ladder).not.toHaveTextContent('paid each settlement epoch');
});
