/**
 * @jest-environment jsdom
 */
// Post-quantum upgrade card: the upgrade cannot be undone and an upgraded account cannot manage a station yet, so it
// is offered only to an account known to have no station. Owners, and accounts that could not be checked, get an
// explanation and a way to ask for help instead.
import { jest } from '@jest/globals';
import React from 'react';
import { normalizeMyStations } from '../../../services/apiClient/stationRegistrationService';
import { ownsServerStation } from '../../../services/myStationsCheck';
import { ApiError } from '../../../utils/apiError';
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
  PQ_STATION_NOTHING_TO_DO, PQ_HELP_URL, PQ_ONE_PHRASE_NOTICE,
  PQ_STATION_CHECKING_NOTICE, PQ_ALLOWLIST_TITLE, PQ_ALLOWLIST_NOTICE, PQ_ALLOWLIST_CONFIRM_LABEL,
  PQ_NODE_BOND_TITLE, PQ_NODE_BOND_NOTICE, PQ_NODE_BOND_CONFIRM_LABEL,
  PQ_UPGRADE_GUARD_OWNER_ERROR, PQ_UPGRADE_GUARD_RECIPIENT_ERROR,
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

/** Nothing on the card promotes, starts or submits the upgrade; it says nothing is needed and where to ask. */
const expectDeferred = () => {
  expect(screen.queryByRole('button', { name: /upgrade/i })).toBeNull();
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.queryByTestId('pq-upgrade-confirm')).toBeNull();
  expect(document.body.textContent).not.toMatch(/Upgrade available/);
  expect(screen.getByText(PQ_STATION_NOTHING_TO_DO)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Ask for help' })).toHaveAttribute('href', PQ_HELP_URL);
  expect(document.body.textContent).toContain('Testnet only');
  expect(submitTaggedKeyUpgrade).not.toHaveBeenCalled();
};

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

  it('does not offer the upgrade when the server lists a station, and says why', async () => {
    await mount({ hasPhoneStation: async () => false, hasServerStation: async () => true });
    const notice = screen.getByTestId('pq-station-owner-notice');
    expect(notice).toHaveTextContent(PQ_STATION_OWNER_TITLE);
    expect(notice).toHaveTextContent(PQ_STATION_OWNER_NOTICE);
    expectDeferred();
  });

  it('treats a phone station and a station recorded in this browser as owning a station', async () => {
    await mount({ hasPhoneStation: async () => true });
    expect(screen.getByTestId('pq-station-owner-notice')).toBeInTheDocument();
    expectDeferred();
    cleanup();
    markStationBound(ADDRESS, 'station_1');
    await mount({ hasPhoneStation: async () => false });
    expect(screen.getByTestId('pq-station-owner-notice')).toBeInTheDocument();
    expectDeferred();
  });

  it('does not offer the upgrade when the station check fails; Refresh checks again', async () => {
    const hasServerStation = jest.fn(async () => false);
    hasServerStation.mockRejectedValueOnce(new Error('offline'));
    await mount({ hasPhoneStation: async () => false, hasServerStation });
    expect(screen.getByTestId('pq-station-unknown-notice')).toHaveTextContent(PQ_STATION_UNKNOWN_NOTICE);
    expectDeferred();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Refresh' })); });
    expect(screen.queryByTestId('pq-station-unknown-notice')).toBeNull();
    expect(screen.getByRole('button', { name: /Upgrade to Post-Quantum/ })).toBeInTheDocument();
  });

  it('treats "my stations" switched off, and an unreadable station record, as unknown', async () => {
    await mount({ hasPhoneStation: async () => false });
    expect(screen.getByTestId('pq-station-unknown-notice')).toHaveTextContent(PQ_STATION_UNKNOWN_NOTICE);
    expectDeferred();
    cleanup();
    localStorage.setItem('wrfcoin.wallet.station_bound.v1', '{broken');
    await mount();
    expect(screen.getByTestId('pq-station-unknown-notice')).toBeInTheDocument();
    expectDeferred();
  });

  it('while the station check is still loading, offers nothing', async () => {
    const never = () => new Promise<boolean>(() => {});
    await mount({ hasPhoneStation: never, hasServerStation: never });
    expect(screen.getByTestId('pq-station-checking-notice')).toHaveTextContent(PQ_STATION_CHECKING_NOTICE);
    expect(screen.queryByRole('button', { name: /Upgrade to Post-Quantum/ })).toBeNull();
  });

  it.each([{}, { truncated: 'true' }, { truncated: null }])(
    'waits when the station list lacks a completeness answer (%j)', async fields => {
      await mount({
        hasPhoneStation: async () => false,
        hasServerStation: async () => ownsServerStation(normalizeMyStations({ success: true, stations: [], ...fields })),
      });
      expect(screen.getByTestId('pq-station-unknown-notice')).toBeInTheDocument();
      expectDeferred();
    },
  );

  it('requires a complete answer again at confirmation', async () => {
    let list: unknown = { success: true, stations: [], truncated: false };
    await mount({
      hasPhoneStation: async () => false,
      hasServerStation: async () => ownsServerStation(normalizeMyStations(list)),
    });
    await openConfirm();
    typePassword();
    await tickAccountNotices();
    list = { success: true, stations: [] };
    await act(async () => { fireEvent.click(submit()); });
    expect(screen.getByTestId('pq-station-unknown-notice')).toBeInTheDocument();
    expectDeferred();
  });

  it('checks again right before signing: a station registered meanwhile stops the upgrade', async () => {
    await mount();
    await openConfirm();
    typePassword();
    await tickAccountNotices();
    markStationBound(ADDRESS, 'station_2');
    await act(async () => { fireEvent.click(submit()); });
    expect(screen.getByTestId('pq-station-owner-notice')).toBeInTheDocument();
    expectDeferred();
  });

  it('uses neutral product wording only', () => {
    for (const text of [PQ_ALLOWLIST_NOTICE, PQ_NODE_BOND_NOTICE]) {
      expect(text).not.toMatch(/attack|vulnerab|exploit|steal|hijack|weakness|insecure|old key|review|audit/i);
    }
    for (const text of [PQ_STATION_NOTICE, PQ_STATION_OWNER_NOTICE, PQ_STATION_UNKNOWN_NOTICE]) {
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
});

describe('PostQuantumCard claims', () => {
  it('says both signatures come from one recovery phrase, before and after the upgrade', async () => {
    await mount();
    expect(screen.getByTestId('pq-one-phrase')).toHaveTextContent(PQ_ONE_PHRASE_NOTICE);
    expect(PQ_ONE_PHRASE_NOTICE).toMatch(/same recovery phrase.*not a second factor and not a second backup/);
    cleanup();
    fetchTaggedKeyStatus.mockResolvedValueOnce({ ...STATUS, upgraded: true });
    await mount();
    expect(screen.getByTestId('pq-one-phrase')).toHaveTextContent(PQ_ONE_PHRASE_NOTICE);
  });

  it('says the upgrade is optional and cannot be undone, and never calls the wallet quantum-proof', async () => {
    await mount();
    expect(document.body.textContent).toMatch(/optional and cannot be undone/);
    expect(document.body.textContent).not.toMatch(/12[- ]word/);
    expect(document.body.textContent).not.toMatch(/quantum-(proof|safe|resistant)|unbreakable|fully secure/i);
  });

  it('translates real structured 409/422 refusal codes through ApiError.fromResponse and preserves unrelated prose', async () => {
    const makeApiError = (status: number, code: string, message: string) =>
      ApiError.fromResponse({
        status,
        json: async () => ({
          ok: false,
          data: null,
          error: { code, message, correlation_id: null },
          meta: { request_id: 'req-test', api_version: 'v1' },
        }),
      } as unknown as Response);

    const ownerCases: Array<[number, string, string]> = [
      [409, 'TAGGED_KEY_UPGRADE_STATION_OWNER', 'this upgrade would disable signing for registered station owner actions'],
      [422, 'SP_STATION_OWNER_UPGRADE_REFUSED', 'station owner upgrade refused'],
    ];
    for (const [status, code, message] of ownerCases) {
      submitTaggedKeyUpgrade.mockRejectedValueOnce(await makeApiError(status, code, message));
      await mount();
      await openConfirm();
      await tickAccountNotices();
      typePassword();
      await act(async () => { fireEvent.click(submit()); });
      expect(document.body.textContent).toContain(PQ_UPGRADE_GUARD_OWNER_ERROR);
      expect(document.body.textContent).not.toContain(code);
      cleanup();
    }

    submitTaggedKeyUpgrade.mockRejectedValueOnce(
      await makeApiError(422, 'SP_STATION_UPGRADED_RECIPIENT', 'recipient already upgraded'),
    );
    await mount();
    await openConfirm();
    await tickAccountNotices();
    typePassword();
    await act(async () => { fireEvent.click(submit()); });
    expect(document.body.textContent).toContain(PQ_UPGRADE_GUARD_RECIPIENT_ERROR);
    expect(document.body.textContent).not.toContain('SP_STATION_UPGRADED_RECIPIENT');
    cleanup();

    // Unrelated Error text mentioning a code must stay verbatim.
    const proseError = 'Upstream note mentioned TAGGED_KEY_UPGRADE_STATION_OWNER while timing out';
    submitTaggedKeyUpgrade.mockRejectedValueOnce(new Error(proseError));
    await mount();
    await openConfirm();
    await tickAccountNotices();
    typePassword();
    await act(async () => { fireEvent.click(submit()); });
    expect(document.body.textContent).toContain(proseError);
    expect(document.body.textContent).not.toContain(PQ_UPGRADE_GUARD_OWNER_ERROR);
    cleanup();

    // Non-409/422 structured status must not claim "Nothing was changed".
    const serverErrorMsg = 'node unavailable during submission';
    submitTaggedKeyUpgrade.mockRejectedValueOnce(
      await makeApiError(500, 'TAGGED_KEY_UPGRADE_STATION_OWNER', serverErrorMsg),
    );
    await mount();
    await openConfirm();
    await tickAccountNotices();
    typePassword();
    await act(async () => { fireEvent.click(submit()); });
    expect(document.body.textContent).toContain(serverErrorMsg);
    expect(document.body.textContent).not.toContain(PQ_UPGRADE_GUARD_OWNER_ERROR);
  });
});
