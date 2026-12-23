/**
 * Network configuration for the WRFCoin wallet surface.
 *
 * Centralizes testnet-truthful labels and the optional block-explorer URL so
 * wallet components never hard-code "Ethereum"/"Mainnet"/Etherscan. The
 * explorer URL is read from the environment; when it is not configured the UI
 * renders plain text instead of a (wrong) link.
 */

/**
 * One site build serves ONE network (mainnet launch, 2027-01-16). The network is a build setting,
 * VITE_WRFCOIN_NETWORK_ID ("testnet" or "mainnet"; unset means "testnet"), together with
 * VITE_WRFCOIN_CHAIN_ID ("888" testnet, "111" mainnet, DECISIONS 1af976e). Every signature this site makes binds that
 * chain id and network id, and every request goes to this site's own /api, which relays to that
 * network's node only. So a transfer signed on one network cannot be sent to, or accepted by, the
 * other. The Mainnet/Testnet switch is a link to the other network's site (VITE_OTHER_NETWORK_URL),
 * never a toggle inside one page.
 */
export type NetworkId = 'testnet' | 'mainnet';

/** The network id from a VITE_WRFCOIN_NETWORK_ID value, or null when it names neither network. */
export function networkIdFrom(raw: unknown): NetworkId | null {
  if (raw === undefined || raw === null) return 'testnet';
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed === '') return 'testnet';
  return trimmed === 'testnet' || trimmed === 'mainnet' ? trimmed : null;
}

const CONFIGURED_NETWORK_ID = networkIdFrom(import.meta.env?.VITE_WRFCOIN_NETWORK_ID);

/**
 * The network this build serves. A value that names neither network falls back to "testnet" for
 * labels, but NETWORK_CONFIG_ERROR is then set and signing refuses (see assertSigningNetwork).
 */
export const WRFCOIN_NETWORK_ID: NetworkId = CONFIGURED_NETWORK_ID ?? 'testnet';

/** True for the mainnet build. */
export const IS_MAINNET = WRFCOIN_NETWORK_ID === 'mainnet';

/** Short label shown next to balances, addresses and in the site header: "Mainnet" or "Testnet". */
export const NETWORK_LABEL = IS_MAINNET ? 'Mainnet' : 'Testnet';

/** Human-readable name of the active WRFCoin network. */
export const NETWORK_NAME = IS_MAINNET ? 'WRFCoin Mainnet' : 'WRFCoin Testnet';

/**
 * The WRFCoin chain id from the build (VITE_WRFCOIN_CHAIN_ID; the testnet image
 * passes 777), or null when the build sets none. Never a literal here: a wrong
 * constant made every wallet look like it was on the wrong network.
 */
export const WRFCOIN_CHAIN_ID: string | null = (() => {
  const raw = import.meta.env?.VITE_WRFCOIN_CHAIN_ID;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
})();

/** Chain ids that belong to the test networks (888 today, 777 in older images and fixtures). */
const TESTNET_CHAIN_IDS = new Set(['777', '888']);

/**
 * Why this build's network settings contradict each other, or null when they agree: a network id
 * that is neither network, or a chain id from the other network (a mainnet build signing for 888,
 * or a testnet build signing for a non-test chain such as 111). Compared as strings, never numbers:
 * "0111" or "111.0" is not "111".
 */
export function networkConfigError(networkRaw: unknown, chainId: string | null): string | null {
  const network = networkIdFrom(networkRaw);
  if (network === null) return 'VITE_WRFCOIN_NETWORK_ID must be "testnet" or "mainnet"';
  if (chainId === null) return null;
  if (network === 'mainnet' && TESTNET_CHAIN_IDS.has(chainId)) return `chain ${chainId} is a testnet chain; this is a mainnet build`;
  if (network === 'mainnet' && chainId !== '111') return 'Mainnet requires the exact chain ID 111';
  if (network === 'testnet' && !TESTNET_CHAIN_IDS.has(chainId)) return `chain ${chainId} is not a testnet chain; this is a testnet build`;
  return null;
}

export const NETWORK_CONFIG_ERROR: string | null = networkConfigError(
  import.meta.env?.VITE_WRFCOIN_NETWORK_ID,
  WRFCOIN_CHAIN_ID,
);

/**
 * Throws unless this build can sign for (chainId, networkId): both must be this build's own, and
 * the build's settings must agree. Every signer calls this before it signs anything.
 */
export function assertSigningNetwork(chainId: string, networkId: string): void {
  if (NETWORK_CONFIG_ERROR || !WRFCOIN_CHAIN_ID || chainId !== WRFCOIN_CHAIN_ID || networkId !== WRFCOIN_NETWORK_ID) {
    throw new Error('Wrong signing network');
  }
}

/**
 * The other network's site, for the Mainnet/Testnet switch (VITE_OTHER_NETWORK_URL, an absolute
 * https URL; http only for localhost). Null when unset or not a plain URL: the switch then shows
 * this network's label without a link.
 */
export function otherNetworkUrlFrom(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return null;
    if (url.username || url.password || url.search || url.hash) return null;
    return url.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export const OTHER_NETWORK_URL: string | null = otherNetworkUrlFrom(import.meta.env?.VITE_OTHER_NETWORK_URL);

/** The other network's label, for "Switch to …". */
export const OTHER_NETWORK_LABEL = IS_MAINNET ? 'Testnet' : 'Mainnet';

/**
 * Whether the faucet may be offered: only on the testnet build, and only when VITE_FAUCET_OPEN is
 * "true". Mainnet has no faucet (zero balances at genesis; coins come from rewards only).
 */
export function faucetOpenFrom(network: NetworkId, raw: unknown): boolean {
  return network === 'testnet' && raw === 'true';
}

export const FAUCET_OPEN = faucetOpenFrom(WRFCOIN_NETWORK_ID, import.meta.env?.VITE_FAUCET_OPEN);

/** Native currency symbol used for balances and fees. */
export const NATIVE_SYMBOL = 'WRF';

/**
 * The block-explorer setting from the build (VITE_EXPLORER_URL):
 *   - unset or empty: no explorer; links render as plain text.
 *   - "self": this site's own read-only pages, /explore/tx/<hash> and
 *     /explore/address/<address> (they read the public API on this origin).
 *   - an absolute URL: an external explorer serving <base>/tx/<hash> and
 *     <base>/address/<address>. Trailing slashes are trimmed.
 * "self" is explicit, not the unset default, so a build only links to the
 * on-site pages once the backend that answers them is deployed.
 */
export const EXPLORER_SELF = 'self';

/** The explorer base for a VITE_EXPLORER_URL value: '/explore' for "self", null for none. */
export function explorerBaseFrom(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (trimmed.toLowerCase() === EXPLORER_SELF) return '/explore';
  return trimmed.length > 0 ? trimmed : null;
}

export const EXPLORER_BASE_URL: string | null = explorerBaseFrom((import.meta as any)?.env?.VITE_EXPLORER_URL);

/** Whether a block explorer is configured for the active network. */
export const hasExplorer = (): boolean => EXPLORER_BASE_URL !== null;

/**
 * Build an explorer URL for a transaction hash, or null when no explorer is
 * configured (callers should then render the hash as plain text).
 */
export const explorerTxUrl = (hash: string): string | null => {
  if (!EXPLORER_BASE_URL || !hash) return null;
  return `${EXPLORER_BASE_URL}/tx/${encodeURIComponent(hash)}`;
};

/**
 * Build an explorer URL for an address, or null when no explorer is configured.
 */
export const explorerAddressUrl = (address: string): string | null => {
  if (!EXPLORER_BASE_URL || !address) return null;
  return `${EXPLORER_BASE_URL}/address/${encodeURIComponent(address)}`;
};
