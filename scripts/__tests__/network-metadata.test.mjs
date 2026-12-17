import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MANIFEST_FILES, applyToHtml, manifestFor, siteOriginFrom } from '../lib/network-metadata.mjs';

const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const publicFile = name => fs.readFileSync(new URL(`../../public/${name}`, import.meta.url), 'utf8');
const withoutComments = text => text.replace(/<!--[\s\S]*?-->/g, '');
const ORIGIN = 'https://mainnet.example.org';

test('a testnet page keeps the testnet title, preview picture and loading text', () => {
  const page = applyToHtml(html, 'testnet', ORIGIN);
  assert.match(page, /<title>WRFCoin - Public Weather-Data Testnet<\/title>/);
  assert.match(page, /og:title" content="WRFCoin - Public Weather-Data Testnet"/);
  assert.match(page, /\/og-testnet\.png"/);
  assert.match(page, /summary_large_image/);
  assert.match(page, /Loading WRFCoin testnet\.\.\./);
  assert.ok(!page.includes(ORIGIN), 'the testnet address does not change with the login setting');
  assert.ok(!page.includes('%SITE_'));
});

test('a mainnet page never says testnet, and previews a picture that does not either', () => {
  const page = withoutComments(applyToHtml(html, 'mainnet', ORIGIN));
  assert.ok(!/testnet/i.test(page));
  assert.match(page, /<title>WRFCoin Mainnet - /);
  assert.match(page, /Loading WRFCoin Mainnet\.\.\./);
  assert.ok(page.includes(`<link rel="canonical" href="${ORIGIN}/" />`));
  const image = /og:image" content="([^"]+)"/.exec(page)[1];
  assert.ok(fs.existsSync(new URL(`../../public${new URL(image).pathname}`, import.meta.url)));
  assert.ok(!page.includes('%SITE_'));
  assert.ok(!/is live|now live|has launched|earn rewards/i.test(page));
});

test('a mainnet page that does not know its address names none, least of all the testnet one', () => {
  const page = applyToHtml(html, 'mainnet', null);
  assert.ok(!/rel="canonical"|og:url|%SITE_/.test(page));
  assert.ok(!/https:\/\//.test(withoutComments(page)));
});

test('only an https address is used as the site address', () => {
  assert.equal(siteOriginFrom('https://mainnet.example.org/'), ORIGIN);
  for (const bad of [undefined, '', 'http://localhost:5000', 'nonsense']) assert.equal(siteOriginFrom(bad), null);
});

test('an unknown placeholder fails the build instead of shipping', () => {
  assert.throws(() => applyToHtml('<title>%SITE_NAME%</title>', 'mainnet', ORIGIN), /unknown placeholder/);
});

test('the web manifest: untouched for testnet; name, text and shortcuts for mainnet, the rest kept', () => {
  for (const file of MANIFEST_FILES) {
    const source = JSON.parse(publicFile(file));
    assert.deepEqual(manifestFor('testnet', source), source);
    const mainnet = manifestFor('mainnet', source);
    assert.ok(!/testnet/i.test(JSON.stringify(mainnet)));
    assert.equal(mainnet.name, 'WRFCoin Mainnet');
    assert.deepEqual(mainnet.shortcuts.map(s => s.url), ['/mainnet']);
    assert.deepEqual(mainnet.icons, source.icons);
    assert.equal(mainnet.start_url, source.start_url);
  }
});
