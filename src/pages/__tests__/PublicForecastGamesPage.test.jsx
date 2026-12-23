/** @jest-environment jsdom */
/**
 * /competitions holds this week, one-on-one duels and challenges with friends. Old addresses lead to their part, only
 * the part on screen reads the API, and an invitation is still there after wallet setup.
 */
import React from 'react';
import { jest } from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';

const { setAuthToken, clearAuthToken } = await import('../../services/authTokenStore');
const { default: GamesPage } = await import('../PublicForecastGamesPage');
const { default: BoardPage } = await import('../FriendChallengeBoardPage');
const { default: DuelPage } = await import('../ForecastDuelPage');
const { default: DeprecatedRedirect } = await import('../../components/common/DeprecatedRedirect');
const { unlockReturnPath } = await import('../unlockReturn');

const CODE = 'ABCD-2345';
const DUEL = '6f1d2c4e-8a8b-4c1e-9d6a-1f2e3d4c5b6a';
const A = '0x' + 'a1'.repeat(20);
const B = '0x' + 'b2'.repeat(20);
const b64 = obj => globalThis.btoa(JSON.stringify(obj)).replace(/=+$/, '');
const signIn = address => setAuthToken(`${b64({ alg: 'HS256' })}.${b64({ sub: address, address, role: 'wallet' })}.sig`);
const challenge = (status = 'live', players = [B]) => ({
  id: 'c1', title: 'Coast race', description: '', format: 'headToHead', status, inviteCode: CODE, targetScore: 50,
  startsAt: '2026-11-02T00:00:00.000Z', endsAt: '2026-11-09T00:00:00.000Z', metricLabel: 'readings on chain', scoring: null,
  participants: players.map(id => ({ id, name: 'Collector', score: 1, teamName: '', stations: 1 })),
});
const duel = { id: DUEL, stationAlias: 'st_7d29a4c1e0b8', phase: 'open', targetAt: '2026-11-09T00:00:00.000Z', lockAt: '2026-11-08T18:00:00.000Z', creator: { address: B }, opponent: null };

let calls; let board; let at; let go;
function Probe() { at = useLocation(); go = useNavigate(); return null; }
const url = () => `${at.pathname}${at.search}${at.hash}`;
beforeEach(() => {
  calls = []; board = challenge();
  globalThis.fetch = jest.fn(async input => {
    const path = String(input).replace(/^.*?\/api\//, '/api/');
    calls.push(path);
    const body = path === `/api/challenges/code/${CODE}` ? { challenge: board }
      : path === `/api/duels/${DUEL}` ? { duel }
        : path === '/api/duels' ? { open: [], live: [], finished: [] } : null;
    return { ok: Boolean(body), status: body ? 200 : 503, headers: { get: () => null }, json: async () => body ?? {} };
  });
});
afterEach(() => { cleanup(); clearAuthToken(); globalThis.sessionStorage.clear(); });

const open = (...entries) => render(
  <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
    <Probe />
    <Routes>
      <Route path="/" element={<p>home</p>} />
      <Route path="/competitions" element={<GamesPage />} />
      <Route path="/duels" element={<DeprecatedRedirect to="/competitions#duels" keepQuery />} />
      <Route path="/challenges" element={<DeprecatedRedirect to="/competitions#challenges" keepQuery />} />
      <Route path="/challenges/:code" element={<BoardPage />} />
      <Route path="/duels/:id" element={<DuelPage />} />
      <Route path="/onboarding" element={<p>setup</p>} />
    </Routes>
  </MemoryRouter>,
);
const part = name => screen.findByRole('heading', { level: 2, name });
const current = () => screen.getByRole('navigation', { name: 'Forecast games' }).querySelector('[aria-current="page"]').textContent;

test.each([
  ['/competitions', '/competitions', 'This week', 'Weekly forecast competition', ['/api/competitions', '/api/competitions/current']],
  ['/duels?from=mail', '/competitions?from=mail#duels', 'One-on-one', 'Forecast duels', ['/api/duels']],
  ['/challenges?from=mail', '/competitions?from=mail#challenges', 'With friends', 'Friend challenges', []],
])('%s shows its part, reads only that part, and Back leaves', async (from, to, tab, heading, reads) => {
  open('/', from);
  await part(heading);
  await act(async () => {});
  expect(url()).toBe(to);
  expect(current()).toBe(tab);
  expect(screen.getAllByRole('heading', { level: 1 }).map(h => h.textContent)).toEqual(['Forecast games']);
  expect(calls.sort()).toEqual(reads);
  act(() => go(-1));
  expect(url()).toBe('/');
});

test('the parts are links: Back returns to the part before', async () => {
  open('/competitions#duels');
  await part('Forecast duels');
  fireEvent.click(screen.getByRole('link', { name: 'With friends' }));
  await part('Friend challenges');
  expect(screen.queryByRole('heading', { name: 'Forecast duels' })).toBeNull();
  act(() => go(-1));
  await part('Forecast duels');
});

test('an invitation survives wallet setup: setup is told to return to it, and the friends part still offers it', async () => {
  open(`/challenges/${CODE}`);
  fireEvent.click(await screen.findByRole('link', { name: 'Sign in with your wallet to join' }));
  expect(url()).toBe('/onboarding#wallet');
  expect(unlockReturnPath(at.state)).toBe(`/challenges/${CODE}`);
  // A visitor who takes another way through setup finds it on the games page.
  act(() => go('/competitions#challenges'));
  await part('Friend challenges');
  expect(screen.getByTestId('pending-invite')).toHaveTextContent(CODE);
  signIn(A);
  fireEvent.click(screen.getByRole('link', { name: 'Open the invitation' }));
  expect(url()).toBe(`/challenges/${CODE}`);
  expect(await screen.findByRole('button', { name: 'Join this challenge' })).toBeInTheDocument();
});

test.each([['the visitor is in it', () => { board = challenge('live', [B, A]); signIn(A); }], ['it has ended', () => { board = challenge('completed'); }]])('the invitation is dropped once %s', async (_when, change) => {
  globalThis.sessionStorage.setItem('wrfcoin-pending-invite', CODE);
  change();
  open(`/challenges/${CODE}`);
  await screen.findByRole('heading', { level: 1, name: 'Coast race' });
  await waitFor(() => expect(globalThis.sessionStorage.getItem('wrfcoin-pending-invite')).toBeNull());
});

test('a code that is not an invite code is never shown', async () => {
  globalThis.sessionStorage.setItem('wrfcoin-pending-invite', '../../evil');
  open('/competitions#challenges');
  await part('Friend challenges');
  expect(screen.queryByTestId('pending-invite')).toBeNull();
});

test('a duel link also returns after wallet setup', async () => {
  open(`/duels/${DUEL}`);
  fireEvent.click(await screen.findByRole('link', { name: 'Sign in with your wallet' }));
  expect(unlockReturnPath(at.state)).toBe(`/duels/${DUEL}`);
});
