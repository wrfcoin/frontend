/** @jest-environment jsdom */
import { jest } from '@jest/globals';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

Object.assign(globalThis, { __VITE_ENV__: {
  VITE_WRFCOIN_NETWORK_ID: 'mainnet', VITE_WRFCOIN_CHAIN_ID: '111',
  VITE_ENABLE_PASSKEY_WALLET: 'true',
} });
await jest.unstable_mockModule('../../hooks/usePublicTestnetStats', () => ({ default: () => ({ blockHeight: null }) }));
const { default: PasskeyWalletPage } = await import('../PasskeyWalletPage');

test('mainnet opens existing passkeys without offering either standalone creation path', () => {
  render(<MemoryRouter><PasskeyWalletPage /></MemoryRouter>);
  expect(screen.getByRole('button', { name: 'Use an existing passkey' })).toBeTruthy();
  expect(screen.queryByTestId('passkey-create')).toBeNull();
  expect(screen.queryByTestId('passkey-create-security-key')).toBeNull();
  expect(screen.getByTestId("passkey-preview-host").textContent).toMatch(/wrfcoin.com.*preview address/i);
});
