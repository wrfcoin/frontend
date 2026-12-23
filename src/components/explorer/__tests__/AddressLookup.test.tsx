/** @jest-environment jsdom */
/**
 * Address box on /explore/address/:address (owner demo 2026-10-31): paste a 0x or wrf address, see the balance and
 * the earned total from GET /api/public/balance/<0x addr>, with calm Unavailable / Busy states and
 * never a guessed number.
 */
import React from 'react';
import '@testing-library/jest-dom/jest-globals';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { wrfText } from '../AddressLookup';
import ExploreAddressPage from '../../../pages/ExploreAddressPage';
import {
  lookupPublicAddress,
  normalizeLookupAddress,
  parsePublicAddressBalance,
} from '../../../services/publicAddressBalance';
import { publicReadonlyApi } from '../../../config/publicReadonlyApi';
import edge from '../../../routes/__fixtures__/public-edge-allowlist.json';

const HEX = 'C37F' + 'ab'.repeat(18);
const LOWER = `0x${HEX.toLowerCase()}`;

function backend(body: unknown, status = 200) {
  const calls: Array<{ url: string; init?: Parameters<typeof fetch>[1] }> = [];
  global.fetch = jest.fn(async (input: unknown, init?: Parameters<typeof fetch>[1]) => {
    calls.push({ url: String(input), init });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return calls;
}

const show = (address: string) => render(
  <MemoryRouter initialEntries={['/', `/explore/address/${address}`]} initialIndex={1}>
    <Probe />
    <Routes>
      <Route path="/" element={<p>home</p>} />
      <Route path="/explore/address/:address" element={<ExploreAddressPage />} />
    </Routes>
  </MemoryRouter>,
);
let at: ReturnType<typeof useLocation>;
let go: ReturnType<typeof useNavigate>;
function Probe() { at = useLocation(); go = useNavigate(); return null; }
function lookUp(value: string) {
  fireEvent.change(screen.getByTestId('address-lookup-input'), { target: { value } });
  fireEvent.click(screen.getByRole('button', { name: /look up/i }));
}

afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

describe('address helpers', () => {
  it('accepts 0x and wrf forms (any case) and sends lowercase 0x', () => {
    expect(normalizeLookupAddress(`0x${HEX}`)).toBe(LOWER);
    expect(normalizeLookupAddress(`  wrf${HEX}  `)).toBe(LOWER);
    expect(normalizeLookupAddress(`WRF${HEX}`)).toBe(LOWER);
    expect(normalizeLookupAddress(`0X${HEX}`)).toBe(LOWER);
    for (const bad of ['', '0x1234', HEX, `0x${HEX}00`, 'wrf1q84sh2j72ez0ulgupk0jzfmz4j7kzfwj3dk4kv', `0x${'g'.repeat(40)}`]) {
      expect(normalizeLookupAddress(bad)).toBeNull();
    }
  });

  it('parses the four-field answer, keeps exact digits, and reads a missing earned as null', () => {
    expect(parsePublicAddressBalance({ address: LOWER, balance: '37925925888', height: 10114, earned: '37925925888' }, LOWER)).toEqual({
      address: LOWER, balanceUnits: '37925925888', earnedUnits: '37925925888', height: 10114,
    });
    expect(parsePublicAddressBalance({ address: LOWER, balance: '1', height: 1 }, LOWER)?.earnedUnits).toBeNull();
    expect(parsePublicAddressBalance({ address: LOWER, balance: '1', height: 1, earned: null }, LOWER)?.earnedUnits).toBeNull();
  });

  it.each([
    ['another address', { address: '0x' + '1'.repeat(40), balance: '1', height: 1, earned: '1' }],
    ['numeric balance', { address: LOWER, balance: 1, height: 1, earned: '1' }],
    ['numeric earned', { address: LOWER, balance: '1', height: 1, earned: 1 }],
    ['negative earned', { address: LOWER, balance: '1', height: 1, earned: '-1' }],
    ['fractional balance', { address: LOWER, balance: '1.5', height: 1, earned: '1' }],
    ['no height', { address: LOWER, balance: '1', earned: '1' }],
    ['not an object', 'nope'],
  ])('rejects a malformed answer (%s)', (_label, body) => {
    expect(parsePublicAddressBalance(body, LOWER)).toBeNull();
  });

  it('formats base units as WRF with 8 decimals, never via floats', () => {
    expect(wrfText('37925925888')).toBe('379.25925888 WRF');
    expect(wrfText('0')).toBe('0.00000000 WRF');
    expect(wrfText('123456789012345678901')).toBe('1,234,567,890,123.45678901 WRF');
    expect(wrfText(null)).toBeNull();
  });

  it('maps server answers: 404 off, 429 busy, 503 budget busy, other 503 / 502 / junk unavailable', async () => {
    backend({ error: 'Not found' }, 404);
    expect(await lookupPublicAddress(LOWER)).toEqual({ kind: 'off' });
    backend({ success: false, error: { code: 'RATE_LIMITED' } }, 429);
    expect(await lookupPublicAddress(LOWER)).toEqual({ kind: 'busy' });
    backend({ success: false, error: { code: 'UPSTREAM_BUDGET_EXHAUSTED' } }, 503);
    expect(await lookupPublicAddress(LOWER)).toEqual({ kind: 'busy' });
    backend({ success: false, error: { code: 'CORE4_READER_CREDENTIAL_UNCONFIGURED' } }, 503);
    expect(await lookupPublicAddress(LOWER)).toEqual({ kind: 'unavailable' });
    backend({ success: false, error: { code: 'UPSTREAM_ERROR' } }, 502);
    expect(await lookupPublicAddress(LOWER)).toEqual({ kind: 'unavailable' });
    backend({ address: LOWER, balance: 5, height: 1 });
    expect(await lookupPublicAddress(LOWER)).toEqual({ kind: 'unavailable' });
    global.fetch = jest.fn(async () => { throw new TypeError('network down'); }) as typeof fetch;
    expect(await lookupPublicAddress(LOWER)).toEqual({ kind: 'unavailable' });
  });

  it('asks a path the public edge admits (exact path, no query)', () => {
    const target = publicReadonlyApi.balance(LOWER);
    expect(target).toBe(`/api/public/balance/${LOWER}`);
    const route = edge.get.find((r: { name: string }) => r.name === 'public_balance_read') as { path: string; query: string[] };
    expect(route).toBeDefined();
    expect(new RegExp(route.path).test(target)).toBe(true);
    expect(route.query).toEqual(['']);
  });
});

describe('/explore/address/:address', () => {
  it('shows balance and earned total for a wrf address, asking the 0x form with no credential', async () => {
    const calls = backend({ address: LOWER, balance: '1250000000', height: 10114, earned: '37925925888' });
    show(`wrf${HEX}`);
    await waitFor(() => expect(screen.getByTestId('address-lookup-result')).toBeInTheDocument());
    // One balance read; the only other request is the public notification config (backend#389, no credential).
    const balanceCalls = calls.filter(c => c.url.startsWith('/api/public/balance/'));
    expect(balanceCalls).toHaveLength(1);
    expect(calls.filter(c => !c.url.startsWith('/api/public/balance/')).map(c => c.url)).toEqual(['/api/notifications/config']);
    expect(balanceCalls[0].url).toBe(`/api/public/balance/${LOWER}`);
    for (const call of calls) expect(new Headers(call.init?.headers).get('authorization')).toBeNull();
    expect(screen.getByTestId('address-lookup-balance')).toHaveTextContent('12.50000000 WRF');
    expect(screen.getByTestId('address-lookup-earned')).toHaveTextContent('Earned in total');
    expect(screen.getByTestId('address-lookup-earned')).toHaveTextContent('379.25925888 WRF');
    expect(screen.getByText(/As of block 10,114/)).toBeInTheDocument();
    expect(screen.getByText(LOWER)).toBeInTheDocument();
  });

  it('says Unavailable for the earned total when the server does not send it, and keeps the balance', async () => {
    backend({ address: LOWER, balance: '100000000', height: 7 });
    show(`0x${HEX}`);
    await waitFor(() => expect(screen.getByTestId('address-lookup-result')).toBeInTheDocument());
    expect(screen.getByTestId('address-lookup-balance')).toHaveTextContent('1.00000000 WRF');
    expect(screen.getByTestId('address-lookup-earned')).toHaveTextContent('Unavailable');
    expect(screen.getByTestId('address-lookup-earned')).not.toHaveTextContent('0.00000000');
  });

  it('refuses a malformed address without asking the server, and keeps the result and its link', async () => {
    const calls = backend({ address: LOWER, balance: '100000000', height: 7 });
    show(LOWER);
    await screen.findByTestId('address-lookup-result');
    const before = calls.length;
    lookUp('0x1234');
    expect(screen.getByText('Enter 0x or wrf followed by 40 hex characters.')).toBeInTheDocument();
    expect(calls).toHaveLength(before);
    expect(at.pathname).toBe(`/explore/address/${LOWER}`);
    expect(screen.getByTestId('address-lookup-address')).toHaveTextContent(LOWER);
  });

  it('a malformed address in the path says so and asks nothing', () => {
    const calls = backend({});
    show('0x1234');
    expect(screen.getByTestId('address-lookup-message')).toHaveTextContent('Not an address');
    expect(calls).toHaveLength(0);
  });

  it('a second address changes the page address with the result; Back returns to the first; Copy gives the one shown', async () => {
    const second = `0x${'2'.repeat(40)}`;
    global.fetch = jest.fn(async (input: unknown) => {
      const address = String(input).split('/').pop();
      return new Response(JSON.stringify({ address, balance: address === LOWER ? '100000000' : '200000000', height: 7 }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    const writeText = jest.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const agrees = async (address: string, balance: string) => {
      await waitFor(() => expect(screen.getByTestId('address-lookup-balance')).toHaveTextContent(balance));
      expect(at.pathname).toBe(`/explore/address/${address}`);
      expect(screen.getByTestId('address-lookup-address').textContent).toBe(address);
      fireEvent.click(screen.getByRole('button', { name: 'Copy address' }));
      await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(address));
    };
    show(LOWER);
    await agrees(LOWER, '1.00000000 WRF');
    lookUp(`wrf${'2'.repeat(40)}`);
    await agrees(second, '2.00000000 WRF');
    act(() => go(-1));
    await agrees(LOWER, '1.00000000 WRF');
    act(() => go(-1));
    expect(at.pathname).toBe('/');
  });

  it('Try again asks once more after the node did not answer', async () => {
    const calls = backend({ success: false, error: { code: 'UPSTREAM_ERROR' } }, 502);
    show(LOWER);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(calls).toHaveLength(2));
  });

  it('says Unavailable (switched off) when the public read is off (404)', async () => {
    backend({ error: 'Not found' }, 404);
    show(`0x${HEX}`);
    await waitFor(() => expect(screen.getByTestId('address-lookup-message')).toHaveTextContent('Unavailable'));
    expect(screen.getByTestId('address-lookup-message')).toHaveTextContent('switched off');
    expect(screen.queryByText(/WRF/)).toBeNull();
  });

  it('says Busy on a rate limit', async () => {
    backend({ success: false, error: { code: 'RATE_LIMITED' } }, 429);
    show(`0x${HEX}`);
    await waitFor(() => expect(screen.getByTestId('address-lookup-message')).toHaveTextContent('Busy'));
  });

  it('says Unavailable when the node cannot answer, never a zero', async () => {
    backend({ success: false, error: { code: 'UPSTREAM_ERROR' } }, 502);
    show(`0x${HEX}`);
    await waitFor(() => expect(screen.getByTestId('address-lookup-message')).toHaveTextContent('did not answer'));
    expect(screen.queryByText(/0\.00000000/)).toBeNull();
  });
});
