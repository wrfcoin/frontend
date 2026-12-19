/** @jest-environment jsdom */
import React from 'react';
import fs from 'node:fs';
import { jest } from '@jest/globals';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// A mainnet build (chain 111). The CLI card must not pair mainnet ids with the testnet genesis hash (Codex #152).
Reflect.set(globalThis, '__VITE_ENV__', { VITE_WRFCOIN_CHAIN_ID: '111', VITE_WRFCOIN_NETWORK_ID: 'mainnet' });
const { default: PublicDownloadsPage, TESTNET_GENESIS_HASH, TESTNET_CHAIN_ID, TESTNET_ONLY_NOTE } = await import('../PublicDownloadsPage');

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

describe('with the manifest this site ships', () => {
  const shipped = fs.readFileSync(new URL('../../../public/downloads/manifest.json', import.meta.url), 'utf8');
  const open = async () => {
    global.fetch = jest.fn(async () => new Response(shipped, { status: 200, headers: { 'content-type': 'application/json' } }));
    render(<MemoryRouter initialEntries={['/downloads']}><PublicDownloadsPage /></MemoryRouter>);
    await screen.findByTestId('manifest-json');
  };

  it('says there is no mainnet download and labels every published artifact as testnet only', async () => {
    await open();
    expect(screen.getByTestId('downloads-mainnet-lede')).toHaveTextContent('There is no mainnet download yet.');
    const published = JSON.parse(shipped).artifacts.filter(a => a.published);
    expect(published.length).toBeGreaterThan(0);
    for (const { id } of published) {
      const card = screen.getByTestId(`release-${id}`).closest('[data-platforms]');
      expect(card).toHaveTextContent(TESTNET_ONLY_NOTE);
      expect(card).toHaveAttribute('data-network-note', 'testnet');
    }
  });

  it('every link to a published file names the testnet, with the address and hash as published', async () => {
    await open();
    const files = JSON.parse(shipped).artifacts.filter(a => a.published && a.kind === 'file');
    for (const file of files) {
      const buttons = screen.getAllByRole('link').filter(a => a.getAttribute('href') === file.url && /^Download/.test(a.textContent));
      if (file.id === 'node-windows-x86_64') {
        expect(buttons).toHaveLength(0);
        expect(screen.getByTestId('windows-node')).toHaveTextContent('Windows downloads paused');
      } else {
        expect(buttons).toHaveLength(1);
        expect(buttons[0]).toHaveTextContent(/^Download testnet/);
      }
      expect(screen.getByTestId(`release-${file.id}`)).toHaveTextContent(file.sha256);
    }
  });

  it('offers no faucet, no testnet quickstart and no phone station', async () => {
    await open();
    expect(document.body.textContent).not.toMatch(/faucet|no mainnet migration|Source and software availability for the WRFCoin testnet/);
    expect(screen.queryByText('Read the quickstart')).toBeNull();
    expect(screen.getByTestId('download-weather-stations')).toHaveTextContent('Phone as a stationNot yet available');
  });
});

it('identifies the public bug tracker as Testnet only on Mainnet', async () => {
  global.fetch = jest.fn(async () => new Response(JSON.stringify({ schema: 1, artifacts: [] })));
  render(<MemoryRouter><PublicDownloadsPage /></MemoryRouter>);
  await screen.findByTestId('download-cli-wallet');
  expect(screen.getByRole('link', { name: 'Report a Testnet bug (public)' })).toHaveAttribute('href', 'https://github.com/wrfcoin/testnet-support/issues');
});
