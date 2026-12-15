/** @jest-environment jsdom */
import React from 'react';
import { jest } from '@jest/globals';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// A mainnet build (chain 111). The CLI card must not pair mainnet ids with the testnet genesis hash (Codex #152).
Reflect.set(globalThis, '__VITE_ENV__', { VITE_WRFCOIN_CHAIN_ID: '111', VITE_WRFCOIN_NETWORK_ID: 'mainnet' });
const { default: PublicDownloadsPage, TESTNET_GENESIS_HASH, TESTNET_CHAIN_ID } = await import('../PublicDownloadsPage');

afterEach(() => { cleanup(); jest.restoreAllMocks(); });

it('keeps the CLI instructions testnet-only, with the testnet ids, and says mainnet settings come at launch', async () => {
  global.fetch = jest.fn(async () => new Response(JSON.stringify({ schema: 1, artifacts: [] }), { status: 200, headers: { 'content-type': 'application/json' } }));
  render(<MemoryRouter initialEntries={['/downloads']}><PublicDownloadsPage /></MemoryRouter>);
  const cli = await screen.findByTestId('download-cli-wallet');
  expect(cli).toHaveTextContent(`WRFCOIN_CHAIN_ID=${TESTNET_CHAIN_ID}`);
  expect(cli).toHaveTextContent('WRFCOIN_NETWORK_ID=testnet');
  expect(cli).toHaveTextContent(TESTNET_GENESIS_HASH);
  expect(cli).not.toHaveTextContent('WRFCOIN_CHAIN_ID=111');
  expect(cli).not.toHaveTextContent('WRFCOIN_NETWORK_ID=mainnet');
  expect(screen.getByTestId('cli-mainnet-pending')).toHaveTextContent('published at launch');
});
