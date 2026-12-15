/** @jest-environment jsdom */
import React from 'react';
import { expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react';

// A mainnet build: chain 111, network mainnet, switch link to the testnet site.
// Reflect.set, not an assignment or defineProperty: in a JS file both declare the global and widen its type for every test file.
Reflect.set(globalThis, '__VITE_ENV__', { VITE_WRFCOIN_CHAIN_ID: '111', VITE_WRFCOIN_NETWORK_ID: 'mainnet', VITE_OTHER_NETWORK_URL: 'https://testnet.example.org/', VITE_FAUCET_OPEN: 'true' });
const { default: NetworkSwitch } = await import('../NetworkSwitch');
const network = await import('../../../config/network');

it('a mainnet build marks Mainnet as current and links Testnet to the testnet site', () => {
  render(<NetworkSwitch />);
  expect(screen.getByTestId('network-current').textContent).toBe('Mainnet');
  expect(screen.getByTestId('network-current').getAttribute('aria-current')).toBe('true');
  const other = screen.getByTestId('network-other');
  expect(other.textContent).toBe('Testnet');
  expect(other.getAttribute('href')).toBe('https://testnet.example.org');
});

it('a mainnet build signs only for chain 111 / mainnet and never opens the faucet', () => {
  expect(network.NETWORK_CONFIG_ERROR).toBeNull();
  expect(network.NETWORK_NAME).toBe('WRFCoin Mainnet');
  expect(() => network.assertSigningNetwork('111', 'mainnet')).not.toThrow();
  expect(() => network.assertSigningNetwork('888', 'testnet')).toThrow('Wrong signing network');
  expect(() => network.assertSigningNetwork('111', 'testnet')).toThrow('Wrong signing network');
  expect(() => network.assertSigningNetwork('1', 'mainnet')).toThrow('Wrong signing network');
  expect(network.FAUCET_OPEN).toBe(false);
});
