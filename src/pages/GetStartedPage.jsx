import React, { Suspense } from 'react';
import { Link, useLocation } from 'react-router-dom';
import lazy from '../routes/lazyImport';
import { WrfCard } from '../components/DesignSystem';
import FirstPartyWalletProvider from '../components/wallet/FirstPartyWalletProvider';
import PublicWalletSetupProvider from '../components/wallet/PublicWalletSetupProvider';
import { WalletProvider } from '../contexts/WalletContext.jsx';
import FEATURES from '../config/features';
import { isPublicReadonlyEnabled } from '../config/contractSurfacePolicy';
import { getPublicNavEntries } from '../config/publicNavigation';
import { IS_MAINNET } from '../config/network';
import { STATION_SETUP_PATH, WALLET_SETUP_PATH } from '../config/setupPaths';
import { useForecasterThemeVars } from './publicForecastersShared';
import './PublicForecastersPage.css';
import './FriendChallengesPage.css';
import './GetStartedPage.css';

const OnboardingPage = lazy(() => import('./OnboardingPage'));
const ConnectStationPage = lazy(() => import('./ConnectStationPage'));

/** The public build locks the previous wallet every time wallet setup opens; internal builds keep their provider. */
function WalletPart() {
  const Provider = FEATURES.publicReadonly && !FEATURES.fullStudio ? PublicWalletSetupProvider : WalletProvider;
  return <Provider><OnboardingPage /></Provider>;
}

function StationPart() {
  return <FirstPartyWalletProvider><ConnectStationPage /></FirstPartyWalletProvider>;
}

/** The first view. It mounts nothing that belongs to a wallet, so opening it never locks one or signs anybody out. */
function Choices() {
  const themeVars = useForecasterThemeVars();
  const served = new Set(getPublicNavEntries(
    isPublicReadonlyEnabled(import.meta.env?.VITE_PUBLIC_READONLY_PATHS), false,
  ).map(entry => entry.path));
  return (
    <div className="public-read-page fc-page gs-page" data-testid="get-started" style={themeVars}>
      <h1>Get started</h1>
      <p className="fc-lede">Begin with a wallet. Then choose how you want to take part.</p>
      <div className="gs-grid">
        <WrfCard component="section" aria-labelledby="gs-wallet">
          <h2 id="gs-wallet">Your wallet</h2>
          <p>Your wallet is your account. There is no email and no sign-up form. You hold the keys, so nobody can reset them for you.</p>
          <p className="gs-links"><Link className="ch-action" to={WALLET_SETUP_PATH}>Create or open a wallet</Link></p>
        </WrfCard>
        <WrfCard component="section" aria-labelledby="gs-station">
          <h2 id="gs-station">Share weather data</h2>
          <p>Connect a home weather station to your wallet, and its readings go on the public record. Payment isn’t guaranteed.</p>
          <p className="gs-links">
            <Link className="ch-action" to={STATION_SETUP_PATH}>Connect a station</Link>
            {!IS_MAINNET && served.has('/downloads') && <Link className="fc-guide" to="/downloads">Use your phone with the Android app</Link>}
          </p>
        </WrfCard>
        {served.has('/forecast/new') && (
          <WrfCard component="section" aria-labelledby="gs-forecaster">
            <h2 id="gs-forecaster">Become a forecaster</h2>
            <p>A forecaster says what a weather station will measure at a later hour. The forecast is saved on the chain first. When the hour has passed, it is compared with the real reading.</p>
            <p><strong>What you need:</strong> a wallet with 12 or 24 recovery words on this device. A passkey wallet can’t sign a forecast yet.</p>
            <p>Forecasts you make in the browser are practice and are not paid. Pay for forecasting is not guaranteed.</p>
            <p className="gs-links">
              <Link className="ch-action" to="/forecast/new">Make a forecast</Link>
              {served.has('/forecasters') && <Link className="fc-guide" to="/forecasters">See how forecasts did</Link>}
            </p>
          </WrfCard>
        )}
        {served.has('/downloads') && (
          <WrfCard component="section" aria-labelledby="gs-node">
            <h2 id="gs-node">Run a node</h2>
            <p>A node keeps its own copy of the chain and checks every block itself. It runs on your own computer.</p>
            <p className="gs-links">
              <Link className="ch-action" to="/downloads">What you can install</Link>
              {served.has('/nodes') && <Link className="fc-guide" to="/nodes">See who runs nodes</Link>}
            </p>
          </WrfCard>
        )}
      </div>
    </div>
  );
}

const PARTS = { '#wallet': WalletPart, '#station': StationPart };

/**
 * Get started (/onboarding): choose a way to take part, set up a wallet (#wallet) or connect a station (#station;
 * /connect-station and /earn lead there). One part is mounted at a time, each with the wallet provider it had as a
 * page of its own. Anything else after the # shows the choices.
 */
export default function GetStartedPage() {
  const { hash } = useLocation();
  const Part = Object.hasOwn(PARTS, hash) ? PARTS[hash] : null;
  if (!Part) return <Choices />;
  return (
    <>
      <p className="gs-back"><Link to="/onboarding">← All ways to start</Link></p>
      <Suspense fallback={<p role="status">Loading…</p>}><Part key={hash} /></Suspense>
    </>
  );
}
