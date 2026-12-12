/**
 * @jest-environment jsdom
 */
// Post-quantum upgrade card: station owners are asked to wait (station management with an upgraded account
// comes in a later release), and an account that owns a station, or could not be checked, needs an extra tick.
import { jest } from '@jest/globals';
import React from 'react';
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const ADDRESS = `0x${'ab'.repeat(18)}34cd`;
const STATUS = {
  address: ADDRESS, next_height: 62_200, feature_active_at_next_height: true, next_nonce: 1, generation: 0,
  upgraded: false, suite_tag: null, suite_name: null, key_id: null, classical_disabled: false,
};
const fetchTaggedKeyStatus = jest.fn(async (_owner: string) => STATUS);
const submitTaggedKeyUpgrade = jest.fn(async (_owner: string, _pw: string) => ({ txHash: `0x${'ef'.repeat(32)}` }));
await jest.unstable_mockModule('../../../services/walletCrypto/pqWalletClient', () => ({
  fetchTaggedKeyStatus, submitTaggedKeyUpgrade,
}));

const {
  default: PostQuantumCard, PQ_STATION_NOTICE, PQ_STATION_OWNER_TITLE, PQ_STATION_OWNER_NOTICE, PQ_STATION_UNKNOWN_NOTICE,
  PQ_STATION_CHECKING_NOTICE, PQ_ALLOWLIST_TITLE, PQ_ALLOWLIST_NOTICE, PQ_ALLOWLIST_CONFIRM_LABEL,
  PQ_NODE_BOND_TITLE, PQ_NODE_BOND_NOTICE, PQ_NODE_BOND_CONFIRM_LABEL,
} = await import('../PostQuantumCard');
const { markStationBound } = await import('../../../services/stationBoundWallets');

type Reads = { hasPhoneStation?: () => Promise<boolean>; hasServerStation?: () => Promise<boolean> };
const mount = async (reads: Reads = { hasPhoneStation: async () => false, hasServerStation: async () => false }) => {
  await act(async () => {
    render(<PostQuantumCard ownerAddress={ADDRESS} {...reads} />);
  });
};
const openConfirm = async () => {
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Upgrade to Post-Quantum/ })); });
};
const typePassword = () => {
  fireEvent.change(screen.getByLabelText('Wallet password'), { target: { value: 'pw-123456' } });
};
const submit = () => screen.getByTestId('pq-upgrade-submit');
const tick = async (testId: string) => { await act(async () => { fireEvent.click(screen.getByTestId(testId)); }); };
/** Ticks the allowlist and node-bond notices that every account must acknowledge. */
const tickAccountNotices = async () => { await tick('pq-allowlist-ack'); await tick('pq-node-bond-ack'); };

beforeEach(() => { localStorage.clear(); fetchTaggedKeyStatus.mockClear(); submitTaggedKeyUpgrade.mockClear(); });
afterEach(cleanup);

describe('PostQuantumCard station notice', () => {
  it('tells every account that station owners should wait, and needs no extra tick without a station', async () => {
    await mount();
    expect(screen.getByTestId('pq-station-notice')).toHaveTextContent(PQ_STATION_NOTICE);
    expect(PQ_STATION_NOTICE).toMatch(/coming in a later release/);
    expect(screen.queryByTestId('pq-station-owner-notice')).toBeNull();
    await openConfirm();
    expect(screen.queryByTestId('pq-station-ack')).toBeNull();
    typePassword();
    await tickAccountNotices();
    expect(submit()).toBeEnabled();
    await act(async () => { fireEvent.click(submit()); });
    expect(submitTaggedKeyUpgrade).toHaveBeenCalledTimes(1);
  });

  it('shows "You own a station" and requires the extra confirmation when the server lists a station', async () => {
    await mount({ hasPhoneStation: async () => false, hasServerStation: async () => true });
    const notice = screen.getByTestId('pq-station-owner-notice');
    expect(notice).toHaveTextContent(PQ_STATION_OWNER_TITLE);
    expect(notice).toHaveTextContent(PQ_STATION_OWNER_NOTICE);
    await openConfirm();
    typePassword();
    await tickAccountNotices();
    expect(submit()).toBeDisabled();
    await act(async () => { fireEvent.click(submit()); });
    expect(submitTaggedKeyUpgrade).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByTestId('pq-station-ack')); });
    expect(submit()).toBeEnabled();
    await act(async () => { fireEvent.click(submit()); });
    expect(submitTaggedKeyUpgrade).toHaveBeenCalledTimes(1);
  });

  it('treats a phone station and a station recorded in this browser as owning a station', async () => {
    await mount({ hasPhoneStation: async () => true });
    expect(screen.getByTestId('pq-station-owner-notice')).toBeInTheDocument();
    cleanup();
    markStationBound(ADDRESS, 'station_1');
    await mount({ hasPhoneStation: async () => false });
    expect(screen.getByTestId('pq-station-owner-notice')).toBeInTheDocument();
  });

  it('asks for the extra confirmation when the station check fails', async () => {
    await mount({ hasPhoneStation: async () => false, hasServerStation: async () => { throw new Error('offline'); } });
    expect(screen.getByTestId('pq-station-unknown-notice')).toHaveTextContent(PQ_STATION_UNKNOWN_NOTICE);
    await openConfirm();
    typePassword();
    expect(screen.getByTestId('pq-station-ack')).toBeInTheDocument();
    expect(submit()).toBeDisabled();
  });

  it('treats "my stations" switched off as unknown: stronger notice and the extra confirmation', async () => {
    await mount({ hasPhoneStation: async () => false });
    expect(screen.getByTestId('pq-station-unknown-notice')).toHaveTextContent(PQ_STATION_UNKNOWN_NOTICE);
    expect(screen.queryByTestId('pq-station-notice')).toBeNull();
    await openConfirm();
    typePassword();
    await tickAccountNotices();
    expect(submit()).toBeDisabled();
    await act(async () => { fireEvent.click(screen.getByTestId('pq-station-ack')); });
    expect(submit()).toBeEnabled();
  });

  it('while the station check is still loading, shows the stronger notice and needs the extra confirmation', async () => {
    const never = () => new Promise<boolean>(() => {});
    await mount({ hasPhoneStation: never, hasServerStation: never });
    expect(screen.getByTestId('pq-station-checking-notice')).toHaveTextContent(PQ_STATION_CHECKING_NOTICE);
    expect(screen.queryByTestId('pq-station-notice')).toBeNull();
    await openConfirm();
    typePassword();
    expect(screen.getByTestId('pq-station-ack')).toBeInTheDocument();
    expect(submit()).toBeDisabled();
    await act(async () => { fireEvent.click(submit()); });
    expect(submitTaggedKeyUpgrade).not.toHaveBeenCalled();
  });

  it('uses neutral product wording only', () => {
    for (const text of [PQ_ALLOWLIST_NOTICE, PQ_NODE_BOND_NOTICE]) {
      expect(text).not.toMatch(/attack|vulnerab|exploit|steal|hijack|weakness|insecure|old key|review|audit/i);
    }
    for (const text of [PQ_STATION_NOTICE, PQ_STATION_OWNER_NOTICE, PQ_STATION_UNKNOWN_NOTICE, PQ_STATION_CHECKING_NOTICE]) {
      expect(text).toMatch(/later release/);
      expect(text).not.toMatch(/attack|vulnerab|exploit|steal|hijack|weakness|insecure|old key/i);
    }
  });
});

describe('PostQuantumCard allowlist and node-bond notices', () => {
  it('tells every account to finish on-chain allowlist changes first, and needs that tick', async () => {
    await mount();
    const notice = screen.getByTestId('pq-allowlist-notice');
    expect(notice).toHaveTextContent(PQ_ALLOWLIST_TITLE);
    expect(notice).toHaveTextContent(PQ_ALLOWLIST_NOTICE);
    expect(notice).toHaveTextContent(PQ_ALLOWLIST_CONFIRM_LABEL);
    await openConfirm();
    typePassword();
    await tick('pq-node-bond-ack');
    expect(submit()).toBeDisabled();
    await tick('pq-allowlist-ack');
    expect(submit()).toBeEnabled();
  });

  it('tells every account to withdraw any node bond first, and needs that tick', async () => {
    await mount();
    const notice = screen.getByTestId('pq-node-bond-notice');
    expect(notice).toHaveTextContent(PQ_NODE_BOND_TITLE);
    expect(notice).toHaveTextContent(PQ_NODE_BOND_NOTICE);
    expect(notice).toHaveTextContent(PQ_NODE_BOND_CONFIRM_LABEL);
    await openConfirm();
    typePassword();
    await tick('pq-allowlist-ack');
    expect(submit()).toBeDisabled();
    await tick('pq-node-bond-ack');
    expect(submit()).toBeEnabled();
  });

  // The button is disabled without the ticks, and a disabled button never fires its handler. These tests submit
  // the confirm form directly (Enter in the password field does the same), so they exercise runUpgrade's own refusal.
  const submitForm = async () => { await act(async () => { fireEvent.submit(screen.getByTestId('pq-upgrade-confirm')); }); };

  it('the upgrade itself refuses with neither tick, even when the button is bypassed', async () => {
    await mount();
    await openConfirm();
    typePassword();
    expect(submit()).toBeDisabled();
    await submitForm();
    expect(submitTaggedKeyUpgrade).not.toHaveBeenCalled();
  });

  it('the upgrade itself refuses without the allowlist tick, even when the button is bypassed', async () => {
    await mount();
    await openConfirm();
    typePassword();
    await tick('pq-node-bond-ack');
    await submitForm();
    expect(submitTaggedKeyUpgrade).not.toHaveBeenCalled();
    await tick('pq-allowlist-ack');
    await submitForm();
    expect(submitTaggedKeyUpgrade).toHaveBeenCalledTimes(1);
  });

  it('the upgrade itself refuses without the node-bond tick, even when the button is bypassed', async () => {
    await mount();
    await openConfirm();
    typePassword();
    await tick('pq-allowlist-ack');
    await submitForm();
    expect(submitTaggedKeyUpgrade).not.toHaveBeenCalled();
    await tick('pq-node-bond-ack');
    await submitForm();
    expect(submitTaggedKeyUpgrade).toHaveBeenCalledTimes(1);
  });

  it('the upgrade itself refuses without the station tick when one is needed, even when the button is bypassed', async () => {
    await mount({ hasPhoneStation: async () => true });
    await openConfirm();
    typePassword();
    await tickAccountNotices();
    await submitForm();
    expect(submitTaggedKeyUpgrade).not.toHaveBeenCalled();
    await tick('pq-station-ack');
    await submitForm();
    expect(submitTaggedKeyUpgrade).toHaveBeenCalledTimes(1);
  });
});
