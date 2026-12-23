/** @jest-environment jsdom */
import React from 'react';
import { readFileSync } from 'node:fs';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { jest } from '@jest/globals';
import '@testing-library/jest-dom';
import PublicTestnetLandingPage from '../PublicTestnetLandingPage';
import { HELP_GUIDE_URL } from '../../config/community';

const STATUS = { blockHeight: 12345, network: 'testnet' };
const BLOCKS = {
  blocks: [{ height: 12345, timestamp: '2026-09-09T04:05:06Z' }],
};
const ZONES = { zones: [{ lat: 1, lng: 2 }, { lat: 3, lng: 4 }] };

function jsonOnce(payload) {
  return Promise.resolve({ ok: true, status: 200, json: async () => payload });
}

/** Route the mocked fetch by path so ordering changes cannot silently pass. */
function mockEdge(handler) {
  global.fetch = jest.fn(url => handler(String(url)));
}

const renderPage = () =>
  render(
    <MemoryRouter>
      <PublicTestnetLandingPage />
    </MemoryRouter>,
  );

afterEach(() => {
  jest.restoreAllMocks();
  delete global.fetch;
});

describe('PublicTestnetLandingPage', () => {
  it('states what the testnet is and that its tokens are worthless', async () => {
    mockEdge(() => Promise.reject(new Error('offline')));
    renderPage();

    expect(
      screen.getByRole('heading', { level: 1, name: /Testnet.*Local weather.*Public proof/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/station or phone can help check local forecasts/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Testnet WRF has no monetary value, the network may reset, and no mainnet migration is promised/i),
    ).toBeInTheDocument();

    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
  });

  it('keeps the observation fixed through the manual comparison without graphics', () => {
    mockEdge(() => new Promise(() => {}));
    renderPage();
    const next = screen.getByRole('button', {name: /18.4 °C · Next step/});
    expect(next).toHaveTextContent('Noon reading');
    fireEvent.click(next);
    expect(next).toHaveTextContent('18.4 °CReading verified');
    fireEvent.click(next);
    expect(next).toHaveTextContent(/18.4 °CForecast 19.0 °C.*0.6 °C too high/);
    expect(screen.getByText(/eligible stations/i)).toHaveTextContent(/isn’t guaranteed/);
  });

  it('reads live numbers only from the three routes the public edge admits', async () => {
    mockEdge(url => {
      if (url.startsWith('/api/blockchain/status')) return jsonOnce(STATUS);
      if (url.startsWith('/api/blockchain/blocks')) return jsonOnce(BLOCKS);
      if (url.startsWith('/api/weather/coverage-zones')) return jsonOnce(ZONES);
      throw new Error(`unexpected request: ${url}`);
    });

    renderPage();

    expect(await screen.findByText('12,345')).toBeVisible();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(
      document.querySelector('time[datetime="2026-09-09T04:05:06.000Z"]'),
    ).toBeInTheDocument();

    const requested = global.fetch.mock.calls.map(([url]) => String(url).split('?')[0]);
    expect(new Set(requested)).toEqual(
      new Set([
        '/api/blockchain/status',
        '/api/blockchain/blocks',
        '/api/weather/coverage-zones',
      ]),
    );
  });

  it('says live numbers are unavailable rather than inventing them', async () => {
    mockEdge(() => Promise.resolve({ ok: false, status: 404, json: async () => ({}) }));
    renderPage();

    expect(await screen.findByText(/Live numbers unavailable/i)).toBeVisible();
    // Keep illustrative steps out of the live data assertion.
    expect(document.querySelector('details dd')).toBeNull();
    expect(document.querySelector('details')).not.toHaveTextContent(/\d/);
  });

  it('marks a single missing number unavailable without blanking the others', async () => {
    mockEdge(url => {
      if (url.startsWith('/api/blockchain/status')) return jsonOnce(STATUS);
      if (url.startsWith('/api/blockchain/blocks')) return Promise.reject(new Error('nope'));
      if (url.startsWith('/api/weather/coverage-zones')) return jsonOnce(ZONES);
      throw new Error(`unexpected request: ${url}`);
    });

    renderPage();

    expect(await screen.findByText('12,345')).toBeVisible();
    expect(screen.getByText('unavailable')).toBeInTheDocument();
    expect(document.querySelector('time')).not.toBeInTheDocument();
  });

  it('shows a loading state before the edge answers', () => {
    mockEdge(() => new Promise(() => {}));
    renderPage();

    expect(screen.getByText('The chain right now').closest('details')).toHaveAttribute('open');
    expect(screen.getByText(/Reading live numbers from the testnet/i)).toBeVisible();
  });

  it('prioritizes the map and station instead of repeating the menu, retaining forecast, help, faucet and policy links', async () => {
    globalThis.__VITE_ENV__ = { VITE_PUBLIC_READONLY_PATHS: 'true' };
    mockEdge(() => Promise.reject(new Error('offline')));
    renderPage();

    const hrefs = screen
      .getAllByRole('link')
      .map(link => link.getAttribute('href'));
    expect(document.querySelector('.public-testnet__cards')).toBeNull();
    expect(screen.getByRole('link', { name: 'Explore the map' })).toHaveAttribute('href','/map');
    const share = screen.getByRole('link', { name: 'Share weather data' });
    expect(share).toHaveAttribute('href', '/connect-station');
    expect(share).toHaveTextContent('Share weather data →');
    expect(screen.getByRole('link', { name: 'Make a forecast' })).toHaveAttribute('href','/forecast/new');
    expect(screen.getByRole('link', { name: 'Why use computing power for weather?' })).toHaveAttribute('href','/useful-work');
    expect(screen.getByRole('link', { name: 'Get test coins' })).toHaveAttribute('href', '/onboarding');
    expect(screen.getByTestId('landing-faucet')).toHaveTextContent('one claim per address every 24 hours');
    expect(screen.getByTestId('landing-mainnet-link')).toHaveTextContent('Mainnet target January 16, 2027. No sale: WRF will only be earned.');
    expect(screen.getByRole('link', { name: 'Launch status and documents' })).toHaveAttribute('href', '/mainnet');
    expect(hrefs).toEqual([
      '/map', '/connect-station', '/useful-work', '/forecast/new', '/onboarding', '/mainnet',
      HELP_GUIDE_URL, '/policies#terms', '/policies#privacy', '/policies#api-terms', '/policies#security',
    ]);
    // The one link off the site: the support guide, readable without an account.
    expect(hrefs.filter(href => !href.startsWith('/'))).toEqual([HELP_GUIDE_URL]);

    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
    delete globalThis.__VITE_ENV__;
  });

  it.each([['on', 'true', 1], ['off', undefined, 0]])('passkey wallet %s: its own way to test coins', (_name, flag, count) => {
    globalThis.__VITE_ENV__ = { VITE_PUBLIC_READONLY_PATHS: 'true', VITE_ENABLE_PASSKEY_WALLET: flag };
    mockEdge(() => new Promise(() => {}));
    renderPage();
    const links = screen.queryAllByRole('link', { name: 'Get them in your passkey wallet' });
    expect(links.map(link => link.getAttribute('href'))).toEqual(Array(count).fill('/wallet/passkey'));
    expect(screen.getByRole('link', { name: 'Read the support guide' })).toHaveAttribute('href', 'https://github.com/wrfcoin/testnet-support/blob/main/SUPPORT.md');
    delete globalThis.__VITE_ENV__;
  });

  it('without the public read-only flag, links only the core policy routes', async () => {
    delete globalThis.__VITE_ENV__;
    mockEdge(() => Promise.reject(new Error('offline')));
    renderPage();

    const hrefs = screen
      .getAllByRole('link')
      .map(link => link.getAttribute('href'));
    expect(hrefs).toEqual(['/downloads', '/useful-work', '/mainnet', HELP_GUIDE_URL, '/policies#terms', '/policies#privacy', '/policies#api-terms', '/policies#security']);
    // No /onboarding route on this build, so no faucet link either, and no forecast call to action.
    expect(screen.queryByTestId('landing-faucet')).toBeNull();
    expect(screen.queryByTestId('landing-forecast-cta')).toBeNull();

    await waitFor(() => expect(global.fetch).toHaveBeenCalled());
  });

  it('carries no sign-up funnel, marketing claim, or unpublished URL', () => {
    const source = readFileSync(
      new URL('../PublicTestnetLandingPage.jsx', import.meta.url),
      'utf8',
    );

    // The owner has not published a public URL, an invite link, or a sign-up
    // flow. None of them may appear on the one page anonymous visitors see.
    expect(source).not.toMatch(/https?:\/\//);
    expect(source).not.toMatch(/sign\s?up|join now|get started|waitlist|discord|telegram/i);
    // Extracted product families that this testnet does not put in front of
    // the public (see NEVER_PUBLIC_PATH_PREFIXES and OPERATOR_PREVIEW_PATH_PREFIXES).
    expect(source).not.toMatch(/\bDeFi\b|\bNFT\b|trading|yield|staking rewards/i);
  });
});
