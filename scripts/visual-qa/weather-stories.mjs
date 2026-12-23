/* global console, document, localStorage, process, URL */
// Run after the public testnet build. Chromium gets local dist files and test fixtures only.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { buildFixtures, installRoutes } from './fixtures.mjs';

const origin = 'https://testnet.example.org';
const dist = path.resolve(process.env.VISUAL_QA_DIST || 'dist');
const train = process.argv.includes('--train');
const out = train ? 'docs/screenshots/block-train' : 'docs/screenshots/weather-stories';
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.VISUAL_QA_CHROME || undefined,
  args: ['--enable-unsafe-swiftshader'],
});

async function open(route, width, mode, reducedMotion = 'no-preference', scenario = 'normal') {
  const page = await browser.newPage({
    viewport: { width, height: width === 390 ? 844 : 900 },
    reducedMotion,
    serviceWorkers: 'block',
  });
  await page.addInitScript((theme) => localStorage.setItem('wrfcoin-theme-mode', theme), mode);
  const errors = [],
    models = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', async (request) => {
    const url = new URL(request.request().url());
    if (url.origin !== origin || url.pathname.startsWith('/api/')) return request.abort();
    const file = path.join(dist, url.pathname);
    if (!file.startsWith(dist + path.sep)) return request.abort();
    if (file.endsWith('.glb')) models.push(url.pathname);
    return request.fulfill({
      path: request.request().resourceType() === 'document' ? path.join(dist, 'index.html') : file,
    });
  });
  const fixtures = buildFixtures({ origin, host: new URL(origin).host, chainId: '888', networkId: 'testnet' });
  const blocks = fixtures.BLOCKS;
  // Keep every parent coherent. For a late tip push all earlier times back together.
  if (scenario === 'late') {
    for (const row of blocks.slice(1)) row.timestamp = new Date(Date.parse(row.timestamp) - 135000).toISOString();
  }
  if (scenario === 'gap') blocks.splice(1, 1);
  for (let i = 1; i < blocks.length; i++) {
    if (blocks[i - 1].height === blocks[i].height + 1) assert.equal(blocks[i - 1].previousHash, blocks[i].hash);
  }
  await installRoutes(page, fixtures, { manifest: 'shipped' });
  await page.goto(origin + route);
  await page.locator('h1').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  return { page, errors, models };
}

async function captureTrain(width, mode, scenario) {
  const { page, errors, models } = await open('/explore', width, mode, 'no-preference', scenario);
  try {
    await page.locator('.bt-stage[data-ready="true"]').waitFor();
    const root = page.getByTestId('public-readonly-explorer');
    const rows = root.getByTestId('explorer-block-row');
    assert.equal(await rows.count(), scenario === 'gap' ? 24 : 25);
    assert.equal(await root.getByRole('list').count(), 1);
    assert.deepEqual(models, ['/scenes/train/train.glb']);
    const first = rows.first();
    assert.equal(await first.getAttribute('id'), 'block-44812');
    const warning = await first.locator('.bt-warning').allTextContents();
    if (scenario === 'normal') assert.deepEqual(warning, []);
    if (scenario === 'gap') assert.match(warning.join(' '), /Gap in history/);
    if (scenario === 'late') assert.match(warning.join(' '), /Late.*212 s/);
    const search = await root.getByRole('search').boundingBox();
    const canvas = await root.locator('canvas').boundingBox();
    const row = await first.boundingBox();
    const bottom = await page.locator('.page-content').evaluate((el) => {
      if (el.scrollWidth > el.clientWidth) throw Error('Horizontal overflow');
      return el.getBoundingClientRect().bottom;
    });
    assert(search.y + search.height <= canvas.y);
    assert(
      row.y + row.height <= bottom,
      'First block is below the initial viewport: ' + JSON.stringify({ width, row, bottom }),
    );
    await page.screenshot({ path: out + '/train-' + scenario + '-' + width + '-' + mode + '.png' });
    await page.mouse.click(
      canvas.x + canvas.width * (width === 390 ? 0.39 : 0.62),
      canvas.y + canvas.height * 0.44,
    );
    await first.locator('button[aria-pressed=true]').waitFor();
    assert.match(await root.locator('.bt-info').innerText(), /Block 44812/);
    assert.deepEqual(errors, []);
    console.log('PASS train', scenario, width, mode);
  } finally {
    await page.close();
  }
}

try {
  for (const width of [390, 1280]) {
    for (const mode of ['light', 'dark']) {
      if (train) {
        for (const scenario of ['normal', 'late', 'gap']) await captureTrain(width, mode, scenario);
      }
      for (const [name, route] of [
        ['home', '/'],
        ['useful', '/useful-work'],
      ]) {
        if (train && name !== 'home') continue;
        const { page, errors, models } = await open(route, width, mode);
        if (name === 'home') await page.locator('details[open] time').waitFor();
        await page.locator('.ws-art[data-ready="true"]').waitFor();
        const view = page.locator('.ws-page');
        assert.equal(await view.getAttribute('data-tone'), mode);
        assert.deepEqual(models, ['/scenes/' + name + '/' + name + '.glb']);
        assert.equal(
          await page.evaluate(
            () =>
              document.querySelector('.page-content').scrollWidth <=
              document.querySelector('.page-content').clientWidth,
          ),
          true,
        );
        // Use the real scroll container without changing styles, keeping the entire page in view.
        const height = await page.evaluate(() =>
          Math.ceil(document.querySelector('.ws-page').getBoundingClientRect().bottom + 106),
        );
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(300);
        await page.screenshot({ path: out + '/' + name + '-' + width + '-' + mode + '.png' });
        await page.getByRole('button', { name: 'Pause animation' }).click();
        await page.locator('.ws-steps button').last().click();
        assert.match(await page.locator('.ws').innerText(), name === 'home' ? /0\.6 °C too high/ : /0\.5 °C/);
        await page.getByRole('button', { name: 'Play animation' }).click();
        await page.locator('.ws-steps button:first-child[aria-pressed="true"]').waitFor();
        assert.deepEqual(errors, []);
        await page.close();
        console.log('PASS', name, width, mode);
      }
    }
  }
  const { page, errors, models } = await open('/weather/forecast', 390, 'light', 'reduce');
  const link = page.locator('.ws-invite');
  await link.scrollIntoViewIfNeeded();
  assert.deepEqual(models, []);
  await link.click();
  await page.locator('.ws-useful').waitFor();
  await page.locator('.ws-steps button').last().click();
  await page.waitForFunction(
    () =>
      document.querySelector('.ws-art img')?.currentSrc.includes('poster-3-phone-light') &&
      document.querySelector('.ws-art img').naturalWidth > 0,
  );
  assert.deepEqual(models, []);
  assert.deepEqual(errors, []);
  console.log('PASS static invitation and reduced-motion manual comparison');
} finally {
  await browser.close();
}
