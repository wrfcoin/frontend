/** @jest-environment jsdom */
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@testing-library/jest-dom/jest-globals';

globalThis.__VITE_ENV__ = { VITE_WRFCOIN_CHAIN_ID: '111', VITE_WRFCOIN_NETWORK_ID: 'mainnet' };
const { default: Launch } = await import('../PublicMainnetLaunchPage');
const { default: Policies } = await import('../PublicPolicyPage');
afterEach(cleanup);

// Preview builds may display the pending state. Run npm run check:mainnet-publication
// before a public release, then independently verify the destinations and content.
const releaseCheck = process.env.REQUIRE_MAINNET_PUBLICATION === '1' ? test : test.skip;

releaseCheck.each(['genesis', 'emission', 'keys', 'earned', 'join'])('published launch document %s', key => {
  render(<MemoryRouter><Launch /></MemoryRouter>);
  const row = screen.getByTestId(`mainnet-doc-${key}`);
  const link = within(row).getByRole('link');
  expect(link.getAttribute('href')).toMatch(/^(https:\/\/[^/\s]+|\/(?!\/)[^\s]+)/);
});

releaseCheck.each(['terms', 'privacy', 'api-terms', 'security'])('published policy %s', id => {
  render(<MemoryRouter><Policies /></MemoryRouter>);
  const section = document.getElementById(id).closest('section');
  expect(section).not.toHaveTextContent(/pending review/i);
  expect(within(section).getAllByRole('heading', { level: 3 }).length).toBeGreaterThan(0);
});
