/** @jest-environment jsdom */
import React from 'react';
import { expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react';

// Today's testnet build: chain 888, no network id set (testnet), no switch link configured.
// Reflect.set, not an assignment or defineProperty: in a JS file both declare the global and widen its type for every test file.
Reflect.set(globalThis, '__VITE_ENV__', { VITE_WRFCOIN_CHAIN_ID: '888' });
const { default: NetworkSwitch } = await import('../NetworkSwitch');
const network = await import('../../../config/network');

it('the default build is Testnet, with no link while VITE_OTHER_NETWORK_URL is unset', () => {
  render(<NetworkSwitch />);
  expect(screen.getByTestId('network-current').textContent).toBe('Testnet');
  expect(screen.queryByTestId('network-other')).toBeNull();
  expect(network.WRFCOIN_NETWORK_ID).toBe('testnet');
  expect(network.NETWORK_NAME).toBe('WRFCoin Testnet');
});

it('a testnet build refuses to sign for mainnet', () => {
  expect(() => network.assertSigningNetwork('888', 'testnet')).not.toThrow();
  expect(() => network.assertSigningNetwork('111', 'mainnet')).toThrow('Wrong signing network');
  expect(() => network.assertSigningNetwork('888', 'mainnet')).toThrow('Wrong signing network');
});
