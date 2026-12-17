/** @jest-environment jsdom */
import React from 'react';
import { jest, expect, it } from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

Reflect.set(globalThis, '__VITE_ENV__', { VITE_WRFCOIN_CHAIN_ID: '111', VITE_WRFCOIN_NETWORK_ID: 'mainnet' });
const result = { data: undefined, error: null, isLoading: false, isError: false };
const denied = { ...result, error: Object.assign(new Error('sign in'), { authRequired: true }), isError: true };

await jest.unstable_mockModule('react-router', () => ({ useNavigate: () => jest.fn() }));
await jest.unstable_mockModule('../../hooks/api/useWeatherQueries', () => ({ useWeatherStations: () => denied, useWeatherStationSnapshots: () => result }));
await jest.unstable_mockModule('../../hooks/api/useBackendHealth', () => ({
  useBackendHealth: () => result, isBackendUnavailableError: () => false, getBackendUnavailableMessage: () => null,
  isAuthRequiredError: (e: unknown) => Boolean((e as { authRequired?: boolean } | null)?.authRequired),
}));
await jest.unstable_mockModule('../../services/api', () => ({ blockchainAPI: { getInfo: async () => ({ blockHeight: 42 }) } }));
const { default: WeatherContributorHome } = await import('../WeatherContributorHome');

it('a mainnet build names its network and does not say a testnet is live', async () => {
  render(<QueryClientProvider client={new QueryClient()}><WeatherContributorHome /></QueryClientProvider>);
  expect(await screen.findByText('Mainnet node — block 42')).toBeInTheDocument();
  expect(screen.getByTestId('contributor-home-mainnet-facts')).toHaveTextContent('WRFCoin Mainnet · Chain 111');
  expect(document.body.textContent).not.toMatch(/Testnet live|live on the testnet/);
});
