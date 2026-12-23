/** @jest-environment jsdom */
/** The wallet page and the removal dialog name what else is here, never what is in it, and delete it only when asked. */
import { jest } from '@jest/globals';
import '@testing-library/jest-dom/jest-globals';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { webcrypto } from 'node:crypto';

Object.defineProperty(globalThis.crypto, 'subtle', { value: webcrypto.subtle, configurable: true });
const { default: WalletLeftovers } = await import('../WalletLeftovers');
const { default: RemovePhraseWallet } = await import('../RemovePhraseWallet');
const { markStationBound } = await import('../../../services/stationBoundWallets');
const { createWebLocksStub, installWebLocks } = await import('../../../services/__fixtures__/webLocksStub');
const actualKeys = await import('../../../services/walletCrypto/deviceKeyStore');
await jest.unstable_mockModule('../../../services/walletCrypto/deviceKeyStore', () => ({ ...actualKeys, forgetDeviceKey: jest.fn(async () => {}) }));
let uninstall = () => {};
beforeAll(() => { uninstall = installWebLocks(createWebLocksStub()); });
afterAll(() => uninstall());

const VAULT = 'wrfcoin_wallet_vault_v1';
const COPY = 'wrfcoin_wallet_unreadable_2026-12-23T12-00-00Z';
const A = `0x${'a1'.repeat(20)}`;
const B = `0x${'b2'.repeat(20)}`;
const SECRET = 'invented words that must never be shown';
const GOOD = JSON.stringify({ v: 1, scheme: 'ed25519-slip10-master-v1', address: A, kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: 600_000, salt: 'AA==' }, cipher: { name: 'AES-GCM', iv: 'AA==' }, ct: 'AA==' });
const old = (address: string) => JSON.stringify({ type: 'created', address, mnemonic: SECRET });
let logs: jest.SpiedFunction<typeof console.log>[];
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear();
  logs = (['log', 'info', 'warn', 'error'] as const).map(name => jest.spyOn(console, name).mockImplementation(() => {}) as unknown as jest.SpiedFunction<typeof console.log>);
});
afterEach(() => {
  expect(document.body.innerHTML).not.toContain(SECRET);
  expect(JSON.stringify(logs.map(spy => spy.mock.calls))).not.toContain(SECRET);
  cleanup(); jest.restoreAllMocks();
});

describe('on the wallet page', () => {
  it('shows nothing when there is nothing', () => {
    localStorage.setItem(VAULT, GOOD);
    const { container } = render(<WalletLeftovers />);
    expect(container).toBeEmptyDOMElement();
  });

  it('deletes only after its own tick and its own last four characters', async () => {
    localStorage.setItem(VAULT, GOOD); localStorage.setItem('wrfcoin_wallet', old(B)); localStorage.setItem(COPY, '{broken');
    const changed = jest.fn();
    render(<WalletLeftovers onChanged={changed} />);
    expect(screen.getByText('It may hold recovery words that anyone who uses this browser can read.')).toBeInTheDocument();
    expect(screen.getByText('A kept copy of a saved wallet that could not be read (2026-12-23)')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('leftover-open-wrfcoin_wallet'));
    const confirm = await screen.findByTestId('leftover-confirm');
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByTestId('leftover-tick-wrfcoin_wallet'));
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByTestId('leftover-typed-wrfcoin_wallet'), { target: { value: 'a1a1' } });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByTestId('leftover-typed-wrfcoin_wallet'), { target: { value: 'B2B2' } });
    expect(localStorage.getItem('wrfcoin_wallet')).toBe(old(B));
    fireEvent.click(confirm);
    await waitFor(() => expect(localStorage.getItem('wrfcoin_wallet')).toBeNull());
    expect(changed).toHaveBeenCalledTimes(1);
    expect([localStorage.getItem(VAULT), localStorage.getItem(COPY)]).toEqual([GOOD, '{broken']);
    await waitFor(() => expect(screen.queryByTestId('leftover-open-wrfcoin_wallet')).toBeNull());
  });

  it('a record without a readable address asks for a word instead', async () => {
    localStorage.setItem(COPY, '{broken');
    render(<WalletLeftovers />);
    fireEvent.click(screen.getByTestId(`leftover-open-${COPY}`));
    fireEvent.click(await screen.findByTestId(`leftover-tick-${COPY}`));
    fireEvent.change(screen.getByTestId(`leftover-typed-${COPY}`), { target: { value: 'delete' } });
    fireEvent.click(screen.getByTestId('leftover-confirm'));
    await waitFor(() => expect(localStorage.getItem(COPY)).toBeNull());
  });

  it('changed in another tab meanwhile: nothing is deleted, and it says so', async () => {
    localStorage.setItem('wrfcoin_wallet', old(B));
    render(<WalletLeftovers />);
    fireEvent.click(screen.getByTestId('leftover-open-wrfcoin_wallet'));
    fireEvent.click(await screen.findByTestId('leftover-tick-wrfcoin_wallet'));
    fireEvent.change(screen.getByTestId('leftover-typed-wrfcoin_wallet'), { target: { value: 'b2b2' } });
    localStorage.setItem('wrfcoin_wallet', old(A));
    fireEvent.click(screen.getByTestId('leftover-confirm'));
    expect(await screen.findByText(/It changed in the meantime/)).toBeInTheDocument();
    expect(localStorage.getItem('wrfcoin_wallet')).toBe(old(A));
  });

  it('a wallet that owns a station stays', async () => {
    markStationBound(B, 'st_0123456789ab');
    localStorage.setItem('wrfcoin_wallet', old(B));
    render(<WalletLeftovers />);
    fireEvent.click(screen.getByTestId('leftover-open-wrfcoin_wallet'));
    expect(await screen.findByText(/owns a weather station/)).toBeInTheDocument();
    expect(screen.queryByTestId('leftover-tick-wrfcoin_wallet')).toBeNull();
    expect(screen.getByTestId('leftover-confirm')).toBeDisabled();
  });
});

describe('in "Remove from this browser"', () => {
  const removed = jest.fn(async () => {});
  const open = async () => {
    removed.mockClear();
    render(<RemovePhraseWallet address={A} signedIn={false} hasPhoneStation={async () => false} onRemoved={removed} />);
    fireEvent.click(screen.getByTestId('remove-wallet-open'));
    fireEvent.click(await screen.findByTestId('remove-wallet-written'));
    fireEvent.change(screen.getByTestId('remove-wallet-tail'), { target: { value: 'a1a1' } });
  };
  const confirm = () => screen.getByTestId('remove-wallet-confirm');
  const press = async () => { await act(async () => { fireEvent.click(confirm()); }); await waitFor(() => expect(removed).toHaveBeenCalled()); };

  it('nothing else here: the dialog does not mention it', async () => {
    localStorage.setItem(VAULT, GOOD);
    await open();
    expect(screen.queryByTestId('remove-wallet-leftovers')).toBeNull();
    await press();
    expect(localStorage.getItem(VAULT)).toBeNull();
  });

  it.each([['the same address', A], ['another address', B]])('an old record with %s: named, and left untouched when not ticked', async (_name, address) => {
    localStorage.setItem(VAULT, GOOD); localStorage.setItem('wrfcoin_wallet', old(address)); localStorage.setItem(COPY, '{broken');
    await open();
    const part = within(screen.getByTestId('remove-wallet-leftovers'));
    expect(part.getByText(/If you leave a box unticked, that record stays in this browser/)).toBeInTheDocument();
    expect(part.getByText(address)).toBeInTheDocument();
    await press();
    expect([localStorage.getItem(VAULT), localStorage.getItem('wrfcoin_wallet'), localStorage.getItem(COPY)]).toEqual([null, old(address), '{broken']);
  });

  it.each([['the same address', A, 'a1a1'], ['another address', B, 'b2b2']])('an old record with %s goes too when ticked and confirmed with ITS address', async (_name, address, tail) => {
    localStorage.setItem(VAULT, GOOD); localStorage.setItem('wrfcoin_wallet', old(address)); localStorage.setItem(COPY, '{broken');
    await open();
    expect(confirm()).toBeEnabled();
    fireEvent.click(screen.getByTestId('leftover-tick-wrfcoin_wallet'));
    expect(confirm()).toBeDisabled(); // ticked but not confirmed: the whole removal waits
    fireEvent.change(screen.getByTestId('leftover-typed-wrfcoin_wallet'), { target: { value: 'ffff' } });
    expect(confirm()).toBeDisabled();
    fireEvent.change(screen.getByTestId('leftover-typed-wrfcoin_wallet'), { target: { value: tail } });
    await press();
    expect([localStorage.getItem(VAULT), localStorage.getItem('wrfcoin_wallet'), localStorage.getItem(COPY)]).toEqual([null, null, '{broken']);
  });

  it('the wallet itself could not be removed: a ticked record stays as well', async () => {
    localStorage.setItem(VAULT, GOOD); localStorage.setItem('wrfcoin_wallet', old(B));
    await open();
    fireEvent.click(screen.getByTestId('leftover-tick-wrfcoin_wallet'));
    fireEvent.change(screen.getByTestId('leftover-typed-wrfcoin_wallet'), { target: { value: 'b2b2' } });
    localStorage.setItem(VAULT, GOOD.replace(/a1/g, 'c3'));
    fireEvent.click(confirm());
    expect(await screen.findByText(/The wallet saved in this browser changed/)).toBeInTheDocument();
    expect(localStorage.getItem('wrfcoin_wallet')).toBe(old(B));
  });

  it('closing the dialog forgets the ticks', async () => {
    localStorage.setItem(VAULT, GOOD); localStorage.setItem('wrfcoin_wallet', old(B));
    await open();
    fireEvent.click(screen.getByTestId('leftover-tick-wrfcoin_wallet'));
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    await waitFor(() => expect(screen.queryByTestId('remove-wallet-leftovers')).toBeNull());
    fireEvent.click(screen.getByTestId('remove-wallet-open'));
    expect(await screen.findByTestId('leftover-tick-wrfcoin_wallet')).not.toBeChecked();
  });
});
