// What the visual QA captures. Pure data so a unit test can check it against the
// public route policy without a browser.
//
// `routes`: every public route, loaded fresh (full navigation) at both widths.
// `scenarios`: states that need interaction in the same SPA session (names only;
// run.mjs implements them).

// The fixture commit id (fixtures.mjs PROOF_COMMIT).
export const PROOF_COMMIT = 'c0ffee'.padEnd(64, '0').replace(/0{8}$/, '4d2a91e7');

// The fixture tx (fixtures.mjs EXPLORE_TX); any address gets the public-balance stub.
export const EXPLORE_TX = 'f0reca57'.replace(/[^0-9a-f]/g, '0').padEnd(64, 'a');
export const EXPLORE_ADDRESS = '0x7e57ab1e00000000000000000000000000c0ffee';
// The fixture block (fixtures.mjs EXPLORE_BLOCK_ANSWER): the block the fixture tx is in.
export const EXPLORE_BLOCK = 44807;

// `needs` names the build switch of a page that is off by default. Without it the run leaves the page out and says so,
// instead of photographing "Page Not Found"; with it the page must show its `heading`.
export const ROUTES = [
  { name: 'home', route: '/' },
  { name: 'useful-work', route: '/useful-work' },
  { name: 'onboarding', route: '/onboarding' },
  { name: 'onboarding-wallet', route: '/onboarding#wallet' },
  { name: 'map', route: '/map' },
  { name: 'explore', route: '/explore' },
  { name: 'explorer', route: '/explorer' },
  { name: 'explore-tx', route: `/explore/tx/0x${EXPLORE_TX}` },
  { name: 'explore-address-page', route: `/explore/address/${EXPLORE_ADDRESS}` },
  { name: 'explore-block', route: `/explore/block/${EXPLORE_BLOCK}` },
  { name: 'search', route: '/search' },
  { name: 'station-detail', route: '/weather/station/st-0' },
  { name: 'leaderboard', route: '/leaderboard/contributors' },
  { name: 'contributor', route: '/contributor/c_0123456789abcdef01234567' },
  { name: 'forecasters', route: '/forecasters' },
  { name: 'forecaster', route: '/forecasters/c_0123456789abcdef01234567' },
  { name: 'competitions', route: '/competitions' },
  { name: 'bond-grants', route: '/faucet/bond-grants' },
  { name: 'proof-card', route: `/proof/${PROOF_COMMIT}` },
  { name: 'nodes', route: '/nodes' },
  { name: 'status', route: '/status', needs: 'VITE_ENABLE_STATUS_PAGE', heading: 'Network status' },
  { name: 'forecast-check', route: '/forecast-check' },
  { name: 'forecast-skill', route: '/forecast-skill' },
  { name: 'mainnet', route: '/mainnet' },
  { name: 'coverage', route: '/coverage', note: 'old link: the Coverage gaps view of /map' },
  { name: 'daily-high', route: '/forecast/daily-high', needs: 'VITE_ENABLE_BUCKET_FORECASTS', heading: 'Daily high', note: 'signed out, tomorrow tab' },
  { name: 'challenges', route: '/challenges' },
  { name: 'challenge-board', route: '/challenges/RAIN-7K2Q' },
  { name: 'duels', route: '/duels' },
  { name: 'duel', route: '/duels/6f1d2c4e-8a8b-4c1e-9d6a-1f2e3d4c5b6a' },
  { name: 'forecast-new', route: '/forecast/new' },
  { name: 'governance', route: '/governance/public' },
  { name: 'governance-proposal', route: '/governance/public/WIP-12' },
  { name: 'governance-old-link', route: '/governance' },
  { name: 'governance-old-dashboard-link', route: '/governance/comprehensive' },
  { name: 'forecast', route: '/weather/forecast' },
  { name: 'wallet-locked', route: '/wallet' },
  { name: 'wallet-passkey', route: '/wallet#passkey', needs: 'VITE_ENABLE_PASSKEY_WALLET', heading: 'Passkey wallet' },
  { name: 'wallet-passkey-old-link', route: '/wallet/passkey', needs: 'VITE_ENABLE_PASSKEY_WALLET', heading: 'Passkey wallet' },
  { name: 'wallet-passkey-bond-payout', route: '/wallet/passkey/bond-payout', needs: 'VITE_ENABLE_PASSKEY_WALLET', heading: 'Approve as payout for a node bond' },
  { name: 'connect-station-locked', route: '/connect-station' },
  { name: 'downloads', route: '/downloads' },
  { name: 'try-the-api', route: '/try-the-api', needs: 'VITE_ENABLE_API_TRY', heading: 'Try the API in your browser' },
  { name: 'docs-old-link', route: '/docs' },
  { name: 'policies', route: '/policies' },
  { name: 'terms', route: '/terms' },
  { name: 'privacy', route: '/privacy' },
  { name: 'api-terms', route: '/api-terms' },
  { name: 'security', route: '/security' },
];

export const SCENARIOS = [
  { name: 'forecast-filled', route: '/weather/forecast', note: 'coordinates entered, stubbed NOAA proxy' },
  { name: 'forecast-world', route: '/weather/forecast', note: 'a place outside the United States, invented numbers; runs only with VITE_ENABLE_WORLD_FORECAST=true' },
  { name: 'forecast-world-old', route: '/weather/forecast', note: 'the same with a late model run and a model point over water; runs only with VITE_ENABLE_WORLD_FORECAST=true' },
  { name: 'forecast-warnings', route: '/weather/forecast', note: 'official warnings card: one in force, sign-up, one area switched on' },
  { name: 'forecast-warnings-clear', route: '/weather/forecast', note: 'official warnings card: none in force at the time of the check' },
  { name: 'forecast-warnings-failed', route: '/weather/forecast', note: 'official warnings card: the check failed' },
  { name: 'home-dismissed', route: '/', note: 'testnet banner dismissed' },
  { name: 'menu-open', route: '/', note: 'the menu opened: every public menu entry' },
  { name: 'downloads-unpublished', route: '/downloads', note: 'the shipped manifest (nothing published)' },
  { name: 'downloads-signing-pending', route: '/downloads', note: 'shipped manifest: Windows installer card scrolled to the unsigned note and the pending code-signing line' },
  { name: 'wallet-unlocked', route: '/wallet', note: 'after the real web-wallet setup and ed25519 login (stubbed challenge)' },
  { name: 'wallet-pq-upgrade-station', route: '/wallet', note: 'signed in, owns a phone station: post-quantum card with the station-owner notice and no upgrade button' },
  { name: 'wallet-pq-upgrade', route: '/wallet', note: 'signed in, no station: post-quantum upgrade card with the general station notice ("could not check" with VITE_ENABLE_MY_STATIONS off)' },
  { name: 'wallet-backup-warning', route: '/wallet', note: 'unlocked phrase wallet: the Back up recovery phrase warning (nothing revealed)' },
  { name: 'onboarding-advanced', route: '/onboarding#wallet', note: 'passkey build: the Advanced 12-word section opened' },
  { name: 'connect-station-unlocked', route: '/onboarding#station', note: 'same signed-in session' },
  { name: 'connect-station-review', route: '/onboarding#station', note: 'prefilled station details and the confirmation before registration' },
  { name: 'wallet-send-review', route: '/wallet', note: 'Send form filled and reviewed, not confirmed' },
  { name: 'wallet-address-book', route: '/wallet', note: 'Send → Address book: allowlist on, one contact allowed, one waiting 24 h (device-only)' },
  { name: 'wallet-send-allowlist-refused', route: '/wallet', note: 'Send to an address outside the address book while the allowlist is on' },
  { name: 'wallet-protections', route: '/wallet', note: 'Account protection: YubiKey off, send allowlist on with one address and one addition counting down from 48 h' },
  { name: 'wallet-protections-yubikey', route: '/wallet', note: 'Require my YubiKey to spend: the password step before the key is touched' },
  { name: 'wallet-protections-add', route: '/wallet', note: 'Add an address to the chain allowlist: the password step, with the 48 h wait stated' },
  { name: 'wallet-send-chain-allowlist', route: '/wallet', note: 'Send to an address outside the chain allowlist: refused before review or signing' },
  { name: 'wallet-device-off', route: '/wallet', note: 'This device card while the network has session keys off (chain 888 today)' },
  { name: 'wallet-device-setup', route: '/wallet', note: 'session keys on: Set up this device opened (recipients + password)' },
  { name: 'wallet-device-on', route: '/wallet', note: 'session keys on: this device set up with the default limits' },
  { name: 'wallet-send-device', route: '/wallet', note: 'session keys on: a 2 WRF send reviewed, signed by this device with no password' },
  { name: 'wallet-send-over-limit', route: '/wallet', note: 'session keys on: a 25 WRF send falls back to the password, with the reason' },
  { name: 'forecasters-empty', route: '/forecasters', note: 'index running, no forecasts yet: the honest empty state' },
  { name: 'forecaster-empty', route: '/forecasters/c_0123456789abcdef01234567', note: 'a forecaster with no decisions in the index' },
  { name: 'forecasters-unavailable', route: '/forecasters', note: 'the backend 503 while the chain-reward index is off on a network' },
  { name: 'competitions-empty', route: '/competitions', note: 'a new week with no scored forecasts yet' },
  { name: 'competitions-past-week', route: '/competitions', note: 'last week picked from the tabs: final standings' },
  { name: 'competitions-unavailable', route: '/competitions', note: 'the backend 503 while the index or the competition flag is off' },
  { name: 'bond-grants-empty', route: '/faucet/bond-grants', note: 'no grants yet: the honest empty state' },
  { name: 'bond-grants-unavailable', route: '/faucet/bond-grants', note: 'the 503 a network without the public audit list answers' },
  { name: 'explore-address', route: '/explore', note: 'a wrf address searched on /explore: its page with balance and earned total' },
  { name: 'proof-card-not-located', route: `/proof/${PROOF_COMMIT}`, note: 'the reading is outside the server\'s bounded block search: said, never guessed' },
  { name: 'proof-card-off', route: `/proof/${PROOF_COMMIT}`, note: 'the 404 while PROOF_CARDS_ENABLED is not true' },
  { name: 'nodes-partial', route: '/nodes', note: 'bonds and attesters unavailable from the node: said, never zero' },
  { name: 'daily-high-signed-in', route: '/forecast/daily-high', note: 'run with VITE_ENABLE_BUCKET_FORECASTS=true: signed in, a saved spread, your results and streak' },
  { name: 'daily-high-today', route: '/forecast/daily-high', note: 'run with VITE_ENABLE_BUCKET_FORECASTS=true: signed in, Today tab, a settled station with the high marked' },
  { name: 'nodes-off', route: '/nodes', note: 'the 404 while NETWORK_NODES_READ_ENABLED is not true' },
  { name: 'status-stalled', route: '/status', note: 'network status (run with VITE_ENABLE_STATUS_PAGE=true): no block for 2 h, node pay unavailable' },
  { name: 'status-stale', route: '/status', note: 'network status (run with VITE_ENABLE_STATUS_PAGE=true): a refresh failed after a good read: last reading kept, marked stale, no outage claimed' },
  { name: 'status-partial-pay', route: '/status', note: 'network status (run with VITE_ENABLE_STATUS_PAGE=true): a newer settlement read failed: node pay partly checked' },
  { name: 'status-off', route: '/status', note: 'network status (run with VITE_ENABLE_STATUS_PAGE=true): the 404 while NETWORK_STATUS_READ_ENABLED is not true' },
  { name: 'nodes-bond-admitted', route: '/nodes', note: 'Bond your node (run with VITE_ENABLE_BOND_GUIDE=true): a node admitted, waiting for its bond' },
  { name: 'nodes-bond-earning', route: '/nodes', note: 'Bond your node (run with VITE_ENABLE_BOND_GUIDE=true): a bonded node that has been paid' },
  { name: 'nodes-bond-closed', route: '/nodes', note: 'Bond your node (run with VITE_ENABLE_BOND_GUIDE=true): the 404 while BOND_ADMISSION_PROXY_ENABLED is not true' },
  { name: 'proof-card-wolfram', route: `/proof/${PROOF_COMMIT}`, note: 'Is this reading unusual? answered with a saved (fixture) Wolfram AppID, stubbed relay' },
  { name: 'forecast-check-empty', route: '/forecast-check', note: 'nothing scored yet: every figure says Unavailable with its reason' },
  { name: 'forecast-check-off', route: '/forecast-check', note: 'the 404 while FORECAST_VERIFICATION_ENABLED is not true' },
  { name: 'challenge-invite-after-setup', route: '/challenges/RAIN-7K2Q', note: 'the invitation opened signed out, then the real web-wallet setup: back on the invitation, with Join' },
  { name: 'challenges-signed-in', route: '/challenges', note: 'after the real web-wallet setup: your challenges with chain counts' },
  { name: 'forecast-new-scored', route: '/forecast/new', note: 'signed in, practice scores on: my forecasts scored, pending and not scored, plus the daily challenge card (streak)' },
  { name: 'challenge-board-off', route: '/challenges/RAIN-7K2Q', note: 'the 404 while FRIEND_CHALLENGES_ENABLED is not true' },
  { name: 'duels-off', route: '/duels', note: 'the 404 while FORECAST_DUELS_ENABLED is not true' },
  { name: 'wallet-my-stations', route: '/wallet', note: 'signed in: Your stations (fixture list, one earning, one waiting); runs only with VITE_ENABLE_MY_STATIONS=true' },
  { name: 'wallet-remove-locked', route: '/wallet', note: 'a locked 12-word wallet (fixture record), Remove from this browser opened: Keep your 12 words; runs only with VITE_ENABLE_PASSKEY_WALLET=true VITE_ENABLE_MULTI_WALLET=true' },
  { name: 'connect-station-ecowitt', route: '/connect-station', note: 'signed in, station step with Ecowitt picked and fixture keys verified; runs only with VITE_STATION_BRAND_ECOWITT=true' },
  { name: 'connect-station-passkey', route: '/connect-station', note: 'a passkey wallet saved in this browser (fixture record), no 12-word wallet signed in' },
  { name: 'explore-address-off', route: '/explore', note: 'the 404 while the public balance read is switched off' },
  { name: 'explore-notify-visitor', route: '/explore', note: 'notifications on, not signed in: how to turn them on (backend#389)' },
  { name: 'explore-notify-owner', route: '/explore', note: 'signed in with the looked-up address: browser push and ntfy topics' },
  { name: 'station-detail-calibration-revoked', route: '/weather/station/st-0', note: 'the newest calibration certificate was revoked by its signer' },
  { name: 'station-detail-derived', route: '/weather/station/st-1', note: 'calculated values on a mild reading: dew point only' },
  { name: 'station-detail-derived-hot', route: '/weather/station/st-1', note: 'calculated values on a hot, humid reading: dew point and heat index' },
  { name: 'station-detail-derived-cold', route: '/weather/station/st-1', note: 'calculated values on a cold, windy reading: dew point and wind chill' },
  { name: 'station-detail-owner-history', route: '/weather/station/st-1', note: 'signed in as the owner: the 30-day comparison with the nearest NWS station' },
  { name: 'station-detail-owner-history-waiting', route: '/weather/station/st-1', note: 'signed in as the owner: not enough history yet' },
  { name: 'station-detail-owner-site-check', route: '/weather/station/st-1', note: 'signed in as the owner: the private "has this station moved?" hint' },
  { name: 'station-detail-owner-reading-check', route: '/weather/station/st-1', note: 'signed in as the owner: private advice, two findings' },
  { name: 'station-detail-owner-reading-check-clear', route: '/weather/station/st-1', note: 'signed in as the owner: nothing looked wrong, and what was not checked' },
  { name: 'station-detail-owner-reading-check-unavailable', route: '/weather/station/st-1', note: 'signed in as the owner: the check failed' },
  { name: 'station-detail-archive-ask', route: '/weather/station/st_84834b6d03b3', note: 'signed in as the owner: the public archive notice, no answer yet' },
  { name: 'station-detail-archive-sign', route: '/weather/station/st_84834b6d03b3', note: 'signed in as the owner: yes chosen, the notice still on screen, password asked' },
  { name: 'station-detail-archive-yes', route: '/weather/station/st_84834b6d03b3', note: 'signed in as the owner: answered yes, with the stop button' },
  { name: 'station-detail-archive-stop', route: '/weather/station/st_84834b6d03b3', note: 'signed in as the owner: asked once more before stopping' },
  { name: 'station-detail-archive-changed', route: '/weather/station/st_84834b6d03b3', note: 'signed in as the owner: the yes ended because the station changed on the chain; say yes again' },
  { name: 'station-detail-archive-exact', route: '/weather/station/st_84834b6d03b3', note: 'signed in as the owner: the public position is too exact, so no yes is offered' },
  { name: 'station-detail-archive-unknown', route: '/weather/station/st_84834b6d03b3', note: 'signed in as the owner: a yes was sent, no reply came, and it is not known whether it was stored' },
  { name: 'station-detail-archive-older', route: '/weather/station/st_84834b6d03b3', note: 'signed in as the owner: a station that needs a new id first' },
  { name: 'station-detail-archive-elsewhere', route: '/weather/station/st_84834b6d03b3', note: 'the owner\'s wallet is not saved in this browser: where to answer, and that a passkey wallet cannot' },
  { name: 'station-detail-report', route: '/weather/station/st-1', note: 'station report summary: recent reporting with an hour missing, reading-trail counts, what is not shown yet' },
  { name: 'station-detail-reward-trail', route: '/weather/station/st-1', note: 'reading trail: each recent reading with its stages (in wallet, settled, waiting, not eligible, unknown)' },
  { name: 'station-detail-compare-visitor', route: '/weather/station/st-1', note: 'compare card as a visitor: the values side by side, no verdict' },
  { name: 'station-detail-compare-owner', route: '/weather/station/st-1', note: 'compare card as the signed-in owner: with differences and close / warmer / cooler labels' },
  { name: 'station-detail-calibration-off', route: '/weather/station/st-0', note: 'the 404 while CALIBRATION_CERTIFICATES_ENABLED is not true: no badge, no section' },
];

/** Splits the plan for a build: the pages it serves, and those whose switch is not exactly "true". */
export function routesFor(env, routes = ROUTES) {
  const served = r => !r.needs || env[r.needs] === 'true';
  return { capture: routes.filter(served), skipped: routes.filter(r => !served(r)) };
}

/** What is wrong when a switched page does not show its own heading; null when it does or names none. */
export function headingProblem(entry, h1) {
  if (!entry.heading || (h1 || []).includes(entry.heading)) return null;
  return `expected the page "${entry.heading}", got "${(h1 || [])[0] || 'no heading'}"`;
}

/** Public navigation paths with route params are reached through a fixture id. */
export const PARAM_ROUTE_EXAMPLES = {
  '/governance/public/:proposalId': '/governance/public/WIP-12',
  '/weather/station/:stationId': '/weather/station/st-0',
  '/contributor/:key': '/contributor/c_0123456789abcdef01234567',
  '/forecasters/:profileKey': '/forecasters/c_0123456789abcdef01234567',
  '/proof/:commitId': `/proof/${PROOF_COMMIT}`,
  '/explore/tx/:hash': `/explore/tx/0x${EXPLORE_TX}`,
  '/explore/address/:address': `/explore/address/${EXPLORE_ADDRESS}`,
  '/explore/block/:height': `/explore/block/${EXPLORE_BLOCK}`,
  '/challenges/:code': '/challenges/RAIN-7K2Q',
  '/duels/:id': '/duels/6f1d2c4e-8a8b-4c1e-9d6a-1f2e3d4c5b6a',
};

export const VIEWPORTS = [
  { name: 'desktop-1280', width: 1280, height: 900, tall: 2400, optIn: true },
  { name: 'desktop-1440', width: 1440, height: 900, tall: 2400 },
  { name: 'phone-390', width: 390, height: 844, tall: 3200, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
];
