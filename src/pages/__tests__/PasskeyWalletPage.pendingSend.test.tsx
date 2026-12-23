/** @jest-environment jsdom */
/* global ReadableStream, DOMException */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

// The real page, send service and lock; only WebAuthn and the server's answers are replaced.
Object.assign(globalThis, { __VITE_ENV__: { VITE_WRFCOIN_CHAIN_ID: '888', VITE_WRFCOIN_NETWORK_ID: 'testnet', VITE_ENABLE_PASSKEY_WALLET: 'true' } });
let prompts = 0;
const actual = await import('../../services/walletCrypto/passkey');
await jest.unstable_mockModule('../../services/walletCrypto/passkey', () => ({
  ...actual, signPasskeyTransfer: async (_r: unknown, t: any) => { prompts += 1; return { from: t.from, to: t.to, amount: String(t.amountBaseUnits), nonce: String(t.nonce), passkey_auth: {} }; },
}));
await jest.unstable_mockModule('../../hooks/usePublicTestnetStats', () => ({ default: () => ({ blockHeight: 1 }) }));
const { default: PasskeyWalletPage } = await import('../PasskeyWalletPage');
const { saveStoredPasskey } = await import('../../services/walletCrypto/passkeySend');
const { PENDING_SEND_LIMIT_MS } = await import('../../services/walletCrypto/pendingSend');

const record = { credentialId: new Uint8Array(16).fill(7), publicKeyXY: new Uint8Array(64).fill(9), rpId: 'localhost' };
const from = actual.passkeyRecordAddress(record as any);
const KEY = `wrfcoin.pending-send.v1.testnet.888.${from}`;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const noAnswer = () => json(503, { error: { code: 'CORE4_UNAVAILABLE', message: 'Passkey transfer failed' } });
let nonce: string; let reply: () => Response | Promise<Response>; let posts: string[]; let clock: ReturnType<typeof jest.spyOn> | null; const realFetch = globalThis.fetch;
beforeEach(() => {
  localStorage.clear(); saveStoredPasskey(record as any); nonce = '7'; reply = noAnswer; posts = []; prompts = 0; clock = null;
  globalThis.fetch = (async (url: unknown, init?: { method?: string; body?: unknown }) => {
    const path = String(url);
    if (init?.method === 'POST' && path.endsWith('/wallet/send-passkey')) { posts.push(JSON.parse(String(init.body)).nonce); return reply(); }
    if (path.includes('/send-passkey/nonce/')) return nonce === 'down' ? json(400, {}) : json(200, { address: from, nonce });
    if (path.includes('/public/balance/')) return json(200, { address: from, balance: '500000000', height: 5 });
    return json(404, {});
  }) as typeof fetch;
});
afterEach(() => { cleanup(); clock?.mockRestore(); globalThis.fetch = realFetch; });

const button = () => screen.getByRole('button', { name: 'Send with passkey' });
const fill = () => {
  fireEvent.change(screen.getByLabelText('Recipient address'), { target: { value: '0x' + '2'.repeat(40) } });
  fireEvent.change(screen.getByLabelText('Amount (WRF)'), { target: { value: '1' } });
};
const send = async () => { fill(); await waitFor(() => expect(button()).toBeEnabled()); fireEvent.click(button()); await waitFor(() => expect(button()).toBeInTheDocument()); };
const later = (ms: number) => { const at = Date.now() + ms; clock = jest.spyOn(Date, 'now').mockImplementation(() => at); };
const notice = () => screen.findByTestId('pending-send');

describe('passkey page: a new send waits for the last one', () => {
  it.each([
    ['503 with no answer from the node', noAnswer], ['502', () => new Response('<html>', { status: 502 })],
    ['409 REPLAY_REJECTED', () => json(409, { error: { code: 'REPLAY_REJECTED', message: 'seen' } })], ['202 without an identifier', () => json(202, {})],
  ])('%s: no active Send button', async (_name, answer) => {
    reply = answer; render(<PasskeyWalletPage />); await send();
    expect(await notice()).toHaveTextContent('This may have gone through. Do not send again yet.');
    expect(button()).toBeDisabled();
    fireEvent.click(button());
    expect(posts).toEqual(['7']);
    expect(document.body.textContent).not.toMatch(/Nothing was sent|then try again/);
  });

  it('a clear refusal can be sent again at once', async () => {
    reply = () => json(400, { error: { code: 'TRANSACTION_REJECTED', message: 'no' } });
    render(<PasskeyWalletPage />); await send();
    expect(await screen.findByText(/Nothing was sent\. Check the address/)).toBeInTheDocument();
    reply = () => json(202, { hash: 'tx-2' });
    await waitFor(() => expect(button()).toBeEnabled());
    fireEvent.click(button());
    expect(await screen.findByText('tx-2')).toBeInTheDocument();
    expect(posts).toEqual(['7', '7']);
    expect(await notice()).toHaveTextContent('accepted and is not in a block yet');
    expect(button()).toBeDisabled();
  });

  it('a reload keeps the block', async () => {
    render(<PasskeyWalletPage />); await send(); await notice(); cleanup();
    render(<PasskeyWalletPage />); fill();
    expect(await notice()).toHaveTextContent('Do not send again yet');
    expect(button()).toBeDisabled();
  });

  it('a second tab that is already open is blocked too', async () => {
    render(<PasskeyWalletPage />); fill();
    await waitFor(() => expect(button()).toBeEnabled());
    await act(async () => {
      localStorage.setItem(KEY, JSON.stringify({ nonce: '7', at: Date.now(), state: 'posted' }));
      window.dispatchEvent(new window.StorageEvent('storage', { key: KEY }));
    });
    expect(button()).toBeDisabled();
    expect(await notice()).toHaveTextContent('Do not send again yet');
  });

  it('retry after the block, before this tab has heard of the first send: nothing more is posted', async () => {
    render(<PasskeyWalletPage />); fill();
    await waitFor(() => expect(button()).toBeEnabled());
    localStorage.setItem(KEY, JSON.stringify({ nonce: '7', at: Date.now(), state: 'posted' })); // no event yet
    nonce = '8';
    fireEvent.click(button());
    expect(await notice()).toHaveTextContent('most likely went through');
    expect(posts).toEqual([]);
    expect(prompts).toBe(0);
  });

  it('once the chain has moved on, says so, empties the amount and allows a new send', async () => {
    jest.useFakeTimers();
    try {
      render(<PasskeyWalletPage />); await act(async () => { await jest.advanceTimersByTimeAsync(10); });
      fill(); fireEvent.click(button()); await act(async () => { await jest.advanceTimersByTimeAsync(10); });
      expect(screen.getByTestId('pending-send')).toHaveTextContent('Do not send again yet');
      nonce = '8'; await act(async () => { await jest.advanceTimersByTimeAsync(61_000); });
      expect(screen.getByTestId('pending-send')).toHaveTextContent('Your last transfer most likely went through');
      expect(screen.getByLabelText('Amount (WRF)')).toHaveValue('');
      expect(document.body.textContent).not.toMatch(/failed|Nothing was sent/i);
      reply = () => json(202, { hash: 'tx-3' });
      fill(); fireEvent.click(button()); await act(async () => { await jest.advanceTimersByTimeAsync(10); });
      expect(posts).toEqual(['7', '8']);
    } finally { jest.useRealTimers(); }
  });

  it('after 11 minutes it opens only once the chain was read and has not moved, with a warning', async () => {
    render(<PasskeyWalletPage />); await send(); await notice(); cleanup();
    later(PENDING_SEND_LIMIT_MS + 1000);
    nonce = 'down'; render(<PasskeyWalletPage />); fill();
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(button()).toBeDisabled(); cleanup();
    nonce = '7'; render(<PasskeyWalletPage />); fill();
    expect(await screen.findByText('Still no answer about your last transfer')).toBeInTheDocument();
    expect(await notice()).toHaveTextContent('It may still go through.');
    await waitFor(() => expect(button()).toBeEnabled());
    // The first one reaches a block just before this retry.
    nonce = '8'; fireEvent.click(button());
    expect(await screen.findByText('Your last transfer most likely went through')).toBeInTheDocument();
    expect(posts).toEqual(['7']);
  });

  /** Another tab reads the chain and records that this account has moved on. */
  const otherTabSawItPass = () => act(async () => {
    localStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(KEY)!), state: 'passed' }));
    window.dispatchEvent(new window.StorageEvent('storage', { key: KEY }));
  });

  it.each([['kept', '1', ''], ['changed while waiting', '2', '2']])('another tab sees the account move on, then the answer is lost: an amount %s', async (_name, typed, left) => {
    let lose!: (e: Error) => void;
    reply = () => new Promise<Response>((_resolve, reject) => { lose = reject; });
    render(<PasskeyWalletPage />); fill();
    await waitFor(() => expect(button()).toBeEnabled());
    fireEvent.click(button());
    await waitFor(() => expect(posts).toEqual(['7']));
    await otherTabSawItPass();
    if (typed !== '1') fireEvent.change(screen.getByLabelText('Amount (WRF)'), { target: { value: typed } });
    await act(async () => { lose(new TypeError('Failed to fetch')); });
    expect(await notice()).toHaveTextContent('most likely went through');
    expect(screen.getByLabelText('Amount (WRF)')).toHaveValue(left);
    if (left) return;
    expect(button()).toBeDisabled();
    fireEvent.click(button());
    expect(posts).toEqual(['7']);
  });

  it('an unclear send empties the amount at once', async () => {
    render(<PasskeyWalletPage />); await send(); await notice();
    expect(screen.getByLabelText('Amount (WRF)')).toHaveValue('');
  });

  it('a send stopped by an earlier one that went through empties the amount too', async () => {
    render(<PasskeyWalletPage />); fill();
    await waitFor(() => expect(button()).toBeEnabled());
    localStorage.setItem(KEY, JSON.stringify({ nonce: '7', at: Date.now(), state: 'posted' })); // no event yet
    nonce = '8';
    fireEvent.click(button());
    expect(await notice()).toHaveTextContent('most likely went through');
    expect(screen.getByLabelText('Amount (WRF)')).toHaveValue('');
  });

  it('a number read whose body stalls ends, and the next check still runs', async () => {
    jest.useFakeTimers();
    try {
      render(<PasskeyWalletPage />); await act(async () => { await jest.advanceTimersByTimeAsync(10); });
      fill(); fireEvent.click(button()); await act(async () => { await jest.advanceTimersByTimeAsync(10); });
      const answer = globalThis.fetch; let reads = 0;
      globalThis.fetch = (async (url: unknown, init?: any) => {
        if (!String(url).includes('/send-passkey/nonce/')) return answer(url as any, init);
        reads += 1;
        return new Response(new ReadableStream({ start(c) { init.signal.addEventListener('abort', () => c.error(new DOMException('Aborted', 'AbortError'))); } }));
      }) as typeof fetch;
      await act(async () => { await jest.advanceTimersByTimeAsync(61_000); });
      expect(reads).toBeGreaterThan(0);
      globalThis.fetch = answer; nonce = '8';
      await act(async () => { await jest.advanceTimersByTimeAsync(120_000); });
      expect(screen.getByTestId('pending-send')).toHaveTextContent('Your last transfer most likely went through');
    } finally { jest.useRealTimers(); }
  });

  it('says that a reload forgets the send when the browser cannot save it', async () => {
    const save = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('off'); });
    try {
      render(<PasskeyWalletPage />); await send();
      expect(await notice()).toHaveTextContent('This browser could not save this. A reload will forget it, so keep this page open.');
      expect(button()).toBeDisabled();
    } finally { save.mockRestore(); }
  });
});
