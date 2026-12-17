/** @jest-environment jsdom */
// The mainnet build (chain 111) of /onboarding: no faucet, no Fund step, and nothing that calls it a testnet wallet.
import { jest, beforeEach, expect, it } from '@jest/globals';
import React from 'react';
import '@testing-library/jest-dom/jest-globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

// VITE_FAUCET_OPEN is set by mistake on purpose: a mainnet build must ignore it.
Reflect.set(globalThis, '__VITE_ENV__', {
  VITE_WRFCOIN_CHAIN_ID: '111', VITE_WRFCOIN_NETWORK_ID: 'mainnet', VITE_FAUCET_OPEN: 'true',
  VITE_PUBLIC_READONLY_PATHS: 'true', VITE_ENABLE_PASSKEY_WALLET: 'true', VITE_ENABLE_CHAIN_PROTECTIONS: 'true',
});

await jest.unstable_mockModule('../../contexts/WalletContext.jsx', () => ({
  useWallet: () => ({ isConnected: false, isConnecting: false, account: null, chainId: null }),
}));
await jest.unstable_mockModule('react-router', () => ({ useNavigate: () => jest.fn(), useLocation: () => ({ state: null }) }));
await jest.unstable_mockModule('../../components/auth/SocialLoginButton', () => ({ SocialLoginButton: () => null, default: () => null }));
// The 12-word setup, reduced to "finish": it calls onComplete as a real unlock does.
await jest.unstable_mockModule('../../components/wallet/WebWalletSetup', () => ({
  default: ({ onComplete }: { onComplete: (address: string) => void }) =>
    React.createElement('button', { onClick: () => onComplete('0x' + 'd'.repeat(40)) }, 'Finish 12-word setup'),
}));

const { default: OnboardingPage } = await import('../OnboardingPage');
const { MAINNET_FACTS } = await import('../../config/mainnetFacts');
const fetchMock = jest.fn();

beforeEach(() => {
  localStorage.clear();
  fetchMock.mockReset();
  Reflect.set(globalThis, 'fetch', fetchMock);
});

const text = () => document.body.textContent ?? '';

it('the wallet step says what is different on mainnet and offers no test coins', () => {
  render(<OnboardingPage />);
  expect(text()).toContain('Set up your wallet for WRFCoin Mainnet');
  for (const fact of MAINNET_FACTS) expect(screen.getByText(fact)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Launch status and ways to earn' })).toHaveAttribute('href', '/mainnet');
  expect(text()).not.toMatch(/testnet wallet|test WRF|Get test coins|Fund|earns rewards/i);
  expect(screen.queryByTestId('onboarding-faucet-terms')).toBeNull();
});

it('finishing the wallet goes past any funding to the end, without one faucet request', async () => {
  render(<OnboardingPage />);
  expect(screen.queryByTestId('onboarding-passkey-primary')).toBeNull();
  expect(screen.queryByTestId('onboarding-phrase-toggle')).toBeNull();
  fireEvent.click(screen.getByText('Finish 12-word setup'));
  expect(await screen.findByTestId('hardware-unsupported')).toHaveTextContent('not supported on WRFCoin Mainnet yet');
  expect(text()).not.toMatch(/Fund|faucet/i);
  fireEvent.click(screen.getByText('Skip This Step'));
  await waitFor(() => expect(text()).toContain('You\'re All Set!'));
  expect(text()).toContain('Balance: a new mainnet wallet starts at zero');
  expect(text()).toContain('Hardware Wallet: Skipped');
  expect(screen.getByText('Review security key options')).toBeInTheDocument();
  expect(text()).not.toMatch(/Tokens:|testnet wallet|WRFCoin testnet|faucet/i);
  expect(fetchMock).not.toHaveBeenCalled();
});
