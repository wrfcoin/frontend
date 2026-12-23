/** @jest-environment jsdom */
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import React from 'react';
import '@testing-library/jest-dom/jest-globals';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

Object.assign(globalThis, { __VITE_ENV__: { VITE_ENABLE_MY_STATIONS: 'true', VITE_WRFCOIN_CHAIN_ID: '888', VITE_WRFCOIN_NETWORK_ID: 'testnet' } });
const register = jest.fn<(r: unknown) => Promise<unknown>>();
const mine = jest.fn<() => Promise<unknown>>();
await jest.unstable_mockModule('react-router', () => ({ useNavigate: () => jest.fn() }));
const icons = ['ArrowBack', 'ArrowForward', 'CheckCircle', 'MyLocation', 'Search'];
await jest.unstable_mockModule('@mui/icons-material', () => Object.fromEntries(icons.map(name => [name, () => null])));
const styles = await import('@mui/material/styles');
await jest.unstable_mockModule('@mui/material/styles', () => ({ ...styles, styled: () => () => () => null }));
await jest.unstable_mockModule('react-leaflet', () => Object.fromEntries(['MapContainer', 'TileLayer', 'Marker', 'Circle'].map(k => [k, () => null]).concat([['useMapEvents', () => null]])));
await jest.unstable_mockModule('../../services/authTokenStore', () => ({ getAuthToken: () => 'token', setAuthToken: () => {}, clearAuthToken: () => {}, subscribeAuthToken: () => () => {} }));
await jest.unstable_mockModule('../../services/apiClient', () => ({
  FAUCET_DISCLAIMER: '', walletService: {},
  stationRegistrationService: {
    registerStation: register, getMyStations: mine, verifyStationKey: jest.fn(), requestFaucetChallenge: jest.fn(), claimFaucet: jest.fn(),
    getStationRewardProgress: jest.fn(async () => { throw new Error('not under test'); }),
  },
}));
const { ConfirmStep } = await import('../ConnectStationPage');
const { default: ManualSetupFlow } = await import('../../components/Onboarding/ManualSetupFlow');

const list = (...names: string[]) => ({ stations: names.map((name, i) => ({ alias: `st_00000000000${i}`, name, status: null, lastReadingAt: null })), truncated: false, passkeyLater: false, dropped: 0 });
const lost = Object.assign(new Error('Request timed out'), { status: 0 });
const form = { name: 'Garden', latitude: '10.1', longitude: '-20.1', location: '', apiKey: 'k', appKey: 'a', hardware: '' };
const confirm = () => render(<ConfirmStep address={'0x' + 'a'.repeat(40)} form={form} />);
const button = () => screen.getByRole('button', { name: 'Register Station' });
const press = async (b: HTMLElement) => { fireEvent.click(b); await act(async () => { await jest.advanceTimersByTimeAsync(5_000); }); };
beforeEach(() => { jest.useFakeTimers(); register.mockReset(); mine.mockReset(); });
afterEach(() => { cleanup(); jest.useRealTimers(); });

it('lost answer, station on the list: says it is registered and turns the button off', async () => {
  mine.mockResolvedValueOnce(list('Old')).mockResolvedValue(list('Old', 'Garden')); register.mockRejectedValue(lost);
  confirm(); await press(button());
  expect(screen.getByTestId('station-found')).toHaveTextContent('Your station is registered');
  expect(screen.getByTestId('station-found')).toHaveTextContent('Garden is on your station list');
  expect(button()).toBeDisabled();
  expect(document.body.textContent).not.toMatch(/timed out/);
  expect(register).toHaveBeenCalledTimes(1);
});

it('lost answer, not on the list: asks to wait, and a second press may register it', async () => {
  mine.mockResolvedValue(list()); register.mockRejectedValueOnce(lost).mockResolvedValue({ stationId: 'pws-1' });
  confirm(); await press(button());
  expect(screen.getByText(/Your station may already be registered\. Wait a minute/)).toBeInTheDocument();
  expect(button()).toBeEnabled();
  await press(button());
  expect(screen.getByText('Station registered')).toBeInTheDocument();
});

it('the device is taken after a lost answer: says the first try most likely worked', async () => {
  mine.mockRejectedValue(new Error('off')); register.mockRejectedValueOnce(lost).mockRejectedValue(Object.assign(new Error('MAC_TAKEN'), { status: 409 }));
  confirm(); await press(button()); await press(button());
  expect(screen.getByText(/most likely by your first try/)).toBeInTheDocument();
  expect(screen.queryByText('This station is already connected')).not.toBeInTheDocument();
  expect(button()).toBeDisabled();
});

it('manual setup does the same', async () => {
  mine.mockResolvedValueOnce(list()).mockResolvedValue(list('Garden')); register.mockRejectedValue(lost);
  const onComplete = jest.fn();
  render(<ManualSetupFlow onComplete={onComplete} onBack={() => {}} />);
  await press(screen.getByText('Ecowitt'));
  for (let i = 0; i < 3; i += 1) await press(screen.getByRole('button', { name: 'Continue' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Garden' } });
  await press(screen.getByRole('button', { name: 'Finish Setup' }));
  expect(screen.getByTestId('station-found')).toHaveTextContent('Garden is on your station list');
  expect(screen.getByRole('button', { name: 'Finish Setup' })).toBeDisabled();
  expect(register).toHaveBeenCalledTimes(1);
  expect(onComplete).not.toHaveBeenCalled();
  // Another name is another station.
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Roof' } });
  expect(screen.queryByTestId('station-found')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Finish Setup' })).toBeEnabled();
});
