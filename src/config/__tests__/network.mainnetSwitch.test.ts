import { describe, expect, it } from '@jest/globals';
import { faucetOpenFrom, networkConfigError, networkIdFrom, otherNetworkUrlFrom } from '../network';

describe('VITE_WRFCOIN_NETWORK_ID', () => {
  it('names one of the two networks; unset or blank is the testnet', () => {
    expect(networkIdFrom('mainnet')).toBe('mainnet');
    expect(networkIdFrom(' testnet ')).toBe('testnet');
    expect(networkIdFrom(undefined)).toBe('testnet');
    expect(networkIdFrom('')).toBe('testnet');
  });

  it('anything else is not a network (never silently testnet)', () => {
    for (const raw of ['Mainnet', 'main', 'wrfcoin-main', '001', 888, true]) expect(networkIdFrom(raw)).toBeNull();
  });
});

describe('network settings must agree (domain separation)', () => {
  it('accepts mainnet 111 and testnet 888/777', () => {
    expect(networkConfigError('mainnet', '111')).toBeNull();
    expect(networkConfigError('testnet', '888')).toBeNull();
    expect(networkConfigError(undefined, '777')).toBeNull();
  });

  it('refuses a mainnet build carrying a testnet chain id, and the reverse', () => {
    expect(networkConfigError('mainnet', '888')).toMatch(/testnet chain/);
    expect(networkConfigError('mainnet', '777')).toMatch(/testnet chain/);
    expect(networkConfigError('testnet', '111')).toMatch(/not a testnet chain/);
    expect(networkConfigError(undefined, '111')).toMatch(/not a testnet chain/);
  });

  it('compares chain ids as strings: "001" is not "1", and "1" is not mainnet\'s id', () => {
    for (const id of ['1','001','0111','111.0','112']) {
      expect(networkConfigError('mainnet', id)).toMatch(/111/);
    }
    expect(networkConfigError('testnet', '888.0')).toMatch(/not a testnet chain/);
  });

  it('refuses an unknown network id', () => {
    expect(networkConfigError('devnet', '111')).toMatch(/must be "testnet" or "mainnet"/);
  });
});

describe('VITE_OTHER_NETWORK_URL (the switch link)', () => {
  it('takes an https URL, trailing slash trimmed', () => {
    expect(otherNetworkUrlFrom('https://testnet.example.org/')).toBe('https://testnet.example.org');
    expect(otherNetworkUrlFrom('https://example.org/testnet')).toBe('https://example.org/testnet');
  });

  it('http only for localhost', () => {
    expect(otherNetworkUrlFrom('http://127.0.0.1:5173')).toBe('http://127.0.0.1:5173');
    expect(otherNetworkUrlFrom('http://testnet.example.org')).toBeNull();
  });

  it('refuses scripts, credentials, queries and junk', () => {
    for (const raw of ['javascript:alert(1)', 'https://u:p@example.org', 'https://example.org/?x=1', 'https://example.org/#a', 'not a url', '', undefined, 7]) {
      expect(otherNetworkUrlFrom(raw)).toBeNull();
    }
  });
});

describe('faucet', () => {
  it('opens only on the testnet build with VITE_FAUCET_OPEN=true; never on mainnet', () => {
    expect(faucetOpenFrom('testnet', 'true')).toBe(true);
    expect(faucetOpenFrom('testnet', 'false')).toBe(false);
    expect(faucetOpenFrom('testnet', undefined)).toBe(false);
    expect(faucetOpenFrom('mainnet', 'true')).toBe(false);
  });
});
