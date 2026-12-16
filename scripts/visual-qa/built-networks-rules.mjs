// What a built site may and may not say about its network, as pure functions over what the browser saw
// (built-networks.mjs collects it). Only Node built-ins here, so the rules are unit-tested without a browser.

/**
 * The two public builds: the settings each is built with and what it must show for them. `origin` is a reserved
 * example address the browser is given for each site; the built files are served to it from disk.
 */
export const PROFILES = {
  testnet: {
    networkId: 'testnet', chainId: '888', label: 'Testnet', origin: 'https://testnet.example.org', otherLabel: 'Mainnet', otherUrl: 'https://mainnet.example.org',
    homeHeading: /testnet/i, steps: { onboarding: ['Wallet Setup', 'Fund Wallet', 'Hardware Wallet', 'Complete'], station: ['Wallet', 'Fund', 'Station', 'Confirm'] },
  },
  mainnet: {
    networkId: 'mainnet', chainId: '111', label: 'Mainnet', origin: 'https://mainnet.example.org', otherLabel: 'Testnet', otherUrl: 'https://testnet.example.org',
    homeHeading: /mainnet/i, steps: { onboarding: ['Wallet Setup', 'Hardware Wallet', 'Complete'], station: ['Wallet', 'Station', 'Confirm'] },
  },
};

/** Text that invites someone on mainnet to test coins, a faucet or a funding step, or calls the site a testnet. */
export const MAINNET_FORBIDDEN = [
  ['test coin invitation', /get (free )?test coins|claim (some )?(free )?test|test WRF per claim|free test coins|once you have a\s+wallet: 10 test/i],
  ['funding step', /fund (your )?wallet|continue without test tokens/i],
  ['faucet', /(testnet faucet|from the faucet|faucet (is|has|sends|keeps|request|will))/i],
  ['testnet welcome', /testnet wallet|join the testnet|explore the testnet|public weather-data testnet|connected to testnet/i],
  ['testnet presented as this site', /testnet live|(live |available |numbers |forecasting )?(on|from) (the|this) testnet\b(?! site)|testnet (proposals|overview|address)|testnet WRF has no monetary value/i],
];

/** Text without the sentences that are explicitly about the other network, which a mainnet page may carry. */
export function withoutLabelledTestnetNotes(text, notes = []) {
  return notes.reduce((rest, note) => (note ? rest.split(note).join(' ') : rest), text);
}

/** Problems with the served HTML and web manifest: what a crawler, a link preview or an install prompt reads. */
export function staticProblems(profile, { html, manifest, exists }) {
  const problems = [];
  const visible = html.replace(/<!--[\s\S]*?-->/g, '');
  const meta = name => new RegExp(`<meta\\s+(?:name|property)="${name}"\\s+content="([^"]*)"`).exec(visible)?.[1] ?? null;
  const fields = { title: /<title>([^<]*)<\/title>/.exec(visible)?.[1] ?? null, 'og:title': meta('og:title'), 'twitter:title': meta('twitter:title'),
    description: meta('description'), 'og:description': meta('og:description'), 'twitter:description': meta('twitter:description') };
  const own = new RegExp(profile.label, 'i');
  for (const [name, value] of Object.entries(fields)) {
    if (!value) problems.push(`html: ${name} is missing`);
    else if (!own.test(value)) problems.push(`html: ${name} does not name ${profile.label}: "${value}"`);
  }
  if (!new RegExp(`Loading WRFCoin ${profile.label}`, 'i').test(visible)) problems.push(`html: the loading text does not say ${profile.label}`);
  for (const name of ['og:image', 'twitter:image']) {
    const image = meta(name);
    if (!image) { problems.push(`html: ${name} is missing`); continue; }
    if (!exists(new URL(image).pathname)) problems.push(`html: ${name} is not in the build: ${image}`);
  }
  if (!own.test(manifest.name ?? '')) problems.push(`manifest: name does not name ${profile.label}: "${manifest.name}"`);
  if (!(manifest.shortcuts ?? []).some(s => own.test(s.name))) problems.push(`manifest: no shortcut names ${profile.label}`);
  if (profile.networkId === 'mainnet') {
    if (/testnet/i.test(visible)) problems.push(`html: says testnet: "${/.{0,40}testnet.{0,40}/i.exec(visible)[0].trim()}"`);
    if (/testnet/i.test(JSON.stringify(manifest))) problems.push('manifest: says testnet');
  }
  return problems;
}

/**
 * Problems with one opened page.
 * seen: { path, h1, text, networkLabel, switchLink: {text, href}|null, testnetBanner, externalLinks: [{text, href}], apiCalls, pageErrors, overflowX, notes }
 */
export function pageProblems(profile, seen) {
  const problems = [];
  const at = message => problems.push(`${seen.path}: ${message}`);
  if (!seen.h1) at('no heading');
  else if (/not found|page (is )?missing|not available on this site|404/i.test(seen.h1)) at(`the page is not served: "${seen.h1}"`);
  if (seen.networkLabel !== profile.label) at(`network label is "${seen.networkLabel}", not "${profile.label}"`);
  if (seen.switchLink?.text !== profile.otherLabel || seen.switchLink?.href?.replace(/\/$/, '') !== profile.otherUrl) at(`the network switch does not go to ${profile.otherUrl}`);
  if (seen.pageErrors?.length) at(`page error: ${seen.pageErrors[0]}`);
  if (seen.overflowX) at('horizontal overflow');
  if (seen.path === '/' && !profile.homeHeading.test(seen.h1 ?? '')) at(`home heading is "${seen.h1}"`);
  if (profile.networkId === 'mainnet') {
    const text = withoutLabelledTestnetNotes(seen.text, seen.notes);
    for (const [what, pattern] of MAINNET_FORBIDDEN) {
      const hit = pattern.exec(text);
      if (hit) at(`${what}: "${text.slice(Math.max(0, hit.index - 40), hit.index + hit[0].length + 40).trim()}"`);
    }
    if (seen.testnetBanner) at('shows the testnet banner');
    for (const link of seen.externalLinks ?? []) {
      if (link.href.startsWith(profile.otherUrl) && !/testnet/i.test(link.text)) at(`unlabelled link to the testnet site: "${link.text}"`);
    }
    const faucet = (seen.apiCalls ?? []).find(p => /\/faucet\/(challenge|claim)/.test(p));
    if (faucet) at(`asked the faucet: ${faucet}`);
  } else if (seen.path === '/' && !/get test coins/i.test(seen.text)) at('the testnet home no longer links the faucet');
  return problems;
}

/** Problems with a step list ("Wallet", "Fund", …). */
export function stepProblems(profile, page, steps) {
  const want = profile.steps[page];
  return JSON.stringify(steps) === JSON.stringify(want) ? [] : [`${page}: steps are ${steps.join(' > ')}, not ${want.join(' > ')}`];
}
