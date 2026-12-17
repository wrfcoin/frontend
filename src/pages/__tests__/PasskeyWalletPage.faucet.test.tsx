/** @jest-environment jsdom */
/**
 * "Get test coins" on the passkey wallet page: the public onboarding faucet (sum question, then claim to
 * the passkey address) through the real StationRegistrationService and ApiClient, with fetch stubbed.
 * Also the creation choice: the default passkey and "Create on a security key (YubiKey)".
 */
import React from 'react';
import { jest, describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';

const record = { credentialId: new Uint8Array(16).fill(7), publicKeyXY: new Uint8Array(64).fill(9), rpId: 'localhost' };
let stored: typeof record | null = record;
const getBalance = jest.fn<(a: string) => Promise<{ units: string; height: number }>>();
const registerPasskey = jest.fn<(...args: unknown[]) => Promise<typeof record>>();

await jest.unstable_mockModule('../../services/walletCrypto/passkeyBalance', () => ({
  getPasskeyPublicBalance: (a: string) => getBalance(a),
}));
const actualPasskey = await import('../../services/walletCrypto/passkey');
await jest.unstable_mockModule('../../services/walletCrypto/passkey', () => ({
  ...actualPasskey,
  registerPasskey: (...args: unknown[]) => registerPasskey(...args),
}));
await jest.unstable_mockModule('../../hooks/usePublicTestnetStats', () => ({ default: () => ({ blockHeight: 4210 }) }));
await jest.unstable_mockModule('../../config/network', () => ({ networkIdFrom: (r: unknown) => (r == null || r === '' ? 'testnet' : r === 'testnet' || r === 'mainnet' ? r : null), networkConfigError: () => null, NETWORK_CONFIG_ERROR: null, WRFCOIN_NETWORK_ID: 'testnet', IS_MAINNET: false, NETWORK_LABEL: 'Testnet', faucetOpenFrom: (n: string, raw: unknown) => n === 'testnet' && raw === 'true', assertSigningNetwork: () => {}, WRFCOIN_CHAIN_ID: 777, explorerTxUrl: (h: string) => `/explore/tx/${h}` }));
await jest.unstable_mockModule('../../services/walletCrypto/passkeySend', () => ({
  clearStoredPasskey: jest.fn(),
  getPasskeyNonce: async () => '0',
  loadStoredPasskey: () => stored,
  saveStoredPasskey: jest.fn(),
  submitPasskeyTransfer: jest.fn(),
}));
// The payout-notification card has its own tests (NotifyMe.passkey.test.tsx); keep its config read out of this fetch script.
await jest.unstable_mockModule('../../components/explorer/NotifyMe', () => ({ default: () => null }));
const { default: PasskeyWalletPage, usePasskeyBalance, SECURITY_KEY_NOTE, SECURITY_KEY_UNSUPPORTED_MESSAGE, UNSUPPORTED_MESSAGE } = await import('../PasskeyWalletPage');
const { FAUCET_MESSAGES, describeFaucetFailure, isUnconfirmedClaim, shortTxHash } = await import('../../components/wallet/PasskeyFaucetPanel');
const { setAuthToken, clearAuthToken } = await import('../../services/authTokenStore');
const address = actualPasskey.passkeyRecordAddress(record as any);

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
let calls: Call[] = [];
type Reply = { status: number; body: unknown } | 'network';
let replies: Reply[] = [];

function reply(r: Reply) {
  if (r === 'network') return Promise.reject(new TypeError('Failed to fetch'));
  const text = JSON.stringify(r.body);
  return Promise.resolve({
    ok: r.status >= 200 && r.status < 300,
    status: r.status,
    text: async () => text,
    json: async () => JSON.parse(text),
  } as unknown as Response);
}

const env = globalThis as any;
let previousEnv: unknown;
beforeEach(() => {
  stored = record;
  calls = []; replies = [];
  getBalance.mockReset(); registerPasskey.mockReset();
  getBalance.mockResolvedValue({ units: '0', height: 4209 });
  previousEnv = env.__VITE_ENV__;
  env.__VITE_ENV__ = { ...(env.__VITE_ENV__ ?? {}), VITE_FAUCET_OPEN: 'true' };
  globalThis.fetch = jest.fn((input: any, init: any = {}) => {
    calls.push({
      url: String(input), method: init.method ?? 'GET', headers: { ...(init.headers ?? {}) },
      body: init.body ? JSON.parse(init.body) : undefined,
    });
    const next = replies.shift();
    if (!next) throw new Error(`unexpected fetch ${String(input)}`);
    return reply(next);
  }) as any;
  // A wallet session token in the store must NOT ride along on the public faucet routes.
  setAuthToken('session-token-that-must-not-leak');
});
afterEach(() => { cleanup(); clearAuthToken(); env.__VITE_ENV__ = previousEnv; jest.useRealTimers(); });

const QUESTION = { status: 200, body: { challengeId: 'c-1', question: 'What is 3 + 4?', disclaimer: 'testnet' } };

async function askQuestion() {
  fireEvent.click(await screen.findByTestId('passkey-faucet-start'));
  expect(await screen.findByTestId('passkey-faucet-question')).toHaveTextContent('What is 3 + 4?');
}
async function answer(value: string) {
  fireEvent.change(screen.getByTestId('passkey-faucet-answer'), { target: { value } });
  fireEvent.click(screen.getByTestId('passkey-faucet-claim'));
}

describe('passkey wallet: get test coins', () => {
  it('shows the sum, claims to the passkey address without a login header, then re-reads the balance', async () => {
    replies = [QUESTION, { status: 200, body: { txHash: '0xabcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789', amount: '100', balance: '999999', disclaimer: 'testnet' } }];
    getBalance.mockResolvedValueOnce({ units: '0', height: 4209 }).mockResolvedValue({ units: '10000000000', height: 4211 });
    render(<PasskeyWalletPage />);
    expect(await screen.findByText('0.00000000 WRF')).toBeInTheDocument();
    await askQuestion();
    await answer(' 7 ');

    const success = await screen.findByTestId('passkey-faucet-success');
    expect(success).toHaveTextContent('100 WRF test coins are on the way.');
    expect(success).toHaveTextContent('Transaction 0xabcdef01…456789.');
    expect(calls.map(c => `${c.method} ${c.url}`)).toEqual(['POST /api/onboarding/faucet/challenge', 'POST /api/onboarding/faucet/claim']);
    expect(calls[1].body).toEqual({ walletAddress: address, challengeId: 'c-1', answer: '7' });
    for (const c of calls) expect(Object.keys(c.headers).map(h => h.toLowerCase())).not.toContain('authorization');

    // The balance comes from the public balance read only, refreshed after the claim; never the faucet's own `balance`.
    expect(await screen.findByText('100.00000000 WRF')).toBeInTheDocument();
    expect(getBalance).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/999999|9,999.99/)).not.toBeInTheDocument();
  });

  it('reads the balance again once the next blocks have had time to include the claim', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
    replies = [QUESTION, { status: 200, body: { txHash: '0x' + 'ab'.repeat(32), amount: '100' } }];
    render(<PasskeyWalletPage />);
    await askQuestion();
    await answer('7');
    await screen.findByTestId('passkey-faucet-success');
    await waitFor(() => expect(getBalance).toHaveBeenCalledTimes(2));
    await act(async () => { jest.advanceTimersByTime(30_000); });
    await waitFor(() => expect(getBalance).toHaveBeenCalledTimes(3));
  });

  it.each([
    [{ status: 429, body: { error: { code: 'ALREADY_CLAIMED', message: 'This address has already claimed tokens within the last 24 hours' } } }, FAUCET_MESSAGES.ALREADY_CLAIMED],
    [{ status: 429, body: { error: { code: 'RATE_LIMITED', message: 'Too many claims from this IP address.' } } }, FAUCET_MESSAGES.RATE_LIMITED],
    [{ status: 503, body: { error: { code: 'FAUCET_EMPTY', message: 'Faucet temporarily unavailable' } } }, FAUCET_MESSAGES.FAUCET_EMPTY],
    [{ status: 502, body: { error: { code: 'FAUCET_TRANSFER_FAILED', message: 'rejected' } } }, FAUCET_MESSAGES.OTHER],
    [{ status: 500, body: { error: { code: 'INTERNAL', message: 'stack trace here' } } }, FAUCET_MESSAGES.OTHER],
  ])('a failed claim (%j) says so in plain words and shows no success or new balance', async (failure, message) => {
    replies = [QUESTION, failure];
    render(<PasskeyWalletPage />);
    await screen.findByText('0.00000000 WRF');
    await askQuestion();
    await answer('7');
    expect(await screen.findByTestId('passkey-faucet-error')).toHaveTextContent(message);
    expect(screen.queryByTestId('passkey-faucet-success')).not.toBeInTheDocument();
    expect(screen.queryByText(/stack trace/)).not.toBeInTheDocument();
    expect(getBalance).toHaveBeenCalledTimes(1);
    expect(screen.getByText('0.00000000 WRF')).toBeInTheDocument();
    expect(screen.getByTestId('passkey-faucet-start')).toHaveTextContent('Try again');
  });

  it('a wrong answer gets a fresh question (the server spends each one)', async () => {
    replies = [QUESTION, { status: 400, body: { error: { code: 'CAPTCHA_FAILED', message: 'Incorrect captcha answer' } } },
      { status: 200, body: { challengeId: 'c-2', question: 'What is 5 + 1?' } }];
    render(<PasskeyWalletPage />);
    await askQuestion();
    await answer('8');
    expect(await screen.findByTestId('passkey-faucet-error')).toHaveTextContent(FAUCET_MESSAGES.CAPTCHA_FAILED);
    expect(await screen.findByText('What is 5 + 1?')).toBeInTheDocument();
    expect(calls.map(c => c.url)).toEqual(['/api/onboarding/faucet/challenge', '/api/onboarding/faucet/claim', '/api/onboarding/faucet/challenge']);
  });

  it.each([
    ['CLAIM_PENDING', { status: 409, body: { error: { code: 'CLAIM_PENDING' } } }],
    ['FAUCET_UNCONFIRMED', { status: 503, body: { error: { code: 'FAUCET_UNCONFIRMED' } } }],
    ['network failure (status 0)', 'network' as const],
    ['codeless 502', { status: 502, body: '<html>Bad gateway</html>' }],
    ['codeless 504', { status: 504, body: {} }],
    ['codeless 524', { status: 524, body: '<html>A timeout occurred</html>' }],
  ] as const)('shows the pending outcome and offers no repeated claim for %s', async (_label, failure) => {
    replies = [QUESTION, failure as Reply];
    render(<PasskeyWalletPage />);
    await askQuestion();
    await answer('7');
    const pending = await screen.findByTestId('passkey-faucet-pending');
    expect(pending).toHaveTextContent('Claim awaiting confirmation');
    expect(pending).toHaveTextContent(FAUCET_MESSAGES.UNCONFIRMED);
    expect(screen.queryByTestId('passkey-faucet-error')).not.toBeInTheDocument();
    expect(screen.queryByText('Try again')).not.toBeInTheDocument();
    expect(screen.queryByTestId('passkey-faucet-start')).not.toBeInTheDocument();
    expect(screen.queryByTestId('passkey-faucet-claim')).not.toBeInTheDocument();
    expect(calls).toHaveLength(2);
  });

  it('does not call every unavailable service empty or invent a short cooldown', () => {
    expect(describeFaucetFailure({ code: 'FAUCET_UNAVAILABLE', status: 503 })).toBe(FAUCET_MESSAGES.OTHER);
    expect(describeFaucetFailure({ code: 'FAUCET_WALLET_LOW_BALANCE', status: 503 })).toBe(FAUCET_MESSAGES.FAUCET_EMPTY);
    expect(FAUCET_MESSAGES.RATE_LIMITED).not.toContain('few minutes');
  });

  it('a question that cannot be loaded says so, including rate limiting', async () => {
    replies = [{ status: 429, body: { error: { code: 'RATE_LIMITED', message: 'Too many captcha requests' } } }];
    render(<PasskeyWalletPage />);
    fireEvent.click(await screen.findByTestId('passkey-faucet-start'));
    expect(await screen.findByTestId('passkey-faucet-error')).toHaveTextContent(FAUCET_MESSAGES.RATE_LIMITED);
    replies = ['network'];
    fireEvent.click(screen.getByTestId('passkey-faucet-start'));
    await waitFor(() => expect(screen.getByTestId('passkey-faucet-error')).toHaveTextContent(FAUCET_MESSAGES.NETWORK));
  });

  it('offers no claim while the build says the faucet is not funded', async () => {
    env.__VITE_ENV__ = { ...(env.__VITE_ENV__ ?? {}), VITE_FAUCET_OPEN: 'false' };
    render(<PasskeyWalletPage />);
    expect(await screen.findByTestId('passkey-faucet-closed')).toHaveTextContent('no test coins to give out yet');
    expect(screen.queryByTestId('passkey-faucet-start')).not.toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it('is not shown before a passkey account exists', () => {
    stored = null;
    render(<PasskeyWalletPage />);
    expect(screen.queryByTestId('passkey-faucet')).not.toBeInTheDocument();
  });

  it('maps codes and statuses without trusting server wording', () => {
    expect(describeFaucetFailure({ code: 'EVM_ADDRESS_REQUIRED', status: 400 })).toBe(FAUCET_MESSAGES.BAD_ADDRESS);
    expect(describeFaucetFailure({ status: 429 })).toBe(FAUCET_MESSAGES.RATE_LIMITED);
    expect(describeFaucetFailure({ status: 503 })).toBe(FAUCET_MESSAGES.OTHER);
    expect(describeFaucetFailure({ status: 0 })).toBe(FAUCET_MESSAGES.UNCONFIRMED);
    expect(describeFaucetFailure({ status: 502 })).toBe(FAUCET_MESSAGES.UNCONFIRMED);
    expect(describeFaucetFailure({ code: 'FAUCET_TRANSFER_FAILED', status: 502 })).toBe(FAUCET_MESSAGES.OTHER);
    expect(isUnconfirmedClaim({ status: 524 })).toBe(true);
    expect(isUnconfirmedClaim({ status: 500 })).toBe(false);
    expect(isUnconfirmedClaim({ code: 'RATE_LIMITED', status: 0 })).toBe(false);
    expect(shortTxHash('0x1234')).toBe('0x1234');
  });
});

describe('passkey wallet: balance freshness', () => {
  it('discovers a claim included after 77 seconds without reopening the page', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
    const start = Date.now();
    getBalance.mockImplementation(async () => Date.now() - start >= 77_000
      ? { units: '10000000000', height: 4211 } : { units: '0', height: 4209 });
    replies = [QUESTION, { status: 200, body: { txHash: 'ab'.repeat(32), amount: '100' } }];
    render(<PasskeyWalletPage />);
    await askQuestion(); await answer('7');
    await screen.findByTestId('passkey-faucet-success');
    fireEvent.change(screen.getByLabelText('Recipient address'), { target: { value: '0x' + 'a'.repeat(40) } });
    fireEvent.change(screen.getByLabelText('Amount (WRF)'), { target: { value: '1' } });
    expect(screen.getByRole('button', { name: 'Send with passkey' })).toBeDisabled();
    await act(async () => { await jest.advanceTimersByTimeAsync(90_000); });
    expect(screen.getByText('100.00000000 WRF')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send with passkey' })).toBeEnabled();
    expect(calls).toHaveLength(2); // no extra claim submissions
  });

  it('manual refresh discovers incoming funds and failed refresh is unavailable, not zero', async () => {
    render(<PasskeyWalletPage />);
    await screen.findByText('0.00000000 WRF');
    getBalance.mockResolvedValueOnce({ units: '200000000', height: 4212 });
    fireEvent.click(screen.getByTestId('passkey-balance-refresh'));
    expect(await screen.findByText('2.00000000 WRF')).toBeInTheDocument();
    getBalance.mockRejectedValueOnce(new Error('unavailable'));
    fireEvent.click(screen.getByTestId('passkey-balance-refresh'));
    expect(await screen.findByText('Unavailable')).toBeInTheDocument();
    expect(screen.queryByText('2.00000000 WRF')).not.toBeInTheDocument();
  });

  it('pauses periodic reads in hidden tabs and clears the timer on unmount', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
    const hidden = jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    try {
      const { unmount } = renderHook(() => usePasskeyBalance(address));
      await act(async () => { await jest.advanceTimersByTimeAsync(90_000); });
      expect(getBalance).toHaveBeenCalledTimes(1);
      hidden.mockReturnValue('visible');
      await act(async () => { await jest.advanceTimersByTimeAsync(30_000); });
      expect(getBalance).toHaveBeenCalledTimes(2);
      unmount();
      await act(async () => { await jest.advanceTimersByTimeAsync(60_000); });
      expect(getBalance).toHaveBeenCalledTimes(2);
    } finally { hidden.mockRestore(); }
  });

  it('does not overlap slow periodic reads or apply an old wallet response', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
    let resolveOld!: (value: { units: string; height: number }) => void;
    getBalance.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
      .mockResolvedValue({ units: '200000000', height: 4212 });
    const { result, rerender } = renderHook(({ account }) => usePasskeyBalance(account), { initialProps: { account: address } });
    await act(async () => { await jest.advanceTimersByTimeAsync(90_000); });
    expect(getBalance).toHaveBeenCalledTimes(1);
    rerender({ account: '0x' + 'b'.repeat(40) });
    await act(async () => { await jest.advanceTimersByTimeAsync(0); });
    expect(result.current).toEqual({ kind: 'ready', units: '200000000', height: 4212 });
    await act(async () => resolveOld({ units: '900000000', height: 4209 }));
    expect(result.current).toEqual({ kind: 'ready', units: '200000000', height: 4212 });
  });
});

describe('passkey wallet: creation choice', () => {
  beforeEach(() => { stored = null; });

  it('keeps the browser-chosen default and offers a labelled security-key option with its warning', async () => {
    registerPasskey.mockResolvedValue(record);
    render(<PasskeyWalletPage />);
    expect(screen.getByTestId('passkey-security-key-note')).toHaveTextContent(SECURITY_KEY_NOTE);
    expect(SECURITY_KEY_NOTE).toMatch(/physical key, a touch and its PIN/);
    expect(SECURITY_KEY_NOTE).toMatch(/no recovery yet/);
    fireEvent.click(screen.getByRole('button', { name: 'Create passkey account' }));
    await screen.findByTestId('passkey-address');
    expect(registerPasskey).toHaveBeenCalledWith('localhost', 'WRFCoin passkey wallet', undefined, 'any');
  });

  it('"Create on a security key (YubiKey)" asks for a roaming key', async () => {
    registerPasskey.mockResolvedValue(record);
    render(<PasskeyWalletPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Create on a security key (YubiKey)' }));
    await screen.findByTestId('passkey-address');
    expect(registerPasskey).toHaveBeenCalledWith('localhost', 'WRFCoin passkey wallet', undefined, 'security-key');
  });

  it('a security key that cannot be used gets key-specific advice; the default keeps its own', async () => {
    registerPasskey.mockRejectedValue(Object.assign(new Error('nope'), { name: 'InvalidStateError' }));
    render(<PasskeyWalletPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Create on a security key (YubiKey)' }));
    expect(await screen.findByText(SECURITY_KEY_UNSUPPORTED_MESSAGE)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create passkey account' }));
    expect(await screen.findByText(UNSUPPORTED_MESSAGE)).toBeInTheDocument();
  });
});
