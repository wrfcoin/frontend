import React from 'react';
import { Route, Navigate } from 'react-router-dom';
import lazy from './lazyImport';
import PageWrapper from '../components/common/PageWrapper';
import DeprecatedRedirect from '../components/common/DeprecatedRedirect';
import FirstPartyWalletProvider from '../components/wallet/FirstPartyWalletProvider';
import FEATURES from '../config/features';
import PublicTestnetLandingPage from '../pages/PublicTestnetLandingPage';
import { isFullStudioEnabled } from '../config/contractSurfacePolicy';
import { IS_MAINNET } from '../config/network';

const UsefulWorkPage = lazy(() => import('../pages/UsefulWorkPage'));
const NewDashboard = lazy(() => import('../components/Dashboard/NewDashboard'));
// The mainnet build (chain 111) has its own home page; the testnet build keeps the testnet one.
const PublicMainnetHomePage = lazy(() => import('../pages/PublicMainnetHomePage'));
const WeatherContributorHome = lazy(() => import('../pages/WeatherContributorHome'));
const InfrastructureCapacityDashboard = lazy(() => import('../components/Dashboard/InfrastructureCapacityDashboard'));
const SmartContractsPage = lazy(() => import('../pages/SmartContractsPage'));
const ActivityFeed = lazy(() => import('../components/RealTime/ActivityFeed'));
const ConnectionStatusPanel = lazy(() => import('../components/RealTime/ConnectionStatus'));
const PermissionlessHealthIndicatorsPage = lazy(() => import('../pages/PermissionlessHealthIndicatorsPage'));
const TransparencyLedgerDashboardPage = lazy(() => import('../pages/TransparencyLedgerDashboardPage'));
const AlertRemediationDashboard = lazy(() => import('../pages/AlertRemediationDashboard'));

export default function dashboardRoutes() {
  const PublicHome = IS_MAINNET ? PublicMainnetHomePage : PublicTestnetLandingPage;
  const showWeatherContributorHome = isFullStudioEnabled(
    import.meta.env?.VITE_ENABLE_FULL_STUDIO,
  );

  return <>
    <Route
      path="/"
      element={
        <PageWrapper tabType="weather">
          {showWeatherContributorHome ? <WeatherContributorHome /> : <PublicHome />}
        </PageWrapper>
      }
    />

    <Route path="/useful-work" element={<PageWrapper tabType="weather"><UsefulWorkPage /></PageWrapper>} />

    {/* Dashboard (moved from /) */}
    <Route path="/dashboard" element={<PageWrapper tabType="dashboard"><FirstPartyWalletProvider><NewDashboard /></FirstPartyWalletProvider></PageWrapper>} />
    <Route path="/dashboard/legacy" element={<DeprecatedRedirect to="/dashboard" />} />
    <Route path="/dashboard/optimized" element={<Navigate to="/dashboard" replace />} />

    {FEATURES.infrastructure && <Route path="/infrastructure" element={<PageWrapper tabType="dashboard"><InfrastructureCapacityDashboard /></PageWrapper>} />}
    {FEATURES.smartContracts && <Route path="/smart-contracts" element={<PageWrapper tabType="contracts"><SmartContractsPage /></PageWrapper>} />}
    {FEATURES.smartContracts && <Route path="/smart-contract-graph" element={<DeprecatedRedirect to="/smart-contracts" />} />}

    {/* Real-Time Streaming */}
    <Route path="/realtime/activity" element={<PageWrapper tabType="dashboard"><ActivityFeed /></PageWrapper>} />
    <Route path="/realtime/status" element={<PageWrapper tabType="dashboard"><ConnectionStatusPanel /></PageWrapper>} />

    {/* Resilience */}
    <Route path="/resilience/permissionless-health" element={<PageWrapper tabType="dashboard"><PermissionlessHealthIndicatorsPage /></PageWrapper>} />
    <Route path="/resilience/transparency-ledger" element={<PageWrapper tabType="dashboard"><TransparencyLedgerDashboardPage /></PageWrapper>} />

    {/* Alerts */}
    <Route path="/alerts/remediation" element={<PageWrapper tabType="dashboard"><AlertRemediationDashboard /></PageWrapper>} />
  </>;
}
