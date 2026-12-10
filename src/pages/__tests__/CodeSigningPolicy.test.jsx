/** @jest-environment jsdom */
// SignPath Foundation's terms (https://signpath.org/terms, "Specify a code signing policy"): the home
// page and the download page must carry the term "Code signing policy"; the policy must give the exact
// attribution sentence, the team roles and members, and a privacy-policy link.
import React from 'react';
import { jest } from '@jest/globals';
import '@testing-library/jest-dom';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { default: PublicDownloadsPage } = await import('../PublicDownloadsPage');
const { default: PublicTestnetLandingPage } = await import('../PublicTestnetLandingPage');
const { CODE_SIGNING_POLICY_PATH, SIGNING_LINKS } = await import('../../components/downloads/CodeSigningPolicy');

const ATTRIBUTION = 'Free code signing provided by SignPath.io, certificate by SignPath Foundation.';

beforeEach(() => {
  global.fetch = jest.fn(async () => new Response('{}', { status: 503 }));
  globalThis.__VITE_ENV__ = { VITE_SHOW_CODE_SIGNING_POLICY: 'true' };
});
afterEach(() => { cleanup(); jest.restoreAllMocks(); delete global.fetch; delete globalThis.__VITE_ENV__; });

// Merged by accident before SignPath accepts, it must show nothing.
it('with the flag off (the default), neither page shows the policy or the link', async () => {
  for (const env of [undefined, { VITE_SHOW_CODE_SIGNING_POLICY: 'false' }, { VITE_SHOW_CODE_SIGNING_POLICY: '1' }]) {
    if (env) globalThis.__VITE_ENV__ = env; else delete globalThis.__VITE_ENV__;
    render(<MemoryRouter initialEntries={['/downloads']}><PublicDownloadsPage /></MemoryRouter>);
    render(<MemoryRouter><PublicTestnetLandingPage /></MemoryRouter>);
    expect(screen.queryByTestId('code-signing-policy')).toBeNull();
    expect(screen.queryByTestId('landing-code-signing')).toBeNull();
    expect(document.body.textContent).not.toMatch(/SignPath|Code signing policy/);
    cleanup();
  }
});

it('the Downloads page carries the code signing policy with the exact SignPath attribution', async () => {
  render(<MemoryRouter initialEntries={['/downloads']}><PublicDownloadsPage /></MemoryRouter>);
  const policy = await screen.findByTestId('code-signing-policy');
  expect(within(policy).getByRole('heading', { name: 'Code signing policy' })).toBeInTheDocument();
  expect(screen.getByTestId('code-signing-credit').textContent.replace(/\s+/g, ' ').trim()).toBe(ATTRIBUTION);
  expect(within(policy).getByRole('link', { name: 'SignPath.io' })).toHaveAttribute('href', 'https://about.signpath.io');
  expect(within(policy).getByRole('link', { name: 'SignPath Foundation' })).toHaveAttribute('href', 'https://signpath.org');
});

it('names the roles and their members, and links the privacy notice', async () => {
  render(<MemoryRouter initialEntries={['/downloads']}><PublicDownloadsPage /></MemoryRouter>);
  const roles = await screen.findByTestId('code-signing-roles');
  expect(within(roles).getByText('Committers and reviewers')).toBeInTheDocument();
  expect(within(roles).getByText('Approvers')).toBeInTheDocument();
  expect(within(roles).getByRole('link', { name: /Members of the wrfcoin GitHub organization/ })).toHaveAttribute('href', SIGNING_LINKS.orgPeople);
  expect(within(roles).getByRole('link', { name: 'tonykoop' })).toHaveAttribute('href', SIGNING_LINKS.approver);
  expect(within(screen.getByTestId('code-signing-privacy')).getByRole('link', { name: 'privacy notice' })).toHaveAttribute('href', '/privacy');
});

it('the home page links to the policy by name', () => {
  render(<MemoryRouter><PublicTestnetLandingPage /></MemoryRouter>);
  expect(screen.getByTestId('landing-code-signing')).toHaveTextContent('Code signing policy');
  expect(screen.getByTestId('landing-code-signing')).toHaveAttribute('href', CODE_SIGNING_POLICY_PATH);
  expect(CODE_SIGNING_POLICY_PATH).toBe('/downloads#code-signing-policy');
});
