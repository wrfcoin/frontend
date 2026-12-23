/**
 * @jest-environment jsdom
 */
import React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it } from '@jest/globals';
import '@testing-library/jest-dom';
import SiteFooter from '../SiteFooter';

afterEach(() => { cleanup(); delete globalThis.__VITE_ENV__; });
const mount = env => {
  globalThis.__VITE_ENV__ = env;
  render(<MemoryRouter><SiteFooter darkMode={false} /></MemoryRouter>);
  return within(screen.getByRole('navigation', { name: 'Help and policies' })).getAllByRole('link').map(a => a.textContent);
};

it('has help, the four policies and the test-coins sentence with the disclaimer', () => {
  expect(mount({})).toEqual(['Help', 'Terms', 'Privacy', 'API terms', 'Security']);
  // Help is readable without an account.
  expect(screen.getByText('Help')).toHaveAttribute('href', 'https://github.com/wrfcoin/testnet-support/blob/main/SUPPORT.md');
  expect(screen.getByText('Privacy')).toHaveAttribute('href', '/policies#privacy');
  expect(screen.getByRole('contentinfo')).toHaveTextContent('Testnet WRF has no monetary value, the network may reset, and no mainnet migration is promised.');
  expect(screen.getByText('Testnet disclaimer')).toHaveAttribute('href', '/testnet-disclaimer.html');
});

it('links network status only where it is served', () => {
  expect(mount({ VITE_ENABLE_STATUS_PAGE: 'true' })).toContain('Network status');
  cleanup();
  expect(mount({ VITE_ENABLE_STATUS_PAGE: 'false' })).not.toContain('Network status');
});
