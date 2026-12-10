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
  PQ_STATION_CHECKING_NOTICE,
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
    for (const text of [PQ_STATION_NOTICE, PQ_STATION_OWNER_NOTICE, PQ_STATION_UNKNOWN_NOTICE, PQ_STATION_CHECKING_NOTICE]) {
      expect(text).toMatch(/later release/);
      expect(text).not.toMatch(/attack|vulnerab|exploit|steal|hijack|weakness|insecure|old key/i);
    }
  });
});
