import React from 'react';
import { Link } from 'react-router-dom';
import { WrfCard } from '../components/DesignSystem';
import { useForecasterThemeVars } from './publicForecastersShared';
import './PublicForecastersPage.css';
import './PublicMainnetLaunchPage.css';

/**
 * Mainnet launch status (/mainnet): the project's own page for the native mainnet launch.
 *
 * It reads nothing over the network. Everything it shows is in the constants below, so a status change, a
 * confirmed reward path or a published document is a one-line edit in a reviewed PR. Rules for the copy:
 * no sale, not an investment, no price or market talk; a reward path is shown as live only after it has
 * passed end to end on mainnet, until then it says "To be confirmed"; a launch document gets a link only once
 * it is published (url null = reserved).
 */

export const LAUNCH = {
  target: 'January 1, 2027',
  targetTime: '18:00 UTC (10:00 Pacific)',
  status: 'Preparing',
  statusNote: 'Mainnet has not started. This page changes when it does.',
  chainId: '001',
  networkId: 'mainnet',
  maxSupply: 'Maximum supply: 21,000,000 WRF. Later rewards re-issue only burned coins.',
};

/** The ways to earn WRF on mainnet. status: 'tbc' until the path has passed end to end on mainnet. */
export const REWARD_PATHS = [
  {
    key: 'station-ambient',
    name: 'Weather station (Ambient Weather)',
    how: 'Connect the station from the website with your own Ambient keys. Each accepted reading is paid after it is checked.',
    status: 'tbc',
  },
  {
    key: 'station-phone',
    name: 'Android phone as a station',
    how: 'The WRFCoin app turns a phone with a barometer into a station after it is activated.',
    status: 'tbc',
  },
  {
    key: 'forecast-compute',
    name: 'Forecast compute',
    how: 'Computers that run forecast jobs and submit the results.',
    status: 'tbc',
  },
  {
    key: 'node',
    name: 'Running a node',
    how: 'A node checks every block for itself. Whether a bonded outside node is paid at launch is not decided yet.',
    status: 'tbc',
  },
];

const STATUS_LABEL = { live: 'Live', tbc: 'To be confirmed', off: 'Not at launch' };

/** Launch documents. url null = reserved, not published yet. */
export const LAUNCH_DOCS = [
  { key: 'genesis', name: 'Genesis file and hashes', what: 'The exact starting state of the chain. All balances start at zero.', url: null },
  { key: 'emission', name: 'Emission schedule', what: 'How many WRF each block creates, how that shrinks over time, how burned coins are re-issued, and how it is split.', url: null },
  { key: 'keys', name: 'Team-run keys and infrastructure', what: 'Every block producer, attester and governance key the project runs, and every service it operates.', url: null },
  { key: 'earned', name: 'How WRF is earned and verified', what: 'One reading and one forecast traced from submission to reward, and how to check it on your own node.', url: null },
  { key: 'join', name: 'Join guide', what: 'Wallet, station, phone and node steps for mainnet.', url: null },
];

const NOT_IN_LAUNCH = [
  'Block producers run by anyone other than the project (planned for a later release)',
  'Attesters run by anyone other than the project',
  'Exchanges, swaps or any trading venue',
  'Governance signed by more than one key (planned as the first release after launch)',
];

function Pill({ status }) {
  return <span className={`ml-pill ml-pill--${status}`}>{STATUS_LABEL[status] ?? STATUS_LABEL.tbc}</span>;
}

export function MainnetLaunchView({ launch = LAUNCH, rewardPaths = REWARD_PATHS, docs = LAUNCH_DOCS }) {
  const themeVars = useForecasterThemeVars();
  return (
    <div className="public-read-page fc-page ml-page" data-testid="public-mainnet-launch" style={themeVars}>
      <header className="fc-head">
        <div>
          <p className="ml-kicker">Mainnet target {launch.target}</p>
          <h1>WRFCoin mainnet</h1>
          <p className="fc-lede">
            WRFCoin is targeting {launch.target} for the launch of its native mainnet. There is no token sale, offering, or
            fundraising. This page will carry the official launch status, genesis details, and instructions for joining and
            independently verifying the network.
          </p>
        </div>
      </header>

      <section className="ml-nosale" role="note" aria-label="No sale" data-testid="mainnet-no-sale">
        <h2>No sale. Not an investment.</h2>
        <p>
          There is no token sale, presale, offering, premine or fundraising, and nobody is selling WRF on the project&apos;s
          behalf. New WRF are created only as protocol rewards for weather data and forecast compute. Anyone offering to sell
          you WRF in the project&apos;s name is not the project. Nobody from the project will ever ask for your recovery words.
        </p>
      </section>

      <WrfCard component="section" aria-label="Launch status" className="fc-section" header={<div className="fc-section-head"><h2>Launch status</h2></div>} noPadding>
        <dl className="fc-kv ml-kv" data-testid="mainnet-status">
          <dt>Status</dt><dd><strong>{launch.status}</strong>. {launch.statusNote}</dd>
          <dt>Target</dt><dd>{launch.target}, {launch.targetTime}</dd>
          <dt>Supply</dt><dd data-testid="mainnet-max-supply">{launch.maxSupply}</dd>
          <dt>Chain ID</dt><dd><span className="ml-mono">{launch.chainId}</span> (network id <span className="ml-mono">{launch.networkId}</span>)</dd>
          <dt>Testnet</dt><dd>Chain 888 keeps running as the test network.</dd>
        </dl>
      </WrfCard>

      <WrfCard component="section" aria-label="How WRF is earned" className="fc-section" header={<div className="fc-section-head"><h2>How WRF is earned</h2></div>}>
        <p className="ml-text">
          Each block creates new WRF as set by the published emission schedule. Most of it pays for useful weather work:
          station readings that pass checks, and forecast jobs. The rest pays the attesters who check readings and the nodes
          that make blocks. The exact split will be in the emission schedule. Your own node recomputes every payout and
          rejects a block whose payouts are wrong.
        </p>
        <p className="ml-text" data-testid="mainnet-team-share">
          At launch the block producers and attesters are all run by the project, so their share of each block is paid to
          project-run keys. Those keys are listed in the team-run keys document.
        </p>
        <ul className="ml-paths" data-testid="mainnet-reward-paths">
          {rewardPaths.map(path => (
            <li key={path.key} className="ml-path" data-testid={`mainnet-path-${path.key}`}>
              <div className="ml-path-head"><strong>{path.name}</strong><Pill status={path.status} /></div>
              <p>{path.how}</p>
            </li>
          ))}
        </ul>
        <p className="ml-muted">
          A way to earn is marked Live only after it has worked end to end on mainnet and an independent node has verified the
          reward.
        </p>
      </WrfCard>

      <WrfCard component="section" aria-label="Launch documents" className="fc-section" header={<div className="fc-section-head"><h2>Launch documents</h2><span className="fc-count">Published before launch</span></div>}>
        <ul className="ml-docs" data-testid="mainnet-docs">
          {docs.map(doc => (
            <li key={doc.key} data-testid={`mainnet-doc-${doc.key}`}>
              {doc.url
                ? <a className="fc-guide ml-doc-name" href={doc.url} target="_blank" rel="noreferrer">{doc.name}</a>
                : <span className="ml-doc-name">{doc.name}</span>}
              {doc.url ? null : <span className="ml-soon">Coming before launch</span>}
              <p>{doc.what}</p>
            </li>
          ))}
        </ul>
      </WrfCard>

      <div className="fc-grid-2 ml-grid">
        <WrfCard component="section" aria-label="How to join" className="fc-section" header={<div className="fc-section-head"><h2>How to join</h2></div>}>
          <p className="ml-text"><strong>Today, on the testnet.</strong> Everything below works now on chain 888, with test coins that have no value:</p>
          <ol className="ml-list" data-testid="mainnet-join-testnet">
            <li><Link className="fc-guide" to="/onboarding">Make a wallet</Link>: 12 recovery words, no email, no account.</li>
            <li><Link className="fc-guide" to="/connect-station">Connect an Ambient Weather station</Link>, or install the Android app from <Link className="fc-guide" to="/downloads">Downloads</Link>.</li>
            <li>Run a node on Windows, Linux or macOS from <Link className="fc-guide" to="/downloads">Downloads</Link>. It checks every block itself.</li>
          </ol>
          <p className="ml-text"><strong>At launch.</strong> The website, the explorer, the Android app and the node will each let you choose Mainnet or Testnet. The mainnet join guide will be linked above before launch.</p>
        </WrfCard>
        <WrfCard component="section" aria-label="Not in this launch" className="fc-section" header={<div className="fc-section-head"><h2>Not in this launch</h2></div>}>
          <ul className="ml-list" data-testid="mainnet-not-in-launch">
            {NOT_IN_LAUNCH.map(item => <li key={item}>{item}</li>)}
          </ul>
          <p className="ml-muted">The project does not pay for listings.</p>
        </WrfCard>
      </div>

      <section className="ml-testnet" role="note" aria-label="About the testnet" data-testid="mainnet-testnet-label">
        <h2>Testnet</h2>
        <p>
          Chain 888 is the test network and keeps running after launch. Testnet WRF has no value and does not carry over to
          mainnet: mainnet starts with every balance at zero, and stations register again on mainnet. Numbers you see elsewhere
          on this site today are testnet numbers.
        </p>
      </section>

      <p className="ml-muted ml-contact">
        Questions: <a className="fc-guide" href="https://github.com/wrfcoin/testnet-support/issues" target="_blank" rel="noreferrer">github.com/wrfcoin/testnet-support</a>.
        Security reports: <Link className="fc-guide" to="/security">security policy</Link>. Source code: <a className="fc-guide" href="https://github.com/wrfcoin" target="_blank" rel="noreferrer">github.com/wrfcoin</a>.
      </p>
    </div>
  );
}

export default function PublicMainnetLaunchPage() {
  return <MainnetLaunchView />;
}
