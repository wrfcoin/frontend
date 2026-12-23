# WRFCoin Frontend

WRFCoin Frontend is the React website for exploring the weather-data testnet, managing a wallet and connecting a weather station.

## Public testnet

Public launch: **2026-10-22**. This is a test network. It may be reset without notice. Balances and tokens have no monetary value. No migration to mainnet is promised or implied. Please attach no production bridges, exchange listings or irreplaceable assets.

- [WRFCoin website](https://wrfcoin.com)
- [Start with the quickstart](https://github.com/wrfcoin/docs/blob/main/testnet/quickstart.md)
- [Public Testnet help](https://github.com/wrfcoin/testnet-support/blob/main/SUPPORT.md) and [bug reports](https://github.com/wrfcoin/testnet-support/issues/new/choose)
- [Security reporting](SECURITY.md)

[Read the facts page](https://github.com/wrfcoin/docs/blob/main/testnet/facts.md).

## Today

The public build includes the pages below. Live values depend on the configured API and deployed capabilities: missing data is shown as unavailable. A page existing in source is not deployment or transaction-settlement evidence.

| Public route | What it provides |
| --- | --- |
| `/` | Testnet overview and navigation. |
| `/onboarding`, `/wallet` | Get started: ways to take part, wallet setup (`#wallet`) and connecting a station (`#station`); own-address balances, receive and client-signed testnet Send (subject to the Send switch and API readiness). |
| `/map`, `/weather/station/:stationId` | One map with two views, Stations and Coverage gaps (`/coverage` leads to the second), and station details. |
| `/explore` | Recent blocks, and one search box for a transaction, an address or a block. `/explorer` and `/search?q=…` lead here or to the result. |
| `/leaderboard/contributors`, `/contributor/:key` | Payments by role, one short list per role under one time range, station rankings, and contributor profiles. |
| `/governance/public`, `/governance/public/:proposalId` | Testnet proposals. Advisory propose and vote controls appear once the build flag is on and the node reports `advisory_governance` active; otherwise the page is read-only. It shows no treasury. |
| `/weather/forecast` | Current conditions and forecast display with source/availability labels. |
| `/forecast/new` | Unpaid browser practice when forecasts are open. Use a wallet with 12 or 24 recovery words (24 by default). Passkey wallets cannot sign forecasts yet. |
| `/competitions` | Forecast games: this week, one-on-one duels (`/duels` leads here) and challenges with friends (`/challenges` leads here). Weekly activity counts scored station forecasts. **Forecast accuracy** reads a local public WRFComp `wrfcomp-accuracy-v1` report or an [opt-in synthetic example](src/data/forecastAccuracy/report-v1.json). The viewer checks the report format and displays the supplied scores and evidence hashes without verifying their origin. Simulated points have no payout. |
| `/forecasters` | Forecast results: how close forecasts came (`/forecast-check` leads here), who made them, and research (`/forecast-skill` leads here). Research: Published forecast-skill test result for one candidate (station-corrected NOAA GEFS), formatted from a checksum-pinned copy of the `wrfcoin/wrfcomp` results file. Static; payouts are a paper ledger only. |
| `/connect-station`, `/earn` | Redirect to the station part of Get started (`/onboarding#station`). |
| `/downloads` | Software catalog (`public/downloads/manifest.json`): the Android APK, the Windows node preview and source, with checksums and verification guidance. |
| `/policies` | Terms, privacy, API terms and security reporting, one heading each. `/terms`, `/privacy`, `/api-terms` and `/security` lead to their heading. |

The [route policy](src/config/contractSurfacePolicy.ts) admits the data, onboarding and wallet routes when `VITE_PUBLIC_READONLY_PATHS=true`; the name does not mean the wallet cannot submit a transfer. Home, Downloads and policy pages remain available without that flag. Operator-preview and full-studio modules are not the public product.

## Planned and experimental

DeFi trading, cross-chain value movement, NFT marketplaces, DAG/sharding dashboards and zero-knowledge wallet features are **not public testnet offerings** today. An NFT marketplace and cross-chain bridges are planned for later. Governance voting is advisory only: a passed proposal is recorded, not carried out, and parameter proposals stay off. Forecast display does not establish a validated competitive forecasting or payout product.

## Run locally

Use Node.js 20+ and npm 10+. From this repository:

```sh
npm ci
VITE_PUBLIC_READONLY_PATHS=true npm run dev
```

Open the local URL printed by Vite (port 5000 by default). API-dependent pages need a compatible backend; starting Vite alone does not supply live data. See [CONTRIBUTING.md](CONTRIBUTING.md) for checks.

## Development reference

React, TypeScript and Vite power the app; shared UI components live in `src/components/DesignSystem/`. Maps use Leaflet, and server data uses TanStack Query.

| Command | Purpose |
| --- | --- |
| `npm run build` | Production bundle. |
| `npm run preview` | Preview a local bundle. |
| `npm run type-check` | TypeScript checks. |
| `npm test -- --maxWorkers=2` | Unit tests and pretest checks. |
| `npm run lint` | Static checks. |
| `npm run storybook` | Component library. |

Automated checks validate source behavior; they do not certify a live deployment or an end-to-end payout.

The bundled testnet notice is generated from core4's canonical `docs/TESTNET_DISCLAIMER.md`:

```sh
python3 scripts/build-testnet-disclaimer.py --source /path/to/core4/docs/TESTNET_DISCLAIMER.md
python3 scripts/build-testnet-disclaimer.py --source /path/to/core4/docs/TESTNET_DISCLAIMER.md --check
```

## License

Licensed under MIT OR Apache-2.0; see [LICENSE-MIT](LICENSE-MIT) and [LICENSE-APACHE](LICENSE-APACHE).

---

_Note: issue and pull-request numbers mentioned in this repository refer to a private archive that predates this public repository; they are not links into this repo._
