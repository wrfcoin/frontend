import React from 'react';
import { Link } from 'react-router-dom';
import { usePublicTestnetStats } from '../hooks/usePublicTestnetStats';
import { getPublicNavEntries, isPasskeyWalletEnabled, isStatusPageEnabled } from '../config/publicNavigation';
import { isPublicReadonlyEnabled } from '../config/contractSurfacePolicy';
import { MAINNET_FACTS, MAINNET_STATUS_PATH } from '../config/mainnetFacts';
import { NETWORK_NAME, OTHER_NETWORK_LABEL, OTHER_NETWORK_URL, WRFCOIN_CHAIN_ID } from '../config/network';
import { LAUNCH } from './PublicMainnetLaunchPage';
import './PublicTestnetLandingPage.css';

/**
 * Home page of the mainnet build (chain 111). The testnet build keeps PublicTestnetLandingPage.
 *
 * The page must be true before launch as well as after it, so it never says mainnet is running on its own
 * account: the status line is the reviewed constant on /mainnet (LAUNCH), changed by a person. Chain numbers are
 * labelled as what this site's node reports, and a number that cannot be read is shown as "unavailable".
 * It uses the same layout classes as the testnet home.
 */

const UNAVAILABLE = 'unavailable';
const number = value => (value === null ? UNAVAILABLE : value.toLocaleString());

export default function PublicMainnetHomePage() {
  const stats = usePublicTestnetStats();
  // Same entries as the start menu, filtered by the same route policy.
  const entries = getPublicNavEntries(
    isPublicReadonlyEnabled(import.meta.env?.VITE_PUBLIC_READONLY_PATHS),
    isPasskeyWalletEnabled(import.meta.env?.VITE_ENABLE_PASSKEY_WALLET),
  );
  const mainLinks = entries.filter(e => e.group === 'main' && e.path !== '/');
  const policyLinks = entries.filter(e => e.group === 'legal');
  const published = path => mainLinks.some(e => e.path === path);
  const statusPath = isStatusPageEnabled(import.meta.env?.VITE_ENABLE_STATUS_PAGE) ? '/status' : null;

  return (
    <div className="public-testnet" data-testid="mainnet-home">
      <header className="public-testnet__hero">
        <div className="public-testnet__intro">
          <p className="public-testnet__eyebrow" data-testid="mainnet-home-network">
            Mainnet{WRFCOIN_CHAIN_ID ? ` · Chain ${WRFCOIN_CHAIN_ID}` : ''}
          </p>
          <h1 className="public-testnet__title">{NETWORK_NAME}</h1>

          <p className="public-testnet__lede">
            WRFCoin is a public blockchain for weather data: personal weather stations contribute observations, and
            forecasts are published against them.
          </p>

          <p className="public-testnet__warning" data-testid="mainnet-home-status">
            Status: {LAUNCH.status}. {LAUNCH.statusNote}
          </p>

          <div className="public-testnet__try" data-testid="mainnet-home-next">
            <p className="public-testnet__try-text">
              <strong>Start here:</strong> see the launch status and which activities currently earn WRF.
            </p>
            <Link to={MAINNET_STATUS_PATH} className="public-testnet__try-button">Status and ways to earn</Link>
          </div>
        </div>

        <section className="public-testnet__section public-testnet__chain" aria-labelledby="chain-now">
          <h2 id="chain-now">What this site&apos;s node reports</h2>

          {stats.state === 'loading' && (
            <p className="public-testnet__muted" role="status">Reading chain numbers…</p>
          )}

          {stats.state === 'unavailable' && (
            <p className="public-testnet__muted" role="status">
              Chain numbers unavailable. The public read API did not answer, so there is nothing accurate to show here
              right now.
            </p>
          )}

          {stats.state === 'ready' && (
            <dl className="public-testnet__stats">
              <div className="public-testnet__stat">
                <dt>Block height</dt>
                <dd>{number(stats.blockHeight)}</dd>
              </div>
              <div className="public-testnet__stat">
                <dt>Latest block</dt>
                <dd>
                  {stats.latestBlockTime === null
                    ? UNAVAILABLE
                    : <time dateTime={stats.latestBlockTime}>{new Date(stats.latestBlockTime).toLocaleString()}</time>}
                </dd>
              </div>
              <div className="public-testnet__stat">
                <dt>Coverage zones</dt>
                <dd>{number(stats.coverageZoneCount)}</dd>
              </div>
            </dl>
          )}

          {statusPath && (
            <p className="public-testnet__muted">
              <Link to={statusPath}>Network status</Link>: block pace, producers online and scheduled upgrades.
            </p>
          )}
        </section>
      </header>

      <section className="public-testnet__section" aria-labelledby="before-you-begin">
        <h2 id="before-you-begin">Before you begin</h2>
        <ul className="public-testnet__list" data-testid="mainnet-home-facts">
          {MAINNET_FACTS.map(fact => <li key={fact}>{fact}</li>)}
        </ul>
        <p className="public-testnet__mainnet" data-testid="mainnet-home-join">
          {published('/onboarding') && <><Link to="/onboarding">Set up a wallet</Link>. </>}
          {published('/connect-station') && <><Link to="/connect-station">Register a station</Link>. </>}
          {OTHER_NETWORK_URL
            ? <>To practise with coins that have no value, use the separate <a href={OTHER_NETWORK_URL}>{OTHER_NETWORK_LABEL} site</a>.</>
            : <>To practise with coins that have no value, use the separate {OTHER_NETWORK_LABEL} site.</>}
        </p>
      </section>

      {mainLinks.length > 0 && (
        <nav className="public-testnet__explore" aria-label="Explore this site">
          <h2 className="public-testnet__explore-title">Explore this site</h2>
          <div className="public-testnet__cards">
            {mainLinks.map(entry => (
              <Link key={entry.path} to={entry.path} className="public-testnet__card">
                <i className={`bi ${entry.icon} public-testnet__card-icon`} aria-hidden="true" />
                <strong>{entry.name}</strong>
                <span>{entry.description}</span>
              </Link>
            ))}
          </div>
        </nav>
      )}

      <nav className="public-testnet__links" aria-label="Site policies">
        {statusPath && <Link to={statusPath}>Network status</Link>}
        {policyLinks.map(entry => <Link key={entry.path} to={entry.path}>{entry.name}</Link>)}
      </nav>
    </div>
  );
}
