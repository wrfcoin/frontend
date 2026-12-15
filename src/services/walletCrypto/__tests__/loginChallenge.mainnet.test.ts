import { describe, expect, it } from '@jest/globals';
import { assertEd25519LoginChallenge, loginPurposeFor, resolveEd25519LoginExpectations } from '../loginChallenge';

// Mainnet launch: chain "001", network "mainnet". The backend's challenge names the network it serves
// (backend wallet-auth-service walletLoginPurpose) and keeps the chain id as the string "001".
const ADDRESS = '0x1212121212121212121212121212121212121212';
const ORIGIN = 'https://mainnet.example.org';
const now = new Date();
const later = new Date(now.getTime() + 4 * 60_000);
const challenge = (over: { purpose?: string; chain?: string; network?: string } = {}) => [
  'wrfcoin_wallet_login_ed25519_v1',
  'mainnet.example.org wants you to sign in with your WRFCoin ed25519 account:',
  ADDRESS,
  '',
  over.purpose ?? 'Sign in to WRFCoin Mainnet.',
  '',
  `URI: ${ORIGIN}`,
  'Version: 1',
  'Scheme: ed25519',
  `Chain ID: ${over.chain ?? '001'}`,
  `Network: ${over.network ?? 'mainnet'}`,
  `Nonce: ${'ab'.repeat(32)}`,
  `Issued At: ${now.toISOString()}`,
  `Expiration Time: ${later.toISOString()}`,
].join('\n');

const mainnetEnv = { VITE_WALLET_AUTH_ORIGIN: ORIGIN, VITE_WRFCOIN_CHAIN_ID: '001', VITE_WRFCOIN_NETWORK_ID: 'mainnet' };

describe('mainnet wallet login', () => {
  it('a mainnet build expects chain "001" (a leading zero is part of the id)', () => {
    const expected = resolveEd25519LoginExpectations(ADDRESS, {}, mainnetEnv);
    expect(expected.chainId).toBe('001');
    expect(expected.network).toBe('mainnet');
  });

  it('signs a challenge for chain 001 / mainnet that says "Sign in to WRFCoin Mainnet."', () => {
    const expected = resolveEd25519LoginExpectations(ADDRESS, {}, mainnetEnv);
    expect(assertEd25519LoginChallenge(challenge(), expected)).toBe(challenge());
  });

  it('refuses a challenge for another chain or network, including "001" read as 1', () => {
    const expected = resolveEd25519LoginExpectations(ADDRESS, {}, mainnetEnv);
    expect(() => assertEd25519LoginChallenge(challenge({ chain: '1' }), expected)).toThrow();
    expect(() => assertEd25519LoginChallenge(challenge({ chain: '888', network: 'testnet', purpose: 'Sign in to WRFCoin Testnet.' }), expected)).toThrow();
    expect(() => assertEd25519LoginChallenge(challenge({ purpose: 'Sign in to WRFCoin Testnet.' }), expected)).toThrow();
  });

  it('the testnet purpose line is unchanged', () => {
    expect(loginPurposeFor('testnet')).toBe('Sign in to WRFCoin Testnet.');
    expect(loginPurposeFor('mainnet')).toBe('Sign in to WRFCoin Mainnet.');
  });
});
