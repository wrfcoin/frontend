import React from 'react';
import { Link } from 'react-router-dom';
import { WrfCard } from '../components/DesignSystem';
import { useForecasterThemeVars } from './publicForecastersShared';
import { MAINNET_TARGET_DATE } from '../config/mainnetFacts';
import { IS_MAINNET, NETWORK_LABEL } from '../config/network';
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
  target: MAINNET_TARGET_DATE,
  targetTime: '18:00 UTC (10:00 Pacific)',
  status: 'Under review',
  statusNote: 'Mainnet has not started. There is no confirmed launch date.',
  chainId: '111',
  networkId: 'mainnet',
  maxSupply: 'Planned maximum in existence: 21,000,000 WRF. Tail rewards would only reissue previously burned WRF.',
  circulatingSupply:
    'Spendable on-chain account balances, computed directly from chain state. Excludes locked node bonds and escrow, locked stake, slashed or forfeiture sinks, active governance and advisory proposal deposits, paymaster deposits, treasury reserves, shielded pool balances, and burned WRF. Once any required stake is covered, rewards earned by disclosed project-run producers and attesters are spendable and included.',
};

/** The ways to earn WRF on mainnet. status: 'tbc' until the path has passed end to end on mainnet. */
export const REWARD_PATHS = [
  {
    key: 'station-ambient',
    name: 'Weather station (Ambient Weather)',
    how: 'A station needs an approved on-chain registration. Connecting a provider account alone does not qualify it for rewards.',
    status: 'tbc',
  },
  {
    key: 'station-phone',
    name: 'Android phone as a station',
    how: 'The WRFCoin app can use a phone with a barometer as a station once it is activated.',
    status: 'tbc',
  },
  {
    key: 'forecast-compute',
    name: 'Forecast compute',
    how: "The proposed program covers station forecasts and five fields at 500 airports. Current Mainnet code does not pay for forecasts. A Desktop score creates no claim on future rewards.",
    status: 'tbc',
  },
  {
    key: 'node',
    name: 'Running a node',
    how: 'Anyone can run a node that follows the chain. No day-one node income is promised.',
    status: 'tbc',
  },
];

const STATUS_LABEL = { live: 'Live', tbc: 'To be confirmed', off: 'Not at launch' };

/** Launch documents. url null = reserved, not published yet. */
export const LAUNCH_DOCS = [
  { key: 'genesis', name: 'Genesis file and hashes', what: "The planned Mainnet identity is chain 111 and network mainnet. The starting plan has zero funded accounts. Use the SHA-256 digest to check the starting file. The genesis hash identifies the actual first block.", url: null },
  { key: 'emission', name: 'Emission schedule', what: "The planned ceiling is 21,000,000 WRF in existence. Available capacity can go unused. Only recorded burns can fund reissuance. Issued WRF can remain locked.", url: null },
  { key: 'keys', name: 'Team-run keys and infrastructure', what: "The project plans to operate all initial producers and attesters. Their rewards depend on recorded activity. Several machines can share one operator.", url: null },
  { key: 'earned', name: 'How WRF is earned and verified', what: "A work receipt describes a calculation. A reward requires a matching finalized credit. A transfer needs its own confirmation. Your node cannot establish the physical accuracy of a sensor.", url: null },
  { key: 'join', name: 'Join guide', what: "Check the release and network before setting up a wallet. Testnet 888 balances and station registrations do not transfer to Mainnet 111. Keep recovery words private.", url: null },
];

const NOT_IN_LAUNCH = [
  'Block producers run by anyone other than the project (planned for a later release)',
  'Attesters run by anyone other than the project',
  'Exchanges, swaps or any trading venue',
  'Governance signed by more than one key',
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
            WRFCoin will announce a launch date after independent checks. There is no token sale, offering, or
            fundraising. This page will carry the official launch status, genesis details, and instructions for joining and
            independently verifying the network.
          </p>
        </div>
      </header>

      <section className="ml-nosale" role="note" aria-label="No sale" data-testid="mainnet-no-sale">
        <h2>No sale. Not an investment.</h2>
        <p>
          There is no token sale, presale, offering, premine or fundraising, and nobody is selling WRF on the project&apos;s
          behalf. New WRF are created only by the protocol, as block rewards. Anyone offering to sell
          you WRF in the project&apos;s name is not the project. Nobody from the project will ever ask for your recovery words.
        </p>
      </section>

      <WrfCard component="section" aria-label="Launch status" className="fc-section" header={<div className="fc-section-head"><h2>Launch status</h2></div>} noPadding>
        <dl className="fc-kv ml-kv" data-testid="mainnet-status">
          <dt>Status</dt><dd><strong>{launch.status}</strong>. {launch.statusNote}</dd>
          <dt>Target</dt><dd>{launch.target}, {launch.targetTime} · unconfirmed</dd>
          <dt>Supply</dt><dd data-testid="mainnet-max-supply">{launch.maxSupply}</dd>
          <dt>Circulating supply</dt><dd data-testid="mainnet-circulating-supply">{launch.circulatingSupply}</dd>
          <dt>Chain ID</dt><dd><span className="ml-mono">{launch.chainId}</span> (network id <span className="ml-mono">{launch.networkId}</span>)</dd>
          <dt>Testnet</dt><dd>Chain 888 keeps running as the test network.</dd>
        </dl>
      </WrfCard>

      <p className="ml-text">One WRF equals 100,000,000 base units. Total supply counts all WRF issued, including reissues, less recorded burns. An unpaid node reserve is outside that total. Spendable balances count toward circulating supply. A cached supply figure alone cannot establish a payment or identify its block.</p>
      <p className="ml-text">WRFCoin is not independently audited yet.</p>

      <WrfCard component="section" aria-label="How WRF is earned" className="fc-section" header={<div className="fc-section-head"><h2>How WRF is earned</h2></div>}>
        <p className="ml-text">
          Registering a station and submitting a reading do not guarantee a reward. To confirm a payment, match the accepted work to a positive credit for the registered owner in a finalized block. Check the spendable balance separately before sending WRF.
        </p>
        <p className="ml-text" data-testid="mainnet-team-share">
          Under the current plan, block producers and attesters are all run by the project. Their rewards would go to
          project-run keys. The team-run keys document, to be published before launch, will list them.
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

      <WrfCard component="section" aria-label="Launch documents" className="fc-section" header={<div className="fc-section-head"><h2>Launch documents</h2><span className="fc-count">{docs.filter(doc => doc.url).length} of {docs.length} published</span></div>}>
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
          <p className="ml-text" data-testid="mainnet-join-testnet" data-network-note="testnet">
            <strong>Today, on the testnet.</strong> You can try WRFCoin now on the test network (chain 888), with test coins
            that have no value. <Link className="fc-guide" to="/downloads">Downloads</Link> lists what you can install and how
            ready each platform is.
          </p>
          <p className="ml-text" data-testid="mainnet-join-launch">
            <strong>At launch.</strong> We plan for the website, the explorer, the Android app and the node to let you choose
            Mainnet or Testnet. The mainnet join guide will say what has been verified on each platform, and will be linked
            above before launch.
          </p>
        </WrfCard>
        <WrfCard component="section" aria-label="Not in this launch" className="fc-section" header={<div className="fc-section-head"><h2>Not in this launch</h2></div>}>
          <ul className="ml-list" data-testid="mainnet-not-in-launch">
            {NOT_IN_LAUNCH.map(item => <li key={item}>{item}</li>)}
          </ul>
          <p className="ml-muted">The project does not pay for listings.</p>
        </WrfCard>
      </div>

      <section className="ml-testnet" role="note" aria-label="About the testnet" data-testid="mainnet-testnet-label" data-network-note="testnet">
        <h2>Testnet</h2>
        <p>
          Chain 888 is the test network and keeps running after launch. Testnet WRF has no value and does not carry over to
          mainnet: mainnet is planned to start with every balance at zero, and stations register again on mainnet.
          {IS_MAINNET ? null : ' Numbers you see elsewhere on this site today are testnet numbers.'}
        </p>
      </section>

      <WrfCard component="section" aria-label="Before asking for help" className="fc-section"
        header={<div className="fc-section-head"><h2>Before asking for help</h2></div>}>
        <p className="ml-text">This site is set to <strong>{NETWORK_LABEL}</strong>. Check the network label on your wallet and receipt. If they differ or a label is missing, pause.</p>
        <ul className="ml-list">
          <li><strong>Missing receipt or pending transfer?</strong> Keep any confirmation and check activity on the original network. Do not send again while the outcome is unknown.</li>
          <li><strong>Pending upload?</strong> Check the station’s last accepted reading. Registration, acceptance and payment are separate steps.</li>
          <li><strong>Failed?</strong> Check which step failed and save the error code privately. Confirm the original action was rejected before retrying.</li>
        </ul>
        <p className="ml-text">
          <a className="fc-guide" href="https://github.com/wrfcoin/testnet-support/issues" target="_blank" rel="noreferrer">Public Testnet issues</a>
          {' '}are for general Testnet questions only. Mainnet support is unconfirmed. Share only the network, app version, screen, approximate time and a non-sensitive error code.
          Keep wallet addresses, receipts, station IDs, locations, screenshots and secrets private.
        </p>
        <p className="ml-muted ml-contact">
          Report security concerns privately through the <Link className="fc-guide" to="/policies#security">security policy</Link>.
          {' '}View the source at <a className="fc-guide" href="https://github.com/wrfcoin" target="_blank" rel="noreferrer">github.com/wrfcoin</a>.
        </p>
      </WrfCard>
    </div>
  );
}

export default function PublicMainnetLaunchPage() {
  return <MainnetLaunchView />;
}
