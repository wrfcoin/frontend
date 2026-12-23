/** @jest-environment jsdom */
import React from 'react';
import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '@testing-library/jest-dom/jest-globals';
globalThis.__VITE_ENV__ = {VITE_WRFCOIN_CHAIN_ID:'111',VITE_WRFCOIN_NETWORK_ID:'mainnet'};
const { default: Page } = await import('../PublicPolicyPage');
const BEFORE = JSON.parse(readFileSync('src/pages/__fixtures__/policyTexts.mainnet.json', 'utf8'));
test.each([
  ['terms','Mainnet Terms of Use'],
  ['privacy','Mainnet Privacy Notice'],
  ['api-terms','Mainnet API Terms'],
  ['security','Mainnet Security and Reporting'],
])('%s identifies the network and shows its review status, word for word as before', (id,title)=>{
  render(<MemoryRouter initialEntries={['/policies']}><Page /></MemoryRouter>);
  const part = screen.getByRole('region',{name:title});
  const eyebrow = document.querySelector('.public-policy__eyebrow').textContent;
  expect([eyebrow, ...[...part.querySelectorAll('h2,h3,p,li')].map(e=>e.textContent)]).toEqual(BEFORE[id]);
  expect(screen.queryAllByRole('heading')).toHaveLength(5);
  expect(screen.getByRole('link', {name: /security team/i})).toHaveAttribute('href', 'mailto:security@wrfcoin.com');
  expect(document.body.textContent).not.toMatch(/Effective August|WRFCoin public testnet/i);
  expect(screen.getByRole('navigation').querySelectorAll('a')).toHaveLength(4);
});
