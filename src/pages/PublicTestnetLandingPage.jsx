import { Link } from 'react-router-dom';
import { usePublicTestnetStats } from '../hooks/usePublicTestnetStats';
import {
  getPublicNavEntries,
  isPasskeyWalletEnabled,
  isStatusPageEnabled,
} from '../config/publicNavigation';
import { isPublicReadonlyEnabled } from '../config/contractSurfacePolicy';
import { useIsDarkTheme } from '../theme/ThemeProvider';
import { MAINNET_TARGET_DATE } from '../config/mainnetFacts';
import { WRFCOIN_CHAIN_ID } from '../config/network';
import WeatherStory from '../components/weatherStory/WeatherStory';
import { STATION_SETUP_PATH, WALLET_SETUP_PATH } from '../config/setupPaths';

const stages = [
  {
    title: 'Measure',
    detail: 'Noon reading',
    text: 'At noon a home station measures 18.4 °C and signs the reading.',
  },
  {
    title: 'Verify',
    detail: 'Reading verified',
    text: 'The network checks the signed reading. The public record shows 18.4 °C.',
  },
  {
    title: 'Compare',
    detail: 'Forecast 19.0 °C\n0.6 °C too high',
    text: 'The forecast was 19.0 °C for noon. The station measured 18.4 °C, so the forecast was 0.6 °C too high.',
  },
];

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
  const enabled = (path) => entries.some((entry) => entry.path === path);
  const isDark = useIsDarkTheme();
  const hasStatus = isStatusPageEnabled(import.meta.env?.VITE_ENABLE_STATUS_PAGE);

  return (
    <div className="ws-page" data-tone={isDark ? 'dark' : 'light'}>
      <WeatherStory name="home" stages={stages}>
        <h1>
          <span className="ws-kicker">
            WRFCoin · Public testnet{WRFCOIN_CHAIN_ID && ' / Chain ' + WRFCOIN_CHAIN_ID}
          </span>
          Local weather. <br />
          <em>Public proof.</em>
        </h1>
        <p>
          Your weather station or phone can help check local forecasts. WRFCoin records readings on a public
          blockchain anyone can inspect.
        </p>
        <div className="ws-actions">
          {enabled('/map') ? (
            <Link className="ws-primary" to="/map">
              Explore the map <span aria-hidden="true">→</span>
            </Link>
          ) : (
            <Link className="ws-primary" to="/downloads">
              Downloads <span aria-hidden="true">→</span>
            </Link>
          )}
          {enabled('/onboarding') && (
            <Link className="ws-secondary" to={STATION_SETUP_PATH}>
              Share weather data <span aria-hidden="true">→</span>
            </Link>
          )}
        </div>
        <Link className="ws-story-link" to="/useful-work">
          Why use computing power for weather?
        </Link>
      </WeatherStory>
      <div className="ws-more">
        <p>Eligible stations can earn test WRF for verified readings. Payment isn’t guaranteed.</p>
        {enabled('/forecast/new') && (
          <p data-testid="landing-forecast-cta">
            <Link to="/forecast/new">Make a forecast</Link> with a recovery-phrase wallet. Browser practice is
            unpaid.
          </p>
        )}
        {enabled('/onboarding') && (
          <p data-testid="landing-faucet">
            <Link to={WALLET_SETUP_PATH}>Get test coins</Link> from the faucet. When funded, it offers 10 test WRF per
            claim, one claim per address every 24 hours.
            {enabled('/wallet/passkey') && (
              <>
                {' '}
                <Link to="/wallet/passkey">Get them in your passkey wallet</Link>.
              </>
            )}
          </p>
        )}
        <details open>
          <summary>The chain right now</summary>
          {stats.state === 'loading' && <p role="status">Reading live numbers from the testnet…</p>}
          {stats.state === 'unavailable' && (
            <p role="status">Live numbers unavailable. The public API did not answer.</p>
          )}
          {stats.state === 'ready' && (
            <dl>
              <div>
                <dt>Block height</dt>
                <dd>{formatHeight(stats.blockHeight)}</dd>
              </div>
              <div>
                <dt>Latest block</dt>
                <dd>
                  <LatestBlockTime isoTime={stats.latestBlockTime} />
                </dd>
              </div>
              <div>
                <dt>Coverage zones</dt>
                <dd>{formatHeight(stats.coverageZoneCount)}</dd>
              </div>
            </dl>
          )}
          {hasStatus && <Link to="/status">Network status</Link>}
        </details>
        {enabled('/mainnet') && (
          <p data-testid="landing-mainnet-link">
            Mainnet target {MAINNET_TARGET_DATE}. No sale: WRF will only be earned.{' '}
            <Link to="/mainnet">Launch status and documents</Link>
          </p>
        )}
      </div>
    </div>
  );
};

export default PublicTestnetLandingPage;
