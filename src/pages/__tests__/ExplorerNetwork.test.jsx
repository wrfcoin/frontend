/** @jest-environment jsdom */
import { jest } from '@jest/globals';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

Object.assign(globalThis, { __VITE_ENV__: { VITE_WRFCOIN_CHAIN_ID: '111', VITE_WRFCOIN_NETWORK_ID: 'mainnet', VITE_WRFCOIN_GENESIS_HASH:'1e'.repeat(32) } });
const { default: Explorer } = await import('../../components/explorer/PublicReadOnlyExplorer');
const { default: Tx } = await import('../ExploreTxPage');
const { default: Status } = await import('../PublicNetworkStatusPage');
Reflect.deleteProperty(globalThis, '__VITE_ENV__');

const originalFetch = globalThis.fetch;
afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
});

function answer(payload) {
  globalThis.fetch = jest.fn(async () => new Response(JSON.stringify(payload), {
    status: 200, headers: { 'content-type': 'application/json' },
  }));
}

test('the public explorer identifies mainnet even with no blocks and makes no additional request', async () => {
  answer({ blocks: [] });
  render(<MemoryRouter><Explorer /></MemoryRouter>);
  await screen.findByText('No blocks were returned');
  expect(document.body.textContent).toContain('WRFCoin Mainnet');
  expect(document.body.textContent).toContain('Chain 111');
  expect(document.body.textContent).not.toMatch(/testnet|test coins/i);
  expect(globalThis.fetch).toHaveBeenCalledTimes(1);
});

test('a mainnet confirmation names the correct network without a test coin disclaimer', async () => {
  const hash = '0x' + 'ab'.repeat(32);
  answer({ success: true, data: { hash, status: 'included', blockHeight: 123, txType: 'Transfer',
    timestamp:'2026-12-18T12:02:00Z',windowLimited:true,
    evidence:{txId:hash,chainId:'111',networkId:'mainnet',genesisHash:'1e'.repeat(32),
        blockHash:'ba'.repeat(32),stateRoot:'cd'.repeat(32),tipHeight:130,rawBftHeight:124,blockHeight:123} } });
  render(<MemoryRouter initialEntries={[`/explore/tx/${hash}`]}><Routes>
    <Route path="/explore/tx/:hash" element={<Tx />} />
  </Routes></MemoryRouter>);
  await screen.findByText('Block finalized');
  expect(document.body.textContent).toContain('WRFCoin Mainnet');
  expect(document.body.textContent).not.toMatch(/testnet|test coins/i);
});

test('mainnet status names the matched chain', async () => {
  answer({ network: { status: 'ok', chainId: '111', networkId: 'mainnet' } });
  render(<MemoryRouter><Status /></MemoryRouter>);
  await screen.findByTestId('status-verdict');
  expect(document.body.textContent).toContain('WRFCoin Mainnet');
  expect(document.body.textContent).not.toMatch(/testnet/i);
});

test('a testnet snapshot cannot supply a mainnet verdict', async () => {
  answer({ network: { status: 'ok', chainId: '888', networkId: 'testnet' } });
  render(<MemoryRouter><Status /></MemoryRouter>);
  await screen.findByText(/network identity could not be verified/i);
  expect(screen.queryByTestId('status-verdict')).toBeNull();
});

test.each([
  { status: 'unverified', chainId: null, networkId: null },
  { status: 'ok', chainId: null, networkId: null },
  { status: 'unavailable' },
])('mainnet withholds all status for an unconfirmed identity ($status)', async network => {
  answer({ network, blocks: { status: 'ok', tipHeight: 9876543, targetBlockSeconds: 77, lastBlockAgeSeconds: 4, lastHour: {}, lastDay: {}, longestGapSeconds: {} } });
  render(<MemoryRouter><Status /></MemoryRouter>);
  await screen.findByText(/network identity could not be verified/i);
  expect(screen.queryByTestId('status-verdict')).toBeNull();
  expect(document.body.textContent).not.toMatch(/9,?876,?543/);
});
