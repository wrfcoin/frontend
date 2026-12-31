/** @jest-environment jsdom */
/**
 * frontend#574: the Downloads page renders every release fact from /downloads/manifest.json and never a
 * placeholder hash: an artifact is downloadable only when the manifest marks it published AND carries a
 * verifiable SHA-256 (file) or commit (git).
 */
import React from 'react';
import { jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { windowsReleaseCleared: realApproval } = await import('../../config/windowsRelease');
const approval = jest.fn(realApproval);
jest.unstable_mockModule('../../config/windowsRelease', () => ({ windowsReleaseCleared: approval }));
const { default: PublicDownloadsPage, PLATFORMS, TESTNET_GENESIS_HASH, VERIFY_COMMANDS, NODE_PLATFORMS, WINDOWS_NODE_ID, LINKS } = await import('../PublicDownloadsPage');
const { parseManifest, formatBytes, fileNameOf } = await import('../../services/downloadsManifest');

const HEX64 = /\b[0-9a-f]{64}\b/;
// The page's text without the one fixed hash it always shows (the testnet genesis hash), so the
// "no release hash until the manifest publishes one" checks still bite.
const releaseText = () => screen.getByTestId('public-downloads').textContent.replace(TESTNET_GENESIS_HASH, '');
const APK_SHA = 'd2c1b0a9f8e7d6c5b4a3928170605f4e3d2c1b0a9f8e7d6c5b4a3928170605f4';
const COMMIT = '0123456789abcdef0123456789abcdef01234567';

const UNPUBLISHED = {
  generated: '2026-10-19T04:20:00Z',
  release: null,
  artifacts: [
    { id: 'node-source', kind: 'git', repo: 'wrfcoin/core4', url: 'https://github.com/wrfcoin/core4', published: false },
    { id: 'android-apk', kind: 'file', url: null, size: null, sha256: null, published: false },
    { id: 'cli-source', kind: 'git', repo: 'wrfcoin/core4', url: 'https://github.com/wrfcoin/core4', published: false },
  ],
};

const PUBLISHED = {
  generated: '2026-10-22T12:00:00Z',
  release: 'testnet-r21',
  artifacts: [
    { id: 'node-source', kind: 'git', repo: 'wrfcoin/core4', url: 'https://github.com/wrfcoin/core4', tag: 'testnet-r21', commit: COMMIT, published: true },
    { id: 'android-apk', kind: 'file', url: 'https://github.com/wrfcoin/mobile/releases/download/testnet-r21/wrfcoin-testnet-r21.apk', size: 50532114, sha256: APK_SHA, signedBy: 'WRFCoin testnet release key', published: true },
  ],
};

let requested;
function mockManifest(body, status = 200) {
  requested = [];
  global.fetch = jest.fn(async input => {
    requested.push(String(input));
    if (body instanceof Error) throw body;
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  });
}

const mount = () => render(<MemoryRouter initialEntries={['/downloads']}><PublicDownloadsPage /></MemoryRouter>);
afterEach(() => { cleanup(); jest.restoreAllMocks(); approval.mockImplementation(realApproval); });

it('reads only the same-origin manifest and shows every artifact as not yet published, with no hash anywhere', async () => {
  mockManifest(UNPUBLISHED);
  mount();
  await screen.findByTestId('manifest-json');
  expect(requested).toEqual(['/downloads/manifest.json']);
  expect(screen.getByTestId('download-node-status')).toHaveTextContent('http://127.0.0.1:8556/dashboard');
  expect(screen.getByTestId('download-node-status')).not.toHaveTextContent('Not yet available');
  expect(screen.queryByRole('button', { name: 'Copy address' })).toBeNull();

  expect(screen.getAllByText('Not yet published').length).toBeGreaterThanOrEqual(3);
  expect(releaseText()).not.toMatch(HEX64);
  expect(screen.getByRole('button', { name: 'Download APK' })).toBeDisabled();
  expect(screen.queryByRole('link', { name: 'Download APK' })).toBeNull();
  expect(screen.getByText(/Until then/)).toBeInTheDocument();
  expect(screen.queryByTestId('android-activation-note')).toBeNull();
  expect(screen.queryByTestId('android-barometer-note')).toBeNull();
  expect(screen.queryByText('With the Android app')).toBeNull();
  // The verify section prints the manifest the page actually read.
  expect(screen.getByTestId('manifest-json').textContent).toContain('"published": false');
});

it('renders release, commit, file, size, SHA-256 and signer for a published artifact and enables the download', async () => {
  mockManifest(PUBLISHED);
  mount();
  const apk = await screen.findByTestId('release-android-apk');
  expect(apk).toHaveTextContent('testnet-r21');
  expect(apk).toHaveTextContent('wrfcoin-testnet-r21.apk · 48.2 MB');
  expect(apk).toHaveTextContent(APK_SHA);
  expect(apk).toHaveTextContent('WRFCoin testnet release key');
  expect(within(apk).getByRole('button', { name: 'Copy the SHA-256' })).toBeInTheDocument();

  const node = screen.getByTestId('release-node-source');
  expect(node).toHaveTextContent('0123456789…');
  expect(within(node).getByRole('button', { name: 'Copy the full commit' })).toBeInTheDocument();

  const download = screen.getByRole('link', { name: 'Download APK' });
  expect(download).toHaveAttribute('href', PUBLISHED.artifacts[1].url);
  expect(within(screen.getByTestId('download-android-app')).queryByText('Not yet published')).toBeNull();
  expect(within(screen.getByTestId('download-android-app')).getAllByText('Published')).toHaveLength(2);
  // The CLI entry is absent from this manifest: still "not yet published", never invented.
  expect(screen.getByTestId('release-cli-source')).toHaveTextContent('Not yet published');
  // Published: no "Until then" fallback; install and activation-wait notes instead.
  const card = screen.getByTestId('download-android-app');
  expect(within(card).queryByText(/Until then/)).toBeNull();
  expect(screen.getByTestId('android-install-note')).toHaveTextContent('recovery words');
  expect(screen.getByTestId('android-activation-note')).toHaveTextContent('Readings taken before activation are removed. Only readings taken after it can qualify for rewards.');
  const barometer = screen.getByTestId('android-barometer-note');
  expect(barometer).toHaveTextContent('Collecting needs a barometer and your permission. You can use the wallet on a phone without a barometer.');
  expect(barometer.compareDocumentPosition(screen.getByRole('link', { name: 'Download APK' })) & 4 /* FOLLOWING */).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/becomes a weather station|rewards start with/);
  expect(screen.getByText('With the Android app')).toBeInTheDocument();
});

it('treats a published flag without a verifiable hash or commit as not published', () => {
  const parsed = parseManifest({
    release: 'testnet-r21',
    artifacts: [
      { id: 'android-apk', kind: 'file', url: 'https://wrfcoin.com/downloads/y.apk', sha256: 'TBD', published: true },
      { id: 'cli-linux-x86_64', kind: 'file', url: 'https://wrfcoin.com/downloads/z.tar.gz', sha256: 'abc123', published: true },
      { id: 'node-source', kind: 'git', commit: '', published: true },
      { id: 'ok', kind: 'file', url: 'https://wrfcoin.com/downloads/ok.bin', size: 1536, sha256: APK_SHA.toUpperCase(), published: true },
      { id: 'same-origin', kind: 'file', url: '/downloads/same-origin.bin', size: 10, sha256: '1'.repeat(63) + '2', published: true },
      { id: 'js-url', kind: 'file', url: 'javascript:alert(1)', size: 10, sha256: APK_SHA, published: true },
      { id: 'data-url', kind: 'file', url: 'data:text/html,hi', size: 10, sha256: APK_SHA, published: true },
      { id: 'http-url', kind: 'file', url: 'http://wrfcoin.com/downloads/ok.bin', size: 10, sha256: APK_SHA, published: true },
      { id: 'evil-host', kind: 'file', url: 'https://evil.example/ok.bin', size: 10, sha256: APK_SHA, published: true },
      { id: 'evil-gh', kind: 'file', url: 'https://github.com/other/repo/releases/download/v1/x.bin', size: 10, sha256: APK_SHA, published: true },
      { id: 'traversal', kind: 'file', url: '/downloads/../secret', size: 10, sha256: APK_SHA, published: true },
      { id: 'userinfo', kind: 'file', url: 'https://user:pass@wrfcoin.com/downloads/ok.bin', size: 10, sha256: APK_SHA, published: true },
      { id: 'float-size', kind: 'file', url: 'https://wrfcoin.com/downloads/f.bin', size: 12.5, sha256: '3'.repeat(63) + '4', published: true },
      { id: 'unsafe-size', kind: 'file', url: 'https://wrfcoin.com/downloads/u.bin', size: Number.MAX_SAFE_INTEGER + 1, sha256: '5'.repeat(63) + '6', published: true },
      { id: 'dup', kind: 'file', published: false }, { id: 'dup', kind: 'file', published: false },
      { kind: 'file', published: true }, 'junk', null,
    ],
  });
  expect(parsed.release).toBe('testnet-r21');
  expect(parsed.artifacts.map(a => [a.id, a.published, a.sha256])).toEqual([
    ['android-apk', false, null],
    ['cli-linux-x86_64', false, null],
    ['node-source', false, null],
    ['ok', true, APK_SHA],
    ['same-origin', true, '1'.repeat(63) + '2'],
    ['js-url', false, null],
    ['data-url', false, null],
    ['http-url', false, null],
    ['evil-host', false, null],
    ['evil-gh', false, null],
    ['traversal', false, null],
    ['userinfo', false, null],
    ['float-size', true, '3'.repeat(63) + '4'],
    ['unsafe-size', true, '5'.repeat(63) + '6'],
    ['dup', false, null],
  ]);
  expect(parsed.artifacts.find(a => a.id === 'float-size').size).toBeNull();
  expect(parsed.artifacts.find(a => a.id === 'unsafe-size').size).toBeNull();
  expect(formatBytes(1536)).toBe('2 KB');
  expect(formatBytes(50532114)).toBe('48.2 MB');
  expect(formatBytes(null)).toBeNull();
  expect(fileNameOf('https://host/a/b/wrfcoin%20x.apk?x=1')).toBe('wrfcoin x.apk');
});

it('keeps downloads off and says so when the manifest cannot be read', async () => {
  mockManifest(new Error('offline'));
  mount();
  const alerts = await screen.findAllByRole('alert');
  expect(alerts.map(a => a.textContent).join(' ')).toContain('The release manifest could not be read');
  expect(screen.getAllByText('Release manifest unavailable').length).toBeGreaterThanOrEqual(2);
  expect(screen.getByRole('button', { name: 'Download APK' })).toBeDisabled();
  expect(releaseText()).not.toMatch(HEX64);
  expect(screen.queryByTestId('manifest-json')).toBeNull();
});

it('filters the cards by platform chip and keeps "All" as the default', async () => {
  mockManifest(UNPUBLISHED);
  mount();
  await screen.findByTestId('manifest-json');
  const group = screen.getByRole('group', { name: 'Filter by platform' });
  expect(within(group).getAllByRole('button')).toHaveLength(PLATFORMS.length);
  expect(within(group).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getAllByRole('article')).toHaveLength(7);

  fireEvent.click(within(group).getByRole('button', { name: 'Android' }));
  await waitFor(() => expect(screen.getAllByRole('article').map(a => a.getAttribute('aria-label'))).toEqual(['Android app', 'Weather stations', 'For developers']));
  expect(screen.getByText('3 of 7 items for Android')).toBeInTheDocument();

  fireEvent.click(within(group).getByRole('button', { name: 'Linux' }));
  await waitFor(() => expect(screen.getAllByRole('article').map(a => a.getAttribute('aria-label'))).toEqual(['Sync node', 'Node dashboard', 'WRFCoin Desktop', 'Command-line wallet', 'For developers']));
  fireEvent.click(within(group).getByRole('button', { name: 'All' }));
  await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(7));
});

it('links in-app destinations by router link and external ones with noopener', async () => {
  mockManifest(UNPUBLISHED);
  mount();
  await screen.findByTestId('manifest-json');
  expect(screen.getByRole('link', { name: 'Open the web wallet' })).toHaveAttribute('href', '/wallet');
  expect(screen.getByRole('link', { name: 'Connect a station' })).toHaveAttribute('href', '/onboarding#station');
  expect(screen.getByRole('link', { name: 'Security policy' })).toHaveAttribute('href', '/policies#security');
  const external = screen.getAllByRole('link').filter(a => /^https?:/.test(a.getAttribute('href') || ''));
  expect(external.length).toBeGreaterThan(5);
  for (const a of external) {
    expect(a).toHaveAttribute('rel', 'noopener noreferrer');
    expect(a.getAttribute('href')).toMatch(/^https:\/\/github\.com\/wrfcoin(\/|$)/);
  }
});

it('Copy always copies the whole command, however the box renders it', async () => {
  const writeText = jest.fn(async (_text) => undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  mockManifest(UNPUBLISHED);
  mount();
  await screen.findByTestId('manifest-json');
  const join = 'git clone https://github.com/wrfcoin/infra.git wrfcoin/infra && bash wrfcoin/infra/testnet/join.sh';
  fireEvent.click(screen.getAllByRole('button', { name: 'Copy command' })[0]);
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(join));
  // The command box wraps instead of clipping: no nowrap, no horizontal scroll container.
  const css = (await import('node:fs')).readFileSync(new URL('../PublicDownloadsPage.css', import.meta.url), 'utf8');
  const rule = css.match(/\.dl-cmd code \{[^}]*\}/)[0];
  expect(rule).toMatch(/white-space:\s*pre-wrap/);
  expect(rule).toMatch(/overflow-wrap:\s*anywhere/);
  expect(rule).not.toMatch(/nowrap/);
});

it('does not mark Windows as available until the manifest publishes it: a native download is coming, not WSL or Docker', async () => {
  mockManifest(UNPUBLISHED);
  mount();
  await screen.findByTestId('manifest-json');
  const node = screen.getByTestId('download-sync-node');
  expect(node.textContent).not.toMatch(/WSL2|Docker Desktop/);
  expect(within(node).queryByText('Available')).toBeNull();
  expect(within(node).getByText('Linux and macOS')).toBeInTheDocument();
  expect(NODE_PLATFORMS.find(r => r.os === 'Windows')).toEqual({ os: 'Windows', status: 'neutral', label: 'Not available yet' });
  expect(screen.getByTestId('windows-node-note')).toHaveTextContent('A native Windows download is coming: one file to run, no WSL and no Docker. It is not available yet.');
  // Linux and macOS rows are unchanged.
  expect(NODE_PLATFORMS.map(r => r.os)).toEqual(['Linux x86_64', 'macOS, Intel', 'macOS, Apple Silicon', 'Windows']);
});

it('renders each per-OS checksum command as its own one-line copyable code box with no trailing punctuation', async () => {
  const writeText = jest.fn(async () => undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  mockManifest(UNPUBLISHED);
  mount();
  await screen.findByTestId('manifest-json');
  const cmds = screen.getByTestId('verify-commands');
  const codes = [...cmds.querySelectorAll('code')].map(c => c.textContent);
  expect(codes).toEqual([
    'sha256sum "wrfcoin-app.apk"',
    'shasum -a 256 "wrfcoin-app.apk"',
    'Get-FileHash "wrfcoin-node-setup.exe" -Algorithm SHA256',
    'certutil -hashfile "wrfcoin-node-setup.exe" SHA256',
  ]);
  for (const box of cmds.querySelectorAll('.dl-cmd')) expect(box).toHaveClass('dl-cmd--nowrap');
  expect(cmds.textContent).not.toMatch(/SHA256\./);
  expect(screen.getByRole('link', { name: 'SHA256SUMS' })).toHaveAttribute('href', '/downloads/SHA256SUMS');
  expect(screen.getByTestId('public-downloads')).toHaveTextContent('only when every file listed in SHA256SUMS is in the same folder');
  fireEvent.click(within(cmds).getByRole('button', { name: 'Copy the Windows command' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('certutil -hashfile "wrfcoin-node-setup.exe" SHA256'));
  expect(VERIFY_COMMANDS.map(v => v.os)).toEqual(['Linux', 'macOS', 'Windows (PowerShell)', 'Windows']);
  // The nowrap modifier keeps the command on one line; the base rule still wraps long commands.
  const css = (await import('node:fs')).readFileSync(new URL('../PublicDownloadsPage.css', import.meta.url), 'utf8');
  const rule = css.match(/\.dl-cmd--nowrap code \{[^}]*\}/)[0];
  expect(rule).toMatch(/white-space:\s*pre;/);
  expect(rule).toMatch(/overflow-x:\s*auto/);
});

it('shows the real testnet genesis hash on the command-line wallet card, never a placeholder', async () => {
  mockManifest(UNPUBLISHED);
  mount();
  await screen.findByTestId('manifest-json');
  expect(TESTNET_GENESIS_HASH).toBe('553a3758386d9631037d7469686acb4a121ced81dcf5cde256e2d05667c5f332');
  const cli = screen.getByTestId('download-cli-wallet');
  expect(cli).toHaveTextContent(TESTNET_GENESIS_HASH);
  expect(cli).toHaveTextContent('Who needs this?');
  expect(within(cli).getByTestId('cli-quickstart')).toHaveTextContent('wrfcoin chain info --json');
  expect(within(cli).getByTestId('cli-quickstart')).toHaveTextContent('wrfcoin wallet new-address --json');
  expect(within(cli).getByTestId('cli-quickstart')).toHaveTextContent('wrfcoin wallet balance --json');
  const desktop = screen.getByTestId('download-desktop-app');
  expect(desktop).toHaveTextContent('Preview · coming soon');
  expect(desktop).toHaveTextContent('separate from the Sync node');
  expect(desktop).toHaveTextContent('do not earn WRF today');
  expect(within(desktop).getByRole('button', { name: 'Coming soon' })).toBeDisabled();
  expect(within(desktop).getByRole('link', { name: 'Read the quickstart' })).toHaveAttribute('href', LINKS.quickstart);
  expect(within(desktop).queryByRole('link', { name: 'Launch status' })).toBeNull();
  expect(screen.getByTestId('download-node-status')).toHaveTextContent('normally refreshes every ten seconds while the page is visible');
  expect(cli).not.toHaveTextContent('compare with the manifest entry for your platform');
  expect(within(cli).getByRole('button', { name: 'Copy the testnet genesis hash' })).toBeInTheDocument();
  expect(screen.getByTestId('public-downloads').textContent).not.toMatch(/placeholder|genesis-hash>|<888/i);
});

// The real manifest this site serves (public/downloads/manifest.json): the Windows installer is the one
// published file. The core4 source is public (published: true) but names no release tag or commit yet,
// so the parser still shows no verifiable source release; every other entry stays unpublished.
const fs = await import('node:fs');
const APK_SHIPPED_SHA = '238df5984bd6ecc1977a2b56602b31fa1fbb2f22448aea84c00e57ba15e63177';
const APK_SHIPPED_URL = 'https://wrfcoin.com/downloads/wrfcoin-0.2.0-10-a2f3fb6f9c83.apk';
const APK_SIGNER_CERT = 'dbd87b38345d8fe967e3e9db112cbfc354ae554de73e01b457799460e59f3578';
const APK_SIGNED_BY = `WRFCoin release key (certificate SHA-256 ${APK_SIGNER_CERT})`;
const SHIPPED = JSON.parse(fs.readFileSync(new URL('../../../public/downloads/manifest.json', import.meta.url), 'utf8'));
const WIN_URL = 'https://github.com/wrfcoin/core4/releases/download/v888-windows-preview-14/wrfcoin-node-0.14.0-g788d5b05-windows-x86_64-setup.exe';
const WIN_SHA = 'abd3f1bd4b9059c9144304053d5758182016f646b8fca8ab5fd630d0af7bc358';

// The public core4 source revision. Keep it equal to the source pins in wrfcoin/infra.
const CORE4_SOURCE_PIN = '788d5b05ab184b308893d7dda5541b46990fdc8d';

it('ships a manifest whose verifiable published files are the Windows node installer and the signed Android APK', () => {
  expect(Number.isNaN(Date.parse(SHIPPED.generated))).toBe(false);
  const win = SHIPPED.artifacts.find(a => a.id === WINDOWS_NODE_ID);
  expect(win).toEqual({
    id: 'node-windows-x86_64', kind: 'file', repo: 'wrfcoin/core4', url: WIN_URL, size: 14714477, sha256: WIN_SHA,
    tag: 'v888-windows-preview-14', commit: '788d5b05ab184b308893d7dda5541b46990fdc8d', signedBy: null, published: true,
  });
  // The tag and commit in the URL agree with the entry.
  expect(win.url).toContain(`/download/${win.tag}/`);
  expect(win.url).toContain(`-g${win.commit.slice(0, 8)}-`);
  expect(SHIPPED.artifacts.filter(a => a.published === true).map(a => a.id)).toEqual(['node-source', 'android-apk', 'cli-source', WINDOWS_NODE_ID]);
  // The release APK: served by this site, named by its version and source commit, signed by the release key.
  const apk = SHIPPED.artifacts.find(a => a.id === 'android-apk');
  expect(apk).toEqual({
    id: 'android-apk', kind: 'file', repo: 'wrfcoin/mobile', url: APK_SHIPPED_URL, size: 81654174, sha256: APK_SHIPPED_SHA,
    commit: 'a2f3fb6f9c83c6e2ae598cd1388567bf4636cabf', signedBy: APK_SIGNED_BY, published: true,
  });
  expect(apk.url).toContain(`-${apk.commit.slice(0, 12)}.apk`);
  // A plain file name: no '+' (some clients send it as a space or %2B), so every link spelling reaches the file.
  expect(apk.url.split('/').pop()).toMatch(/^[A-Za-z0-9._-]+$/);
  // Both source rows must name the same commit, the current release.
  for (const id of ['node-source', 'cli-source']) {
    expect(SHIPPED.artifacts.find(a => a.id === id)).toMatchObject({ kind: 'git', repo: 'wrfcoin/core4', url: 'https://github.com/wrfcoin/core4', tag: null, commit: CORE4_SOURCE_PIN });
  }
  const parsed = parseManifest(SHIPPED);
  // Source rows are published as a tag + commit (frontend#37); only the installer is a file with a hash.
  expect(parsed.artifacts.filter(a => a.published).map(a => [a.id, a.sha256])).toEqual([['node-source', null], ['android-apk', APK_SHIPPED_SHA], ['cli-source', null], [WINDOWS_NODE_ID, WIN_SHA]]);
});

it('offers the current Windows preview from the manifest: link, size, SHA-256 next to it, check, run, use, unsigned note', async () => {
  const writeText = jest.fn(async () => undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  mockManifest(SHIPPED);
  mount();
  await screen.findByTestId('manifest-json');
  const win = screen.getByTestId('windows-node');
  const node = screen.getByTestId('download-sync-node');
  expect(within(node).getByText('Linux, macOS · Windows preview')).toBeInTheDocument();
  expect(within(node).getByText('Preview download')).toBeInTheDocument();
  expect(within(node).queryByText('Not available yet')).toBeNull();
  expect(screen.queryByTestId('windows-node-note')).toBeNull();

  const download = within(win).getByRole('link', { name: 'Download for Windows (14.0 MB)' });
  expect(download).toHaveAttribute('href', WIN_URL);
  expect(download).toHaveAttribute('rel', 'noopener noreferrer');
  const facts = within(win).getByTestId(`release-${WINDOWS_NODE_ID}`);
  expect(facts).toHaveTextContent('wrfcoin-node-0.14.0-g788d5b05-windows-x86_64-setup.exe · 14.0 MB');
  expect(facts).toHaveTextContent(WIN_SHA);
  expect(facts).toHaveTextContent('v888-windows-preview-14');
  expect(facts).toHaveTextContent('788d5b05ab…');
  // The hash sits in the same step as the download button.
  expect(download.closest('li')).toContainElement(facts);

  const steps = within(win).getAllByRole('listitem');
  expect(steps.map(li => li.querySelector('.dl-step-title').textContent)).toEqual([
    'Download the installer', 'Check the file before you run it', 'Run the setup',
  ]);
  const check = 'certutil -hashfile wrfcoin-node-0.14.0-g788d5b05-windows-x86_64-setup.exe SHA256';
  expect(steps[1].querySelector('code').textContent).toBe(check);
  fireEvent.click(within(steps[1]).getByRole('button', { name: 'Copy the Windows check command' }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(check));
  expect(steps[1]).toHaveTextContent('must match the SHA-256 above');

  const join = screen.getByTestId('windows-node-join');
  expect(join).toHaveTextContent('The Windows node defaults to API 8556 and P2P 9000.');
  expect(win).toHaveTextContent('Update in place without uninstalling.');
  expect(join).toHaveTextContent('testnet chain 888');
  expect(join).toHaveTextContent('seed.wrfcoin.com');
  expect(join).toHaveTextContent('at least one peer');
  expect(join).toHaveTextContent('block height');
  expect(join).toHaveTextContent('P2P 9000');
  expect(join).toHaveTextContent('P2P 9010');
  expect(join).toHaveTextContent('http://127.0.0.1:8566/dashboard');
  expect(within(join).getByRole('link', { name: /Windows testnet walkthrough/ })).toHaveAttribute('href',
    'https://github.com/wrfcoin/frontend/blob/main/docs/windows-testnet-join.md');
  expect(screen.getByTestId('windows-node-use')).toHaveTextContent('WRFCoin Node starts the node in the background and opens its dashboard at http://127.0.0.1:8556/dashboard. Stop WRFCoin Node stops it.');
  expect(screen.getByTestId('windows-node-use')).toHaveTextContent('%LOCALAPPDATA%\\WRFCoin');
  expect(screen.getByTestId('windows-node-unsigned')).toHaveTextContent('testnet preview and the installer is not code-signed yet');
  expect(screen.getByTestId('windows-node-unsigned')).toHaveTextContent('If the hash matched, choose More info, then Run anyway.');
  expect(screen.getByTestId('windows-node-unsigned')).toHaveTextContent('Microsoft Defender may flag it');
  expect(screen.getByTestId('windows-node-unsigned')).toHaveTextContent('If Defender quarantines it, leave it there: do not add an antivirus exclusion or turn Defender off.');
  expect(screen.getByTestId('windows-node-unsigned')).toHaveTextContent('Update Defender, download again and check the hash. If it is still flagged, wait for a newer build and tell us on the public Testnet tracker.');
  expect(within(screen.getByTestId('windows-node-unsigned')).getByRole('link', { name: 'tell us' })).toHaveAttribute('href', LINKS.reportBug);
  expect(screen.getByTestId('windows-node-unsigned')).toHaveTextContent(/public Testnet tracker/);
  expect(within(win).getByRole('link', { name: /Windows node guide/ })).toHaveAttribute('href', LINKS.windowsGuide);
  expect(win.textContent).not.toMatch(/WSL2|Docker Desktop/);

  // The signed APK is published: a real download link next to its hash and signer.
  expect(screen.getByRole('link', { name: 'Download APK' })).toHaveAttribute('href', APK_SHIPPED_URL);
  expect(screen.getByTestId('release-android-apk')).toHaveTextContent(APK_SHIPPED_SHA);
  expect(screen.getByTestId('release-android-apk')).toHaveTextContent(APK_SIGNED_BY);
  // The source rows name the reviewed public commit for the current feature schedule.
  expect(screen.getByTestId('release-node-source')).toHaveTextContent(`Source commit${CORE4_SOURCE_PIN.slice(0, 10)}…`);
  expect(screen.getByTestId('release-cli-source')).toHaveTextContent(`Source commit${CORE4_SOURCE_PIN.slice(0, 10)}…`);
  // The Windows filter still shows the sync node.
  fireEvent.click(screen.getByRole('button', { name: 'Windows' }));
  await waitFor(() => expect(screen.getAllByRole('article').map(a => a.getAttribute('aria-label'))).toContain('Sync node'));
});

it('never shows a Windows hash or download from a published flag without a well-formed hash, or before the manifest loads', async () => {
  const bad = { ...SHIPPED, artifacts: SHIPPED.artifacts.map(a => (a.id === WINDOWS_NODE_ID ? { ...a, sha256: 'TBD' } : a)) };
  mockManifest(bad);
  mount();
  await screen.findByTestId('manifest-json');
  expect(screen.getByTestId('windows-node-note')).toHaveTextContent('It is not available yet.');
  expect(screen.queryByRole('link', { name: /Download for Windows/ })).toBeNull();
  expect(within(screen.getByTestId('download-sync-node')).getByText('Linux and macOS')).toBeInTheDocument();
  expect(releaseText().replaceAll(APK_SHIPPED_SHA, '').replaceAll(APK_SIGNER_CERT, '')).not.toMatch(HEX64);
  expect(releaseText()).not.toContain(WIN_SHA);
  cleanup();

  mockManifest(new Error('offline'));
  mount();
  await screen.findAllByRole('alert');
  expect(within(screen.getByTestId('windows-node')).getByText('Release manifest unavailable')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /Download for Windows/ })).toBeNull();
});

it('says the installers are unsigned and SignPath will review again, never that signing is provided', async () => {
  mockManifest(SHIPPED);
  mount();
  await screen.findByTestId('manifest-json');
  const pending = screen.getByTestId('windows-node-signing-pending');
  expect(within(screen.getByTestId('windows-node')).getByTestId('windows-node-signing-pending')).toBe(pending);
  expect(pending).toHaveTextContent('The Windows installers are unsigned for now. SignPath Foundation, which offers free code signing for open-source projects, will review us again once the project has more users. You can compare the file identity against SHA256SUMS.');
  expect(within(pending).getByRole('link', { name: 'SignPath Foundation' })).toHaveAttribute('href', LINKS.signPath);
  expect(LINKS.signPath).toBe('https://signpath.org');
  expect(within(pending).getByRole('link', { name: 'SignPath Foundation' })).toHaveAttribute('rel', 'noopener noreferrer');
  const page = screen.getByTestId('public-downloads').textContent;
  expect(page).not.toMatch(/Free code signing provided by/i);
  expect(page).not.toMatch(/signed by SignPath|SignPath (has )?accepted|code signing provided/i);
});

const withWindows = change => ({ ...SHIPPED, artifacts: SHIPPED.artifacts.map(a => (a.id === WINDOWS_NODE_ID ? { ...a, ...change } : a)) });

it('approves exactly the file this site lists', () => {
  const win = SHIPPED.artifacts.find(a => a.id === WINDOWS_NODE_ID);
  expect(realApproval(win)).toBe(true);
  expect(realApproval({ ...win, published: false })).toBe(false);
  expect(realApproval(undefined)).toBe(false);
});

it.each([
  ['sha256', { sha256: `0${WIN_SHA.slice(1)}` }],
  ['commit', { commit: COMMIT, url: WIN_URL.replace('-g788d5b05-', `-g${COMMIT.slice(0, 8)}-`) }],
  ['url', { tag: 'v888-windows-preview-15', url: WIN_URL.replace('preview-14', 'preview-15') }],
  ['version under same tag', { url: WIN_URL.replace('0.14.0', '0.15.0') }],
])('does not offer a Windows installer whose %s differs from the approved one, even when it is published', async (_field, change) => {
  mockManifest(withWindows(change));
  mount();
  await screen.findByTestId('manifest-json');
  const area = screen.getByTestId('windows-node');
  expect(area).toHaveTextContent('Windows downloads paused');
  expect(area).toHaveTextContent('Keep protection enabled');
  expect(area.textContent).not.toMatch(/run anyway|download again|false alarm/i);
  expect(screen.queryByRole('link', { name: /Download (testnet node )?for Windows/ })).toBeNull();
  expect(document.querySelector('a[href$=".exe"]')).toBeNull();
  expect(screen.getByRole('link', { name: 'Download APK' })).toHaveAttribute('href', APK_SHIPPED_URL);
});

it.each([
  ['commit', { commit: COMMIT }],
  ['url', { url: WIN_URL.replace('preview-14', 'preview-15') }],
])('demotes a Windows installer whose %s is inconsistent with its filename or tag', async (_field, change) => {
  mockManifest(withWindows(change));
  mount();
  await screen.findByTestId('manifest-json');
  expect(screen.getByTestId('windows-node-note')).toHaveTextContent('It is not available yet.');
  expect(screen.queryByRole('link', { name: /Download (testnet node )?for Windows/ })).toBeNull();
  expect(document.querySelector('a[href$=".exe"]')).toBeNull();
  expect(releaseText()).not.toContain(WIN_SHA);
});

it('describes the developer links as core4 does: the node API file, and an SDK that is not for the testnet node', async () => {
  mockManifest(SHIPPED);
  mount();
  const card = await screen.findByTestId('download-developers');
  expect(within(card).getByRole('link', { name: /Node API description/ })).toHaveAttribute('href',
    'https://github.com/wrfcoin/core4/blob/main/docs/api/launch-api.openapi.yaml');
  expect(within(card).getByRole('link', { name: /Rust SDK/ }).closest('li')).toHaveTextContent(
    'generated from the backend portal\'s API description; it does not describe the testnet node\'s API');
  expect(card).not.toHaveTextContent(/generated from the node's types|Rust node and SDK|node and backend routes/);
});
