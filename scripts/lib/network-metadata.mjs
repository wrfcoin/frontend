// The site's name, description, link preview and web manifest for the network a build serves.
//
// These are read by crawlers, link previews and install prompts that never run the app, so they are written into
// the built files. index.html carries %SITE_…% placeholders; the web manifests in public/ hold the testnet text and
// are rewritten for a mainnet build. Which network a build serves is decided by src/config/network.ts only:
// vite.config.js passes its networkIdFrom in. Node built-ins only, so the tests run without an install.
import fs from 'node:fs';
import path from 'node:path';

const TESTNET_TITLE = 'WRFCoin - Public Weather-Data Testnet';
const TESTNET_DESCRIPTION = 'A public weather-data testnet: personal weather stations contribute observations, forecasts are published against them, and the chain rewards verified contribution. Testnet tokens have no monetary value.';
const MAINNET_TITLE = 'WRFCoin Mainnet - Weather-Data Blockchain';
// True before launch and after it: it does not say mainnet has started, and it promises no reward.
const MAINNET_DESCRIPTION = 'WRFCoin Mainnet, a public blockchain for weather data: personal weather stations contribute observations and forecasts are published against them. Balances start at zero and there is no sale. Launch status is on the site.';

/** An https origin from a VITE_WALLET_AUTH_ORIGIN value (the public address this build is served at), or null. */
export function siteOriginFrom(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
}

/** The values behind the placeholders in index.html. `origin` is null when a mainnet build does not name its address. */
export function siteMetadata(network, origin = null) {
  if (network !== 'mainnet') {
    return {
      TITLE: TESTNET_TITLE, DESCRIPTION: TESTNET_DESCRIPTION, LOADING: 'Loading WRFCoin testnet...', URL: 'https://wrfcoin.com/',
      IMAGE: 'https://wrfcoin.com/og-testnet.png', IMAGE_ALT: 'WRFCoin public weather-data testnet', IMAGE_WIDTH: '1200', IMAGE_HEIGHT: '630',
      TWITTER_CARD: 'summary_large_image',
    };
  }
  return {
    TITLE: MAINNET_TITLE, DESCRIPTION: MAINNET_DESCRIPTION, LOADING: 'Loading WRFCoin Mainnet...', URL: origin ? `${origin}/` : null,
    // The large preview picture has "testnet" drawn in it, so mainnet uses the logo.
    IMAGE: `${origin ?? ''}/icons/icon-512x512.png`, IMAGE_ALT: 'WRFCoin logo', IMAGE_WIDTH: '512', IMAGE_HEIGHT: '512',
    TWITTER_CARD: 'summary',
  };
}

/** index.html with its placeholders filled in. Without a known address, the tags that state one are left out. */
export function applyToHtml(html, network, origin = null) {
  const values = siteMetadata(network, origin);
  const source = values.URL === null ? html.replace(/^.*%SITE_URL%.*\n/gm, '') : html;
  return source.replace(/%SITE_([A-Z_]+)%/g, (placeholder, key) => {
    if (typeof values[key] !== 'string') throw new Error(`index.html: unknown placeholder ${placeholder}`);
    return values[key];
  });
}

/** The web manifest for a network: the file in public/ as it is for testnet; name, text and shortcuts for mainnet. */
export function manifestFor(network, manifest) {
  if (network !== 'mainnet') return manifest;
  return {
    ...manifest,
    name: 'WRFCoin Mainnet',
    description: MAINNET_DESCRIPTION,
    shortcuts: [{ name: 'Mainnet', url: '/mainnet', description: 'Launch status and ways to earn' }],
  };
}

export const MANIFEST_FILES = ['manifest.webmanifest', 'manifest.json'];

/** Vite plugin: the functions above, for the build and for the dev server. */
export function networkMetadata({ networkIdFrom }) {
  let network = 'testnet';
  let origin = null;
  let publicDir = '';
  const manifestText = file => `${JSON.stringify(manifestFor(network, JSON.parse(fs.readFileSync(path.join(publicDir, file), 'utf8'))), null, 2)}\n`;
  return {
    name: 'wrfcoin-network-metadata',
    configResolved(config) {
      network = networkIdFrom(config.env.VITE_WRFCOIN_NETWORK_ID) ?? 'testnet';
      origin = siteOriginFrom(config.env.VITE_WALLET_AUTH_ORIGIN);
      publicDir = config.publicDir;
      if (config.command === 'build' && network === 'mainnet' && !origin) {
        config.logger.warn('mainnet build without an https VITE_WALLET_AUTH_ORIGIN: the page has no canonical address');
      }
    },
    transformIndexHtml: { order: 'pre', handler: html => applyToHtml(html, network, origin) },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = (req.url ?? '').split('?')[0].slice(1);
        if (network !== 'mainnet' || !MANIFEST_FILES.includes(file)) return next();
        res.setHeader('Content-Type', 'application/manifest+json');
        return res.end(manifestText(file));
      });
    },
    // After Vite has copied public/ into the output.
    writeBundle(options) {
      if (network !== 'mainnet') return;
      for (const file of MANIFEST_FILES) {
        const built = path.join(options.dir, file);
        if (fs.existsSync(built)) fs.writeFileSync(built, manifestText(file));
      }
    },
  };
}
