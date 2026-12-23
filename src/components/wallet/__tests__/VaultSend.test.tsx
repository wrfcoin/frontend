/** @jest-environment jsdom */
import React from 'react';
import { jest, beforeEach, it, expect } from '@jest/globals';
import { act, render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
// A reviewed transfer always carries the node's fee quote ('0': none in force).
const PLENTY = '18446744073709551615';
const p = { from: '0x' + '1'.repeat(40), to: '0x' + '2'.repeat(40), amountBaseUnits: '9007199254740991', nonce: '9007199254740993', chainId: '777', networkId: 'testnet', feeBaseUnits: '0', reviewedBalanceBaseUnits: PLENTY };
const prepare = jest.fn<() => Promise<Omit<typeof p, 'feeBaseUnits'> & { feeBaseUnits?: string }>>();
const submit = jest.fn<(...args: unknown[]) => Promise<{ txHash: string }>>();
const readNonce = jest.fn<(from: string) => Promise<string>>();
const deviceCheck = jest.fn<(...args: unknown[]) => Promise<unknown>>();
const deviceSubmit = jest.fn<(...args: unknown[]) => Promise<{ txHash: string }>>();
const QUOTE_CHANGED_MESSAGE = 'The network fee or nonce changed. Review the transfer again.';
const BALANCE_CHANGED_MESSAGE = 'Your available balance changed or could not be read. Refresh the wallet and review the transfer again.';
await jest.unstable_mockModule('../../../services/walletCrypto/vaultTransfer', () => ({ previewVaultTransfer: prepare, submitVaultTransfer: submit, readAccountNonce: readNonce, QUOTE_CHANGED_MESSAGE, BALANCE_CHANGED_MESSAGE }));
const realDeviceSession = { errorCode: (e: any) => (typeof e?.details?.code === 'string' ? e.details.code : null) };
await jest.unstable_mockModule('../../../services/walletCrypto/deviceSession', () => ({
  checkThisDeviceCanSend: deviceCheck,
  submitDeviceTransfer: deviceSubmit,
  errorCode: realDeviceSession.errorCode,
  DeviceSendRefusedError: class DeviceSendRefusedError extends Error {},
  deviceFallbackMessage: (d: any) => (d && !d.ok && d.reason === 'daily' ? 'Over this device\'s 10 WRF daily limit. Confirm with your recovery phrase password.' : d && !d.ok && d.reason === 'refused' ? 'REFUSED-NOTE' : null),
}));
const { default: VaultSend } = await import('../VaultSend');
const { default: PendingSendNotice } = await import('../PendingSendNotice');
const { postSignedTransfer } = await import('../../../services/walletCrypto/sendOutcome');
const { assertCanSend, PENDING_SEND_LIMIT_MS } = await import('../../../services/walletCrypto/pendingSend');
beforeEach(() => {
  cleanup(); localStorage.clear(); readNonce.mockReset().mockResolvedValue(p.nonce); prepare.mockReset().mockResolvedValue(p); submit.mockReset().mockResolvedValue({ txHash: 'submitted-id' });
  deviceCheck.mockReset().mockResolvedValue({ ok: false, reason: 'no-key' }); deviceSubmit.mockReset().mockResolvedValue({ txHash: 'device-id' });
});
const review = async () => {
  render(<VaultSend address={p.from} availableUnits={PLENTY} />);
  fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
  fireEvent.change(screen.getByLabelText('Recipient address'), { target: { value: p.to } });
  fireEvent.change(screen.getByLabelText('Amount in WRF'), { target: { value: '90071992.54740991' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review transfer' }));
  await screen.findByText('90071992.54740991 WRF');
};
it('shows full exact preview and requires a fresh password before explicit confirmation', async () => {
  await review();
  for (const value of [p.to, p.nonce, p.amountBaseUnits, '777', 'testnet']) expect(screen.getByText(value)).toBeTruthy();
  expect(submit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm & Send' }));
  expect(submit).not.toHaveBeenCalled();
  const password = screen.getByLabelText('Wallet password for this send') as HTMLInputElement;
  fireEvent.change(password, { target: { value: 'one-send-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm & Send' }));
  expect(password.value).toBe('');
  await screen.findByText('Submitted; settlement is not yet confirmed.');
  expect(submit).toHaveBeenCalledTimes(1);
  expect(submit).toHaveBeenCalledWith(p, 'one-send-password');
});
it('on rejection clears the password, requires a new review, and never echoes the exception', async () => {
  await review(); submit.mockRejectedValueOnce(new Error('sensitive-crypto-exception'));
  fireEvent.change(screen.getByLabelText('Wallet password for this send'), { target: { value: 'one-send-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm & Send' }));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('review again'));
  expect(screen.queryByText('sensitive-crypto-exception')).toBeNull();
  expect(screen.queryByLabelText('Wallet password for this send')).toBeNull();
  expect(screen.getByRole('button', { name: 'Review transfer' })).toBeTruthy();
});

it('does not offer review or confirmation for a positively known legacy recipient', () => {
  render(<VaultSend address={p.from} />);
  fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
  fireEvent.change(screen.getByLabelText('Recipient address'), { target: { value: '0x465230af3383c16d024c5f4b87ed2d1b595be148' } });
  expect(screen.getByRole('alert').textContent).toContain('Ordinary Send is blocked');
  expect((screen.getByRole('button', { name: 'Review transfer' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Review transfer' }));
  expect(prepare).not.toHaveBeenCalled(); expect(submit).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Confirm & Send' })).toBeNull();
});

it('keeps an unclassified recipient unknown in the full preview', async () => {
  await review();
  expect(screen.getByText('Recipient status is unknown. Address format does not establish that the recipient can spend.')).toBeTruthy();
  expect(submit).not.toHaveBeenCalled();
});

it('refuses to review a send from a wallet with 0 WRF available and says why', () => {
  render(<VaultSend address={p.from} availableUnits="0" />);
  fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
  expect(screen.getByText('No WRF to send')).toBeTruthy();
  expect(screen.getByText(/this wallet has 0 WRF available/).textContent).toContain('weather rewards');
  const review = screen.getByRole('button', { name: 'Review transfer' }) as HTMLButtonElement;
  expect(review.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Recipient address'), { target: { value: p.to } });
  fireEvent.change(screen.getByLabelText('Amount in WRF'), { target: { value: '1' } });
  fireEvent.click(review);
  expect(prepare).not.toHaveBeenCalled(); expect(submit).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Confirm & Send' })).toBeNull();
});

it('refuses an amount above the available balance but reviews one within it', async () => {
  render(<VaultSend address={p.from} availableUnits="250000000" />);
  fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
  fireEvent.change(screen.getByLabelText('Recipient address'), { target: { value: p.to } });
  fireEvent.change(screen.getByLabelText('Amount in WRF'), { target: { value: '2.50000001' } });
  expect(screen.getByText('Amount too high')).toBeTruthy();
  expect(screen.getByText(/Available: 2\.50000000 WRF/)).toBeTruthy();
  const review = screen.getByRole('button', { name: 'Review transfer' }) as HTMLButtonElement;
  expect(review.disabled).toBe(true);
  fireEvent.click(review);
  expect(prepare).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Amount in WRF'), { target: { value: '2.5' } });
  expect(screen.queryByText('Amount too high')).toBeNull();
  expect((screen.getByRole('button', { name: 'Review transfer' }) as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Review transfer' }));
  await waitFor(() => expect(prepare.mock.calls).toEqual([[p.from, p.to, '2.5']]));
});

it('an unknown balance gives no confirmation: amount + fee cannot be checked', async () => {
  render(<VaultSend address={p.from} />);
  fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
  fireEvent.change(screen.getByLabelText('Recipient address'), { target: { value: p.to } });
  fireEvent.change(screen.getByLabelText('Amount in WRF'), { target: { value: '90071992.54740991' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review transfer' }));
  await screen.findByText(/available balance could not be read/);
  expect(screen.queryByRole('button', { name: 'Confirm & Send' })).toBeNull();
  expect(submit).not.toHaveBeenCalled();
});

it('device key: a send inside this device\'s limits needs no password and is signed by the device', async () => {
  deviceCheck.mockResolvedValue({ ok: true });
  await review();
  expect(screen.getByTestId('device-signs').textContent).toContain('No password needed');
  expect(screen.queryByLabelText('Wallet password for this send')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm & Send' }));
  await screen.findByText('Submitted; settlement is not yet confirmed.');
  expect(deviceSubmit).toHaveBeenCalledWith(p, expect.any(Function));
  // The allowlist check handed to the device path is the live guard (allowlist off here: allowed).
  const recipientRefusal = deviceSubmit.mock.calls[0][1] as (to: string) => string | null;
  expect(recipientRefusal(p.to)).toBeNull();
  expect(submit).not.toHaveBeenCalled();
});

it('device key: over the daily limit falls back to the password with a short reason', async () => {
  deviceCheck.mockResolvedValue({ ok: false, reason: 'daily' });
  await review();
  expect(screen.getByTestId('device-fallback').textContent).toContain('daily limit');
  expect(screen.getByLabelText('Wallet password for this send')).toBeTruthy();
  expect(deviceSubmit).not.toHaveBeenCalled();
});

it('device key: if the node refuses the device signature, nothing is sent and the password path opens', async () => {
  deviceCheck.mockResolvedValue({ ok: true });
  deviceSubmit.mockRejectedValueOnce(Object.assign(new Error('limit'), { details: { code: 'SESSION_KEY_LIMIT' } }));
  await review();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm & Send' }));
  await screen.findByTestId('device-fallback');
  fireEvent.change(screen.getByLabelText('Wallet password for this send'), { target: { value: 'pw' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm & Send' }));
  await screen.findByText('Submitted; settlement is not yet confirmed.');
  expect(submit).toHaveBeenCalledWith(p, 'pw');
});

it('device key: no device key (or the feature off) keeps the password flow unchanged', async () => {
  await review();
  expect(screen.queryByTestId('device-signs')).toBeNull();
  expect(screen.queryByTestId('device-fallback')).toBeNull();
  expect(screen.getByLabelText('Wallet password for this send')).toBeTruthy();
});

it('network fee: shows the burned fee the network reported in the review', async () => {
  prepare.mockResolvedValue({ ...p, feeBaseUnits: '5000' });
  await review();
  expect(screen.getByTestId('send-review-fee').textContent).toBe('0.00005000 WRF (burned)');
});

it('network fee: says "None" when the node reports no fee in force', async () => {
  prepare.mockResolvedValue({ ...p, feeBaseUnits: '0' });
  await review();
  expect(screen.getByTestId('send-review-fee').textContent).toBe('None');
});

/** The reviewed transfer as a node with no fee quote would leave it. */
const withoutFeeQuote = () => { const copy: Partial<typeof p> = { ...p }; delete copy.feeBaseUnits; return copy as Omit<typeof p, 'feeBaseUnits'>; };

const fillFullBalanceSend = () => {
  render(<VaultSend address={p.from} availableUnits="250000000" />);
  fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
  fireEvent.change(screen.getByLabelText('Recipient address'), { target: { value: p.to } });
  fireEvent.change(screen.getByLabelText('Amount in WRF'), { target: { value: '2.5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review transfer' }));
};

it('Codex repro 1 (password): a full-balance send with no fee quote never reaches confirmation', async () => {
  const noQuote = withoutFeeQuote();
  prepare.mockResolvedValue({ ...noQuote, amountBaseUnits: '250000000' });
  fillFullBalanceSend();
  await screen.findByText(/network fee could not be read/);
  expect(screen.queryByRole('button', { name: 'Confirm & Send' })).toBeNull();
  expect(screen.queryByLabelText('Wallet password for this send')).toBeNull();
  expect(submit).not.toHaveBeenCalled();
});

it('Codex repro 1 (device key): no fee quote, no device confirmation either', async () => {
  deviceCheck.mockResolvedValue({ ok: true });
  const noQuote = withoutFeeQuote();
  prepare.mockResolvedValue({ ...noQuote, amountBaseUnits: '250000000' });
  fillFullBalanceSend();
  await screen.findByText(/network fee could not be read/);
  expect(screen.queryByRole('button', { name: 'Confirm & Send' })).toBeNull();
  expect(deviceSubmit).not.toHaveBeenCalled();
});

it('Codex repro 2: a fee that changed after review sends the user back to review (password and device)', async () => {
  submit.mockRejectedValueOnce(new Error(QUOTE_CHANGED_MESSAGE));
  await review();
  fireEvent.change(screen.getByLabelText('Wallet password for this send'), { target: { value: 'pw' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm & Send' }));
  await screen.findByText(QUOTE_CHANGED_MESSAGE);
  expect(screen.queryByRole('button', { name: 'Confirm & Send' })).toBeNull();
  cleanup();
  deviceCheck.mockResolvedValue({ ok: true });
  deviceSubmit.mockRejectedValueOnce(new Error(BALANCE_CHANGED_MESSAGE));
  await review();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm & Send' }));
  await screen.findByText(BALANCE_CHANGED_MESSAGE);
  expect(screen.getByRole('button', { name: 'Review transfer' })).toBeTruthy();
});

it('network fee: refuses a send that leaves no room for the fee and says so; one that leaves room reviews', async () => {
  prepare.mockResolvedValue({ ...p, amountBaseUnits: '250000000', feeBaseUnits: '5000', reviewedBalanceBaseUnits: '250000000' });
  render(<VaultSend address={p.from} availableUnits="250000000" />);
  fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
  fireEvent.change(screen.getByLabelText('Recipient address'), { target: { value: p.to } });
  fireEvent.change(screen.getByLabelText('Amount in WRF'), { target: { value: '2.5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review transfer' }));
  await screen.findByText(/Amount plus the network fee \(0\.00005000 WRF, burned\) exceeds the available balance/);
  expect(screen.queryByRole('button', { name: 'Confirm & Send' })).toBeNull();
  prepare.mockResolvedValue({ ...p, amountBaseUnits: '249995000', feeBaseUnits: '5000', reviewedBalanceBaseUnits: '250000000' });
  fireEvent.change(screen.getByLabelText('Amount in WRF'), { target: { value: '2.49995' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review transfer' }));
  await screen.findByRole('button', { name: 'Confirm & Send' });
  expect(submit).not.toHaveBeenCalled();
});

async function reviewWithBalance(balance: string, fee: string, device = false) {
  const view = render(<VaultSend address={p.from} availableUnits={balance} />);
  const quoted = { ...p, feeBaseUnits: fee, reviewedBalanceBaseUnits: balance };
  prepare.mockResolvedValue(quoted);
  deviceCheck.mockResolvedValue({ ok: device });
  fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
  fireEvent.change(screen.getByLabelText('Recipient address'), { target: { value: p.to } });
  fireEvent.change(screen.getByLabelText('Amount in WRF'), { target: { value: '90071992.54740991' } });
  fireEvent.click(screen.getByRole('button', { name: 'Review transfer' }));
  await screen.findByRole('button', { name: 'Confirm & Send' });
  return view;
}

it.each([
  [PLENTY, '5000', '184377368744.54805624 WRF', false],
  [PLENTY, '0', '184377368744.54810624 WRF', true],
  ['9007199254745991', '5000', '0.00000000 WRF', true],
  ['9007199254745992', '5000', '0.00000001 WRF', false],
] as const)('shows exact remaining spendable units for %s with fee %s', async (balance, fee, remaining, device) => {
  await reviewWithBalance(balance, fee, device);
  expect(screen.getByText('Balance after').tagName).toBe('DT');
  expect(screen.getByTestId('send-review-remaining').textContent).toBe(remaining);
  expect(screen.getByTestId('send-review-remaining').tagName).toBe('DD');
  expect(!!screen.queryByTestId('device-signs')).toBe(device);
});

it.each([
  ['18446744073709551614', false],
  ['18446744073709551616', true],
  [null, false],
  ['bad', true],
] as const)('discards a review if spendable units change to %s', async (next, device) => {
  const view = await reviewWithBalance(PLENTY, '5000', device);
  if (!device) fireEvent.change(screen.getByLabelText('Wallet password for this send'), { target: { value: 'pw' } });
  view.rerender(<VaultSend address={p.from} availableUnits={next} />);
  expect(screen.queryByRole('button', { name: 'Confirm & Send' })).toBeNull();
  expect(screen.queryByLabelText('Wallet password for this send')).toBeNull();
  expect(screen.queryByTestId('send-review-remaining')).toBeNull();
  expect(screen.getByRole('alert').textContent).toMatch(/available balance/i);
  expect(submit).not.toHaveBeenCalled();
  expect(deviceSubmit).not.toHaveBeenCalled();
});

it('refuses review when the fresh balance differs from the wallet panel', async () => {
  const quoted = { ...p, reviewedBalanceBaseUnits: '250000001', amountBaseUnits: '250000000' };
  prepare.mockResolvedValue(quoted);
  fillFullBalanceSend();
  await screen.findByText(BALANCE_CHANGED_MESSAGE);
  expect(screen.queryByRole('button', { name: 'Confirm & Send' })).toBeNull();
  expect(deviceCheck).not.toHaveBeenCalled();
});

/** The real post step (it saves the send first), with a reply that never comes. */
const noAnswer = async (): Promise<{ txHash: string }> => ({ txHash: await postSignedTransfer(p, async () => { throw new TypeError('Failed to fetch'); }) });
const reviewButton = () => screen.getByRole('button', { name: 'Review transfer' }) as HTMLButtonElement;

it.each([['password', false], ['device key', true]] as const)('%s: no clear answer says it may have gone through and blocks another send', async (_name, device) => {
  deviceCheck.mockResolvedValue({ ok: device });
  (device ? deviceSubmit : submit).mockImplementationOnce(noAnswer);
  await review();
  if (!device) fireEvent.change(screen.getByLabelText('Wallet password for this send'), { target: { value: 'pw' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm & Send' }));
  const text = (await screen.findByTestId('pending-send')).textContent;
  expect(text).toContain('This may have gone through. Do not send again yet.');
  expect(text).toContain('Recent activity shows a transfer only once it is in a block.');
  expect(screen.queryByText(/Nothing was sent/)).toBeNull();
  await waitFor(() => expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(false));
  expect(reviewButton().disabled).toBe(true);
  // Closing and opening the window again does not bring the button back.
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByText('Send WRF')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
  expect(reviewButton().disabled).toBe(true);
  expect(prepare).toHaveBeenCalledTimes(1);
});

it('a clear refusal says nothing was sent and can be reviewed and sent again', async () => {
  submit.mockRejectedValueOnce(Object.assign(new Error('refused'), { status: 400, details: { code: 'TRANSACTION_REJECTED' } }));
  await review();
  fireEvent.change(screen.getByLabelText('Wallet password for this send'), { target: { value: 'pw' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm & Send' }));
  await screen.findByText(/Nothing was sent\. Check the details, review again/);
  expect(screen.queryByTestId('pending-send')).toBeNull();
  await waitFor(() => expect(reviewButton().disabled).toBe(false));
  fireEvent.click(reviewButton());
  fireEvent.change(await screen.findByLabelText('Wallet password for this send'), { target: { value: 'pw' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm & Send' }));
  await screen.findByText('Submitted; settlement is not yet confirmed.');
  expect(submit).toHaveBeenCalledTimes(2);
});

it('after a send, says the list shows a transfer only once it is in a block', async () => {
  await review();
  fireEvent.change(screen.getByLabelText('Wallet password for this send'), { target: { value: 'pw' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm & Send' }));
  await screen.findByText(/Recent activity shows a transfer only once it is in a block\./);
  expect(document.body.textContent).not.toMatch(/as processing/);
});

/** Another number than `p.nonce` once the first transfer is in a block. */
const NEXT_NONCE = (BigInt(p.nonce) + 1n).toString();
const openForm = async () => { render(<VaultSend address={p.from} availableUnits={PLENTY} />); fireEvent.click(screen.getByRole('button', { name: /^Send$/ })); };
const sendWithNoAnswer = async () => {
  submit.mockImplementationOnce(noAnswer);
  await review();
  fireEvent.change(screen.getByLabelText('Wallet password for this send'), { target: { value: 'pw' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm & Send' }));
  await screen.findByTestId('pending-send');
};
const later = (ms: number) => { const at = Date.now() + ms; return jest.spyOn(Date, 'now').mockImplementation(() => at); };

it('a reload keeps the block; once the chain has moved on it says so and a new send may start', async () => {
  await sendWithNoAnswer();
  cleanup();
  await openForm();
  expect(screen.getByTestId('pending-send').textContent).toContain('Do not send again yet');
  expect(reviewButton().disabled).toBe(true);
  cleanup();
  readNonce.mockResolvedValue(NEXT_NONCE);
  const clock = later(80_000);
  try {
    await openForm();
    await screen.findByText('Your last transfer most likely went through');
    expect(reviewButton().disabled).toBe(false);
    expect(document.body.textContent).not.toMatch(/Nothing was sent|failed/i);
  } finally { clock.mockRestore(); }
});

it('the block shows in a window that was already open when another tab sent', async () => {
  await openForm();
  expect(reviewButton().disabled).toBe(false);
  await act(async () => {
    localStorage.setItem(`wrfcoin.pending-send.v1.testnet.none.${p.from}`, JSON.stringify({ nonce: p.nonce, at: Date.now(), state: 'posted' }));
    window.dispatchEvent(new window.StorageEvent('storage', { key: `wrfcoin.pending-send.v1.testnet.none.${p.from}` }));
  });
  expect(screen.getByTestId('pending-send').textContent).toContain('Do not send again yet');
  expect(reviewButton().disabled).toBe(true);
});

it('after 11 minutes: stays blocked until the chain is read, then allows a send with a warning', async () => {
  await sendWithNoAnswer();
  cleanup();
  const clock = later(PENDING_SEND_LIMIT_MS + 1000);
  try {
    readNonce.mockRejectedValueOnce(new Error('offline'));
    await openForm();
    await waitFor(() => expect(readNonce).toHaveBeenCalled());
    expect(reviewButton().disabled).toBe(true);
    cleanup();
    await openForm();
    await screen.findByText('Still no answer about your last transfer');
    expect(reviewButton().disabled).toBe(false);
    // The first one reaches a block just before the retry: the review stops and says so.
    prepare.mockImplementationOnce(async () => { assertCanSend(p.from, NEXT_NONCE); return p; });
    fireEvent.change(screen.getByLabelText('Recipient address'), { target: { value: p.to } });
    fireEvent.change(screen.getByLabelText('Amount in WRF'), { target: { value: '1' } });
    fireEvent.click(reviewButton());
    await screen.findByText('Your last transfer most likely went through');
    expect(screen.queryByRole('button', { name: 'Confirm & Send' })).toBeNull();
    expect((screen.getByLabelText('Amount in WRF') as HTMLInputElement).value).toBe('');
    expect(submit).toHaveBeenCalledTimes(1);
  } finally { clock.mockRestore(); }
});

it('an accepted transfer holds the next one until it is in a block', async () => {
  submit.mockImplementationOnce(async () => ({ txHash: await postSignedTransfer(p, async () => ({ hash: 'id-1' })) }));
  await review();
  fireEvent.change(screen.getByLabelText('Wallet password for this send'), { target: { value: 'pw' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm & Send' }));
  await screen.findByText('Submitted; settlement is not yet confirmed.');
  cleanup();
  await openForm();
  expect(screen.getByTestId('pending-send').textContent).toContain('accepted and is not in a block yet');
  expect(reviewButton().disabled).toBe(true);
});

const VAULT_KEY = `wrfcoin.pending-send.v1.testnet.none.${p.from}`;
it.each([
  ['password', false, 'lost'], ['device key', true, 'lost'], ['password', false, 'accepted'], ['device key', true, 'accepted'],
] as const)('%s (device: %s): another tab sees the account move on, then the answer is %s: the amount is empty', async (_name, device, answer) => {
  let settle!: () => void;
  deviceCheck.mockResolvedValue({ ok: device });
  (device ? deviceSubmit : submit).mockImplementationOnce(async () => ({
    txHash: await postSignedTransfer(p, () => new Promise((resolve, reject) => {
      settle = () => (answer === 'lost' ? reject(new TypeError('Failed to fetch')) : resolve({ hash: 'id-1' }));
    })),
  }));
  await review();
  if (!device) fireEvent.change(screen.getByLabelText('Wallet password for this send'), { target: { value: 'pw' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm & Send' }));
  await waitFor(() => expect(settle).toBeDefined());
  await act(async () => {
    localStorage.setItem(VAULT_KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(VAULT_KEY)!), state: 'passed' }));
    window.dispatchEvent(new window.StorageEvent('storage', { key: VAULT_KEY }));
  });
  await act(async () => { settle(); });
  if (answer === 'accepted') {
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByText('Transfer submitted')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: /^Send$/ }));
  }
  expect((await screen.findByTestId('pending-send')).textContent).toContain('most likely went through');
  expect((screen.getByLabelText('Amount in WRF') as HTMLInputElement).value).toBe('');
});

it('says that a reload forgets the send when the browser cannot save it', async () => {
  const save = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('off'); });
  try {
    await sendWithNoAnswer();
    expect(screen.getByTestId('pending-send').textContent).toContain('A reload will forget it');
  } finally { save.mockRestore(); }
});

it.each([['posted', true], ['accepted', true], ['overdue', true], ['passed', false]] as const)('a send that could not be saved, %s: warns about a reload = %s', (view, warns) => {
  for (const saved of [false, true]) {
    render(<PendingSendNotice view={view} saved={saved} lookAt="your balance" onDismiss={() => {}} />);
    expect(screen.getByTestId('pending-send').textContent!.includes('A reload will forget it')).toBe(warns && !saved);
    cleanup();
  }
});
