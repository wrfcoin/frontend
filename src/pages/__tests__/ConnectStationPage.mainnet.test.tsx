/** @jest-environment jsdom */
// The mainnet build (chain 111) of /earn and /connect-station: a 12-word wallet skips Fund, as a passkey wallet does.
import { jest, expect, it } from '@jest/globals';
import React from 'react';
import '@testing-library/jest-dom/jest-globals';
import { fireEvent, render, screen } from '@testing-library/react';

Reflect.set(globalThis, '__VITE_ENV__', {
  VITE_WRFCOIN_CHAIN_ID: '111', VITE_WRFCOIN_NETWORK_ID: 'mainnet', VITE_FAUCET_OPEN: 'true', VITE_PUBLIC_READONLY_PATHS: 'true',
});
const OWNED = `0x${'ab'.repeat(20)}`;
const requestFaucetChallenge = jest.fn();

await jest.unstable_mockModule('../../hooks/useOwnedFirstPartyAddress', () => ({ useOwnedFirstPartyAddress: () => OWNED }));
await jest.unstable_mockModule('react-router', () => ({ useNavigate: () => jest.fn() }));
await jest.unstable_mockModule('../../services/apiClient', () => ({
  FAUCET_DISCLAIMER: 'Experimental testnet only.',
  walletService: {},
  stationRegistrationService: { requestFaucetChallenge, claimFaucet: jest.fn() },
}));

const { default: ConnectStationPage, PHRASE_OWNER_EARNS, PasskeyNotEarningYet } = await import('../ConnectStationPage');
const steps = () => [...document.querySelectorAll('.MuiStepLabel-label')].map(el => el.textContent);

it('a 12-word wallet goes straight to the station; there is no Fund step or label', () => {
  render(<ConnectStationPage />);
  expect(steps()).toEqual(['Wallet', 'Station', 'Confirm']);
  fireEvent.click(screen.getByText('Use this wallet'));
  expect(document.querySelector('.MuiStepLabel-label.Mui-active')).toHaveTextContent('Station');
  expect(document.querySelectorAll('.MuiStepLabel-label.Mui-completed')).toHaveLength(1);
  expect(document.body.textContent).not.toMatch(/Fund|faucet|test WRF|testnet/i);
  expect(requestFaucetChallenge).not.toHaveBeenCalled();
});

it('the notes about who can earn promise nothing', () => {
  render(<PasskeyNotEarningYet />);
  expect(document.body.textContent).not.toMatch(/rewards start/);
  expect(PHRASE_OWNER_EARNS).not.toMatch(/earns rewards/);
});
