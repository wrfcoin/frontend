// Run after the public testnet build. Chromium gets local dist files and test fixtures only.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { buildFixtures, installRoutes } from './fixtures.mjs';

const origin = 'https://testnet.example.org';
const dist = path.resolve('dist');
const out = 'docs/screenshots/weather-stories';
await fs.mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.VISUAL_QA_CHROME || undefined,
  args: ['--enable-unsafe-swiftshader'],
});

async function open(route, width, mode, reducedMotion = 'no-preference') {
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
  await installRoutes(
    page,
    buildFixtures({ origin, host: new URL(origin).host, chainId: '888', networkId: 'testnet' }),
    { manifest: 'shipped' },
  );
  await page.goto(origin + route);
  await page.locator('h1').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  return { page, errors, models };
}

try {
  for (const width of [390, 1280]) {
    for (const mode of ['light', 'dark']) {
      for (const [name, route] of [
        ['home', '/'],
        ['useful', '/useful-work'],
      ]) {
        const { page, errors, models } = await open(route, width, mode);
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
