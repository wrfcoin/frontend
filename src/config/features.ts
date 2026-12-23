/**
 * Public-shell feature exposure controls.
 *
 * `VITE_ENABLE_FULL_STUDIO` is fail-closed and explicit. When the value is not the
 * exact string "true" the full shell remains hidden.
 */

import {
  isContractSurfacesEnabled,
  isFullStudioEnabled,
  isPublicReadonlyEnabled,
  isWalletSendEnabled,
} from './contractSurfacePolicy';

export { isPublicReadonlyEnabled } from './contractSurfacePolicy';

const FULL_STUDIO = isFullStudioEnabled(import.meta.env?.VITE_ENABLE_FULL_STUDIO);
const PUBLIC_READONLY = isPublicReadonlyEnabled(
  import.meta.env?.VITE_PUBLIC_READONLY_PATHS,
);
const CONTRACT_SURFACES = isContractSurfacesEnabled(
  import.meta.env?.VITE_ENABLE_CONTRACT_SURFACES,
);
// Owner 2026-10-15: public wallet parity, including password-confirmed Send.
const WALLET_SEND = isWalletSendEnabled(
  import.meta.env?.VITE_ENABLE_FULL_STUDIO,
  import.meta.env?.VITE_ENABLE_OPERATOR_PREVIEW,
  import.meta.env?.VITE_PUBLIC_READONLY_PATHS,
  import.meta.env?.VITE_DISABLE_WALLET_SEND,
);

// Passkey (WebAuthn) wallet preview: exact string "true" only; default OFF. Needs the backend's
// WRFCOIN_ENABLE_PASSKEY_SEND and core4's passkey_p256_auth (h3400 on chain 888).
const PASSKEY_WALLET = import.meta.env?.VITE_ENABLE_PASSKEY_WALLET === 'true';
// Link from the passkey wallet to /wallet/passkey/bond-payout (approve this wallet as a node bond's
// payout account). Exact string "true" only; default OFF until core4's passkey_bond_payout is active.
const PASSKEY_BOND_PAYOUT = import.meta.env?.VITE_ENABLE_PASSKEY_BOND_PAYOUT === 'true';
// "Bond your node" on /nodes: the steps to a bonded node and a check of one node's progress (reads the
// backend's GET /api/bond-admission/recent). Exact string "true" only; default OFF.
const BOND_GUIDE = import.meta.env?.VITE_ENABLE_BOND_GUIDE === 'true';
// Network status page /status (owner decision 2026-11-01): reads the backend's GET /api/public/network-status.
// Exact string "true" only; default OFF (no route, no home-page link).
const STATUS_PAGE = import.meta.env?.VITE_ENABLE_STATUS_PAGE === 'true';
// "Try the API in your browser" /try-the-api: a fixed list of public reads. Exact string "true" only; default OFF
// (no route, no link on the downloads page).
const API_TRY = import.meta.env?.VITE_ENABLE_API_TRY === 'true';
// 5-day forecast outside the United States on /weather/forecast, from NOAA's world model (reads the backend's
// GET /api/weather/world/<cell>, WORLD_FORECAST_ENABLED). Exact string "true" only; default OFF.
const WORLD_FORECAST = import.meta.env?.VITE_ENABLE_WORLD_FORECAST === 'true';
// "Use your passkey wallet" on /connect-station (owner decision 2026-11-09, Phase 1): a passkey wallet signs
// in (backend PASSKEY_LOGIN_ENABLED) and owns the station on the website; it earns once core4's
// passkey_station_owner is live. Exact string "true" only; default OFF.
const PASSKEY_STATION_OWNER = import.meta.env?.VITE_ENABLE_PASSKEY_STATION_OWNER === 'true';
// Multi-wallet part 2: the header wallet button, one session per wallet, "which wallet" lines on Make a
// forecast and Send, and removing the 12-word wallet from this browser. Exact string "true" only; default
// OFF. Only meaningful where the passkey wallet is served, so it also needs VITE_ENABLE_PASSKEY_WALLET.
const MULTI_WALLET = PASSKEY_WALLET && import.meta.env?.VITE_ENABLE_MULTI_WALLET === 'true';
// "My stations" on /wallet (owner decision 2026-11-10): the signed-in wallet's stations from any browser, read
// from the backend's GET /api/weather/stations/mine (MY_STATIONS_ENABLED); the 12-word wallet's removal check
// also asks it. Exact string "true" only; default OFF.
const MY_STATIONS = import.meta.env?.VITE_ENABLE_MY_STATIONS === 'true';

// Chain-enforced account protections on the 12-word wallet ("require my YubiKey to spend", send allowlist):
// exact string "true" only; default OFF. Even when on, each control shows only once the node reports its
// consensus feature (security_key_spend / send_allowlist) active at the next block, and needs the backend
// relays under /api/wallet/:address/{security-key,send-allowlist}.
const CHAIN_PROTECTIONS = import.meta.env?.VITE_ENABLE_CHAIN_PROTECTIONS === 'true';

// Advisory governance from the website (owner decision 2026-11-09): propose and vote with the 12-word or the
// passkey wallet. Exact string "true" only; default OFF. Even when on, the controls show only once the node
// reports advisory_governance active, and they need the backend relay (ADVISORY_GOVERNANCE_RELAY_ENABLED).
const ADVISORY_VOTING = import.meta.env?.VITE_ENABLE_ADVISORY_VOTING === 'true';

// Daily high bucket forecasts /forecast/daily-high (epic 14, Tony 2026-12-10): points only, read from the backend's
// /api/bucket-forecasts (BUCKET_FORECASTS_ENABLED). Exact string "true" only; default OFF (no route).
const BUCKET_FORECASTS = import.meta.env?.VITE_ENABLE_BUCKET_FORECASTS === 'true';

/**
 * Opt-IN gate for surfaces that render fabricated data. (frontend#214)
 *
 * Read the polarity carefully, because it is deliberately the opposite of
 * MVP_MODE's. `MVP_MODE` is `=== 'true'`, so **unset means false**, so every
 * `!MVP_MODE` feature below is ON in a build with no env configured. For a flag
 * whose job is hiding invented data that default is backwards: an unset config
 * would ship the fabrication.
 *
 * So this one is also `=== 'true'` but used *positively* — unset, empty,
 * misspelled, or set to anything other than the literal string 'true' all land
 * on `false`, i.e. the safe side. This workspace deleted GENESIS_ORACLE_SET_ENV
 * in core4#2523 for exactly this failure mode: unset meant unenforced, silently.
 *
 * This is not a feature toggle for unfinished work. It marks surfaces that show
 * numbers no backend produced. Turning it on outside a demo puts invented data
 * in front of users, and after the genesis cut it does so beside real chain data.
 */
const DEMO_SURFACES = import.meta.env?.VITE_ENABLE_DEMO_SURFACES === 'true';

export const FEATURES = {
  /** Entire deferred studio shell. Default FALSE. */
  fullStudio: FULL_STUDIO,
  // Contract-backed surfaces are fail-closed until their launch gates pass.
  // Only the exact string "true" enables them; omitted or malformed values do not.
  contractSurfaces: CONTRACT_SURFACES,
  /** Surfaces rendering fabricated data. Default FALSE. See DEMO_SURFACES above. */
  demoSurfaces: DEMO_SURFACES,
  /** Stage 1.5 Explorer, Map, Search, and station detail reads. Default FALSE. */
  publicReadonly: PUBLIC_READONLY,

  // MVP features (always on)
  wallet: true,
  // Public wallet Send requires the exact public flag and an unlocked vault identity.
  walletSend: WALLET_SEND,
  /** Passkey wallet preview at /wallet#passkey. Default FALSE. */
  passkeyWallet: PASSKEY_WALLET,
  /** Chain-enforced protections on the 12-word wallet. Default FALSE; also gated on the node. */
  chainProtections: CHAIN_PROTECTIONS,
  /** Website advisory propose/vote (12-word and passkey wallets). Default FALSE; also gated on the node. */
  advisoryVoting: ADVISORY_VOTING,
  /** Passkey wallet link to the node bond payout approval page. Default FALSE. */
  passkeyBondPayout: PASSKEY_BOND_PAYOUT,
  /** "Bond your node" steps and progress check on /nodes. Default FALSE. */
  bondGuide: BOND_GUIDE,
  /** Public network status page /status and its home-page links. Default FALSE. */
  statusPage: STATUS_PAGE,
  /** Try the API in your browser /try-the-api and its link on the downloads page. Default FALSE. */
  apiTry: API_TRY,
  worldForecast: WORLD_FORECAST,
  /** Passkey wallet can own a station on /connect-station. Default FALSE; needs backend passkey login. */
  passkeyStationOwner: PASSKEY_STATION_OWNER,
  /** Header wallet button, single-wallet session, wallet removal. Default FALSE; needs passkeyWallet. */
  multiWallet: MULTI_WALLET,
  /** "My stations" card on /wallet and the server station check on wallet removal. Default FALSE. */
  myStations: MY_STATIONS,
  /** Daily high bucket forecasts page /forecast/daily-high. Default FALSE; needs backend BUCKET_FORECASTS_ENABLED. */
  bucketForecasts: BUCKET_FORECASTS,
  explorer: true,
  pop: true,
  mining: true,
  weather: true,
  governance: true,
  nfts: true,
  settings: true,
  resources: true,

  // Deferred features (off in MVP mode)
  crossChain: CONTRACT_SURFACES,
  carbon: CONTRACT_SURFACES,
  aiIntegration: FULL_STUDIO,
  privacy: FULL_STUDIO,
  defi: CONTRACT_SURFACES,
  staking: CONTRACT_SURFACES,
  sharding: FULL_STUDIO,
  iot: FULL_STUDIO,
  messaging: FULL_STUDIO,
  storage: FULL_STUDIO,
  cortex: FULL_STUDIO,
  standards: FULL_STUDIO,
  developer: FULL_STUDIO,
  analytics: FULL_STUDIO,
  integrations: FULL_STUDIO,
  infrastructure: FULL_STUDIO,
  smartContracts: CONTRACT_SURFACES,
  mobile: FULL_STUDIO,
  gamification: true,
  incentives: true,
  system: FULL_STUDIO,
  oracle: FULL_STUDIO,
  partners: FULL_STUDIO,
  achievements: true,

  // Frontend Refresh v2 - New feature flags
  identity: true,
  feeMarket: true,
  liquidStaking: CONTRACT_SURFACES,

  // Frontend Refresh v3 - New feature flags
  fleet: true,
  forecast: true,

  // Frontend Refresh v5 - New feature flags
  explorerMap: true,
  pipelines: FULL_STUDIO,
  aiMarketplace: FULL_STUDIO,
  carbonReporting: CONTRACT_SURFACES,
  collaboration: FULL_STUDIO,
  computeMarketplace: FULL_STUDIO,
  community: true,
  forecastStudio: FULL_STUDIO,

  // Frontend Refresh v6 - New feature flags
  notifications: true,
  leaderboard: true,
  governanceAdvanced: FULL_STUDIO,
  realTime: true,
  pwa: true,

  // Frontend Refresh v7 - New feature flags
  validatorOps: FULL_STUDIO,
  networkInsights: FULL_STUDIO,
  stationAnalytics: true,
  weatherIntelligence: true,
  bridgeAdvanced: CONTRACT_SURFACES,
  fieldTools: true,
  // Frontend Refresh v8 - New feature flags
  advancedOnboarding: FULL_STUDIO,
  zkVerification: FULL_STUDIO,
  executionDebugger: FULL_STUDIO,
  accessibilityHub: true,

  // Frontend Refresh v9 - New feature flags
  i18n: true,
  exportManager: true,
  weatherGlobe: true,

  // Viral growth
  referrals: FULL_STUDIO,
  impact: true,

  // Regional leaderboard region filter (frontend#151 polish).
  // Off by default until backend geographic filter (backend#695) lands; set
  // VITE_LEADERBOARD_REGIONS=true to preview the region-tab UI against a
  // backend that already supports ?region= / ?country= / ?near=.
  leaderboardRegions: import.meta.env?.VITE_LEADERBOARD_REGIONS === 'true',
} as const;

/**
 * Backward-compatible accessor name kept for existing callers.
 * Legacy behavior is "MVP mode means deferred surfaces are hidden", so this
 * returns the inverse of full-studio.
 */
export const isMvpMode = (): boolean => !FULL_STUDIO;

export type FeatureName = keyof typeof FEATURES;

// Dynamic capability hooks are provided via CapabilitiesContext:
//   import { useCapabilitiesContext } from '../contexts/CapabilitiesContext';
//   const { isFeatureEnabled, getFeatureStatus } = useCapabilitiesContext();
//
// Re-exported here for convenience so consumers can import from features.ts:
export { useFeatureEnabled, useFeatureStatus, useFeatureReadiness } from './featureHooks';

export default FEATURES;
