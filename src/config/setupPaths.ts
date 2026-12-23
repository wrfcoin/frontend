/** The passkey wallet's part of /wallet. Always this address, so a link to it never opens the phrase wallet. */
export const PASSKEY_WALLET_PATH = '/wallet#passkey';

/**
 * The two parts of Get started (/onboarding) that other pages lead to. Links that mean "create or open a wallet" go
 * to the wallet part, which locks the previous wallet each time it opens; the first view and the station part do not.
 */
export const WALLET_SETUP_PATH = '/onboarding#wallet';
export const STATION_SETUP_PATH = '/onboarding#station';
