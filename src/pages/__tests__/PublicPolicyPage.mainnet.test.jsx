/** @jest-environment jsdom */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@testing-library/jest-dom/jest-globals';
globalThis.__VITE_ENV__ = {VITE_WRFCOIN_CHAIN_ID:'111',VITE_WRFCOIN_NETWORK_ID:'mainnet'};
const { default: Page } = await import('../PublicPolicyPage');
test.each([
  ['/terms','Mainnet Terms of Use'],
  ['/privacy','Mainnet Privacy Notice'],
  ['/api-terms','Mainnet API Terms'],
  ['/security','Mainnet Security and Reporting'],
])('%s identifies the network and shows its review status', (path,title)=>{
  render(<MemoryRouter initialEntries={[path]}><Page /></MemoryRouter>);
  expect(screen.getByRole('heading',{level:1})).toHaveTextContent(title);
  expect(document.body).toHaveTextContent('Mainnet · Chain 111');
  expect(document.body).toHaveTextContent('Pending review');
  expect(document.body).toHaveTextContent('No effective date has been set');
  expect(screen.queryAllByRole('heading')).toHaveLength(1);
  if (path === '/security') expect(screen.getByRole('link', {name: /security team/i})).toHaveAttribute('href', 'mailto:security@wrfcoin.com');
  expect(document.body.textContent).not.toMatch(/Effective August|WRFCoin public testnet/i);
  expect(screen.getByRole('navigation').querySelectorAll('a')).toHaveLength(4);
});
