#!/usr/bin/env node
// Visual QA of the public website: every public route at 1440 and 390 (normal
// and tall viewport), plus the interactive states (forecast filled, banner
// dismissed, downloads with the shipped manifest, wallet unlocked after the real
// web-wallet setup, Send reviewed), against a local Vite build of THIS checkout
// with the backend replaced by fixtures. Never the live site.
//
//   npm run qa:visual                       # starts Vite on 127.0.0.1:5199, captures, stops it
//   npm run qa:visual -- --out ./some/dir   # output directory (default visual-qa-output/<timestamp>)
//   npm run qa:visual -- --base http://127.0.0.1:5173   # use a server you started yourself
//   npm run qa:visual -- --only home,map,wallet-unlocked --viewport phone-390
//   npm run qa:visual -- --theme light          # one theme (default both: dark, then light as *-light.png)
//
// Output: PNGs, report.json (per capture: title, h1, error boundary, banner/chip,
// horizontal overflow, page errors), index.html (contact sheet). Exit code 1 when
// any capture shows an error boundary, a page error, horizontal overflow or the
// loading splash.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { headingProblem, ROUTES, routesFor, SCENARIOS, VIEWPORTS } from './plan.mjs';
import { axeLine, axeProblems, axeSummary, axeTotals } from './axe-summary.mjs';
import { ARCHIVE_STATION, buildFixtures, installRoutes } from './fixtures.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i === -1 ? fallback : args[i + 1]; };
const PORT = Number(process.env.VISUAL_QA_PORT || 5199);
const base = (opt('--base', '') || `http://127.0.0.1:${PORT}`).replace(/\/$/, '');
const startServer = !opt('--base', '');
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const outDir = path.resolve(ROOT, opt('--out', path.join('visual-qa-output', stamp)));
const only = (opt('--only', '') || '').split(',').filter(Boolean);
const viewportFilter = (opt('--viewport', '') || '').split(',').filter(Boolean);
const tallToo = !args.includes('--no-tall');
const auditA11y = args.includes('--axe');
// The site defaults to dark and ignores prefers-color-scheme; the header toggle stores the choice
// under this key, so a theme is selected the way a returning visitor's browser would select it.
const THEME_STORAGE_KEY = 'wrfcoin-theme-mode';
const themeArg = opt('--theme', 'both');
if (!['dark', 'light', 'both'].includes(themeArg)) throw new Error(`--theme must be dark, light or both, not ${themeArg}`);
const themes = themeArg === 'both' ? ['dark', 'light'] : [themeArg];
const axeRules = opt('--axe-rules', '').split(',').filter(Boolean);
if (auditA11y && !['127.0.0.1', 'localhost', '[::1]'].includes(new URL(base).hostname)) throw new Error('Accessibility audit requires a loopback server');
const want = name => only.length === 0 || only.includes(name);

fs.mkdirSync(outDir, { recursive: true });
const origin = new URL(base).origin;
const host = new URL(base).host;

// ---- dev server ------------------------------------------------------------
async function waitForServer(url, ms = 120_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try { const r = await fetch(url); if (r.ok) return; } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 1000));
  }
  throw new Error(`dev server did not answer at ${url} within ${ms / 1000}s`);
}
let stopping = false;
async function portAnswers(url) {
  try { await fetch(url); return true; } catch { return false; }
}
function startVite() {
  const log = fs.createWriteStream(path.join(outDir, 'vite.log'));
  // Run Vite's own entry point (not through npx) so killing the child stops the server itself.
  const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(process.execPath, [viteBin, '--config', 'scripts/visual-qa/vite.config.mjs'], {
    cwd: ROOT,
    env: {
      ...process.env,
      VISUAL_QA_PORT: String(PORT),
      VITE_PUBLIC_READONLY_PATHS: 'true',
      VITE_WRFCOIN_CHAIN_ID: process.env.VITE_WRFCOIN_CHAIN_ID || '888',
      VITE_WRFCOIN_NETWORK_ID: process.env.VITE_WRFCOIN_NETWORK_ID || 'testnet',
      // The wallet refuses to sign a login challenge unless the auth origin is configured; the
      // harness's own origin is the one the stubbed challenge carries.
      VITE_WALLET_AUTH_ORIGIN: process.env.VITE_WALLET_AUTH_ORIGIN || origin,
      // Account protection screens are built in; they still show only when the (stubbed) node says the
      // consensus features are active, so every capture without `protections: 'on'` is unchanged.
      VITE_ENABLE_CHAIN_PROTECTIONS: 'true',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.pipe(log); child.stderr.pipe(log);
  // A server that dies (port taken, build error) must end the run, never let it
  // capture whatever else answers on that port.
  child.on('exit', (code, signal) => {
    if (stopping) return;
    console.error(`visual-qa: the dev server exited (${signal || `code ${code}`}) before the run finished; see ${path.join(outDir, 'vite.log')}`);
    process.exit(2);
  });
  return child;
}

// ---- browser helpers -------------------------------------------------------
function chromeExecutable() {
  if (process.env.VISUAL_QA_CHROME) return process.env.VISUAL_QA_CHROME;
  for (const candidate of ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined; // Playwright's bundled Chromium (npx playwright install chromium)
}
const settle = page => page.waitForTimeout(2500);
async function loadRoute(page, route, errors = []) {
  // A cold Vite server may re-optimise deps and abort the first lazy import
  // ("Failed to fetch dynamically imported module", with or without an error
  // boundary), and the app shows a "Loading WRFCoin testnet" splash while chunks
  // arrive: retry, and drop the errors of an attempt that gets retried.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    errors.length = 0;
    await page.goto(`${base}${route}`, { waitUntil: 'networkidle', timeout: 90_000 }).catch(() => undefined);
    await settle(page);
    const meta = await page.evaluate(META_SCRIPT);
    const chunkBoundary = /dynamically imported module/.test(meta.boundary || '');
    const chunkError = errors.some(e => /dynamically imported module/.test(e));
    if (!chunkBoundary && !chunkError && !meta.splash && !meta.pending) return;
    await page.waitForTimeout(3000);
  }
}
// The "Loading WRFCoin testnet…" splash is CSS on an EMPTY #root (index.html:
// `#root:empty::after { content: … }`), so it never appears in innerText; look at
// the mount node and its pseudo-element instead.
const META_SCRIPT = () => {
  const root = document.getElementById('root');
  const after = root ? getComputedStyle(root, '::after').content : '';
  // Page text excludes the shell (banner, header, footer): the route's own content is what must have mounted.
  const content = document.querySelector('.page-content') || root;
  const text = (content?.innerText || '').replace(/\s+/g, ' ').trim();
  const h1 = Array.from(document.querySelectorAll('h1')).map(h => h.textContent.trim()).slice(0, 2);
  return {
    title: document.title,
    h1,
    // The route-level Suspense fallback ("Loading page…") while a lazy chunk is still arriving.
    pending: !h1.length && /^Loading page/.test(text),
    boundary: /Technical details/.test(document.body.innerText) ? (document.querySelector('details')?.textContent || '').slice(0, 200) : null,
    splash: !root || root.childElementCount === 0 || /Loading WRFCoin/.test(after),
    textLength: text.length,
    banner: !!document.querySelector('[aria-label="Testnet expectations"]'),
    chip: !!document.querySelector('[data-testid="testnet-chip"], .tn-chip'),
    theme: document.body.classList.contains('light-mode') ? 'light' : 'dark',
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
  };
};
function pageMeta(page) {
  return page.evaluate(META_SCRIPT);
}
async function dismissBanner(page) {
  const btn = page.getByRole('button', { name: /^Dismiss/ });
  if (await btn.count()) { await btn.first().click(); await page.waitForTimeout(500); }
}
async function createWallet(page, errors, start = page => loadRoute(page, '/onboarding#wallet', errors)) {
  await start(page);
  // Some builds place the recovery phrase form behind the Advanced toggle.
  const advanced = page.getByTestId('onboarding-phrase-toggle');
  const createNew = page.getByRole('button', { name: 'Create New Wallet' });
  await advanced.or(createNew).first().waitFor({ timeout: 30_000 });
  if (await advanced.count() && !(await createNew.count())) await advanced.click();
  await createNew.click();
  await page.getByLabel('Browser password', { exact: true }).fill('qa-password-123');
  await page.getByLabel('Confirm browser password', { exact: true }).fill('qa-password-123');
  await page.getByRole('button', { name: 'Generate Recovery Words' }).click();
  const words = await page.locator('ol[aria-label="Recovery words"] li').allTextContents();
  await page.getByRole('button', { name: 'I have written down my words' }).click();
  await page.getByLabel('Verify your backup').fill(words.join(' '));
  await page.getByLabel(/stored my recovery words/).check();
  await page.getByRole('button', { name: 'Save and Connect Wallet' }).click();
  await page.waitForTimeout(3000);
}
async function goClientSide(page, pathname) {
  // Same SPA session: a full navigation would drop the in-memory signing identity.
  await page.evaluate(p => { window.history.pushState({}, '', p); window.dispatchEvent(new PopStateEvent('popstate')); }, pathname);
  await settle(page);
}

/** Connecting a station from its first step: going to the address it is already on would keep the step it is at. */
async function openStation(page) {
  await goClientSide(page, '/onboarding');
  await goClientSide(page, '/onboarding#station');
}

// ---- run -------------------------------------------------------------------
const report = [];
let wantTheme = 'dark';
function verdict(entry) {
  const problems = [];
  if (entry.boundary) problems.push('error boundary');
  if (entry.splash) problems.push('loading splash (empty #root)');
  // Every public page has either a heading or a few sentences; neither means nothing mounted.
  if (entry.wrongPage) problems.push(entry.wrongPage);
  if (entry.pending) problems.push('page still loading (Suspense fallback)');
  if (!entry.splash && !entry.pending && !(entry.h1 || []).length && (entry.textLength ?? 0) < 120) problems.push('empty page (no h1, almost no text)');
  if (entry.overflowX) problems.push('horizontal overflow');
  if (entry.wantTheme && entry.theme && entry.theme !== entry.wantTheme) problems.push(`rendered ${entry.theme}, wanted ${entry.wantTheme}`);
  if (entry.pageErrors.length) problems.push(`${entry.pageErrors.length} page error(s)`);
  return problems;
}
async function capture(page, errors, name, route, suffix, extra = {}) {
  const meta = await pageMeta(page);
  const file = `${name}-${suffix}.png`;
  await page.screenshot({ path: path.join(outDir, file), fullPage: false });
  let accessibility;
  if (auditA11y) {
    await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
    accessibility = await page.evaluate(async (rules) => {
      // Leaflet draws map tiles with a blend mode axe does not know, and its contrast rule then stops for the whole page.
      const tiles = document.createElement('style');
      tiles.textContent = '.leaflet-tile { mix-blend-mode: normal !important; }';
      document.head.append(tiles);
      const result = await window.axe.run(document, rules.length ? { runOnly: { type: 'rule', values: rules } } : {});
      tiles.remove();
      return { version: result.testEngine.version, violations: result.violations, incomplete: result.incomplete,
        headings: [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map(e => ({ level: e.tagName, text: e.textContent })),
        activeElement: document.activeElement?.outerHTML,
        dialogs: [...document.querySelectorAll('[role="dialog"]')].map(e => ({label: e.getAttribute('aria-label'), modal: e.getAttribute('aria-modal')})) };
    }, axeRules);
    if (name === 'wallet-send-review' || name === 'connect-station-form') {
      const dialog = page.getByRole('dialog');
      const hasDialog = await dialog.count() > 0;
      if (name === 'connect-station-form') await page.getByLabel('Ambient API Key', { exact: true }).focus();
      const focus = [];
      for (let i = 0; i < 12; i += 1) {
        await page.keyboard.press('Tab');
        focus.push(await page.evaluate(() => {
          const el = document.activeElement;
          return { tag: el?.tagName, name: el?.getAttribute('aria-label') || el?.labels?.[0]?.textContent || el?.textContent?.slice(0, 80), inDialog: !!el?.closest('[role="dialog"]') };
        }));
      }
      accessibility.keyboard = { hasDialog, forward: focus };
      if (hasDialog && focus.some(f => !f.inDialog)) throw new Error('Focus escaped dialog');
      if (hasDialog) {
        const reverse = [];
        for (let i = 0; i < 6; i += 1) {
          await page.keyboard.press('Shift+Tab');
          reverse.push(await page.evaluate(() => ({ name: document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent?.slice(0, 80), inDialog: !!document.activeElement?.closest('[role="dialog"]') })));
        }
        if (reverse.some(f => !f.inDialog)) throw new Error('Reverse focus escaped dialog');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
        accessibility.keyboard.reverse = reverse;
        accessibility.keyboard.escapeClosed = await dialog.count() === 0;
        accessibility.keyboard.restoredFocus = await page.evaluate(() => document.activeElement?.textContent);
        if (!accessibility.keyboard.escapeClosed || accessibility.keyboard.restoredFocus !== 'Send') throw new Error('Dialog did not return focus to Send');
      }
    }
  }
  const wrongPage = headingProblem(ROUTES.find(r => r.name === name) || {}, meta.h1);
  const entry = { accessibility, name, route, viewport: suffix, wantTheme, file, ...meta, wrongPage, ...extra, pageErrors: errors.slice(0, 3) };
  entry.problems = verdict(entry);
  if (auditA11y) {
    entry.axe = axeSummary(accessibility);
    entry.problems.push(...axeProblems(entry.axe));
  }
  report.push(entry);
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify({ base, captures: report }, null, 1));
  if (auditA11y) console.log(' axe ', name.padEnd(26), suffix.padEnd(18), axeLine(entry.axe));
  console.log(`${entry.problems.length ? 'FAIL' : ' ok '} ${name.padEnd(26)} ${suffix.padEnd(18)} ${entry.problems.join(', ')}`);
  errors.length = 0;
  return entry;
}

async function runViewport(browser, vp, tall, theme) {
  const context = await browser.newContext({ viewport: { width: vp.width, height: tall ? vp.tall : vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch, deviceScaleFactor: vp.deviceScaleFactor || 1 });
  await context.addInitScript(([key, mode]) => { try { window.localStorage.setItem(key, mode); } catch { /* storage blocked: the app falls back to dark */ } }, [THEME_STORAGE_KEY, theme]);
  if (only.includes('connect-station-review')) {
    await context.route(url => url.origin !== origin, route => route.abort());
  }
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
  const fx = buildFixtures({ origin, host });
  await installRoutes(page, fx);
  // Dark keeps the historical file names; light captures carry a -light suffix next to them.
  const suffix = `${vp.name}${tall ? '-tall' : ''}${theme === 'light' ? '-light' : ''}`;
  wantTheme = theme;
  try {
    // Warm the dev server once per context so a dependency re-optimisation never lands on a capture.
    await loadRoute(page, '/', errors);
    errors.length = 0;
    for (const { name, route } of routesFor(process.env).capture) {
      if (!want(name)) continue;
      await loadRoute(page, route, errors);
      await capture(page, errors, name, route, suffix);
    }
    if (want('forecast-filled')) {
      try {
        await loadRoute(page, '/weather/forecast', errors);
        await page.getByLabel(/latitude/i).first().fill('44.9');
        await page.getByLabel(/longitude/i).first().fill('-93.2');
        await page.getByRole('button', { name: /get forecast/i }).click();
        await page.waitForTimeout(3000);
        await capture(page, errors, 'forecast-filled', '/weather/forecast (44.9, -93.2)', suffix);
      } catch (e) { console.log('FAIL forecast-filled', suffix, String(e).slice(0, 160)); report.push({ name: 'forecast-filled', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    for (const [name, mode] of process.env.VITE_ENABLE_WORLD_FORECAST === 'true' ? [['forecast-world', 'new'], ['forecast-world-old', 'old']] : []) {
      if (!want(name)) continue;
      try {
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await installRoutes(page, fx, { world: mode });
        await loadRoute(page, '/weather/forecast', errors);
        await page.getByLabel(/latitude/i).first().fill('35.7');
        await page.getByLabel(/longitude/i).first().fill('139.7');
        await page.getByRole('button', { name: /get forecast/i }).click();
        await page.getByTestId('world-forecast').waitFor({ timeout: 10_000 });
        await page.getByTestId('forecast-cell').evaluate(e => e.scrollIntoView({ block: 'start' }));
        await capture(page, errors, name, `/weather/forecast (outside the United States: ${mode})`, suffix);
      } catch (e) { console.log(`FAIL ${name}`, suffix, String(e).slice(0, 160)); report.push({ name, viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await installRoutes(page, fx);
    }
    for (const [name, mode] of [['forecast-warnings', 'active'], ['forecast-warnings-clear', 'clear'], ['forecast-warnings-failed', 'failed']]) {
      if (!want(name)) continue;
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { areaWarnings: mode });
        await loadRoute(page, '/weather/forecast', errors);
        if (mode === 'active') await page.evaluate(() => localStorage.setItem('wrfcoin.areaWarnings.v1', JSON.stringify([{ square: '44.9,-93.2', hazards: ['rain', 'wind'], channel: 'webpush' }])));
        await page.getByLabel(/latitude/i).first().fill('44.9');
        await page.getByLabel(/longitude/i).first().fill('-93.2');
        await page.getByRole('button', { name: /get forecast/i }).click();
        await page.getByTestId('area-warnings').waitFor({ timeout: 15_000 });
        await page.getByTestId('area-warnings').evaluate(el => el.scrollIntoView({ block: 'start' }));
        await page.waitForTimeout(500);
        await capture(page, errors, name, `/weather/forecast (official warnings: ${mode})`, suffix);
        await page.evaluate(() => localStorage.removeItem('wrfcoin.areaWarnings.v1'));
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log(`FAIL ${name}`, suffix, String(e).slice(0, 160)); report.push({ name, viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    if (want('home-dismissed')) {
      try {
        await loadRoute(page, '/', errors);
        await dismissBanner(page);
        await capture(page, errors, 'home-dismissed', '/ (banner dismissed)', suffix);
      } catch (e) { console.log('FAIL home-dismissed', suffix, String(e).slice(0, 160)); report.push({ name: 'home-dismissed', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    if (want('menu-open')) {
      try {
        await loadRoute(page, '/', errors);
        await page.getByRole('button', { name: 'Menu' }).click();
        await page.getByTestId('site-menu-item-Home').waitFor();
        await capture(page, errors, 'menu-open', '/ (menu open)', suffix);
      } catch (e) { console.log('FAIL menu-open', suffix, String(e).slice(0, 160)); report.push({ name: 'menu-open', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    if (want('downloads-unpublished')) {
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { manifest: 'shipped' });
        await loadRoute(page, '/downloads', errors);
        await capture(page, errors, 'downloads-unpublished', '/downloads (shipped manifest)', suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log('FAIL downloads-unpublished', suffix, String(e).slice(0, 160)); report.push({ name: 'downloads-unpublished', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    if (want('downloads-signing-pending')) {
      const name = 'downloads-signing-pending';
      try {
        // The shipped manifest publishes the Windows installer; the populated fixture has no Windows entry.
        await page.unroute(() => true);
        await installRoutes(page, fx, { manifest: 'shipped' });
        await loadRoute(page, '/downloads', errors);
        const line = page.getByTestId('windows-node-signing-pending');
        await line.waitFor({ timeout: 10_000 });
        await line.scrollIntoViewIfNeeded();
        await capture(page, errors, name, '/downloads (code signing pending)', suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log(`FAIL ${name}`, suffix, String(e).slice(0, 160)); report.push({ name, viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    for (const [name, mode, route] of [['forecasters-empty', 'empty', '/forecasters'], ['forecaster-empty', 'empty', '/forecasters/c_0123456789abcdef01234567'], ['forecasters-unavailable', 'unavailable', '/forecasters']]) {
      if (!want(name)) continue;
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { forecasters: mode });
        await loadRoute(page, route, errors);
        await capture(page, errors, name, `${route} (${mode})`, suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log(`FAIL ${name}`, suffix, String(e).slice(0, 160)); report.push({ name, viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    for (const [name, mode] of [['competitions-empty', 'empty'], ['competitions-past-week', 'populated'], ['competitions-unavailable', 'unavailable']]) {
      if (!want(name)) continue;
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { competitions: mode });
        await loadRoute(page, '/competitions', errors);
        if (name === 'competitions-past-week') {
          await page.getByRole('tab').nth(1).click();
          await page.getByText(/Final, read through block/).waitFor({ timeout: 10_000 });
        }
        await capture(page, errors, name, `/competitions (${name.replace('competitions-', '')})`, suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log(`FAIL ${name}`, suffix, String(e).slice(0, 160)); report.push({ name, viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    for (const [name, mode] of [['bond-grants-empty', 'empty'], ['bond-grants-unavailable', 'unavailable']]) {
      if (!want(name)) continue;
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { bondGrants: mode });
        await loadRoute(page, '/faucet/bond-grants', errors);
        await capture(page, errors, name, `/faucet/bond-grants (${mode})`, suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log(`FAIL ${name}`, suffix, String(e).slice(0, 160)); report.push({ name, viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    for (const [name, mode] of [['forecast-check-empty', 'empty'], ['forecast-check-off', 'off']]) {
      if (!want(name)) continue;
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { forecastCheck: mode });
        await loadRoute(page, '/forecast-check', errors);
        await capture(page, errors, name, `/forecast-check (${mode})`, suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log(`FAIL ${name}`, suffix, String(e).slice(0, 160)); report.push({ name, viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    for (const [name, mode] of [['proof-card-not-located', 'not_located'], ['proof-card-off', 'off']]) {
      if (!want(name)) continue;
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { proofCard: mode });
        await loadRoute(page, `/proof/${fx.PROOF_COMMIT}`, errors);
        await capture(page, errors, name, `/proof/<commit> (${mode})`, suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log(`FAIL ${name}`, suffix, String(e).slice(0, 160)); report.push({ name, viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    for (const [name, mode] of [['nodes-partial', 'partial'], ['nodes-off', 'off']]) {
      if (!want(name)) continue;
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { networkNodes: mode });
        await loadRoute(page, '/nodes', errors);
        await capture(page, errors, name, `/nodes (${mode})`, suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log(`FAIL ${name}`, suffix, String(e).slice(0, 160)); report.push({ name, viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    // The network status page is a build switch (default off): these run only when the harness was started with it.
    for (const [name, mode] of [['status-stalled', 'stalled'], ['status-off', 'off'], ['status-partial-pay', 'partial-pay']]) {
      if (!want(name)) continue;
      if (process.env.VITE_ENABLE_STATUS_PAGE !== 'true') { if (only.includes(name)) console.log(`SKIP ${name}: start with VITE_ENABLE_STATUS_PAGE=true`); continue; }
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { networkStatus: mode });
        await loadRoute(page, '/status', errors);
        await capture(page, errors, name, `/status (${mode})`, suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log(`FAIL ${name}`, suffix, String(e).slice(0, 160)); report.push({ name, viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    // Stale: a good read, then the 60 s refresh fails. Own page with a fake clock so the refresh fires at once.
    if (want('status-stale') && process.env.VITE_ENABLE_STATUS_PAGE === 'true') {
      const stalePage = await context.newPage();
      const staleErrors = [];
      stalePage.on('pageerror', e => staleErrors.push(String(e).slice(0, 200)));
      try {
        await stalePage.clock.install();
        await installRoutes(stalePage, fx, { networkStatus: 'stale' });
        await loadRoute(stalePage, '/status', staleErrors);
        await stalePage.clock.runFor(61_000);
        await stalePage.getByTestId('status-stale').waitFor({ timeout: 10_000 });
        await capture(stalePage, staleErrors, 'status-stale', '/status (stale)', suffix);
      } catch (e) { console.log('FAIL status-stale', suffix, String(e).slice(0, 160)); report.push({ name: 'status-stale', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
      await stalePage.close();
    }
    // "Bond your node" is a build switch (default off): these run only when the harness was started with it.
    for (const [name, query, verdict, mode] of [['nodes-bond-admitted', 'node-1a2b3c4d', /Admitted, waiting/, 'populated'], ['nodes-bond-earning', 'ws-node', /Bonded, earning/, 'populated'], ['nodes-bond-closed', 'node-1a2b3c4d', /Admission is not open yet\./, 'off']]) {
      if (!want(name)) continue;
      if (process.env.VITE_ENABLE_BOND_GUIDE !== 'true') { if (only.includes(name)) console.log(`SKIP ${name}: start with VITE_ENABLE_BOND_GUIDE=true`); continue; }
      try {
        await page.unroute(() => true);
        // The house fixture bonds use hand-picked aliases; the earning capture gives one a generated alias.
        const nodes = { ...fx.NETWORK_NODES, bonded: { ...fx.NETWORK_NODES.bonded, nodes: fx.NETWORK_NODES.bonded.nodes.map((n, i) => (i === 0 ? { ...n, alias: 'node-5e6f7a8b' } : n)) } };
        await installRoutes(page, name === 'nodes-bond-earning' ? { ...fx, NETWORK_NODES: nodes } : fx, { bondAdmissions: mode });
        await loadRoute(page, '/nodes', errors);
        await page.getByLabel('Check your node').fill(name === 'nodes-bond-earning' ? 'node-5e6f7a8b' : query);
        await page.getByRole('button', { name: 'Check' }).click();
        await page.getByTestId('bond-verdict').filter({ hasText: verdict }).waitFor({ timeout: 10_000 });
        await page.getByTestId('bond-your-node').scrollIntoViewIfNeeded();
        await capture(page, errors, name, `/nodes (${name.replace('nodes-', '')})`, suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log(`FAIL ${name}`, suffix, String(e).slice(0, 160)); report.push({ name, viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    if (want('proof-card-wolfram')) {
      const name = 'proof-card-wolfram';
      try {
        // A saved AppID (fixture value, never a real key) as a returning visitor's browser would hold it.
        await loadRoute(page, `/proof/${fx.PROOF_COMMIT}`, errors);
        await page.evaluate(() => { try { window.localStorage.setItem('wrfcoin.wolfram.appId', 'QAFIXT-0000000000'); } catch { /* storage blocked */ } });
        await loadRoute(page, `/proof/${fx.PROOF_COMMIT}`, errors);
        await page.getByRole('button', { name: 'Check with Wolfram|Alpha' }).click();
        await page.getByTestId('wolfram-answer').waitFor({ timeout: 10_000 });
        await page.getByTestId('wolfram-reading-check').scrollIntoViewIfNeeded();
        await capture(page, errors, name, `/proof/<commit> (Wolfram check)`, suffix);
        await page.evaluate(() => { try { window.localStorage.removeItem('wrfcoin.wolfram.appId'); } catch { /* storage blocked */ } });
      } catch (e) { console.log(`FAIL ${name}`, suffix, String(e).slice(0, 160)); report.push({ name, viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    for (const [name, mode] of [['station-detail-calibration-revoked', 'revoked'], ['station-detail-calibration-off', 'off']]) {
      if (!want(name)) continue;
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { calibration: mode });
        await loadRoute(page, '/weather/station/st-0', errors);
        await capture(page, errors, name, `/weather/station/st-0 (calibration ${mode})`, suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log(`FAIL ${name}`, suffix, String(e).slice(0, 160)); report.push({ name, viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    for (const [name, mode] of [['station-detail-derived', 'mild'], ['station-detail-derived-hot', 'hot'], ['station-detail-derived-cold', 'cold']]) {
      if (!want(name)) continue;
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { observations: mode });
        // st-1: a fixture station with no alias, so its page id is the fixture id.
        await loadRoute(page, '/weather/station/st-1', errors);
        await page.getByTestId('station-derived').scrollIntoViewIfNeeded();
        await page.evaluate(() => window.scrollBy(0, 120));
        await capture(page, errors, name, `/weather/station/st-1 (calculated values, ${mode} reading)`, suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log(`FAIL ${name}`, suffix, String(e).slice(0, 160)); report.push({ name, viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    for (const [name, mode] of [['explore-address', 'populated'], ['explore-address-off', 'off']]) {
      if (!want(name)) continue;
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { publicBalance: mode });
        await loadRoute(page, '/explore', errors);
        await page.getByTestId('explore-search-input').fill('wrfc37f4be1a2d93e08b6c75f1e0a4d82c9b3e6f710');
        await page.getByRole('button', { name: 'Search', exact: true }).click();
        await page.getByTestId(mode === 'off' ? 'address-lookup-message' : 'address-lookup-result').waitFor({ timeout: 10_000 });
        await capture(page, errors, name, `/explore (address lookup, ${mode})`, suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log(`FAIL ${name}`, suffix, String(e).slice(0, 160)); report.push({ name, viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    if (want('onboarding-advanced')) {
      try {
        await loadRoute(page, '/onboarding#wallet', errors);
        const advanced = page.getByTestId('onboarding-phrase-toggle');
        await advanced.waitFor({ timeout: 30_000 }).catch(() => undefined);
        if (await advanced.count()) await advanced.click();
        await page.waitForTimeout(800);
        await capture(page, errors, 'onboarding-advanced', '/onboarding#wallet (Advanced open)', suffix);
      } catch (e) { console.log('FAIL onboarding-advanced', suffix, String(e).slice(0, 160)); report.push({ name: 'onboarding-advanced', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    if (want('challenge-board-off')) {
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { challenges: 'off' });
        await loadRoute(page, '/challenges/RAIN-7K2Q', errors);
        await capture(page, errors, 'challenge-board-off', '/challenges/<code> (off)', suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log('FAIL challenge-board-off', suffix, String(e).slice(0, 160)); report.push({ name: 'challenge-board-off', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    if (want('explore-notify-visitor')) {
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { notifications: 'on' });
        await loadRoute(page, `/explore?address=0x${'a1'.repeat(20)}`, errors);
        await page.getByTestId('notify-me').waitFor({ timeout: 15_000 });
        await page.getByTestId('notify-me').scrollIntoViewIfNeeded();
        await capture(page, errors, 'explore-notify-visitor', '/explore (notify me, visitor)', suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log('FAIL explore-notify-visitor', suffix, String(e).slice(0, 160)); report.push({ name: 'explore-notify-visitor', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    if (want('explore-notify-owner')) {
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { notifications: 'on' });
        await createWallet(page, errors);
        if (!fx.lastLoginAddress) throw new Error('wallet login did not happen');
        await goClientSide(page, `/explore?address=${fx.lastLoginAddress}`);
        await page.getByTestId('notify-me-topic').waitFor({ timeout: 15_000 });
        await page.getByTestId('notify-me').scrollIntoViewIfNeeded();
        await capture(page, errors, 'explore-notify-owner', '/explore (notify me, signed-in owner)', suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log('FAIL explore-notify-owner', suffix, String(e).slice(0, 160)); report.push({ name: 'explore-notify-owner', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    if (want('station-detail-report')) {
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { rewardTrail: 'ok', observations: 'gap', compare: 'ok', uptime: 'ok' });
        await loadRoute(page, '/weather/station/st-1', errors);
        await page.getByTestId('station-report-rewards').getByText(/paid and settled on chain/).waitFor({ timeout: 15_000 });
        await page.getByTestId('station-report-summary').evaluate(el => el.scrollIntoView({ block: 'start' }));
        await capture(page, errors, 'station-detail-report', '/weather/station/st-1 (station report summary)', suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log('FAIL station-detail-report', suffix, String(e).slice(0, 160)); report.push({ name: 'station-detail-report', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    let ownerSignedIn = false;
    // The compare scenarios go first: the visitor capture loads the page in full, which would drop a login made earlier.
    if (want('station-detail-reward-trail')) {
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { rewardTrail: 'ok' });
        await loadRoute(page, '/weather/station/st-1', errors);
        await page.getByTestId('station-reward-trail').getByText('Attester votes').waitFor({ timeout: 15_000 });
        await page.getByTestId('station-reward-trail').evaluate(el => el.scrollIntoView({ block: 'start' }));
        await capture(page, errors, 'station-detail-reward-trail', '/weather/station/st-1 (reading trail)', suffix);
        await page.getByRole('combobox', { name: 'Choose a reading' }).selectOption({ index: 1 });
        await page.getByRole('link', { name: /View block totals/ }).waitFor({ timeout: 10_000 });
        await capture(page, errors, 'station-detail-paid', '/weather/station/st-1 (payment block)', suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx, { rewardTrail: 'pending' });
        await loadRoute(page, '/weather/station/st-1', errors);
        const trail = page.getByTestId('station-reward-trail');
        await trail.getByText(/has until block #44816 to reveal/).waitFor({ timeout: 15_000 });
        await trail.evaluate(el => el.scrollIntoView({ block: 'start' }));
        await capture(page, errors, 'station-detail-pending', '/weather/station/st-1 (open reveal window)', suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log('FAIL station-detail-reward-trail', suffix, String(e).slice(0, 160)); report.push({ name: 'station-detail-reward-trail', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    if (want('station-detail-compare-visitor')) {
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { compare: 'ok' });
        // st-1: a fixture station with no alias, so its page id is the fixture id.
        await loadRoute(page, '/weather/station/st-1', errors);
        await page.getByTestId('station-compare-headline').waitFor({ timeout: 15_000 });
        await page.getByTestId('station-compare').scrollIntoViewIfNeeded();
        await page.evaluate(() => window.scrollBy(0, 80));
        await capture(page, errors, 'station-detail-compare-visitor', '/weather/station/st-1 (compare card, visitor: values only)', suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log('FAIL station-detail-compare-visitor', suffix, String(e).slice(0, 160)); report.push({ name: 'station-detail-compare-visitor', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    if (want('station-detail-compare-owner')) {
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { compare: 'ok', stationOwner: 'me' });
        // The first owner capture signs in; the later ones (30-day comparison, site check) reuse that login.
        if (!ownerSignedIn) { await createWallet(page, errors); ownerSignedIn = true; } else { await goClientSide(page, '/'); }
        if (!fx.lastLoginAddress) throw new Error('wallet login did not happen');
        await goClientSide(page, '/weather/station/st-1');
        await page.getByTestId('station-compare-headline').filter({ hasText: 'Your station' }).waitFor({ timeout: 15_000 });
        await page.getByTestId('station-compare').scrollIntoViewIfNeeded();
        await page.evaluate(() => window.scrollBy(0, 80));
        await capture(page, errors, 'station-detail-compare-owner', '/weather/station/st-1 (compare card, owner signed in: with differences)', suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log('FAIL station-detail-compare-owner', suffix, String(e).slice(0, 160)); report.push({ name: 'station-detail-compare-owner', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    for (const [name, mode] of [['station-detail-owner-history', 'ok'], ['station-detail-owner-history-waiting', 'waiting']]) {
      if (!want(name)) continue;
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { compareHistory: mode, stationOwner: 'me' });
        // One wallet setup for both captures; the second leaves the page first so the read is made again.
        if (!ownerSignedIn) { await createWallet(page, errors); ownerSignedIn = true; } else { await goClientSide(page, '/'); }
        if (!fx.lastLoginAddress) throw new Error('wallet login did not happen');
        // st-1: a fixture station with no alias, so its page id is the fixture id.
        await goClientSide(page, '/weather/station/st-1');
        await page.getByTestId('station-compare-history').waitFor({ timeout: 15_000 });
        await page.getByTestId('station-compare-history').scrollIntoViewIfNeeded();
        await page.evaluate(() => window.scrollBy(0, 80));
        await capture(page, errors, name, `/weather/station/st-1 (owner signed in, 30-day comparison ${mode})`, suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log(`FAIL ${name}`, suffix, String(e).slice(0, 160)); report.push({ name, viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    for (const [name, mode] of [['station-detail-owner-reading-check', 'flagged'], ['station-detail-owner-reading-check-clear', 'clear'], ['station-detail-owner-reading-check-unavailable', 'unavailable']]) {
      if (!want(name)) continue;
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { readingCheck: mode, stationOwner: 'me' });
        if (!ownerSignedIn) { await createWallet(page, errors); ownerSignedIn = true; } else { await goClientSide(page, '/'); }
        if (!fx.lastLoginAddress) throw new Error('wallet login did not happen');
        await goClientSide(page, '/weather/station/st-1');
        await page.getByTestId('station-reading-check').waitFor({ timeout: 15_000 });
        await page.getByTestId('station-reading-check').scrollIntoViewIfNeeded();
        await page.evaluate(() => window.scrollBy(0, 80));
        await capture(page, errors, name, `/weather/station/st-1 (owner signed in, reading check ${mode})`, suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log(`FAIL ${name}`, suffix, String(e).slice(0, 160)); report.push({ name, viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    for (const [name, mode, press] of [['station-detail-archive-ask', 'ask'], ['station-detail-archive-sign', 'ask', 'Yes, archive my readings'], ['station-detail-archive-yes', 'yes'], ['station-detail-archive-stop', 'yes', 'Stop archiving new days'], ['station-detail-archive-changed', 'changed'], ['station-detail-archive-exact', 'exact'], ['station-detail-archive-unknown', 'lost', 'Yes, archive my readings'], ['station-detail-archive-older', 'older'], ['station-detail-archive-elsewhere', 'elsewhere']]) {
      if (!want(name)) continue;
      const route = `/weather/station/${ARCHIVE_STATION.alias}`;
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { archiveConsent: mode, stationOwner: 'me' });
        if (!ownerSignedIn) { await createWallet(page, errors); ownerSignedIn = true; } else { await goClientSide(page, '/'); }
        if (!fx.lastLoginAddress) throw new Error('wallet login did not happen');
        // Still signed in, but the wallet is not saved in this browser. Put back below.
        const vault = mode === 'elsewhere' ? await page.evaluate(() => { const v = window.localStorage.getItem('wrfcoin_wallet_vault_v1'); window.localStorage.removeItem('wrfcoin_wallet_vault_v1'); return v; }) : null;
        await goClientSide(page, route);
        const card = page.getByTestId('station-archive-consent');
        await card.waitFor({ timeout: 15_000 });
        if (press) await card.getByRole('button', { name: press }).click();
        if (mode === 'lost') {
          await card.getByLabel('Wallet password').fill('qa-password-123');
          await card.getByRole('button', { name: 'Sign my yes' }).click();
          await card.getByRole('button', { name: 'Check again' }).waitFor({ timeout: 15_000 });
        }
        await card.evaluate(e => e.scrollIntoView({ block: 'center' }));
        await capture(page, errors, name, `${route} (owner signed in, public archive ${mode}${press ? ', button pressed' : ''})`, suffix);
        if (vault) await page.evaluate((v) => window.localStorage.setItem('wrfcoin_wallet_vault_v1', v), vault);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log(`FAIL ${name}`, suffix, String(e).slice(0, 160)); report.push({ name, viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    if (want('station-detail-owner-site-check')) {
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { siteCheck: 'flagged', stationOwner: 'me' });
        if (!ownerSignedIn) { await createWallet(page, errors); ownerSignedIn = true; } else { await goClientSide(page, '/'); }
        if (!fx.lastLoginAddress) throw new Error('wallet login did not happen');
        await goClientSide(page, '/weather/station/st-1');
        await page.getByTestId('station-site-check').waitFor({ timeout: 15_000 });
        await page.getByTestId('station-site-check').scrollIntoViewIfNeeded();
        await page.evaluate(() => window.scrollBy(0, 80));
        await capture(page, errors, 'station-detail-owner-site-check', '/weather/station/st-1 (owner signed in, "has this station moved?")', suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log('FAIL station-detail-owner-site-check', suffix, String(e).slice(0, 160)); report.push({ name: 'station-detail-owner-site-check', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    if (want('challenge-invite-after-setup')) {
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx);
        await loadRoute(page, '/challenges/RAIN-7K2Q', errors);
        await createWallet(page, errors, p => p.getByRole('link', { name: 'Sign in with your wallet to join' }).click());
        await page.getByRole('button', { name: 'Join this challenge' }).waitFor({ timeout: 15_000 });
        if (new URL(page.url()).pathname !== '/challenges/RAIN-7K2Q') throw new Error(`setup ended on ${page.url()}`);
        await capture(page, errors, 'challenge-invite-after-setup', '/challenges/RAIN-7K2Q (after wallet setup)', suffix);
        // The next scenarios start without a wallet.
        await page.evaluate(() => window.localStorage.removeItem('wrfcoin_wallet_vault_v1'));
      } catch (e) { console.log('FAIL challenge-invite-after-setup', suffix, String(e).slice(0, 160)); report.push({ name: 'challenge-invite-after-setup', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    if (want('duels-off')) {
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { duels: 'off' });
        await loadRoute(page, '/duels', errors);
        await capture(page, errors, 'duels-off', '/duels (off)', suffix);
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) { console.log('FAIL duels-off', suffix, String(e).slice(0, 160)); report.push({ name: 'duels-off', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    if (want('connect-station-passkey')) {
      try {
        // A passkey wallet record (fixture key bytes, never a real credential) the way saveStoredPasskey holds it.
        const rec = JSON.stringify({ credentialId: '01'.repeat(16), publicKeyXY: '02'.repeat(64), rpId: 'wrfcoin.com' });
        await loadRoute(page, '/connect-station', errors);
        await page.evaluate((r) => { try { window.localStorage.setItem('wrfcoin.passkey.credential.v1', r); } catch { /* storage blocked */ } }, rec);
        await loadRoute(page, '/connect-station', errors);
        // With VITE_ENABLE_PASSKEY_STATION_OWNER (on in the released site) the passkey wallet is offered as owner.
        await (process.env.VITE_ENABLE_PASSKEY_STATION_OWNER === 'true'
          ? page.getByTestId('connect-station-passkey-owner')
          : page.getByText(/Stations need a (?:12-word|phrase) wallet/)).waitFor({ timeout: 15_000 });
        await capture(page, errors, 'connect-station-passkey', '/onboarding#station (passkey wallet only)', suffix);
        await page.evaluate(() => { try { window.localStorage.removeItem('wrfcoin.passkey.credential.v1'); } catch { /* storage blocked */ } });
      } catch (e) { console.log('FAIL connect-station-passkey', suffix, String(e).slice(0, 160)); report.push({ name: 'connect-station-passkey', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    if (want('wallet-remove-locked') && process.env.VITE_ENABLE_PASSKEY_WALLET === 'true' && process.env.VITE_ENABLE_MULTI_WALLET === 'true') {
      try {
        // A saved but locked 12-word wallet (fixture record, nothing decryptable) and no station: removable.
        const vault = JSON.stringify({ v: 1, scheme: 'ed25519-slip10-master-v1', address: `0x${'cd'.repeat(18)}12ef`,
          kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt: 'AA==' }, cipher: { name: 'AES-GCM', iv: 'AA==' }, ct: 'AA==' });
        await loadRoute(page, '/wallet', errors);
        await page.evaluate((v) => { try { window.localStorage.setItem('wrfcoin_wallet_vault_v1', v); } catch { /* storage blocked */ } }, vault);
        await loadRoute(page, '/wallet', errors);
        await page.getByTestId('remove-wallet-open').click();
        await page.getByTestId('remove-wallet-keep-words').waitFor({ timeout: 15_000 });
        await page.waitForTimeout(600);
        await capture(page, errors, 'wallet-remove-locked', '/wallet (locked 12-word wallet, remove dialog)', suffix);
        await page.keyboard.press('Escape');
        await page.evaluate(() => { try { window.localStorage.removeItem('wrfcoin_wallet_vault_v1'); } catch { /* storage blocked */ } });
      } catch (e) { console.log('FAIL wallet-remove-locked', suffix, String(e).slice(0, 160)); report.push({ name: 'wallet-remove-locked', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] }); }
    }
    const myStationsOn = process.env.VITE_ENABLE_MY_STATIONS === 'true';
    const ecowittOn = process.env.VITE_STATION_BRAND_ECOWITT === 'true';
    const bucketsOn = process.env.VITE_ENABLE_BUCKET_FORECASTS === 'true';
    if ((ecowittOn && want('connect-station-ecowitt')) || want('wallet-unlocked') || want('wallet-pq-upgrade-station') || want('wallet-pq-upgrade') || want('wallet-backup-warning') || want('connect-station-unlocked') || want('connect-station-review') || (myStationsOn && want('wallet-my-stations')) || want('wallet-send-review') || want('wallet-address-book') || want('wallet-send-allowlist-refused') || want('challenges-signed-in') || want('forecast-new-scored') || (bucketsOn && (want('daily-high-signed-in') || want('daily-high-today')))) {
      try {
        await createWallet(page, errors);
        if (bucketsOn && (want('daily-high-signed-in') || want('daily-high-today'))) {
          await goClientSide(page, '/forecast/daily-high');
          await page.getByTestId('dh-stats').first().waitFor({ timeout: 20_000 }).catch(() => undefined);
          if (want('daily-high-signed-in')) await capture(page, errors, 'daily-high-signed-in', '/forecast/daily-high (signed in)', suffix);
          if (want('daily-high-today')) {
            await page.getByRole('tab', { name: 'Today' }).click();
            await page.getByTestId('dh-tile-st_41c0de9a7b22').click();
            await page.waitForTimeout(300);
            await capture(page, errors, 'daily-high-today', '/forecast/daily-high (Today, settled)', suffix);
          }
        }
        if (want('forecast-new-scored')) {
          await page.unroute(() => true);
          await installRoutes(page, fx, { websiteForecast: 'scored' });
          await goClientSide(page, '/forecast/new');
          await page.getByTestId('practice-score').first().waitFor({ timeout: 20_000 }).catch(() => undefined);
          await capture(page, errors, 'forecast-new-scored', '/forecast/new (signed in, practice scores)', suffix);
          // The scores are below the form: a second capture with the first scored forecast in view.
          await page.evaluate(() => { const h = document.querySelector('.ps--scored')?.closest('article'); h?.scrollIntoView({ block: 'start' }); });
          await page.waitForTimeout(400);
          await capture(page, errors, 'forecast-new-scored-list', '/forecast/new (my forecasts, practice scores)', suffix);
          // The daily challenge card (streak and practice counts) sits just above My forecasts.
          await page.evaluate(() => { const h = document.querySelector('[data-testid="forecast-daily-streak"]')?.closest('section'); h?.scrollIntoView({ block: 'start' }); });
          await page.waitForTimeout(400);
          await capture(page, errors, 'forecast-new-scored-streak', '/forecast/new (daily challenge: streak and practice counts)', suffix);
          await page.unroute(() => true);
          await installRoutes(page, fx);
        }
        if (want('wallet-unlocked')) { await goClientSide(page, '/wallet'); await page.getByText('Recent activity').first().waitFor({ timeout: 20_000 }).catch(() => undefined); await capture(page, errors, 'wallet-unlocked', '/wallet', suffix); }
        if (myStationsOn && want('wallet-my-stations')) {
          await goClientSide(page, '/wallet');
          const card = page.getByTestId('my-stations');
          await card.getByTestId('my-stations-row').first().waitFor({ timeout: 20_000 });
          // Bring the card to the top of the view.
          await page.evaluate(() => { const c = document.querySelector('[data-testid="my-stations"]'); c?.scrollIntoView({ block: 'start' }); });
          await page.waitForTimeout(400);
          await capture(page, errors, 'wallet-my-stations', '/wallet (Your stations)', suffix);
        }
        // Post-quantum upgrade card: the station-owner notice (no upgrade offered), then no station (no phone
        // station, empty "my stations" list). With "my stations" off the card cannot rule a station out, so the
        // second capture shows the "could not check" notice instead of the general one.
        for (const [name, noStation] of [['wallet-pq-upgrade-station', false], ['wallet-pq-upgrade', true]]) {
          if (!want(name)) continue;
          if (noStation) { await page.unroute(() => true); await installRoutes(page, fx, { pqNoStation: true }); }
          // Leave /wallet first so the cards mount again and re-read the station.
          await goClientSide(page, '/explorer');
          await page.waitForTimeout(300);
          await goClientSide(page, '/wallet');
          const notice = page.getByTestId(noStation ? (myStationsOn ? 'pq-station-notice' : 'pq-station-unknown-notice') : 'pq-station-owner-notice');
          await notice.first().waitFor({ timeout: 20_000 });
          // Only an account known to have no station is offered the upgrade.
          if (noStation && myStationsOn) await page.getByRole('button', { name: /Upgrade to Post-Quantum/ }).click();
          await page.evaluate(() => { const c = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6,span,div')).find(e => e.childElementCount === 0 && e.textContent === 'Post-quantum hybrid signatures'); c?.scrollIntoView({ block: 'start' }); });
          await page.waitForTimeout(400);
          await capture(page, errors, name, noStation ? '/wallet (post-quantum upgrade, no station)' : '/wallet (post-quantum upgrade, owns a station)', suffix);
          if (noStation) { await page.unroute(() => true); await installRoutes(page, fx); }
        }
        if (want('challenges-signed-in')) {
          await goClientSide(page, '/challenges');
          await page.getByTestId('challenge-card').first().waitFor({ timeout: 20_000 }).catch(() => undefined);
          await capture(page, errors, 'challenges-signed-in', '/challenges (signed in)', suffix);
        }
        if (want('wallet-backup-warning')) {
          await goClientSide(page, '/wallet');
          await page.getByRole('button', { name: 'Back up recovery phrase' }).click();
          await page.waitForTimeout(800);
          await capture(page, errors, 'wallet-backup-warning', '/wallet (backup warning)', suffix);
          await page.keyboard.press('Escape');
          await page.waitForTimeout(500);
        }
        if (want('wallet-address-book') || want('wallet-send-allowlist-refused')) {
          await goClientSide(page, '/wallet');
          await page.getByRole('button', { name: /^Send$/ }).click();
          await page.getByTestId('address-book-open').click();
          const book = page.getByTestId('address-book');
          const addOne = async (name, address, confirm) => {
            const form = page.getByRole('form', { name: 'Add a contact' });
            await form.getByLabel('Name').fill(name);
            await form.getByLabel('Address').fill(address);
            await form.getByTestId('add-contact').click();
            if (confirm) await page.getByRole('button', { name: 'Add and start the wait' }).click();
            await book.getByText(name).first().waitFor();
          };
          await addOne('Mom', '0x' + '7'.repeat(40), false);
          await book.getByTestId('allowlist-on').click();
          await addOne('Dad', '0x' + '8'.repeat(40), true);
          await page.waitForTimeout(500);
          if (want('wallet-address-book')) await capture(page, errors, 'wallet-address-book', '/wallet (Send → Address book)', suffix);
          await page.getByRole('button', { name: 'Done' }).click();
          await page.waitForTimeout(500);
          if (want('wallet-send-allowlist-refused')) {
            await page.getByLabel('Recipient address').fill('0x' + '9'.repeat(40));
            await page.waitForTimeout(500);
            await capture(page, errors, 'wallet-send-allowlist-refused', '/wallet (Send refused by the allowlist)', suffix);
          }
          await page.keyboard.press('Escape');
          await page.waitForTimeout(500);
        }
        if (ecowittOn && want('connect-station-ecowitt')) {
          await openStation(page);
          await page.getByRole('button', { name: 'Use this wallet' }).click();
          await page.getByRole('button', { name: /Continue without test tokens|Skip for now/ }).click();
          await page.getByLabel('Ecowitt', { exact: true }).check();
          await page.getByLabel('Ecowitt API Key').fill('fixture-api-key');
          await page.getByLabel('Ecowitt Application Key').fill('fixture-application-key');
          await page.getByRole('button', { name: 'Verify Keys' }).click();
          // No catch: a timeout fails the scenario instead of capturing an unverified form as "keys verified".
          await page.getByText('Keys verified').first().waitFor({ timeout: 20_000 });
          await capture(page, errors, 'connect-station-ecowitt', '/onboarding#station (Ecowitt, keys verified)', suffix);
        }
        if (want('connect-station-unlocked')) {
          await openStation(page);
          await capture(page, errors, 'connect-station-unlocked', '/onboarding#station', suffix);
          if (auditA11y) {
            await page.getByRole('button', { name: 'Use this wallet' }).click();
            await page.getByRole('button', { name: /Continue without test tokens|Skip for now/ }).click();
            await capture(page, errors, 'connect-station-form', '/onboarding#station (station details)', suffix);
          }
        }
        if (want('connect-station-review')) {
          await openStation(page);
          await page.getByRole('button', { name: 'Use this wallet' }).click();
          await page.getByRole('button', { name: /Continue without test tokens|Skip for now/ }).click();
          await page.getByLabel('Ambient API Key', { exact: true }).fill('fixture-api');
          await page.getByLabel('Ambient Application Key', { exact: true }).fill('fixture-app');
          await page.getByRole('button', { name: 'Verify Keys' }).click();
          const review = page.getByRole('button', { name: 'Review & Register' });
          await page.getByLabel('Station name', { exact: true }).scrollIntoViewIfNeeded();
          await review.scrollIntoViewIfNeeded();
          await capture(page, errors, 'connect-station-prefilled', '/onboarding#station (verified station details)', suffix);
          await review.click();
          const confirm = page.getByRole('heading', { name: 'Confirm & register' });
          await confirm.scrollIntoViewIfNeeded();
          await capture(page, errors, 'connect-station-review', '/onboarding#station (confirmation)', suffix);
        }
        if (want('wallet-send-review')) {
          await goClientSide(page, '/wallet');
          await page.getByRole('button', { name: /^Send$/ }).click();
          await page.getByLabel('Recipient address').fill(fx.PEER);
          await page.getByLabel('Amount in WRF').fill('250');
          await page.getByRole('button', { name: 'Review transfer' }).click();
          await page.getByLabel('Wallet password for this send').waitFor({ timeout: 20_000 });
          await capture(page, errors, 'wallet-send-review', '/wallet (Send reviewed)', suffix);
        }
      } catch (e) {
        console.log('FAIL unlocked flow', suffix, String(e).slice(0, 200));
        await page.screenshot({ path: path.join(outDir, `wallet-unlocked-FAILED-${suffix}.png`), fullPage: false }).catch(() => undefined);
        report.push({ name: 'wallet-unlocked', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] });
      }
    }
    const protectionScenarios = ['wallet-protections', 'wallet-protections-add', 'wallet-protections-yubikey', 'wallet-send-chain-allowlist'];
    if (protectionScenarios.some(want)) {
      // Chain-enforced protections (security_key_spend, send_allowlist) with both features active.
      // Own context: it creates its own wallet, independent of the other wallet scenarios.
      const pctx = await browser.newContext({ viewport: { width: vp.width, height: tall ? vp.tall : vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch, deviceScaleFactor: vp.deviceScaleFactor || 1 });
      await pctx.addInitScript(([key, mode]) => { try { window.localStorage.setItem(key, mode); } catch { /* storage blocked */ } }, [THEME_STORAGE_KEY, theme]);
      const pp = await pctx.newPage();
      const perrs = [];
      pp.on('pageerror', e => perrs.push(String(e).slice(0, 200)));
      try {
        await installRoutes(pp, fx, { protections: 'on' });
        await loadRoute(pp, '/', perrs);
        perrs.length = 0;
        await createWallet(pp, perrs);
        await goClientSide(pp, '/wallet');
        const card = pp.getByTestId('chain-protections');
        const showCard = async (target = card) => { await target.waitFor({ timeout: 20_000 }); await target.scrollIntoViewIfNeeded(); await pp.waitForTimeout(400); };
        if (want('wallet-protections')) { await showCard(pp.getByTestId('chain-allowlist-section')); await capture(pp, perrs, 'wallet-protections', '/wallet (Account protection)', suffix); }
        if (want('wallet-protections-yubikey')) {
          await card.getByTestId('security-key-enable').click();
          await showCard(pp.getByTestId('protection-confirm'));
          await capture(pp, perrs, 'wallet-protections-yubikey', '/wallet (Require my YubiKey: password step)', suffix);
          await card.getByTestId('protection-confirm').getByRole('button', { name: 'Cancel' }).click();
        }
        if (want('wallet-protections-add')) {
          await card.getByLabel('Add an address').fill('0x' + '9'.repeat(40));
          await card.getByTestId('chain-allowlist-add').click();
          await showCard(pp.getByTestId('protection-confirm'));
          await capture(pp, perrs, 'wallet-protections-add', '/wallet (Add to the send allowlist)', suffix);
          await card.getByTestId('protection-confirm').getByRole('button', { name: 'Cancel' }).click();
        }
        if (want('wallet-send-chain-allowlist')) {
          await pp.locator('.pp-content').evaluate(el => el.scrollTo(0, 0)).catch(() => undefined);
          await pp.getByRole('button', { name: /^Send$/ }).click();
          await pp.getByLabel('Recipient address').fill('0x' + '9'.repeat(40));
          await pp.getByLabel('Amount in WRF').fill('5');
          await pp.getByTestId('send-chain-allowlist-refusal').waitFor({ timeout: 20_000 });
          await pp.waitForTimeout(800);
          await capture(pp, perrs, 'wallet-send-chain-allowlist', '/wallet (Send refused by the chain allowlist)', suffix);
          await pp.keyboard.press('Escape');
          await pp.waitForTimeout(500);
        }
      } catch (e) {
        console.log('FAIL protections flow', suffix, String(e).slice(0, 200));
        await pp.screenshot({ path: path.join(outDir, `wallet-protections-FAILED-${suffix}.png`), fullPage: false }).catch(() => undefined);
        report.push({ name: 'wallet-protections', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] });
      } finally {
        await pctx.close();
      }
    }
    const deviceScenarios = ['wallet-device-off', 'wallet-device-setup', 'wallet-device-on', 'wallet-send-device', 'wallet-send-over-limit'];
    if (deviceScenarios.some(want)) {
      // Runs last: it creates its own wallet in this context.
      // Session keys ("This device"): off as on chain 888 today, then on, driving the real setup.
      try {
        await page.unroute(() => true);
        await installRoutes(page, fx, { sessionKeys: 'off' });
        // The scenarios before may have left a wallet in this browser.
        await page.evaluate(() => window.localStorage.removeItem('wrfcoin_wallet_vault_v1'));
        await page.reload();
        await createWallet(page, errors);
        await goClientSide(page, '/wallet');
        const card = page.getByTestId('device-key-card');
        const showCard = async () => { await card.waitFor({ timeout: 20_000 }); await card.scrollIntoViewIfNeeded(); await page.waitForTimeout(300); };
        if (want('wallet-device-off')) {
          await page.getByText('Device keys turn on when the network enables them.').waitFor({ timeout: 20_000 });
          await showCard();
          await capture(page, errors, 'wallet-device-off', '/wallet (This device, session keys off)', suffix);
        }
        await page.unroute(() => true);
        await installRoutes(page, fx, { sessionKeys: 'on' });
        await card.getByRole('button', { name: 'Refresh' }).click();
        await card.getByRole('button', { name: 'Set up this device' }).click();
        await card.getByLabel('Wallet password').waitFor({ timeout: 10_000 });
        await showCard();
        if (want('wallet-device-setup')) await capture(page, errors, 'wallet-device-setup', '/wallet (Set up this device)', suffix);
        await card.getByLabel('Wallet password').fill('qa-password-123');
        await card.getByRole('button', { name: 'Set up', exact: true }).click();
        await card.getByText('Small sends from this browser need no password.').waitFor({ timeout: 60_000 });
        await showCard();
        if (want('wallet-device-on')) await capture(page, errors, 'wallet-device-on', '/wallet (This device set up)', suffix);
        for (const [name, amount, waitFor] of [['wallet-send-device', '2', 'device-signs'], ['wallet-send-over-limit', '25', 'device-fallback']]) {
          if (!want(name)) continue;
          await page.evaluate(() => window.scrollTo(0, 0)).catch(() => undefined);
          await page.getByRole('button', { name: /^Send$/ }).click();
          await page.getByLabel('Recipient address').fill(fx.PEER);
          await page.getByLabel('Amount in WRF').fill(amount);
          await page.getByRole('button', { name: 'Review transfer' }).click();
          await page.getByTestId(waitFor).waitFor({ timeout: 20_000 });
          // Let the review dialog finish its fade-in so the page behind does not show through.
          await page.waitForTimeout(800);
          await capture(page, errors, name, `/wallet (Send ${amount} WRF reviewed)`, suffix);
          await page.getByRole('button', { name: 'Back', exact: true }).click();
          await page.getByRole('button', { name: 'Cancel' }).click();
        }
        await page.unroute(() => true);
        await installRoutes(page, fx);
      } catch (e) {
        console.log('FAIL device flow', suffix, String(e).slice(0, 200));
        await page.screenshot({ path: path.join(outDir, `wallet-device-FAILED-${suffix}.png`), fullPage: false }).catch(() => undefined);
        report.push({ name: 'wallet-device', viewport: suffix, problems: ['scenario failed: ' + String(e).slice(0, 120)], pageErrors: [] });
      }
    }
  } finally {
    await context.close();
  }
}

function writeIndex() {
  const groups = new Map();
  for (const e of report) { if (!groups.has(e.viewport)) groups.set(e.viewport, []); groups.get(e.viewport).push(e); }
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const tiles = [...groups].map(([vp, entries]) => `<h2>${esc(vp)}</h2><div class="grid">${entries.map(e => `<figure class="${e.problems?.length ? 'bad' : ''}">${e.file ? `<a href="${esc(e.file)}"><img loading="lazy" src="${esc(e.file)}" alt="${esc(e.name)}"></a>` : ''}<figcaption><b>${esc(e.name)}</b> <code>${esc(e.route || '')}</code><br>${esc((e.h1 || []).join(' | '))}${e.problems?.length ? `<br><strong>${esc(e.problems.join(', '))}</strong>` : ''}${e.axe ? `<br>axe: ${esc(axeLine(e.axe))}` : ''}</figcaption></figure>`).join('')}</div>`).join('');
  const html = `<!doctype html><meta charset="utf-8"><title>Visual QA ${esc(stamp)}</title><style>body{font:14px system-ui;margin:16px;background:#0f172a;color:#e2e8f0}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px}figure{margin:0;background:#1e293b;border-radius:8px;padding:8px;border:1px solid #334155}figure.bad{border-color:#ef4444}img{width:100%;height:auto;border-radius:4px;background:#000}code{color:#93c5fd}strong{color:#f87171}</style><h1>Visual QA · ${esc(base)} · ${esc(stamp)}</h1><p>${report.length} captures, ${report.filter(e => e.problems?.length).length} with problems. Details in <a href="report.json">report.json</a>.</p>${tiles}`;
  fs.writeFileSync(path.join(outDir, 'index.html'), html);
}

(async () => {
  let vite = null;
  if (startServer) {
    if (await portAnswers(`${base}/`)) {
      console.error(`visual-qa: ${base} already answers; that is not this checkout's server. Stop it or pass --base <url> to test it on purpose.`);
      process.exit(2);
    }
    vite = startVite();
    await waitForServer(`${base}/`);
  }
  const skipped = routesFor(process.env).skipped.filter(r => want(r.name));
  for (const r of skipped) console.log(`SKIP ${r.name}: start with ${r.needs}=true`);
  const browser = await chromium.launch({ executablePath: chromeExecutable(), headless: true });
  try {
    for (const vp of VIEWPORTS) {
      if (viewportFilter.length ? !viewportFilter.includes(vp.name) : vp.optIn) continue;
      for (const theme of themes) {
        for (const tall of tallToo ? [false, true] : [false]) await runViewport(browser, vp, tall, theme);
      }
    }
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify({ base, generated: new Date().toISOString(), themes, routes: ROUTES, skipped: skipped.map(r => r.name), scenarios: SCENARIOS, captures: report }, null, 1));
    writeIndex();
    if (vite) { stopping = true; vite.kill('SIGTERM'); await new Promise(r => { vite.once('exit', r); setTimeout(() => { vite.kill('SIGKILL'); r(); }, 5000); }); }
  }
  const bad = report.filter(e => e.problems?.length);
  console.log(`\n${report.length} captures → ${outDir}${skipped.length ? `, ${skipped.length} page(s) left out: ${skipped.map(r => r.name).join(', ')}` : ''}\n${bad.length ? `${bad.length} with problems:\n` + bad.map(e => `  ${e.name} ${e.viewport}: ${e.problems.join(', ')}`).join('\n') : 'no error boundary, page error, overflow or splash'}`);
  if (auditA11y) console.log(axeTotals(report).join('\n'));
  process.exit(bad.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
