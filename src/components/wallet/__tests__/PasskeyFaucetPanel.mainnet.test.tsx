/** @jest-environment jsdom */
import React from 'react';
import { expect, it } from '@jest/globals';
import { render } from '@testing-library/react';

Reflect.set(globalThis, '__VITE_ENV__', { VITE_WRFCOIN_CHAIN_ID: '111', VITE_WRFCOIN_NETWORK_ID: 'mainnet', VITE_FAUCET_OPEN: 'true' });
const { PasskeyFaucetPanel } = await import('../PasskeyFaucetPanel');

it('a mainnet build shows no faucet panel at all', () => {
  const { container } = render(<PasskeyFaucetPanel address={`0x${'a'.repeat(40)}`} onClaimed={() => undefined} />);
  expect(container.innerHTML).toBe('');
});
