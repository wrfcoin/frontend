#!/usr/bin/env node
// Builds the public site twice, for testnet (888) and for mainnet (111), and opens the built files in Chromium
// at phone and desktop width, with populated stub APIs and with every API down. Each page is checked as a whole:
// heading, network label, next step, page metadata, web manifest, and which network the site signs for and links to.
// The rules are in built-networks-rules.mjs. Nothing leaves this machine: other origins are refused.
//
//   npm run test:built-networks
//   npm run test:built-networks -- --profile mainnet          # one network
//   npm run test:built-networks -- --dist /tmp/built          # keep the builds there; --no-build reuses them
//   npm run test:built-networks -- --shots ./shots --theme light   # also save a screenshot of each page
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { buildFixtures, installRoutes } from './fixtures.mjs';
import { PROOF_COMMIT } from './plan.mjs';
import { PROFILES, pageProblems, staticProblems, stepProblems } from './built-networks-rules.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const opt = (name, fallback = '') => { const i = args.indexOf(name); return i === -1 ? fallback : args[i + 1]; };
const shots = opt('--shots');
const theme = opt('--theme', 'dark');
const profiles = opt('--profile') ? [opt('--profile')] : Object.keys(PROFILES);
const keepDist = opt('--dist');
const distRoot = keepDist ? path.resolve(keepDist) : fs.mkdtempSync(path.join(os.tmpdir(), 'built-networks-'));
const WIDTHS = [{ name: '390', width: 390, height: 850 }, { name: '1366', width: 1366, height: 850 }];
const PAGES = ['/policies', '/terms', '/privacy', '/api-terms', '/security', '/', '/onboarding', '/onboarding#wallet', '/onboarding#station', '/earn', '/connect-station', '/wallet', '/wallet#passkey', '/wallet/passkey', '/wallet/passkey/bond-payout', '/downloads', '/mainnet', '/map',
  '/explore', '/search', '/nodes', '/status', '/forecasters', '/competitions', '/challenges', '/duels',
  '/governance/public', '/weather/forecast', '/forecast/new', '/forecast-check', '/forecast-skill', '/coverage', '/faucet/bond-grants'];
// With the API down, the leaderboard is not served (it needs the capabilities answer) and a proof card is only a notice.
const HEALTHY_ONLY = ['/leaderboard/contributors', `/proof/${PROOF_COMMIT}`];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

function build(name, outDir) {
  const p = PROFILES[name];
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('VITE_')));
  const r = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', outDir, '--emptyOutDir', '--logLevel', 'error'], {
    cwd: ROOT, stdio: 'inherit',
    env: { ...env, NODE_ENV: 'production', VITE_WRFCOIN_NETWORK_ID: p.networkId, VITE_WRFCOIN_CHAIN_ID: p.chainId, VITE_OTHER_NETWORK_URL: p.otherUrl,
      // Each QA build gets a distinct synthetic block-one pin.
      VITE_WRFCOIN_GENESIS_HASH: (p.chainId === '111' ? 'ab' : 'cd').repeat(32),
      // The same switches as the released site. The web release kit's build arguments decide those: when a
      // release turns a switch on or off, change it here too. A switch that is not named here is off.
      VITE_ENABLE_MULTI_WALLET: 'true', VITE_ENABLE_PASSKEY_STATION_OWNER: 'true',
      VITE_ENABLE_PASSKEY_BOND_PAYOUT: 'true', VITE_ENABLE_ADVISORY_VOTING: 'true',
      VITE_ENABLE_BOND_GUIDE: 'true', VITE_ENABLE_MY_STATIONS: 'true',
      VITE_ENABLE_CHAIN_PROTECTIONS: 'true', VITE_ENABLE_STATUS_PAGE: 'true',
      VITE_PUBLIC_READONLY_PATHS: 'true', VITE_ENABLE_PASSKEY_WALLET: 'true', VITE_FAUCET_OPEN: 'true', VITE_WALLET_AUTH_ORIGIN: p.origin },
  });
  if (r.status !== 0) throw new Error(`the ${name} build failed`);
}

/** Serves the built files to the site's address, with the site's own fallback: a path that is not a file is the app. */
async function serveBuilt(page, name) {
  const dir = path.join(distRoot, name);
  await page.route(url => url.origin === PROFILES[name].origin, route => {
    let file = path.join(dir, path.normalize(decodeURIComponent(new URL(route.request().url()).pathname)));
    if (!file.startsWith(dir + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dir, 'index.html');
    return route.fulfill({ status: 200, contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
  });
}

async function open(page, url) {
  await page.goto(url, { waitUntil: 'load' });
  await page.locator('h1').first().waitFor({ timeout: 20_000 }).catch(() => undefined);
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
  await page.waitForTimeout(300);
}

const collect = page => page.evaluate(() => {
  const own = window.location.origin;
  const other = document.querySelector('[data-testid="network-other"]');
  const content = document.querySelector('.page-content') ?? document.querySelector('main');
  return {
    h1: document.querySelector('h1')?.textContent.trim() ?? null,
    text: (content?.textContent ?? '').replace(/\s+/g, ' ').trim(),
    // Blocks a page marks as being about the testnet, for example "existing testnet downloads".
    notes: [...document.querySelectorAll('[data-network-note="testnet"]')].map(e => e.textContent.replace(/\s+/g, ' ').trim()),
    networkLabel: document.querySelector('[data-testid="network-current"]')?.textContent.trim() ?? null,
    switchLink: other ? { text: other.textContent.trim(), href: other.getAttribute('href') } : null,
    testnetBanner: Boolean(document.querySelector('[aria-label="Testnet expectations"], [data-testid="testnet-chip"]')),
    externalLinks: [...document.querySelectorAll('a[href]')].filter(a => a.origin !== own).map(a => ({ text: a.textContent.trim(), href: a.href })),
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
  };
});
const steps = page => page.locator('.MuiStepLabel-label').evaluateAll(els => els.map(e => e.childNodes[0].textContent.trim()));

/** Makes a phrase wallet, signs in to the stub API with this build's chain id, then walks to the station step. */
async function joinJourney(page, profile, base, problems) {
  await open(page, `${base}/onboarding#wallet`);
  problems.push(...stepProblems(profile, 'onboarding', await steps(page)));
  // The testnet setup can put recovery words behind a disclosure. On
  // mainnet the words form can already be open.
  const toggle = page.getByTestId('onboarding-phrase-toggle');
  if (await toggle.isVisible() && await toggle.getAttribute('aria-expanded') === 'false') {
    await toggle.click();
  }
  await page.getByRole('button', { name: 'Create New Wallet' }).click();
  await page.getByLabel('Browser password', { exact: true }).fill('qa-password-123');
  await page.getByLabel('Confirm browser password', { exact: true }).fill('qa-password-123');
  await page.getByRole('button', { name: 'Generate Recovery Words' }).click();
  const list = page.getByRole('list', { name: 'Recovery words' });
  await list.waitFor();
  const words = await list.getByRole('listitem').allTextContents();
  if (![12, 24].includes(words.length)) throw new Error('unexpected recovery word count');
  await page.getByRole('button', { name: 'I have written down my words' }).click();
  await page.getByLabel('Verify your backup').fill(words.join(' '));
  await page.getByLabel(/stored my recovery words/).check();
  const login = page.waitForRequest(r => r.url().endsWith('/api/auth/wallet-login') && r.method() === 'POST', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Save and Connect Wallet' }).click();
  // The stub challenge names this build's chain id and network id, and the wallet signs no other: a sign-in
  // request at all means the build signs for its own chain.
  await login.catch(() => problems.push(`the wallet did not sign in for chain ${profile.chainId}`));
  const next = profile.networkId === 'mainnet' ? 'Hardware Wallet (Optional)' : 'Fund Your Wallet';
  await page.getByRole('heading', { name: next }).waitFor({ timeout: 10_000 })
    .catch(() => problems.push(`/onboarding#wallet: after the wallet step the next step is not "${next}"`));

  await page.evaluate(() => { window.history.pushState({}, '', '/onboarding#station'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await page.getByRole('button', { name: 'Use this wallet' }).click();
  problems.push(...stepProblems(profile, 'station', await steps(page)));
  const active = await page.locator('.MuiStepLabel-label.Mui-active').first().textContent();
  const wantActive = profile.networkId === 'mainnet' ? 'Station' : 'Fund';
  if (!active.startsWith(wantActive)) problems.push(`/onboarding#station: a phrase wallet goes to "${active}", not "${wantActive}"`);
}

const pagesFor = api => (api === 'healthy' ? [...PAGES, ...HEALTHY_ONLY] : PAGES);

/** Opens every page of one built site at one width, with the stub APIs answering or down; returns the problems. */
async function checkPages(name, size, api) {
  const profile = PROFILES[name];
  const base = profile.origin;
  const problems = [];
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, serviceWorkers: 'block' });
  try {
    await context.addInitScript(mode => window.localStorage.setItem('wrfcoin-theme-mode', mode), theme);
    const page = await context.newPage();
    const errors = []; const apiCalls = [];
    page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
    page.on('request', r => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/')) apiCalls.push(u.pathname); });
    // Registered first, so later handlers win: refuse everything, then the built files, then the stub APIs.
    await page.route(() => true, route => route.abort());
    await serveBuilt(page, name);
    if (api === 'healthy') await installRoutes(page, buildFixtures({ origin: base, host: new URL(base).host, chainId: profile.chainId, networkId: profile.networkId }), { manifest: 'shipped' });
    else await page.route(url => url.pathname.startsWith('/api/'), route => route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"unavailable"}' }));
    for (const route of pagesFor(api)) {
      errors.length = 0; apiCalls.length = 0;
      await open(page, `${base}${route}`);
      problems.push(...pageProblems(profile, { path: route, ...(await collect(page)), pageErrors: errors, apiCalls }));
      if (shots) {
        fs.mkdirSync(shots, { recursive: true });
        const file = `${name}-${route === '/' ? 'home' : route.slice(1).replace(/\//g, '-').slice(0, 40)}-${size.name}-${api}-${theme}.png`;
        // A tall window shows the whole page with the header once, at the top.
        await page.setViewportSize({ width: size.width, height: size.width < 600 ? 3600 : 2000 });
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(shots, file) });
        await page.setViewportSize({ width: size.width, height: size.height });
      }
    }
    if (api === 'healthy') await joinJourney(page, profile, base, problems).catch(e => problems.push(`joining with a phrase wallet: ${String(e).split('\n')[0]}`));
  } finally { await context.close(); }
  return problems;
}

let failed = 0;
const browser = await chromium.launch({ executablePath: process.env.VISUAL_QA_CHROME || undefined });
try {
  for (const name of profiles) {
    const profile = PROFILES[name];
    const outDir = path.join(distRoot, name);
    if (!args.includes('--no-build')) build(name, outDir);
    const report = (title, problems) => {
      failed += problems.length;
      console.log(`${problems.length ? 'FAIL' : ' ok '} ${title}`);
      for (const problem of problems) console.log(`       ${problem}`);
    };
    report(`${name}: page metadata and web manifest`, staticProblems(profile, {
      html: fs.readFileSync(path.join(outDir, 'index.html'), 'utf8'),
      manifest: JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.webmanifest'), 'utf8')),
      exists: p => fs.existsSync(path.join(outDir, p)),
    }));

    // The four combinations run side by side; results are printed in a fixed order.
    const runs = WIDTHS.flatMap(size => ['healthy', 'unavailable'].map(api => ({ size, api })));
    const results = await Promise.all(runs.map(run => checkPages(name, run.size, run.api)));
    runs.forEach(({ size, api }, i) => report(`${name}: ${pagesFor(api).length} pages at ${size.name} px, ${api} APIs`, results[i]));
  }
} finally {
  await browser.close();
  if (!keepDist) fs.rmSync(distRoot, { recursive: true, force: true });
}
console.log(failed ? `${failed} problem(s)` : 'Both builds name their own network everywhere.');
process.exit(failed ? 1 : 0);
