/**
 * What someone opening the mainnet site (chain 111) needs to know before they make a wallet. Shown on the
 * mainnet home page, in onboarding and on the contributor home, so all three say the same thing.
 *
 * Every line has to be true both before and after launch: nothing here says mainnet has started, and nothing
 * promises a reward. Launch status and the ways to earn live on /mainnet (pages/PublicMainnetLaunchPage).
 */
export const MAINNET_FACTS = [
  'Your mainnet balance starts at zero.',
  'Test coins stay on Testnet. They have no value and do not carry over.',
  'Stations register again on Mainnet, even if they were already on Testnet.',
  'There is no sale and no mainnet faucet.',
  'Check which activities currently earn WRF before you begin.',
] as const;

/** Where launch status and the list of ways to earn are kept. */
export const MAINNET_STATUS_PATH = '/mainnet';

/** The planned mainnet date, unconfirmed: the front page and /mainnet both read it here. */
export const MAINNET_TARGET_DATE = 'January 16, 2027';
