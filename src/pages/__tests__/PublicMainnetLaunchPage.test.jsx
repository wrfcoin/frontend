/** @jest-environment jsdom */
/**
 * Mainnet launch status page (/mainnet; 2026-12-15 mainnet sprint). The page is static copy. These tests pin
 * the rules the copy must keep: it says there is no sale, it reads nothing over the network, a reward path
 * shows as live only when its record says so, a launch document is a link only once it has a URL, the
 * testnet is labelled, and no price or investment language appears.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { jest } from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

afterEach(cleanup);

const {
  default: PublicMainnetLaunchPage, MainnetLaunchView, LAUNCH, REWARD_PATHS, LAUNCH_DOCS,
} = await import('../PublicMainnetLaunchPage');

const renderPage = () => render(<MemoryRouter><PublicMainnetLaunchPage /></MemoryRouter>);
const renderView = props => render(<MemoryRouter><MainnetLaunchView {...props} /></MemoryRouter>);

describe('PublicMainnetLaunchPage', () => {
  it('reads nothing over the network', () => {
    globalThis.fetch = jest.fn();
    renderPage();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('states the target date and that there is no sale, offering or fundraising', () => {
    renderPage();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('WRFCoin mainnet');
    expect(screen.getByText('Mainnet target January 16, 2027')).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('timing under review');
    expect(screen.getByText(
      'WRFCoin will announce a launch date after independent checks. There is no token sale, offering, or fundraising.',
      { exact: false },
    )).toBeInTheDocument();
    const noSale = screen.getByTestId('mainnet-no-sale');
    expect(noSale).toHaveTextContent('No sale. Not an investment.');
    expect(noSale).toHaveTextContent(/no token sale, presale, offering, premine or fundraising/);
    expect(noSale).toHaveTextContent(/will ever ask for your recovery words/);
    expect(screen.getByTestId('mainnet-status')).toHaveTextContent(`${LAUNCH.status}.`);
  });

  it('states the supply as planned policy: a 21,000,000 maximum in existence, the tail reissuing only burned WRF', () => {
    const { container } = renderPage();
    expect(screen.getByTestId('mainnet-max-supply')).toHaveTextContent(
      'Planned maximum in existence: 21,000,000 WRF. Tail rewards would only reissue previously burned WRF.',
    );
    expect(screen.getByTestId('mainnet-status')).toHaveTextContent('18:00 UTC');
    expect(screen.getByTestId('mainnet-status')).toHaveTextContent('no confirmed launch date');
    expect(screen.getByTestId('mainnet-path-forecast-compute')).toHaveTextContent('500 airports');
    expect(screen.getByTestId('mainnet-status')).toHaveTextContent('111');
    expect(container.textContent).not.toContain('001');
  });

  it('defines circulating supply from chain state and lists every excluded balance', () => {
    renderPage();
    const circulating = screen.getByTestId('mainnet-circulating-supply');
    expect(circulating).toHaveTextContent(/Spendable on-chain account balances, computed directly from chain state/i);
    expect(circulating).toHaveTextContent(/locked node bonds and escrow/i);
    expect(circulating).toHaveTextContent(/locked stake/i);
    expect(circulating).toHaveTextContent(/slashed or forfeiture sinks/i);
    expect(circulating).toHaveTextContent(/governance and advisory proposal deposits/i);
    expect(circulating).toHaveTextContent(/paymaster deposits/i);
    expect(circulating).toHaveTextContent(/treasury reserves/i);
    expect(circulating).toHaveTextContent(/shielded pool balances/i);
    expect(circulating).toHaveTextContent(/burned WRF/i);
    expect(circulating).toHaveTextContent(/disclosed project-run producers and attesters are spendable and included/i);
  });

  it('shows every reward path as "To be confirmed" while none is confirmed', () => {
    expect(REWARD_PATHS.length).toBeGreaterThan(0);
    expect(REWARD_PATHS.every(p => p.status === 'tbc')).toBe(true);
    renderPage();
    for (const p of REWARD_PATHS) {
      const item = screen.getByTestId(`mainnet-path-${p.key}`);
      expect(item).toHaveTextContent(p.name);
      expect(item).toHaveTextContent('To be confirmed');
      expect(item).not.toHaveTextContent('Live');
    }
  });

  it('shows "Live" only for a path whose record says live', () => {
    const paths = REWARD_PATHS.map((p, i) => (i === 0 ? { ...p, status: 'live' } : p));
    renderView({ rewardPaths: paths });
    expect(screen.getByTestId(`mainnet-path-${paths[0].key}`)).toHaveTextContent('Live');
    expect(screen.getByTestId(`mainnet-path-${paths[1].key}`)).toHaveTextContent('To be confirmed');
  });

  it('discloses that producer and attester shares go to project-run keys at launch', () => {
    renderPage();
    expect(screen.getByTestId('mainnet-team-share')).toHaveTextContent(/producers and attesters are all run by the project/);
  });

  it('reserves each launch document without a link until it has a URL', () => {
    renderView({ docs: LAUNCH_DOCS.map(d => ({ ...d, url: null })) });
    expect(screen.getByText('0 of 5 published')).toBeInTheDocument();
    const docs = screen.getByTestId('mainnet-docs');
    expect(within(docs).queryAllByRole('link')).toHaveLength(0);
    for (const d of LAUNCH_DOCS) {
      expect(screen.getByTestId(`mainnet-doc-${d.key}`)).toHaveTextContent('Coming before launch');
    }
  });

  it('links a launch document once it has a URL', () => {
    const docs = LAUNCH_DOCS.map((d, i) => (i === 0 ? { ...d, url: 'https://github.com/wrfcoin/core4' } : { ...d, url: null }));
    renderView({ docs });
    expect(screen.getByText('1 of 5 published')).toBeInTheDocument();
    const link = within(screen.getByTestId(`mainnet-doc-${docs[0].key}`)).getByRole('link');
    expect(link).toHaveAttribute('href', 'https://github.com/wrfcoin/core4');
    expect(screen.getByTestId(`mainnet-doc-${docs[0].key}`)).not.toHaveTextContent('Coming before launch');
  });

  it('labels the testnet and says testnet balances do not carry over', () => {
    renderPage();
    const testnet = screen.getByTestId('mainnet-testnet-label');
    expect(testnet).toHaveTextContent(/Chain 888 is the test network/);
    expect(testnet).toHaveTextContent(/does not carry over to mainnet/);
    expect(testnet).toHaveTextContent(/planned to start with every balance at zero/);
  });

  it('makes no unverified promise about payouts, verification or what a node recomputes', () => {
    const { container } = renderPage();
    const text = container.textContent;
    expect(text).not.toMatch(/each accepted reading is paid/i);
    expect(text).not.toMatch(/recomputes every payout/i);
    expect(text).not.toMatch(/listed in the team-run keys document/i);
    expect(text).not.toMatch(/everything below works/i);
    expect(screen.getByTestId('mainnet-team-share')).toHaveTextContent(/to be published before launch/);
    expect(screen.getByTestId('mainnet-join-launch')).toHaveTextContent(/We plan for the website/);
  });

  it('links no route that the public build admits only conditionally (onboarding, wallet, station join)', () => {
    const { container } = renderPage();
    const hrefs = [...container.querySelectorAll('a')].map(a => a.getAttribute('href'));
    for (const gated of ['/onboarding', '/wallet', '/connect-station', '/earn']) {
      expect(hrefs).not.toContain(gated);
    }
    expect(hrefs).toContain('/downloads');
  });

  it('keeps inline links underlined at rest (colour alone is under 3:1 against body text)', () => {
    const css = readFileSync(join(process.cwd(), 'src/pages/PublicMainnetLaunchPage.css'), 'utf8');
    expect(css).toMatch(/\.ml-page a, \.ml-page a\.fc-guide \{[^}]*text-decoration: underline;/);
  });

  it('uses no price, market or investment-return language', () => {
    const { container } = renderPage();
    const text = container.textContent;
    // "Not an investment." is the one allowed use of the word.
    const withoutDisclaimer = text.replace('Not an investment.', '');
    for (const banned of [/\bprice/i, /\bprofit/i, /\breturns?\b/i, /\binvest/i, /get in early/i, /\bairdrop/i, /\bbuy\b/i, /market cap/i, /\bmoon\b/i, /\byield\b/i]) {
      expect(withoutDisclaimer).not.toMatch(banned);
    }
  });

  it('links only to public routes and project-owned sites', () => {
    const { container } = renderPage();
    const hrefs = [...container.querySelectorAll('a')].map(a => a.getAttribute('href'));
    expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) {
      expect(href.startsWith('/') || href.startsWith('https://github.com/wrfcoin')).toBe(true);
    }
  });
});

it('separates public Testnet help from Mainnet and explains unresolved and failed actions', () => {
  renderPage();
  const help = screen.getByRole('region', { name: 'Before asking for help' });
  expect(help).toHaveTextContent(/network label/i);
  expect(help).toHaveTextContent(/missing receipt.*do not send again/i);
  expect(help).toHaveTextContent(/pending upload.*failed/i);
  expect(help).toHaveTextContent(/Mainnet support.*unconfirmed/i);
  expect(within(help).getByRole('link', { name: 'Public Testnet issues' })).toHaveAttribute('href', 'https://github.com/wrfcoin/testnet-support/issues');
  expect(help).toHaveTextContent(/wallet addresses.*station IDs/);
});

it('distinguishes proposed work, finalized credit and spendability', () => {
  renderPage();
  expect(screen.getByTestId('mainnet-path-forecast-compute')).toHaveTextContent(
    /current mainnet code does not pay for forecasts/i,
  );
  expect(screen.getByText(/registering a station and submitting a reading/i)).toHaveTextContent(
    /positive credit.*finalized block.*spendable balance separately/i,
  );
  expect(screen.getByText(/not independently audited yet/i)).toBeInTheDocument();
});
