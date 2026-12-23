/** @jest-environment jsdom */
import React from 'react';
import { jest } from '@jest/globals';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

for (const name of ['ApiKeyManager', 'UsageAnalytics', 'ApiDocumentation', 'SDKDownloads', 'RealTimeApiDashboard']) {
  await jest.unstable_mockModule(`../../components/developer/${name}`, () => ({ default: () => null }));
}
const { default: DeveloperPortal } = await import('../DeveloperPortal');
const { default: VoucherSystem } = await import('../../components/FairLaunch/VoucherSystem');
const noop = () => {};
const show = () =>
  act(async () => {
    render(<MemoryRouter><DeveloperPortal /><VoucherSystem onVouchersUpdated={noop} /></MemoryRouter>);
  });

// Uses the shipped setting. When the owner's link goes in, this test changes with it.
it('shows no community link while none is set, and says where to get help', async () => {
  await show();
  expect(document.body.textContent).not.toMatch(/discord|telegram|reddit/i);
  for (const text of ['Report a problem', 'Ask for help']) {
    expect(screen.getByText(text).getAttribute('href')).toBe('https://github.com/wrfcoin/testnet-support/issues/new/choose');
  }
});
