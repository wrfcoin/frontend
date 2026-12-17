/**
 * @jest-environment jsdom
 */
import { describe, expect, it, jest, afterEach } from '@jest/globals';
import React from 'react';
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import StationRewardTrailCard from '../StationRewardTrailCard';
import { furthestStage, normalizeStationRewardTrail, paidReason } from '../../../utils/stationRewardTrail';

const H = (n: number) => n.toString(16).padStart(64, '0');
const done = { state: 'done' };
const notReached = { state: 'not_reached' };

const ONE = { baseUnits: '100000000', wrf: '1' };
const HALF = { baseUnits: '50000000', wrf: '0.5' };
const inWallet = {
  commitId: H(1), readingHeight: 461,
  trail: {
    stage: 'in_wallet', unknown: false,
    submitted: done, accepted: { state: 'done', height: 461 }, eligible: { ...done, amount: ONE },
    settled: { state: 'done', height: 470, amount: ONE }, inWallet: done,
  },
};
const waiting = {
  commitId: H(2), readingHeight: 462,
  trail: {
    stage: 'accepted', unknown: false,
    submitted: done, accepted: { state: 'done', height: 462 },
    eligible: { state: 'pending', reason: 'no_reward_record' }, settled: notReached, inWallet: notReached,
  },
};
const pruned = {
  commitId: H(3), readingHeight: 300,
  trail: {
    stage: 'eligible', unknown: true,
    submitted: done, accepted: { state: 'done', height: 300 }, eligible: { ...done, amount: HALF },
    settled: { state: 'unknown', reason: 'block_not_found_in_scan_window' }, inWallet: notReached,
  },
};
const body = (readings: unknown[], over: Record<string, unknown> = {}) => ({
  readings, source: 'core4', window: { readings: readings.length, complete: true, scope: 'recent-observations' }, ...over,
});

afterEach(cleanup);

describe('normalizeStationRewardTrail', () => {
  it('reads each row\'s stages and heights, newest first as sent', () => {
    const v = normalizeStationRewardTrail(body([waiting, inWallet]));
    expect(v.status).toBe('ok');
    if (v.status !== 'ok') return;
    expect(v.rows.map((r) => [r.readingHeight, furthestStage(r)])).toEqual([[462, 'accepted'], [461, 'inWallet']]);
    expect(v.rows[1].steps.settled).toEqual({ state: 'done', height: 470, reason: null, amountWrf: '1' });
    expect(v.rows[1]).toMatchObject({ amountWrf: '1', amountSettled: true });
    expect(v.rows[0]).toMatchObject({ amountWrf: null, amountSettled: false });
  });

  it('owner ruling 2026-11-19: reads each reading\'s own amount, only from a done eligible or settled step', () => {
    const v = normalizeStationRewardTrail(body([pruned]));
    if (v.status !== 'ok') throw new Error('expected ok');
    expect(v.rows[0].steps.eligible.amountWrf).toBe('0.5');
    expect(v.rows[0]).toMatchObject({ amountWrf: '0.5', amountSettled: false });
  });

  it.each([
    ['a pending step', { state: 'pending', reason: 'no_reward_record', amount: ONE }],
    ['a not-eligible step', { state: 'not_eligible', reason: 'zero_amount', amount: ONE }],
    ['a zero amount', { state: 'done', amount: { wrf: '0' } }],
    ['a negative amount', { state: 'done', amount: { wrf: '-1' } }],
    ['an exponent', { state: 'done', amount: { wrf: '1e9' } }],
    ['too many decimals', { state: 'done', amount: { wrf: '0.123456789' } }],
    ['a number, not a string', { state: 'done', amount: { wrf: 1 } }],
    ['markup', { state: 'done', amount: { wrf: '<b>1</b>' } }],
  ])('%s shows no amount, never a guessed one', (_name, eligible) => {
    const v = normalizeStationRewardTrail(body([{ ...waiting, trail: { ...waiting.trail, eligible } }]));
    if (v.status !== 'ok') throw new Error('expected ok');
    expect(v.rows[0].steps.eligible.amountWrf).toBeNull();
    expect(v.rows[0].amountWrf).toBeNull();
  });

  it('an amount on a stage that never carries one is ignored', () => {
    const v = normalizeStationRewardTrail(body([{ ...inWallet, trail: { ...inWallet.trail, inWallet: { state: 'done', amount: ONE } } }]));
    if (v.status !== 'ok') throw new Error('expected ok');
    expect(v.rows[0].steps.inWallet.amountWrf).toBeNull();
  });

  it('an unreadable step is unknown, never done; an unknown reason code is dropped', () => {
    const v = normalizeStationRewardTrail(body([{ ...inWallet, trail: { ...inWallet.trail, settled: { state: 'paid!' }, eligible: { state: 'done', reason: 'Has <b>html</b>' } } }]));
    if (v.status !== 'ok') throw new Error('expected ok');
    expect(v.rows[0].steps.settled.state).toBe('unknown');
    expect(v.rows[0].steps.eligible.reason).toBeNull();
    expect(v.rows[0].unknown).toBe(true);
    expect(furthestStage(v.rows[0])).toBe('eligible');
  });

  it('rows without a readable trail are dropped, never given invented stages', () => {
    const noTrail: Record<string, unknown> = { ...inWallet };
    delete noTrail.trail;
    expect(normalizeStationRewardTrail(body([noTrail]))).toEqual({
      status: 'not_available', reason: 'Reading stages could not be read from this server.',
    });
    expect(normalizeStationRewardTrail(body([]))).toEqual({
      status: 'not_available', reason: 'This station has no recent readings on chain.',
    });
  });

  it('paidReason names why each row is or is not paid, once per reason', () => {
    const settledAs = (settled: Record<string, unknown>, unknown = false) => ({ commitId: H(600), readingHeight: 900,
      trail: { stage: 'in_wallet', unknown, submitted: done, accepted: { state: 'done', height: 900 },
        eligible: { ...done, amount: ONE }, settled, inWallet: done } });
    const reasons = [
      settledAs({ state: 'done', height: 910, amount: ONE }),
      settledAs({ state: 'done', height: 910, amount: ONE }, true),
      waiting,
      settledAs({ state: 'done', height: 910 }),
      settledAs({ state: 'done', amount: ONE }),
    ].map((r) => { const v = normalizeStationRewardTrail(body([r])); return v.status === 'ok' ? paidReason(v.rows[0]) : null; });
    expect(reasons).toEqual(['paid', 'unknown', 'held', 'no_amount', 'no_height']);
  });

  it('a server that could not read the chain is not available, not empty', () => {
    expect(normalizeStationRewardTrail({ readings: [], unavailable: ['readings'], source: null })).toEqual({
      status: 'not_available', reason: 'The chain could not be read just now. Try again later.',
    });
    expect(() => normalizeStationRewardTrail('nope')).toThrow();
  });
});

describe('<StationRewardTrailCard>', () => {
  it('shows each reading\'s stages with the record behind them, and each reading\'s own amount but no total', () => {
    render(<StationRewardTrailCard view={normalizeStationRewardTrail(body([waiting, inWallet, pruned]))} unavailable={false} />);
    const list = screen.getByRole('list', { name: 'Newest readings and their stages' });
    const rows = within(list).getAllByRole('listitem').filter((el) => el.tagName === 'LI');
    expect(rows).toHaveLength(3);

    expect(within(rows[0]).getByText('Reading in block #462')).toBeInTheDocument();
    expect(within(rows[0]).getByText('Waiting for attesters to agree on this reading.')).toBeInTheDocument();
    expect(within(rows[0]).getByLabelText('Eligible: waiting')).toBeInTheDocument();
    expect(within(rows[0]).getByLabelText('In wallet: not yet')).toBeInTheDocument();

    expect(within(rows[1]).getByLabelText('Settled: done, block 470, 1 WRF')).toBeInTheDocument();
    expect(within(rows[1]).getByLabelText('Eligible: done, 1 WRF')).toBeInTheDocument();
    expect(within(rows[1]).getByTestId('trail-reading-amount')).toHaveTextContent('This reading: 1 WRF (settled)');
    expect(within(rows[1]).getByText('In the owner’s wallet.')).toBeInTheDocument();

    // History out of reach is said plainly as unknown.
    expect(within(rows[2]).getByLabelText('Settled: unknown')).toBeInTheDocument();
    expect(within(rows[2]).getByText(/^Unknown: the pay block is older/)).toBeInTheDocument();

    expect(within(rows[2]).getByTestId('trail-reading-amount')).toHaveTextContent('This reading: 0.5 WRF (eligible, not settled yet)');
    // A reading still waiting shows no amount.
    expect(within(rows[0]).queryByTestId('trail-reading-amount')).not.toBeInTheDocument();
    // Per reading only: exactly one amount line per paid reading, and no blended total anywhere.
    expect(screen.getAllByTestId('trail-reading-amount')).toHaveLength(2);
    expect(screen.queryByText(/lifetime|earned so far|total:/i)).not.toBeInTheDocument();
    // The only WRF figures on the card are the per-reading ones (two amount lines, each a single amount).
    expect(screen.getAllByText(/\d WRF$/)).toHaveLength(2);
    expect(screen.getByText(/Amounts are per reading, not a total\./)).toBeInTheDocument();
    expect(screen.getByText('Forecasts: not paid yet (future). Skill pay is not switched on on chain.')).toBeInTheDocument();
  });

  it('a failed read is said plainly, with nothing assumed', () => {
    render(<StationRewardTrailCard view={undefined} unavailable />);
    expect(screen.getByText(/Reading stages are unavailable right now/)).toBeInTheDocument();
  });

  it('shows the newest five by default', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ ...waiting, commitId: H(10 + i), readingHeight: 500 - i }));
    render(<StationRewardTrailCard view={normalizeStationRewardTrail(body(many))} unavailable={false} />);
    expect(screen.getAllByText(/^Reading in block #/)).toHaveLength(5);
  });
});

describe('station reading timeline', () => {
  const timeline = { observedAt: 1790000001, votes: { approvals: 1, rejections: 1, quorum: 2, reached: false } };
  const show = (readings: unknown[], extra = {}) => render(
    <StationRewardTrailCard view={normalizeStationRewardTrail(body(readings, { pendingAvailable: true, ...extra }))} unavailable={false} />
  );
  const original = global.fetch;
  afterEach(() => { global.fetch = original; });

  it('shows a commit before the first reveal with the actual deadline', () => {
    show([], { pending: { committedAt: 500, expiresAt: 503 } });
    expect(screen.getByText(/Committed in block #500/)).toBeInTheDocument();
    expect(screen.queryByText(/check the connection/i)).toBeNull();
    expect(screen.getByText(/has until block #503 to reveal .*3-block window/i)).toBeInTheDocument();
    expect(screen.queryByText(/no recent readings/i)).toBeNull();
  });
  it('shows recorded votes and separate inclusion without guessing why anyone rejected', () => {
    show([{ ...waiting, timeline }]);
    expect(screen.getByText(/1 of 2 approvals · 1 rejection/)).toBeInTheDocument();
    expect(screen.getByText(/Included in block #462/)).toBeInTheDocument();
    expect(screen.getByText(/No reward record yet/)).toBeInTheDocument();
    expect(screen.getByText(/Observed .*UTC/)).toBeInTheDocument();
    expect(screen.queryByText(/reference check|missed/i)).toBeNull();
  });
  it('switches readings and verifies the payment block before offering explorer totals', async () => {
    global.fetch = jest.fn(async () => new Response(JSON.stringify({ height: 470, metadata: {
      reward_entries_summary: { count: 2, total_amount: '200000000' },
    } }))) as typeof fetch;
    show([{ ...waiting, timeline }, { ...inWallet, timeline: { ...timeline, votes: null } }]);
    expect(global.fetch).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: H(1) } });
    expect(screen.getByText(/1 WRF in block #470/)).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /View block totals/ })).toHaveAttribute('href', '/explore/block/470');
    expect(screen.getByText(/Vote counts unavailable/)).toBeInTheDocument();
  });
  it('keeps the explorer waiting when a different block answers', async () => {
    global.fetch = jest.fn(async () => new Response(JSON.stringify({ height: 471 }))) as typeof fetch;
    show([{ ...inWallet, timeline: { ...timeline, votes: { ...timeline.votes, approvals: 2, reached: true } } }]);
    expect(await screen.findByText(/Block totals unavailable/)).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText(/2 of 2 approvals/)).toBeInTheDocument();
  });
  it('fails only the proven zero payout and drops malformed votes and deadlines', () => {
    show([{ ...waiting, timeline: { ...timeline, votes: { ...timeline.votes, approvals: -1 } },
      trail: { ...waiting.trail, eligible: { state: 'not_eligible', reason: 'zero_amount' } } }],
    { pending: { committedAt: 500, expiresAt: 499 } });
    expect(screen.getByText(/The reward amount was zero/)).toBeInTheDocument();
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.getByText(/Vote counts unavailable/)).toBeInTheDocument();
    expect(screen.queryByText(/#499/)).toBeNull();
  });
  it.each([
    ['provenance_not_reward_eligible', 'Reading source is ineligible'],
    ['reward_not_finalized', 'Payment is not final'],
    ['block_not_finalized', 'Payment is not final'],
    ['account_missing', 'Wallet credit unconfirmed'],
    ['account_credit_short', 'Wallet credit unconfirmed'],
    ['block_not_found_in_scan_window', 'The block search could not confirm payment'],
    ['block_scan_incomplete', 'The block search could not confirm payment'],
    ['evidence_unavailable', 'Payment evidence unavailable'],
  ])('explains %s without claiming payment', (reason, copy) => {
    const stage = reason.startsWith('account') ? 'inWallet'
      : reason.includes('finalized') || reason.startsWith('block') ? 'settled' : 'eligible';
    show([{ ...inWallet, timeline, trail: { ...inWallet.trail, [stage]: { state: 'unknown', reason } } }]);
    expect(screen.getByText(new RegExp(copy))).toBeInTheDocument();
    expect(screen.queryByText(/WRF in block/)).toBeNull();
  });

  it('keeps revealed readings visible without a retry warning when pending reads are disabled', () => {
    show([{ ...waiting, timeline }], { pendingEnabled: false, pendingAvailable: false });
    expect(screen.queryByText(/Pending commits unavailable/)).toBeNull();
    expect(screen.getByText(/Included in block #462/)).toBeInTheDocument();
  });
  it('fallback trail says "In the owner’s wallet" only by the one paid rule', () => {
    const allDone = (n: number, settled: Record<string, unknown>, unknown = false) => ({ commitId: H(500 + n), readingHeight: 800 + n,
      trail: { stage: 'in_wallet', unknown, submitted: done, accepted: { state: 'done', height: 800 + n },
        eligible: { ...done, amount: ONE }, settled, inWallet: done } });
    // No timeline fields and no pendingAvailable: the plain list (fallback) renders.
    const view = normalizeStationRewardTrail(body([
      allDone(1, { state: 'done', height: 810, amount: ONE }),
      allDone(2, { state: 'done', height: 811 }),
      allDone(3, { state: 'done', amount: ONE }),
      allDone(4, { state: 'done', height: 813, amount: ONE }, true),
    ]));
    render(<StationRewardTrailCard view={view} unavailable={false} />);
    expect(screen.queryByTestId('reading-timeline')).toBeNull();
    const rows = within(screen.getByTestId('station-reward-trail')).getAllByRole('listitem').filter((li) => li.parentElement?.getAttribute('aria-label')?.includes('stages'));
    expect(rows).toHaveLength(4);
    expect(within(rows[0]).queryByText('In the owner’s wallet.')).not.toBeNull();
    for (const r of rows.slice(1)) expect(within(r).queryByText('In the owner’s wallet.')).toBeNull();
    // Each unpaid row says why the paid rule failed, in its summary line and its amount note.
    expect(within(rows[1]).getByText('Settled, but the settlement amount was not reported.')).toBeInTheDocument();
    expect(within(rows[1]).getByTestId('trail-reading-amount')).toHaveTextContent('(settlement amount not reported)');
    expect(within(rows[2]).getByText('Settled, but the pay block was not reported.')).toBeInTheDocument();
    expect(within(rows[2]).getByTestId('trail-reading-amount')).toHaveTextContent('(settlement block not reported)');
    expect(within(rows[3]).getByText('The node marked this reading’s status as unknown.')).toBeInTheDocument();
    expect(within(rows[3]).getByTestId('trail-reading-amount')).toHaveTextContent('(status unknown)');
    for (const r of rows) expect(within(r).queryByText(/amount or the pay block is missing|eligible, not settled yet/)).toBeNull();
    // Every settled / in-wallet badge follows the same rule: "done" only on the paid row.
    const badge = (row: HTMLElement, stage: string) => within(row).getByLabelText(new RegExp(`^${stage}: `)).getAttribute('aria-label') ?? '';
    expect(badge(rows[0], 'Settled')).toMatch(/^Settled: done/);
    expect(badge(rows[0], 'In wallet')).toMatch(/^In wallet: done/);
    for (const r of rows.slice(1)) {
      expect(badge(r, 'Settled')).toMatch(/^Settled: unknown/);
      expect(badge(r, 'In wallet')).toMatch(/^In wallet: unknown/);
    }
    // "(settled)" only next to the paid reading's amount.
    expect(within(rows[0]).getByTestId('trail-reading-amount')).toHaveTextContent('(settled)');
    for (const r of rows.slice(1)) {
      const amount = within(r).queryByTestId('trail-reading-amount');
      if (amount) expect(amount.textContent).not.toMatch(/\(settled\)/);
    }
    // A settlement height of 0 is no block: no "#0" badge and no "block 0" in the label.
    const zero = normalizeStationRewardTrail(body([allDone(5, { state: 'done', height: 0, amount: ONE })]));
    cleanup();
    render(<StationRewardTrailCard view={zero} unavailable={false} />);
    const zeroRow = within(screen.getByTestId('station-reward-trail')).getAllByRole('listitem').filter((li) => li.parentElement?.getAttribute('aria-label')?.includes('stages'))[0];
    expect(within(zeroRow).getByText('Settled, but the pay block was not reported.')).toBeInTheDocument();
    expect(within(zeroRow).queryByText('#0')).toBeNull();
    expect(badge(zeroRow, 'Settled')).not.toMatch(/block 0/);
  });

  it('says "paid" only for a row paidReason calls paid, in the plain trail and the timeline', () => {
    const tl = { observedAt: 1790000001, votes: { approvals: 2, rejections: 0, quorum: 2, reached: true } };
    const allDone = (n: number, settled: Record<string, unknown>, unknown = false) => ({ commitId: H(700 + n), readingHeight: 950 + n,
      trail: { stage: 'in_wallet', unknown, submitted: done, accepted: { state: 'done', height: 950 + n },
        eligible: { ...done, amount: ONE }, settled, inWallet: done } });
    const heldOn = (n: number, stage: 'eligible' | 'settled', reason: string) => {
      const base = allDone(n, { state: 'done', height: 960 + n, amount: ONE });
      return { ...base, trail: { ...base.trail, [stage]: { state: stage === 'eligible' ? 'not_eligible' : 'pending', reason },
        ...(stage === 'eligible' ? { settled: notReached } : {}), inWallet: notReached } };
    };
    const cases: Array<[string, Record<string, unknown>]> = [
      ['paid', allDone(1, { state: 'done', height: 961, amount: ONE })],
      ['unknown', allDone(2, { state: 'done', height: 962, amount: ONE }, true)],
      ['held', heldOn(3, 'settled', 'block_not_finalized')],
      ['held', heldOn(4, 'settled', 'reward_not_finalized')],
      ['held', heldOn(5, 'eligible', 'provenance_not_reward_eligible')],
      ['no_amount', allDone(6, { state: 'done', height: 966 })],
      ['no_height', allDone(7, { state: 'done', amount: ONE })],
    ];
    // "paid" as a word, case ignored: "Paid in a block", "Reward paid", "Not paid" all count.
    // Checked per text node: joined textContent runs words together ("Reward paidPayment …") and hides them.
    const PAID = /\bpaid\b/i;
    const saysPaid = (el: HTMLElement) => {
      const walker = document.createTreeWalker(el, window.NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) if (PAID.test(n.textContent ?? '')) return true;
      return PAID.test(el.getAttribute('aria-label') ?? '') || Array.from(el.querySelectorAll('[aria-label]')).some((e) => PAID.test(e.getAttribute('aria-label') ?? ''));
    };
    for (const [want, reading] of cases) {
      const plain = normalizeStationRewardTrail(body([reading]));
      if (plain.status !== 'ok') throw new Error('fixture did not normalize');
      expect(paidReason(plain.rows[0])).toBe(want);
      const card = render(<StationRewardTrailCard view={plain} unavailable={false} />);
      const rowEl = within(screen.getByTestId('station-reward-trail')).getAllByRole('listitem').filter((li) => li.parentElement?.getAttribute('aria-label')?.includes('stages'))[0];
      expect(saysPaid(rowEl)).toBe(false);
      card.unmount();
      const timed = normalizeStationRewardTrail(body([{ ...reading, timeline: tl }], { pendingAvailable: true }));
      const tlCard = render(<StationRewardTrailCard view={timed} unavailable={false} isOwner />);
      if (want !== 'paid') expect(saysPaid(screen.getByTestId('reading-timeline'))).toBe(false);
      tlCard.unmount();
    }
  });

  it('gives the ineligible-source registration advice to the owner only', () => {
    const tl = { observedAt: 1790000001, votes: { approvals: 2, rejections: 0, quorum: 2, reached: true } };
    const ineligible = { ...waiting, timeline: tl, trail: { ...waiting.trail, eligible: { state: 'not_eligible', reason: 'provenance_not_reward_eligible' } } };
    const view = normalizeStationRewardTrail(body([ineligible], { pendingAvailable: true }));
    const owner = render(<StationRewardTrailCard view={view} unavailable={false} isOwner />);
    expect(screen.getByText('Reading source is ineligible. Check station registration.')).toBeInTheDocument();
    owner.unmount();
    render(<StationRewardTrailCard view={view} unavailable={false} />);
    expect(screen.getByText('Reading source is ineligible.')).toBeInTheDocument();
    expect(screen.queryByText(/Check station registration/)).toBeNull();
  });

  it('offers registration and connection checks for an empty scan to the owner only', () => {
    const view = normalizeStationRewardTrail(body([], { pendingAvailable: true, pendingEnabled: true }));
    const owner = render(<StationRewardTrailCard view={{ ...view, pendingAvailable: false } as typeof view} unavailable={false} isOwner />);
    expect(screen.getByText(/Check station registration/)).toBeInTheDocument();
    owner.unmount();
    show([], { pendingEnabled: true, pendingAvailable: false });
    // A visitor gets the plain fact, not advice about someone else's station.
    expect(screen.getByText('No readings found in this scan.')).toBeInTheDocument();
    expect(screen.queryByText(/Check station registration|station connection/)).toBeNull();
    expect(screen.getByText(/Pending commits unavailable/)).toBeInTheDocument();
  });
});

describe('<StationRewardTrailCard> freshness wording', () => {
  it('says "recent readings found" when the page scan is partial or the trail window is incomplete', () => {
    const complete = normalizeStationRewardTrail(body([waiting, inWallet]));
    const { unmount } = render(<StationRewardTrailCard view={complete} unavailable={false} partial />);
    expect(screen.getByTestId('station-reward-trail')).toHaveTextContent('recent readings found');
    expect(screen.getByTestId('station-reward-trail').textContent).not.toMatch(/newest readings/);
    unmount();
    const incomplete = normalizeStationRewardTrail({ ...body([waiting]), window: { readings: 1, complete: false, scope: 'recent-observations' } });
    const second = render(<StationRewardTrailCard view={incomplete} unavailable={false} />);
    expect(screen.getByTestId('station-reward-trail')).toHaveTextContent('recent readings found');
    second.unmount();
    render(<StationRewardTrailCard view={complete} unavailable={false} />);
    expect(screen.getByTestId('station-reward-trail')).toHaveTextContent('newest readings');
  });

  it('the reading timeline (#143) never calls a reading the newest, partial scan or not', () => {
    const timeline = { observedAt: 1790000001, votes: { approvals: 2, rejections: 0, quorum: 2, reached: true } };
    for (const readings of [[{ ...waiting, timeline }, { ...inWallet, timeline }], []]) {
      const view = normalizeStationRewardTrail(body(readings, { pendingAvailable: true }));
      const { unmount } = render(<StationRewardTrailCard view={view} unavailable={false} partial />);
      expect(screen.getByTestId('station-reward-trail')).toHaveTextContent('Reading timeline');
      expect(screen.getByTestId('station-reward-trail').textContent).not.toMatch(/[Nn]ewest|[Ll]atest/);
      unmount();
    }
  });
});
