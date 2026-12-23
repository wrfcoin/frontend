import {
  PUBLIC_ONBOARDING_PATHS,
  PUBLIC_READONLY_PATHS,
  isPublicTestnetPath,
} from './contractSurfacePolicy';
import { IS_MAINNET } from './network';

/**
 * Menu entries for the public build (S0). The route policy in
 * contractSurfacePolicy.ts stays the single source of truth for what is
 * reachable: this list only supplies labels, icons and order, and every entry
 * is passed through `isPublicTestnetPath` before it is shown, so an entry the
 * policy does not admit can never render.
 *
 * Routes in the policy sets that are deliberately not menu targets are listed
 * in PUBLIC_NON_MENU_PATHS; a test asserts every public route is either an
 * entry here or named there, so a newly admitted route cannot be forgotten.
 */
export type PublicNavEntry = {
  name: string;
  path: string;
  icon: string;
  /** One line of plain-language description, used on the home page cards. */
  description: string;
  group: 'main' | 'legal';
};

export const PUBLIC_NAV_ENTRIES: readonly PublicNavEntry[] = [
  { name: 'Home', path: '/', icon: 'bi-house', group: 'main', description: 'Testnet overview and live chain numbers.' },
  { name: 'Get started', path: '/onboarding', icon: 'bi-rocket-takeoff', group: 'main', description: 'Create or open a wallet and join the testnet.' },
  { name: 'Weather map', path: '/map', icon: 'bi-globe-americas', group: 'main', description: 'See weather stations and coverage on a map.' },
  { name: 'Explore', path: '/explore', icon: 'bi-boxes', group: 'main', description: 'Look through the latest blocks on the testnet, or find a transaction, an address or a block.' },
  { name: 'Nodes', path: '/nodes', icon: 'bi-hdd-network', group: 'main', description: 'Who produces blocks, who is bonded, and who checks readings.' },
  { name: 'Forecasters', path: '/forecasters', icon: 'bi-graph-up-arrow', group: 'main', description: 'Who is forecasting on the testnet, and how their track record is building.' },
  { name: 'Competition', path: '/competitions', icon: 'bi-award', group: 'main', description: "This week's forecast competition: points for every forecast the chain scores." },
  { name: 'Challenges', path: '/challenges', icon: 'bi-people', group: 'main', description: 'Start a forecast challenge with friends, or join one with a code.' },
  { name: 'Duels', path: '/duels', icon: 'bi-lightning-charge', group: 'main', description: 'Free-play forecast duels: two forecasters, one station, no stakes.' },
  { name: 'Leaderboard', path: '/leaderboard/contributors', icon: 'bi-trophy', group: 'main', description: 'Who has been paid the most WRF, role by role.' },
  { name: 'Governance', path: '/governance/public', icon: 'bi-bank', group: 'main', description: 'Read testnet proposals (read-only).' },
  { name: 'Forecast', path: '/weather/forecast', icon: 'bi-cloud-sun', group: 'main', description: 'Current conditions and a 7-day forecast for a place.' },
  { name: 'Make a forecast', path: '/forecast/new', icon: 'bi-pencil-square', group: 'main', description: 'Forecast the weather at a station from your phrase wallet.' },
  { name: 'Forecast check', path: '/forecast-check', icon: 'bi-clipboard-check', group: 'main', description: 'How forecasts committed on chain scored against station readings.' },
  { name: 'Forecast skill', path: '/forecast-skill', icon: 'bi-bar-chart-line', group: 'main', description: 'Did a station-corrected forecast beat NOAA? The published test result.' },
  { name: 'Coverage', path: '/coverage', icon: 'bi-grid-3x3', group: 'main', description: 'Where a new weather station is paid more, from the chain data-scarcity map.' },
  { name: 'Wallet', path: '/wallet', icon: 'bi-wallet2', group: 'main', description: 'View your own testnet address and balance.' },
  { name: 'Connect a station', path: '/connect-station', icon: 'bi-broadcast-pin', group: 'main', description: 'Link your weather station to your wallet.' },
  { name: 'Mainnet', path: '/mainnet', icon: 'bi-flag', group: 'main', description: 'Mainnet timing under review. status, how WRF is earned, and launch documents. No sale.' },
  { name: 'Downloads', path: '/downloads', icon: 'bi-download', group: 'main', description: 'What you can install, where it works, and how to verify it.' },
  { name: 'Policies', path: '/policies', icon: 'bi-shield-check', group: 'legal', description: 'Terms, privacy, API terms, and how to report a security problem.' },
];

/** The four policies, each a heading (`id`) on /policies: the named links in the page footers and on the page itself. */
export const PUBLIC_POLICY_LINKS = [
  { id: 'terms', name: 'Terms', path: '/policies#terms' },
  { id: 'privacy', name: 'Privacy', path: '/policies#privacy' },
  { id: 'api-terms', name: 'API terms', path: '/policies#api-terms' },
  { id: 'security', name: 'Security', path: '/policies#security' },
] as const;

/**
 * The passkey wallet flag as features.ts reads it (VITE_ENABLE_PASSKEY_WALLET, exact "true" only), for
 * callers that read the env at render time like the read-only flag. Kept here, not imported from
 * features.ts, because many tests replace that module wholesale.
 */
export function isPasskeyWalletEnabled(value: unknown): boolean {
  return value === 'true';
}

/** The network status page flag as features.ts reads it (VITE_ENABLE_STATUS_PAGE, exact "true" only). */
export function isStatusPageEnabled(value: unknown): boolean {
  return value === 'true';
}

/**
 * The multi-wallet flag as features.ts reads it: VITE_ENABLE_MULTI_WALLET, exact "true" only, and only where
 * the passkey wallet is served. Here for the same reason as isPasskeyWalletEnabled.
 */
export function isMultiWalletEnabled(passkeyWallet: unknown, multiWallet: unknown): boolean {
  return isPasskeyWalletEnabled(passkeyWallet) && multiWallet === 'true';
}

/**
 * The passkey wallet entry. It is a menu entry only in a build with the passkey flag on
 * (VITE_ENABLE_PASSKEY_WALLET); with the flag off the route does not exist and the path is
 * listed in PUBLIC_NON_MENU_PATHS instead. It sits right after 'Wallet'.
 */
export const PASSKEY_WALLET_NAV_ENTRY: PublicNavEntry = {
  name: 'Passkey wallet',
  path: '/wallet/passkey',
  icon: 'bi-fingerprint',
  group: 'main',
  description: 'A wallet unlocked with your fingerprint, face or a YubiKey; free test coins built in.',
};

/**
 * Descriptions the mainnet build (chain 111) shows instead, for the entries whose text above is about the testnet
 * or would promise pay there. No line may say that something earns WRF: /mainnet lists what does.
 */
export const MAINNET_NAV_DESCRIPTIONS: Readonly<Record<string, string>> = {
  '/': 'Mainnet overview, and what to know before you begin.',
  '/onboarding': 'Create or open a wallet. A new mainnet wallet starts at zero.',
  '/explore': 'Look through the latest blocks, or find a transaction, an address or a block.',
  '/forecasters': 'Who is forecasting, and how their track record is building.',
  '/competitions': 'This week\'s forecast competition: points only, no prizes.',
  '/governance/public': 'Read proposals (read-only).',
  '/forecast/new': 'Practice: forecast the weather at a station from your phrase wallet. Forecasts are not paid.',
  '/coverage': 'Where weather stations are scarce, from the chain data-scarcity map.',
  '/wallet': 'View your own mainnet address and balance.',
  '/wallet/passkey': 'Open an existing passkey wallet.',
  '/connect-station': 'Link your weather station to your wallet. Testnet stations register again here.',
  '/mainnet': 'Launch status, how WRF is earned, and launch documents. No sale.',
};

/** Menu entries for a build, with the passkey wallet inserted after 'Wallet' when its flag is on. */
export function publicNavEntriesFor(passkeyWalletEnabled: boolean, mainnet = IS_MAINNET): PublicNavEntry[] {
  if (mainnet) {
    return publicNavEntriesFor(passkeyWalletEnabled, false)
      .map(entry => ({ ...entry, description: MAINNET_NAV_DESCRIPTIONS[entry.path] ?? entry.description }));
  }
  if (!passkeyWalletEnabled) return [...PUBLIC_NAV_ENTRIES];
  const at = PUBLIC_NAV_ENTRIES.findIndex(e => e.path === '/wallet') + 1;
  return [...PUBLIC_NAV_ENTRIES.slice(0, at), PASSKEY_WALLET_NAV_ENTRY, ...PUBLIC_NAV_ENTRIES.slice(at)];
}

export type PublicMenuGroup = { name: string; entries: PublicNavEntry[] };

/** The website menu: four short lists, wallet first. */
const MENU_GROUPS: ReadonlyArray<{ name: string; paths: readonly string[] }> = [
  { name: 'Wallet & setup', paths: ['/wallet', '/wallet/passkey', '/onboarding', '/connect-station', '/downloads'] },
  { name: 'Weather', paths: ['/map', '/coverage', '/weather/forecast', '/forecast/new'] },
  { name: 'Games & results', paths: ['/competitions', '/challenges', '/duels', '/forecasters', '/forecast-check', '/forecast-skill', '/leaderboard/contributors'] },
  { name: 'Network & site', paths: ['/', '/explore', '/nodes', '/governance/public', '/mainnet', '/policies'] },
];
/** Beside "Make a forecast", "Forecast" alone does not say which of the two it is. */
const MENU_LABELS: Readonly<Record<string, string>> = { '/weather/forecast': 'See forecast' };

/**
 * The given entries (already filtered by the route policy) in their menu lists; a list with nothing in it is left
 * out. An entry no list names goes at the end of the last one, so a new page is never missing from the menu.
 */
export function groupPublicMenu(entries: readonly PublicNavEntry[]): PublicMenuGroup[] {
  const named = new Set(MENU_GROUPS.flatMap(group => group.paths));
  const rest = entries.filter(entry => !named.has(entry.path));
  return MENU_GROUPS.map(({ name, paths }, index) => ({
    name,
    entries: [
      ...paths.flatMap(path => entries.filter(entry => entry.path === path)),
      ...(index === MENU_GROUPS.length - 1 ? rest : []),
    ].map(entry => ({ ...entry, name: MENU_LABELS[entry.path] ?? entry.name })),
  })).filter(group => group.entries.length > 0);
}

/** Public routes that are intentionally not menu entries (passkey flag off), with the reason. */
export const PUBLIC_NON_MENU_PATHS: Readonly<Record<string, string>> = {
  '/explorer': 'redirects to /explore?tab=blocks (same page; one menu entry, frontend#561)',
  '/terms': 'redirects to its heading on /policies (old link; same text)',
  '/privacy': 'redirects to its heading on /policies (old link; same text)',
  '/api-terms': 'redirects to its heading on /policies (old link; same text)',
  '/security': 'redirects to its heading on /policies (old link, also named in security.txt; same text)',
  '/search': 'opens the transaction, address or block that was searched for, else the search box on /explore (old link)',
  '/docs': 'redirects to /downloads (keeps old docs links from ending in a 404)',
  '/weather/station/:stationId': 'detail page reached from the map and lists, not a destination',
  '/useful-work': 'Origin story linked from Home and Forecast',
  '/earn': 'alias of /connect-station (same page)',
  '/governance/public/:proposalId': 'proposal detail reached from the governance list, not a destination',
  '/governance': 'redirects to /governance/public (old link; same page)',
  '/governance/comprehensive': 'redirects to /governance/public (old link; same page)',
  '/contributor/:key': 'profile reached from the leaderboard by opaque key, not a destination',
  '/forecasters/:profileKey': 'track record reached from the forecasters page, not a destination',
  '/explore/tx/:hash': 'one transaction, opened from a hash link on the wallet, forecast or bond-grant pages, not a destination',
  '/explore/address/:address': 'one address, opened from the wallet address link, not a destination',
  '/explore/block/:height': 'one block, opened from a transaction page, search or a block link, not a destination',
  '/faucet/bond-grants': 'bond-grant audit list linked from the node operator guide, not a destination',
  '/proof/:commitId': 'proof card for one station reading, opened from a station page or a shared link, not a destination',
  '/challenges/:code': 'one friend challenge board, opened from a shared invite link, not a destination',
  '/duels/:id': 'one duel, opened from the duel board or a shared link, not a destination',
  '/forecast/daily-high': 'daily high bucket forecasts (VITE_ENABLE_BUCKET_FORECASTS, default off): reached from a link until it is switched on, not a menu destination yet',
  '/status': 'network status, linked from the home page next to the live chain numbers and the policy links (VITE_ENABLE_STATUS_PAGE, default off), not a menu destination',
  '/wallet/passkey': 'flagged preview (VITE_ENABLE_PASSKEY_WALLET, default off): with the flag on it is a menu entry instead',
  '/wallet/passkey/bond-payout': 'node bond payout approval, linked from the passkey wallet (VITE_ENABLE_PASSKEY_BOND_PAYOUT, default off), not a destination',
};

/** Non-menu routes for a build: with the passkey flag on, /wallet/passkey is a menu entry, not listed here. */
export function publicNonMenuPathsFor(passkeyWalletEnabled: boolean): Readonly<Record<string, string>> {
  if (!passkeyWalletEnabled) return PUBLIC_NON_MENU_PATHS;
  const { '/wallet/passkey': _menuEntry, ...rest } = PUBLIC_NON_MENU_PATHS;
  return rest;
}

/** Entries the public build can actually reach, in display order. */
export function getPublicNavEntries(publicReadonlyEnabled: boolean, passkeyWalletEnabled = false): PublicNavEntry[] {
  return publicNavEntriesFor(passkeyWalletEnabled).filter(entry =>
    isPublicTestnetPath(entry.path, false, publicReadonlyEnabled, false),
  );
}

/** Every route the policy admits to the public build, for coverage checks. */
export function allPublicPolicyPaths(): string[] {
  return [
    ...PUBLIC_READONLY_PATHS,
    ...PUBLIC_ONBOARDING_PATHS,
    '/',
    '/policies',
    '/terms',
    '/privacy',
    '/api-terms',
    '/security',
    '/downloads',
    '/docs',
    '/mainnet',
    '/useful-work',
  ];
}
