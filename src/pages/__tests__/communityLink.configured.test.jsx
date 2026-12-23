/** @jest-environment jsdom */
import React from 'react';
import { jest } from '@jest/globals';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

for (const name of ['ApiKeyManager', 'UsageAnalytics', 'ApiDocumentation', 'SDKDownloads', 'RealTimeApiDashboard']) {
  await jest.unstable_mockModule(`../../components/developer/${name}`, () => ({ default: () => null }));
}
await jest.unstable_mockModule('../../config/community', () => ({
  DISCORD_INVITE: 'https://example.com/invite',
  SUPPORT_URL: 'https://example.com/support',
}));
const { default: DeveloperPortal } = await import('../DeveloperPortal');
const { default: VoucherSystem } = await import('../../components/FairLaunch/VoucherSystem');
const noop = () => {};
const show = () =>
  act(async () => {
    render(<MemoryRouter><DeveloperPortal /><VoucherSystem onVouchersUpdated={noop} /></MemoryRouter>);
  });

it('shows the one configured link in both places', async () => {
  await show();
  const links = screen.getAllByText(/discord/i).map((link) => link.getAttribute('href'));
  expect(links).toEqual(['https://example.com/invite', 'https://example.com/invite']);
});
