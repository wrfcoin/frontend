import React from 'react';
import { Link } from 'react-router-dom';
import { usePublicTestnetStats } from '../hooks/usePublicTestnetStats';
import { getPublicNavEntries, isPasskeyWalletEnabled, isStatusPageEnabled } from '../config/publicNavigation';
import { isPublicReadonlyEnabled } from '../config/contractSurfacePolicy';
import { HELP_GUIDE_URL } from '../config/community';
import './PublicTestnetLandingPage.css';

/**
 * The only page an anonymous public visitor sees. Everything on it has to be
 * true without a signed-in session: no mock figures, no marketing claims about
 * products this testnet does not run, and no links to a destination the owner
 * has not published.
 *
 * Live numbers come from `usePublicTestnetStats`, which reads only the three
 * read-only GET routes the public edge admits (infra#924). A number that
 * cannot be read is rendered as "unavailable" — never as a placeholder.
 */

const UNAVAILABLE = 'unavailable';

function formatHeight(height) {
  return height === null ? UNAVAILABLE : height.toLocaleString();
}

function LatestBlockTime({ isoTime }) {
  if (isoTime === null) {
    return <>{UNAVAILABLE}</>;
  }

  return <time dateTime={isoTime}>{new Date(isoTime).toLocaleString()}</time>;
}

const PublicTestnetLandingPage = () => {
  const stats = usePublicTestnetStats();
  // Same entries as the start menu, filtered by the same route policy.
  const entries = getPublicNavEntries(
    isPublicReadonlyEnabled(import.meta.env?.VITE_PUBLIC_READONLY_PATHS),
    isPasskeyWalletEnabled(import.meta.env?.VITE_ENABLE_PASSKEY_WALLET),
  );
  const mainLinks = entries.filter(e => e.group === 'main' && e.path !== '/');
  const policyLinks = entries.filter(e => e.group === 'legal');
  // The network status page (owner decision 2026-11-01), only where its flag is on.
  const statusPath = isStatusPageEnabled(import.meta.env?.VITE_ENABLE_STATUS_PAGE) ? '/status' : null;
  // The faucet lives in the wallet onboarding; only link it where that route is published.
  const faucetPath = mainLinks.some(e => e.path === '/onboarding') ? '/onboarding' : null;
  // A passkey wallet has its own faucet button, so its owner needs no second wallet.
  const passkeyPath = mainLinks.some(e => e.path === '/wallet/passkey') ? '/wallet/passkey' : null;
  // The one thing a visitor can do in a couple of minutes; only offered where the route is published.
  const forecastPath = mainLinks.some(e => e.path === '/forecast/new') ? '/forecast/new' : null;
  // Secondary exploration action in the hero; only offered where the route is published.
  const mapPath = mainLinks.some(e => e.path === '/map') ? '/map' : null;
  // Mainnet launch status (2026-12-15 mainnet sprint); only linked where the route is published.
  const mainnetPath = mainLinks.some(e => e.path === '/mainnet') ? '/mainnet' : null;

  return (
    <div className="public-testnet">
      <header className="public-testnet__hero">
        <div className="public-testnet__brand-row">
          <img
            src="/icons/icon-192x192.png"
            alt=""
            width="44"
            height="44"
            className="public-testnet__mark"
          />
          <div className="public-testnet__brand-meta">
            <p className="public-testnet__eyebrow">WRFCoin</p>
            <span className="public-testnet__pill">Testnet · Chain 888</span>
          </div>
          {mainnetPath && (
            <p className="public-testnet__mainnet" data-testid="landing-mainnet-link">
              <span className="public-testnet__mainnet-dot" aria-hidden="true" />
              <span>
                <strong>Mainnet target January 16, 2027.</strong> No sale: WRF will only be earned.{' '}
                <Link to={mainnetPath}>Launch status and documents</Link>
              </span>
            </p>
          )}
        </div>

        <h1 className="public-testnet__title">Public weather-data testnet</h1>

        <p className="public-testnet__lede">
          WRFCoin is a public blockchain for weather data: personal weather stations
          contribute observations, forecasts are published against them, and the
          chain rewards contribution it can verify. This is an experimental testnet — it
          exists so those mechanisms can be exercised in the open before anything
          depends on them.
        </p>

        {forecastPath && (
          <div className="public-testnet__try" data-testid="landing-forecast-cta">
            <div className="public-testnet__actions">
              <Link to={forecastPath} className="public-testnet__try-button">Make a forecast</Link>
              {mapPath && (
                <Link to={mapPath} className="public-testnet__secondary-button">Explore stations</Link>
              )}
            </div>
            <p className="public-testnet__try-text">
              <strong>Try it in two minutes:</strong> forecast the temperature or pressure at a real
              weather station. Your forecast goes on chain and is scored against what the station measures.
              Free, no email, just a phrase wallet.
            </p>
          </div>
        )}

        <p className="public-testnet__warning">
          Testnet WRF has no monetary value, the network may reset, and no mainnet migration is promised.
        </p>
      </header>

      <section className="public-testnet__section public-testnet__chain" aria-labelledby="chain-now">
        <div className="public-testnet__chain-head">
          <h2 id="chain-now">The chain right now</h2>
          {statusPath && (
            <p className="public-testnet__muted public-testnet__status-note" data-testid="landing-status-link">
              <Link to={statusPath}>Network status</Link>: block pace, producers online and scheduled upgrades.
            </p>
          )}
        </div>

        {stats.state === 'loading' && (
          <p className="public-testnet__muted" role="status">
            Reading live numbers from the testnet…
          </p>
        )}

        {stats.state === 'unavailable' && (
          <p className="public-testnet__muted" role="status">
            Live numbers unavailable. The public read API did not answer, so
            there is nothing accurate to show here right now.
          </p>
        )}

        {stats.state === 'ready' && (
          <dl className="public-testnet__stats">
            <div className="public-testnet__stat">
              <dt>Block height</dt>
              <dd>{formatHeight(stats.blockHeight)}</dd>
            </div>
            <div className="public-testnet__stat">
              <dt>Latest block</dt>
              <dd>
                <LatestBlockTime isoTime={stats.latestBlockTime} />
              </dd>
            </div>
            <div className="public-testnet__stat">
              <dt>Coverage zones</dt>
              <dd>{formatHeight(stats.coverageZoneCount)}</dd>
            </div>
          </dl>
        )}
      </section>

      <section className="public-testnet__section" aria-labelledby="today">
        <h2 id="today">What you can do today</h2>
        <ul className="public-testnet__list">
          <li>
            Watch the chain. The numbers above come from the testnet's public,
            read-only API — the same three routes anyone can call without an
            account.
          </li>
          <li>
            Read the rules before anything else: the terms, the privacy notice,
            the API terms, and the security policy are linked below.
          </li>
          <li data-testid="landing-help">
            Need help? <a href={HELP_GUIDE_URL} target="_blank" rel="noopener noreferrer">Read the support guide</a> (on GitHub, no account needed).
          </li>
          <li>
            Join in. Open a wallet and connect a weather station using the
            links below; testnet tokens have no value.
          </li>
          {faucetPath && (
            <li data-testid="landing-faucet">
              <Link to={faucetPath}>Get test coins</Link> from the faucet once you have a
              wallet: 10 test WRF per claim, one claim per address every 24 hours.
              {passkeyPath && (
                <> Have a passkey wallet? <Link to={passkeyPath}>Get them in your passkey wallet</Link>.</>
              )}
            </li>
          )}
        </ul>
      </section>

      {mainLinks.length > 0 && (
        <nav className="public-testnet__explore" aria-label="Explore the testnet">
          <h2 className="public-testnet__explore-title">Explore the testnet</h2>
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

      <nav className="public-testnet__links" aria-label="Testnet policies">
        {statusPath && <Link to={statusPath} data-testid="landing-footer-status">Network status</Link>}
        {policyLinks.map(entry => (
          <Link key={entry.path} to={entry.path}>{entry.name}</Link>
        ))}
      </nav>
    </div>
  );
};

export default PublicTestnetLandingPage;
