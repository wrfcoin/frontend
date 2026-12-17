import test from 'node:test';
import assert from 'node:assert/strict';
import { PROFILES, pageProblems, staticProblems, stepProblems } from '../visual-qa/built-networks-rules.mjs';

const { mainnet, testnet } = PROFILES;
const seen = (profile, over = {}) => ({
  path: '/wallet', h1: 'Your wallet', text: 'Your wallet', notes: [], networkLabel: profile.label,
  switchLink: { text: profile.otherLabel, href: profile.otherUrl }, testnetBanner: false, externalLinks: [], apiCalls: [], pageErrors: [], overflowX: false, ...over,
});
const html = label => `<!-- testnet CSP --><title>WRFCoin ${label}</title>
  ${['og:title', 'twitter:title', 'description', 'og:description', 'twitter:description'].map(n => `<meta name="${n}" content="WRFCoin ${label}" />`).join('\n')}
  ${['og:image', 'twitter:image'].map(n => `<meta property="${n}" content="https://x.example.org/logo.png" />`).join('\n')}
  <style>content: 'Loading WRFCoin ${label}...'</style>`;
const built = (label, over = {}) => ({ html: html(label), manifest: { name: `WRFCoin ${label}`, shortcuts: [{ name: label }] }, exists: () => true, ...over });

test('a correct page and correct metadata have no problems', () => {
  assert.deepEqual(pageProblems(mainnet, seen(mainnet)), []);
  assert.deepEqual(pageProblems(testnet, seen(testnet)), []);
  assert.deepEqual(staticProblems(mainnet, built('Mainnet')), []);
  assert.deepEqual(staticProblems(testnet, built('Testnet')), []);
});

test('mainnet: each way of sending people to test coins is caught', () => {
  for (const text of [
    'Get test coins from the faucet once you have a wallet: 10 test WRF per claim', 'Fund Your Wallet', 'Continue without test tokens',
    'The testnet faucet has no WRF to give out yet', "Let's get your testnet wallet set up", 'Public weather-data testnet', 'Testnet live — block 42',
    'Who is forecasting on the testnet and how', 'Read-only view of testnet proposals',
  ]) assert.equal(pageProblems(mainnet, seen(mainnet, { text })).length > 0, true, text);
  assert.match(pageProblems(mainnet, seen(mainnet, { apiCalls: ['/api/onboarding/faucet/challenge'] }))[0], /asked the faucet/);
  assert.match(pageProblems(mainnet, seen(mainnet, { testnetBanner: true }))[0], /testnet banner/);
});

test('mainnet: plain facts about the testnet, marked notes and the labelled switch are allowed', () => {
  for (const text of [
    'Test coins stay on Testnet. They have no value and do not carry over.', 'There is no sale and no mainnet faucet.',
    'use the separate Testnet site', 'This is not the testnet: a new wallet here starts at zero.',
  ]) assert.deepEqual(pageProblems(mainnet, seen(mainnet, { text })), [], text);
  const note = 'Run a full copy of the testnet chain. Join on the testnet.';
  assert.deepEqual(pageProblems(mainnet, seen(mainnet, { text: `Downloads ${note} End`, notes: [note] })), []);
  assert.equal(pageProblems(mainnet, seen(mainnet, { text: `Downloads ${note} End` })).length, 1);
  assert.deepEqual(pageProblems(mainnet, seen(mainnet, { externalLinks: [{ text: 'Testnet site', href: mainnet.otherUrl }] })), []);
  assert.equal(pageProblems(mainnet, seen(mainnet, { externalLinks: [{ text: 'Start here', href: mainnet.otherUrl }] })).length, 1);
});

test('either network: wrong label, wrong switch, crash, missing heading and overflow are caught', () => {
  for (const profile of [mainnet, testnet]) {
    for (const over of [{ networkLabel: profile.otherLabel }, { switchLink: null }, { switchLink: { text: profile.otherLabel, href: profile.origin } }, { pageErrors: ['boom'] }, { h1: null }, { h1: 'Page not found' }, { overflowX: true }]) {
      assert.equal(pageProblems(profile, seen(profile, over)).length, 1, JSON.stringify(over));
    }
  }
});

test('testnet: losing the faucet link or the Fund step is caught', () => {
  const home = { path: '/', h1: 'Public weather-data testnet' };
  assert.deepEqual(pageProblems(testnet, seen(testnet, { ...home, text: 'Get test coins from the faucet' })), []);
  assert.match(pageProblems(testnet, seen(testnet, { ...home, text: 'Welcome' }))[0], /no longer links the faucet/);
  assert.equal(stepProblems(testnet, 'station', mainnet.steps.station).length, 1);
  assert.equal(stepProblems(mainnet, 'station', testnet.steps.station).length, 1);
  assert.deepEqual(stepProblems(mainnet, 'onboarding', mainnet.steps.onboarding), []);
});

test('metadata of the other network, a missing tag and a missing picture are caught', () => {
  assert.ok(staticProblems(mainnet, built('Testnet')).length >= 8);
  assert.ok(staticProblems(testnet, built('Mainnet')).length >= 7);
  assert.deepEqual(staticProblems(mainnet, built('Mainnet', { exists: () => false })).length, 2);
  assert.equal(staticProblems(mainnet, { ...built('Mainnet'), html: html('Mainnet').replace(/<meta name="og:title"[^>]*>/, '') }).length, 1);
});
