import { windowsReleaseCleared } from '../config/windowsRelease';
import React, { useEffect, useMemo, useState } from 'react';
import { useIsDarkTheme } from '../theme/ThemeProvider';
import { publicPageSurfaceVars } from '../theme/publicPageTheme';
import { Link } from 'react-router-dom';
import { WrfAlert, WrfBadge, WrfButton, WrfCard } from '../components/DesignSystem';
import {
  bgPrimary, bgSecondary, borders, fontFamily, glows, primary, primaryLight, radii, shadows,
  textMuted, textPrimary, textSecondary,
} from '../components/DesignSystem/tokens';
import ReleaseFacts, { CommandLine, CopyButton } from '../components/downloads/ReleaseFacts';
import HardwareExpectations from '../components/downloads/HardwareExpectations';
import { DOWNLOADS_MANIFEST_PATH, fileNameOf, formatBytes, loadDownloadsManifest } from '../services/downloadsManifest';
import FEATURES from '../config/features';
import { IS_MAINNET, WRFCOIN_CHAIN_ID } from '../config/network';
import { SUPPORT_URL } from '../config/community';
import './PublicDownloadsPage.css';
import { STATION_SETUP_PATH } from '../config/setupPaths';

/**
 * Public Downloads page (frontend#574, owner-approved mock-up `mockups/downloads.html`).
 *
 * What a newcomer can install, where it works today, and how to check that a download is what we
 * published. Every release fact (version, file, size, SHA-256, source commit) comes from the release
 * manifest on this origin; the parser only marks an artifact published when it carries a verifiable
 * hash or commit, so the page shows "Not yet published" instead of a placeholder and keeps download
 * buttons disabled until then. Per-platform support rows mirror infra/testnet/JOIN_TESTNET.md.
 */

// Design-system tokens as CSS custom properties for PublicDownloadsPage.css.
const TOKEN_VARS = {
  '--dl-bg-primary': bgPrimary,
  '--dl-bg-secondary': bgSecondary,
  '--dl-text': textPrimary,
  '--dl-text-secondary': textSecondary,
  '--dl-text-muted': textMuted,
  '--dl-border': borders.default,
  '--dl-primary': primary,
  '--dl-primary-light': primaryLight,
  '--dl-r-sm': `${radii.sm}px`,
  '--dl-r-lg': `${radii.lg}px`,
  '--dl-r-full': `${radii.full}px`,
  '--dl-shadow-md': shadows.md,
  '--dl-glow-primary': glows.primary,
  '--dl-font': fontFamily.display,
  '--dl-mono': fontFamily.mono,
};

export const PLATFORMS = [
  { id: 'all', label: 'All' },
  { id: 'linux', label: 'Linux' },
  { id: 'macos', label: 'macOS' },
  { id: 'windows', label: 'Windows' },
  { id: 'android', label: 'Android' },
  { id: 'ios', label: 'iOS' },
  { id: 'web', label: 'Web' },
];

const ALL_PLATFORMS = PLATFORMS.filter(p => p.id !== 'all').map(p => p.id);

// Links. In-app destinations are router links; everything else opens the public GitHub organisation.
export const LINKS = {
  webWallet: '/wallet',
  quickstart: 'https://github.com/wrfcoin/docs/blob/main/testnet/quickstart.md',
  joinGuide: 'https://github.com/wrfcoin/infra/blob/main/testnet/JOIN_TESTNET.md',
  nodeSource: 'https://github.com/wrfcoin/core4',
  windowsJoin: 'https://github.com/wrfcoin/frontend/blob/main/docs/windows-testnet-join.md',
  windowsGuide: 'https://github.com/wrfcoin/core4/blob/main/docs/operator/windows-node.md',
  statusPageWork: 'https://github.com/wrfcoin/docs/blob/main/testnet/node-status.md',
  androidReleases: 'https://github.com/wrfcoin/mobile/releases',
  cliGuide: 'https://github.com/wrfcoin/core4/blob/main/docs/WRFCOIN_CLI_GUIDE.md',
  connectStation: STATION_SETUP_PATH,
  apiReference: 'https://github.com/wrfcoin/core4/blob/main/docs/api/launch-api.openapi.yaml',
  rustSdk: 'https://github.com/wrfcoin/core4/tree/main/sdks/generated/rust',
  allRepos: 'https://github.com/wrfcoin',
  contributing: 'https://github.com/wrfcoin/core4/blob/main/CONTRIBUTING.md',
  reportBug: SUPPORT_URL,
  signPath: 'https://signpath.org',
  securityPolicy: '/policies#security',
};

export const JOIN_COMMAND = 'git clone https://github.com/wrfcoin/infra.git wrfcoin/infra && bash wrfcoin/infra/testnet/join.sh';
export const STATUS_PAGE_URL = 'http://127.0.0.1:8556/dashboard';
export const WINDOWS_DASHBOARD_URL = 'http://127.0.0.1:8556/dashboard';
export const CLI_BUILD_COMMAND = 'cargo build --release -p wrfcoin_cli';
export const CLI_QUICKSTART_COMMANDS = [
  { label: 'Check node height and sync', command: 'wrfcoin chain info --json' },
  { label: 'Create a new address', command: 'wrfcoin wallet new-address --json' },
  { label: 'Check your balance', command: 'wrfcoin wallet balance --json' },
];
export const MANIFEST_URL = `https://wrfcoin.com${DOWNLOADS_MANIFEST_PATH}`;
export const SHA256SUMS_PATH = '/downloads/SHA256SUMS';

/**
 * The testnet (chain 888) genesis block hash, unprefixed. Source of truth: infra
 * testnet/cut-pins.env WRFCOIN_CUT_GENESIS_HASH. A node reports it 0x-prefixed.
 */
/** The public testnet's chain id (the CLI instructions are testnet-only until mainnet's hash is published). */
export const TESTNET_CHAIN_ID = '888';
export const TESTNET_GENESIS_HASH = '553a3758386d9631037d7469686acb4a121ced81dcf5cde256e2d05667c5f332';

/** Per-OS single-file checksum commands (quoted example names, no angle brackets). */
export const VERIFY_COMMANDS = [
  { os: 'Linux', command: 'sha256sum "wrfcoin-app.apk"' },
  { os: 'macOS', command: 'shasum -a 256 "wrfcoin-app.apk"' },
  { os: 'Windows (PowerShell)', command: 'Get-FileHash "wrfcoin-node-setup.exe" -Algorithm SHA256' },
  { os: 'Windows', command: 'certutil -hashfile "wrfcoin-node-setup.exe" SHA256' },
];

/** Manifest id of the native Windows sync-node installer (wrfcoin/core4 release asset). */
export const WINDOWS_NODE_ID = 'node-windows-x86_64';

/**
 * Per-platform rows (validation status, not a promise). Windows is not a WSL2/Docker route (owner
 * ruling): the Windows sync node is a native download, one file. Its row reads "Not available yet"
 * until the release manifest publishes the installer, then "Preview download".
 */
export const NODE_PLATFORMS = [
  { os: 'Linux x86_64', status: 'active', label: 'Validated' },
  { os: 'macOS, Intel', status: 'active', label: 'Supported' },
  { os: 'macOS, Apple Silicon', status: 'warning', label: 'Native build, join not yet validated' },
  { os: 'Windows', status: 'neutral', label: 'Not available yet' },
];

export const WINDOWS_PREVIEW_ROW = { os: 'Windows', status: 'info', label: 'Preview download' };

/** The node rows with the Windows row reflecting whether the manifest publishes the installer. */
export function nodePlatforms(windowsPublished) {
  return NODE_PLATFORMS.map(row => (row.os === 'Windows' && windowsPublished ? WINDOWS_PREVIEW_ROW : row));
}

/** The Windows checksum command from VERIFY_COMMANDS, with the downloaded file's name filled in. */
export function windowsVerifyCommand(fileName) {
  const template = VERIFY_COMMANDS.find(v => v.os === 'Windows').command;
  return fileName ? template.replace('"wrfcoin-node-setup.exe"', fileName) : template;
}

const ANDROID_PLATFORMS = [
  { os: 'Android (APK, sideload)', status: 'warning', label: 'Not yet published' },
  { os: 'Google Play', status: 'neutral', label: 'Not planned for testnet' },
  { os: 'iOS', status: 'neutral', label: 'Not available' },
];

const DESKTOP_PLATFORMS = [
  { os: 'Linux', status: 'neutral', label: 'Coming soon' },
  { os: 'macOS', status: 'info', label: 'Preview in progress' },
  { os: 'Windows', status: 'neutral', label: 'Coming soon' },
];

/** The phone row follows the manifest: it is available only once the APK is published. */
function stationPlatforms(apkPublished) {
  return [
    { os: 'Ambient Weather (WS-2000, WS-5000 and others)', status: 'active', label: 'Supported' },
    apkPublished
      ? { os: 'Phone as a station', status: 'active', label: 'With the Android app' }
      : { os: 'Phone as a station', status: 'warning', label: 'Not yet available' },
    { os: 'Radio receivers (rtl_433)', status: 'neutral', label: 'Experimental' },
  ];
}

/** Design-system badge: `dot` adds the status dot; otherwise the label alone. */
function Badge({ status, label, dot = false, className }) {
  return <WrfBadge status={status} variant={dot ? 'dot' : 'count'} label={label} className={className} />;
}

function PlatformRows({ rows }) {
  return (
    <ul className="dl-plat">
      {rows.map(row => (
        <li key={row.os}>
          <span className="dl-os">{row.os}</span>
          <Badge status={row.status} label={row.label} />
        </li>
      ))}
    </ul>
  );
}

function ExternalLink({ href, children, className }) {
  return (
    <a className={className} href={href} target="_blank" rel="noopener noreferrer">
      {children} <i className="bi bi-box-arrow-up-right dl-ext" aria-hidden="true" />
    </a>
  );
}

function CardHead({ icon, title, badge }) {
  return (
    <>
      <div className="dl-ttl">
        <span className="dl-ico"><i className={`bi ${icon}`} aria-hidden="true" /></span>
        <h2>{title}</h2>
      </div>
      {badge}
    </>
  );
}

/**
 * The Windows part of the sync-node card. Until the manifest publishes the installer it says so (and
 * shows the manifest state); once published, every fact (link, file, size, SHA-256, commit, tag)
 * comes from that manifest entry, with the hash right next to the download.
 */
function WindowsSigningStatus() {
  return (
    <span className="dl-signing-pending" data-testid="windows-node-signing-pending">
          The Windows installers are unsigned for now. <a href={LINKS.signPath} target="_blank" rel="noopener noreferrer">SignPath Foundation</a>, which offers free code signing for open-source projects, will review us again once the project has more users. You can compare the file identity against <span className="dl-mono">SHA256SUMS</span>.
    </span>
  );
}

function WindowsNode({ state, artifact }) {
  if (!artifact?.published) {
    return (
      <div className="dl-win" data-testid="windows-node">
        <h3 className="dl-sub">On Windows</h3>
        <p className="dl-req" data-testid="windows-node-note"><strong>Windows</strong> A native Windows download is coming: one file to run, no WSL and no Docker. It is not available yet.</p>
        {state === 'ready' ? null : <ReleaseFacts state={state} release={null} artifact={artifact} label={WINDOWS_NODE_ID} />}
      </div>
    );
  }
  if (!windowsReleaseCleared(artifact)) {
    return (
      <section className="dl-win" data-testid="windows-node" aria-label="Windows preview">
        <h3 className="dl-sub">Windows downloads paused</h3>
        <WrfAlert severity="warning" role="note" className="dl-alert" data-testid="windows-node-unsigned">
          Wait for release clearance before installing or upgrading the Windows node.
          Keep protection enabled and leave any quarantined files in place.
          A checksum verifies file identity only.
          <WindowsSigningStatus />
        </WrfAlert>
        <p className="dl-req">Already installed? Keep your existing data and backups private.
          Never send keys, recovery words or diagnostic logs to support.</p>
        <p className="dl-req">Published file details for identification only</p>
        <ReleaseFacts state={state} release={artifact.tag} artifact={artifact} label={WINDOWS_NODE_ID} />
        <ExternalLink className="dl-link" href={LINKS.securityPolicy}>Security guidance</ExternalLink>
      </section>
    );
  }
  const file = fileNameOf(artifact.url);
  const size = formatBytes(artifact.size);
  return (
    <section className="dl-win" data-testid="windows-node" aria-label="Windows download">
      <h3 className="dl-sub">On Windows <WrfBadge status="info" variant="count" label="Preview" /></h3>
      <p className="dl-req">One installer for 64-bit Windows 10 and 11. No WSL, no Docker and no admin prompt: it installs for your user only.</p>
      <ol className="dl-steps">
        <li>
          <span className="dl-step-title">Download the installer</span>
          <WrfButton variant="primary" component="a" href={artifact.url} rel="noopener noreferrer" className="dl-win-get">
            {IS_MAINNET ? 'Download testnet node for Windows' : 'Download for Windows'}{size ? ` (${size})` : ''}
          </WrfButton>
          <ReleaseFacts state={state} release={artifact.tag} artifact={artifact} label={WINDOWS_NODE_ID} />
        </li>
        <li>
          <span className="dl-step-title">Check the file before you run it</span>
          <span className="dl-step-text">In Command Prompt or PowerShell, in the folder you saved it to, run:</span>
          <CommandLine text={windowsVerifyCommand(file)} label="Copy the Windows check command" />
          <span className="dl-step-text">The long line it prints must match the SHA-256 above exactly. If it does not, delete the file and do not run it.</span>
        </li>
        <li>
          <span className="dl-step-title">Run the setup</span>
          <span className="dl-step-text">Already running a node? Choose <strong>Stop WRFCoin Node</strong> from the Start menu and use the same Windows account. Update in place without uninstalling. This keeps your blockchain data, keys and settings.</span>
          <span className="dl-step-text">Double-click {file ? <span className="dl-mono">{file}</span> : 'the installer'} and follow the steps.</span>
        </li>
      </ol>
      <p className="dl-req" data-testid="windows-node-use"><strong>Using it</strong> From the Start menu, <strong>WRFCoin Node</strong> starts the node in the background and opens its dashboard at <span className="dl-mono">{WINDOWS_DASHBOARD_URL}</span>. <strong>Stop WRFCoin Node</strong> stops it. Your node keeps its data in <span className="dl-mono">%LOCALAPPDATA%\WRFCoin</span>. It only syncs and needs no incoming connections, so choosing <em>Deny</em> if Windows Firewall asks is fine.</p>
      <div data-testid="windows-node-join">
        <h4 className="dl-sub">Join testnet chain 888</h4>
        <p className="dl-req">
          The app connects through <span className="dl-mono">seed.wrfcoin.com</span> automatically.
          Look for at least one peer and a rising block height on the dashboard. Once caught up, the height follows new blocks.
        </p>
        <p className="dl-req">
          The Windows node defaults to API 8556 and P2P 9000. If another node uses those ports, configure API 8566
          and P2P 9010 in <span className="dl-mono">reachable.conf</span>. Restart the app and open{' '}
          <span className="dl-mono">http://127.0.0.1:8566/dashboard</span>.
        </p>
        <ExternalLink className="dl-link" href={LINKS.windowsJoin}>Windows testnet walkthrough</ExternalLink>
      </div>
      <WrfAlert severity="info" role="note" className="dl-alert" data-testid="windows-node-unsigned">
        This is a testnet preview and the installer is not code-signed yet, so Windows may say it protected your PC and Microsoft Defender may flag it. A matching hash proves this is the file we published, not that it is harmless. If the hash matched, choose <strong>More info</strong>, then <strong>Run anyway</strong>.
        {' '}If Defender quarantines it, leave it there: <strong>do not add an antivirus exclusion or turn Defender off</strong>. Update Defender, download again and check the hash. If it is still flagged, wait for a newer build and <a href={LINKS.reportBug} target="_blank" rel="noopener noreferrer">tell us</a> on the public Testnet tracker. Leave out account details.
        <WindowsSigningStatus />
      </WrfAlert>
      <ExternalLink className="dl-link" href={LINKS.windowsGuide}>Windows node guide</ExternalLink>
    </section>
  );
}

/**
 * On the mainnet site (chain 111) every published artifact is a testnet one: the manifest lists no mainnet release.
 * Cards that offer one say so at the top, and their download buttons name the testnet. `data-network-note` marks the
 * whole card as being about the testnet.
 */
export const TESTNET_ONLY_NOTE = 'Testnet only (chain 888). This does not connect to mainnet and earns no mainnet WRF.';

function SoftwareCard({ id, platforms, icon, title, badge, footer, testnetOnly = false, children }) {
  return (
    <WrfCard
      component="article"
      className="dl-card"
      data-testid={`download-${id}`}
      data-platforms={platforms.join(' ')}
      data-network-note={testnetOnly ? 'testnet' : undefined}
      aria-label={title}
      header={<CardHead icon={icon} title={title} badge={badge} />}
      footer={footer}
    >
      {testnetOnly && <p className="dl-req" data-testid={`testnet-only-${id}`}><strong>{TESTNET_ONLY_NOTE}</strong></p>}
      {children}
    </WrfCard>
  );
}

export default function PublicDownloadsPage() {
  // Light theme: surface/text/border variables come from the light token set; everything else stays.
  const isDark = useIsDarkTheme();
  const themeVars = { ...TOKEN_VARS, ...publicPageSurfaceVars('dl', isDark) };
  const [platform, setPlatform] = useState('all');
  const [outcome, setOutcome] = useState(null);

  useEffect(() => {
    const controller = new globalThis.AbortController();
    loadDownloadsManifest(controller.signal)
      .then(setOutcome)
      .catch(() => { /* aborted on unmount */ });
    return () => controller.abort();
  }, []);

  const state = outcome === null ? 'loading' : outcome.kind === 'ok' ? 'ready' : 'error';
  const manifest = outcome?.kind === 'ok' ? outcome.manifest : null;
  const byId = useMemo(() => new Map((manifest?.artifacts ?? []).map(a => [a.id, a])), [manifest]);
  const release = manifest?.release ?? null;
  const windowsNode = byId.get(WINDOWS_NODE_ID);
  const windowsPublished = windowsReleaseCleared(windowsNode);
  const apkPublished = Boolean(byId.get('android-apk')?.published);
  // The published app is a testnet app, so on mainnet a phone cannot be a station yet.
  const stationApp = apkPublished && !IS_MAINNET;
  const facts = (artifactId, extra) => (
    <ReleaseFacts state={state} release={release} artifact={byId.get(artifactId)} label={artifactId} {...extra} />
  );

  const cards = [
    {
      id: 'sync-node', testnetArtifact: true, platforms: ['linux', 'macos', 'windows'], icon: 'bi-hdd-network', title: 'Sync node',
      badge: <Badge status="active" label={windowsPublished ? 'Linux, macOS · Windows preview' : 'Linux and macOS'} dot />,
      body: (
        <>
          <p className="dl-secondary">Run a full copy of the testnet chain, verify blocks yourself and serve the API locally{windowsPublished ? ': in Docker on Linux and macOS, or as a native install on Windows.' : ' in Docker.'}</p>
          <PlatformRows rows={nodePlatforms(windowsPublished)} />
          <h3 className="dl-sub">On Linux and macOS</h3>
          <p className="dl-req"><strong>Needs</strong> git and Docker with Compose v2. Follow the join guide for current build requirements.</p>
          <CommandLine text={JOIN_COMMAND} />
          {facts('node-source', { verifyHint: { command: 'git verify-commit <commit>', text: 'after cloning; check the expected source revision in the join guide' } })}
          <p className="dl-rel-note">Release identifiers appear below when they are available in the manifest.</p>
          <WindowsNode state={state} artifact={windowsNode} />
        </>
      ),
      footer: (
        <>
          <WrfButton variant="primary" component="a" href={LINKS.joinGuide} target="_blank" rel="noopener noreferrer">{IS_MAINNET ? 'Testnet join guide' : 'Join guide'}</WrfButton>
          <ExternalLink className="dl-link" href={LINKS.nodeSource}>Source on GitHub</ExternalLink>
        </>
      ),
    },
    {
      id: 'node-status', testnetArtifact: true, platforms: ['linux', 'macos', 'windows', 'web'], icon: 'bi-speedometer2', title: 'Node dashboard',
      badge: <Badge status="info" label="Runs on your node" dot />,
      body: (
        <>
          <p className="dl-secondary">Your node serves its own dashboard: chain height, sync, peers, host load and version. It normally refreshes every ten seconds while the page is visible.</p>
          <p className="dl-req">Open <span className="dl-mono">{STATUS_PAGE_URL}</span> in a browser on the same machine. The Windows preview installer opens it for you from the Start menu. A Docker node serves it once its node build includes the dashboard (core4 main does).</p>
          <WrfAlert severity="info" role="note" className="dl-alert">
            The dashboard only reads your own node. It is not a public status page for the network.
          </WrfAlert>
        </>
      ),
      footer: (
        <WrfButton variant="outline" component="a" href={LINKS.statusPageWork} target="_blank" rel="noopener noreferrer">Node dashboard guide</WrfButton>
      ),
    },
    {
      id: 'android-app', testnetArtifact: true, platforms: ['android', 'ios'], icon: 'bi-phone', title: 'Android app',
      badge: <Badge status={byId.get('android-apk')?.published ? 'active' : 'warning'} label={byId.get('android-apk')?.published ? 'Published' : 'Not yet published'} dot />,
      body: (
        <>
          <p className="dl-secondary">{apkPublished ? 'Install it, make a wallet, then turn on Collect. Download details are below.' : 'Signed Android downloads are not yet published. Signing is scheduled after launch without a promised release date.'}</p>
          {apkPublished && <p className="dl-req" data-testid="android-barometer-note"><strong>Collecting needs a barometer</strong> and your permission. You can use the wallet on a phone without a barometer.</p>}
          <PlatformRows rows={ANDROID_PLATFORMS.map((row, i) => i === 0 && apkPublished ? { ...row, status: 'active', label: 'Published' } : row)} />
          {apkPublished ? (
            <>
              <p className="dl-req" data-testid="android-install-note"><strong>Installing</strong> Android asks once to allow installs from your browser. Write down your wallet's recovery words: they are the only way back into it.</p>
              <p className="dl-req" data-testid="android-activation-note"><strong>After Collect</strong> your station waits for the network to activate it. There's no set time, and you don't need to do anything. Readings taken before activation are removed. Only readings taken after it can qualify for rewards.</p>
            </>
          ) : (
            <p className="dl-req"><strong>Until then</strong> use the web wallet and the public quickstart.</p>
          )}
          {facts('android-apk')}
          <p className="dl-rel-note">Compare the SHA-256 before installing; Android also verifies the signature.</p>
        </>
      ),
      footer: (
        <>
          {byId.get('android-apk')?.published ? (
            <WrfButton variant="primary" component="a" href={byId.get('android-apk').url} download>{IS_MAINNET ? 'Download testnet APK' : 'Download APK'}</WrfButton>
          ) : (
            <WrfButton variant="primary" disabled>Download APK</WrfButton>
          )}
          <ExternalLink className="dl-link" href={LINKS.androidReleases}>Release notes</ExternalLink>
        </>
      ),
    },
    {
      id: 'desktop-app', platforms: ['linux', 'macos', 'windows'], icon: 'bi-window-desktop', title: 'WRFCoin Desktop',
      badge: <Badge status="info" label="Preview · coming soon" dot />,
      body: (
        <>
          <p className="dl-secondary">A desktop workbench for weather forecasting, local CPU/GPU verification, and exploring observations. This is separate from the <strong>Sync node</strong> installer above.</p>
          <PlatformRows rows={DESKTOP_PLATFORMS} />
          <p className="dl-req"><strong>Status</strong> No public installer or SHA-256 is published yet. Local Desktop runs do not earn WRF today.</p>
          <p className="dl-rel-note">Download buttons and checksums will appear here once a release is published in the manifest.</p>
        </>
      ),
      footer: (
        <>
          <WrfButton variant="primary" disabled>Coming soon</WrfButton>
          {IS_MAINNET
            ? <WrfButton variant="outline" component={Link} to="/mainnet">Launch status</WrfButton>
            : <WrfButton variant="outline" component="a" href={LINKS.quickstart} target="_blank" rel="noopener noreferrer">Read the quickstart</WrfButton>}
        </>
      ),
    },
    {
      id: 'cli-wallet', testnetArtifact: true, platforms: ['linux', 'macos', 'windows'], icon: 'bi-terminal', title: 'Command-line wallet',
      badge: <Badge status="neutral" label="Source only" dot className="dl-badge-purple" />,
      body: (
        <>
          <p className="dl-secondary">The <span className="dl-mono">wrfcoin</span> CLI for scripted sends, address inspection and node operators. Built with Rust from the core4 repository. On Windows, the node installer also installs it as <span className="dl-mono">wrfcoin.exe</span>; prebuilt Linux and macOS binaries are not published yet.</p>
          <p className="dl-req"><strong>Who needs this?</strong> Operators, scripts, and anyone who prefers a terminal over the web or Android wallet.</p>
          <h3 className="dl-sub">3-command quick-start</h3>
          <dl className="dl-quickstart" data-testid="cli-quickstart">
            {CLI_QUICKSTART_COMMANDS.map(({ label, command }) => (
              <div key={command}>
                <dt className="dl-small">{label}</dt>
                <dd><CommandLine text={command} label={`Copy: ${command}`} /></dd>
              </div>
            ))}
          </dl>
          <CommandLine text={CLI_BUILD_COMMAND} />
          {/* Testnet only, with the testnet's own ids and hash. Mainnet's settings and genesis hash are published at launch. */}
          <p className="dl-req"><strong>Needs</strong> a Rust toolchain. For the testnet, set <span className="dl-mono">WRFCOIN_CHAIN_ID={IS_MAINNET ? TESTNET_CHAIN_ID : (WRFCOIN_CHAIN_ID ?? '<published-chain-id>')}</span> and <span className="dl-mono">WRFCOIN_NETWORK_ID=testnet</span> before sending. Your testnet node should report this testnet genesis hash:</p>
          <CommandLine text={TESTNET_GENESIS_HASH} label="Copy the testnet genesis hash" />
          {IS_MAINNET && <p className="dl-req" data-testid="cli-mainnet-pending">Mainnet settings for the CLI and the mainnet genesis hash are published at launch; until then these instructions are for the testnet.</p>}
          {facts('cli-source', { verifyHint: { command: 'git rev-parse HEAD', text: 'confirm your checkout matches the source commit above before building' } })}
          {byId.has('cli-linux-x86_64') ? facts('cli-linux-x86_64') : null}
          <p className="dl-rel-note">Release hashes appear only when they are available in the manifest.</p>
        </>
      ),
      footer: (
        <>
          <WrfButton variant="outline" component="a" href={LINKS.cliGuide} target="_blank" rel="noopener noreferrer">CLI guide</WrfButton>
          <ExternalLink className="dl-link" href={LINKS.nodeSource}>Source on GitHub</ExternalLink>
        </>
      ),
    },
    {
      id: 'weather-stations', platforms: ['web', 'android'], icon: 'bi-thermometer-half', title: 'Weather stations',
      badge: <Badge status="active" label="No install" />,
      body: (
        <>
          <p className="dl-secondary">Put your station's readings on the chain and on the map. {stationApp ? 'Connect a home station from the website with your wallet, or use your phone with the Android app.' : 'Nothing to download: connect it from the website with your wallet.'}</p>
          <PlatformRows rows={stationPlatforms(stationApp)} />
          <p className="dl-req"><strong>Privacy</strong> Station locations are published at 0.1° only. {IS_MAINNET ? 'Stations that were on Testnet register again on Mainnet.' : 'Use the quickstart for current station setup guidance.'}</p>
        </>
      ),
      footer: <WrfButton variant="primary" component={Link} to={LINKS.connectStation}>Connect a station</WrfButton>,
    },
    {
      id: 'developers', platforms: ALL_PLATFORMS, icon: 'bi-code-slash', title: 'For developers',
      badge: <Badge status="neutral" label="Source" dot className="dl-badge-purple" />,
      body: (
        <>
          <p className="dl-secondary">{IS_MAINNET ? 'Build from the public repositories:' : 'Build on the testnet from the public repositories:'} the Rust node, the backend API, the website and the app.</p>
          <ul className="dl-links">
            {FEATURES.apiTry && <li><Link to="/try-the-api">Try the API in your browser</Link> <span className="dl-muted">public reads, no wallet needed</span></li>}
            <li><ExternalLink href={LINKS.apiReference}>Node API description</ExternalLink> <span className="dl-muted">OpenAPI file for the node's main routes</span></li>
            <li><ExternalLink href={LINKS.rustSdk}>Rust SDK</ExternalLink> <span className="dl-muted">generated from the backend portal's API description; it does not describe the testnet node's API</span></li>
            <li><span className="dl-strong">Prometheus metrics</span> <span className="dl-muted"><span className="dl-mono">GET /metrics</span> on your node</span></li>
            <li><ExternalLink href={LINKS.allRepos}>All repositories</ExternalLink> <span className="dl-muted">github.com/wrfcoin</span></li>
          </ul>
        </>
      ),
      footer: (
        <>
          <WrfButton variant="outline" component="a" href={LINKS.contributing} target="_blank" rel="noopener noreferrer">Contributing guide</WrfButton>
          <ExternalLink className="dl-link" href={LINKS.reportBug}>Report a Testnet bug (public)</ExternalLink>
        </>
      ),
    },
  ];

  const visible = cards.filter(card => platform === 'all' || card.platforms.includes(platform));
  const manifestText = manifest ? JSON.stringify(manifest, null, 2) : null;

  return (
    <div className="public-read-page dl-page" data-testid="public-downloads" style={themeVars}>
      <header className="dl-head">
        <h1>Downloads</h1>
        {IS_MAINNET ? (
          <p className="dl-lede" data-testid="downloads-mainnet-lede">
            There is no mainnet download yet. The node, phone app and command-line wallet below are for Testnet (chain 888)
            and do not connect to mainnet. On mainnet, use this website. <Link to="/mainnet">Launch status</Link>
          </p>
        ) : (
          <p className="dl-lede">Source and software availability for the WRFCoin testnet. Testnet WRF has no monetary value; the network may reset and no mainnet migration is promised.</p>
        )}
      </header>

      <div className="dl-chips" role="group" aria-label="Filter by platform">
        {PLATFORMS.map(p => (
          <button
            key={p.id}
            type="button"
            className={`dl-chip${platform === p.id ? ' dl-chip--on' : ''}`}
            aria-pressed={platform === p.id}
            onClick={() => setPlatform(p.id)}
          >
            {p.label}
          </button>
        ))}
      </div>

      <section className="dl-hero" aria-label="Start in the browser">
        <div className="dl-hero-text">
          <Badge status="active" label="No install" />
          <h2>Start in the browser</h2>
          <p className="dl-secondary">{IS_MAINNET
            ? 'The web wallet, map, explorer and station setup run on this site on any device.'
            : 'The web wallet, faucet, map, explorer and station onboarding run at wrfcoin.com on any device.'} Your keys stay in your browser&apos;s encrypted vault.</p>
        </div>
        <div className="dl-hero-actions">
          <WrfButton variant="primary" size="lg" component={Link} to={LINKS.webWallet}>Open the web wallet</WrfButton>
          {IS_MAINNET
            ? <WrfButton variant="outline" size="lg" component={Link} to="/mainnet">Launch status</WrfButton>
            : <WrfButton variant="outline" size="lg" component="a" href={LINKS.quickstart} target="_blank" rel="noopener noreferrer">Read the quickstart</WrfButton>}
        </div>
      </section>

      {state === 'error' ? (
        <WrfAlert severity="warning" role="alert" className="dl-alert dl-alert--top">
          The release manifest could not be read. Versions, hashes and download buttons stay unavailable until it loads again.
        </WrfAlert>
      ) : null}

      <p className="dl-count" role="status">
        {platform === 'all' ? `${cards.length} items` : `${visible.length} of ${cards.length} items for ${PLATFORMS.find(p => p.id === platform).label}`}
      </p>

      <div className="dl-grid">
        {visible.map(card => (
          <SoftwareCard key={card.id} id={card.id} testnetOnly={IS_MAINNET && Boolean(card.testnetArtifact)} platforms={card.platforms} icon={card.icon} title={card.title} badge={card.badge} footer={card.footer}>
            {card.body}
          </SoftwareCard>
        ))}
      </div>

      <WrfCard
        component="section"
        className="dl-verify"
        aria-label="Verify what you download"
        header={<><h2>Verify what you download</h2><Badge status="info" label="Also for your agents" /></>}
      >
        <div className="dl-verify-grid">
          <div>
            <h3>1 · Read the manifest</h3>
            <p className="dl-secondary">One machine-readable file lists every artifact, its version, size, SHA-256, source commit and download URL. Humans and agents check the same file.</p>
            <CommandLine text={`curl -s ${MANIFEST_URL}`} />
          </div>
          <div>
            <h3>2 · Compare the hash</h3>
            <p className="dl-secondary">To check one downloaded file, replace the quoted example filename with the exact name you downloaded and compare the full output with the published hash (or <a href={SHA256SUMS_PATH}>SHA256SUMS</a>):</p>
            <dl className="dl-verify-cmds" data-testid="verify-commands">
              {VERIFY_COMMANDS.map(({ os, command }) => (
                <div key={os}>
                  <dt className="dl-small">{os}</dt>
                  <dd><CommandLine text={command} label={`Copy the ${os} command`} nowrap /></dd>
                </div>
              ))}
            </dl>
            <p className="dl-rel-note">Use <span className="dl-mono">sha256sum -c SHA256SUMS</span> (Linux) or <span className="dl-mono">shasum -a 256 -c SHA256SUMS</span> (macOS) only when every file listed in <span className="dl-mono">SHA256SUMS</span> is in the same folder.</p>
          </div>
          <div>
            <h3>3 · Trust the source</h3>
            <p className="dl-secondary">Releases are served by this site or as GitHub Releases under the wrfcoin organization, each with its source commit. Check the join guide for the node build procedure. Mismatch or doubt: <span className="dl-mono">security@wrfcoin.com</span>.</p>
            <WrfButton variant="outline" size="sm" component={Link} to={LINKS.securityPolicy}>Security policy</WrfButton>
          </div>
        </div>
        <div className="dl-manifest">
          <div className="dl-manifest-head">
            <span className="dl-mono">manifest.json</span>
            <span className="dl-muted dl-small">served by this site at {DOWNLOADS_MANIFEST_PATH}; lists every artifact on this page</span>
            {manifestText ? <CopyButton value={manifestText} label="Copy the manifest" /> : null}
          </div>
          {state === 'loading' ? <p className="dl-rel-note dl-manifest-body" role="status">Reading the release manifest…</p> : null}
          {state === 'error' ? <p className="dl-rel-note dl-manifest-body">Unavailable right now.</p> : null}
          {manifestText ? <pre className="dl-mono" data-testid="manifest-json" tabIndex={0} aria-label="Release manifest">{manifestText}</pre> : null}
        </div>
      </WrfCard>

      <HardwareExpectations />
    </div>
  );
}
