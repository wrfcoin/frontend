/**
 * @jest-environment jsdom
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import React from 'react';
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import StationReportSummaryCard, { SUMMARY_CLOCK_MS } from '../StationReportSummaryCard';
import StationRewardTrailCard from '../StationRewardTrailCard';
import { normalizeStationRewardTrail } from '../../../utils/stationRewardTrail';

const NOW = Date.parse('2026-12-11T12:00:00Z');
const now = () => NOW;
const obs = (minutesAgo: number, source: 'chain' | 'database' = 'chain') => ({ stationId: 'st_0123456789ab', timestamp: new Date(NOW - minutesAgo * 60_000).toISOString(), temperatureC: 12, source });

const H = (n: number) => n.toString(16).padStart(64, '0');
const done = { state: 'done' };
const notReached = { state: 'not_reached' };
const ONE = { baseUnits: '100000000', wrf: '1' };
const TRAIL = normalizeStationRewardTrail({
  readings: [
    { commitId: H(1), readingHeight: 401, trail: { stage: 'in_wallet', unknown: false, submitted: done, accepted: { state: 'done', height: 401 },
      eligible: { ...done, amount: ONE }, settled: { state: 'done', height: 410, amount: ONE }, inWallet: done } },
    { commitId: H(2), readingHeight: 402, trail: { stage: 'accepted', unknown: false, submitted: done, accepted: { state: 'done', height: 402 },
      eligible: { state: 'pending', reason: 'no_reward_record' }, settled: notReached, inWallet: notReached } },
  ],
  window: { readings: 2, complete: true, scope: 'recent-observations' },
  amountUnits: { denomination: 'WRF', baseUnitDecimals: 8 }, source: 'core4',
});

afterEach(() => { cleanup(); jest.restoreAllMocks(); });

describe('StationReportSummaryCard', () => {
  it('sums up recent reporting and the reading trail in counts, with no amount and no location', () => {
    render(<StationReportSummaryCard stationId="st_0123456789ab" observations={[obs(5), obs(20), obs(80)]} observationsPending={false} rewardTrail={TRAIL} compareReferences={{ nearby: true, nws: true }} now={now} />);
    expect(screen.getByTestId('station-report-reporting')).toHaveTextContent(
      '3 readings on chain in the last 1 h 20 min; newest 5 min ago; longest gap between readings 1 h.',
    );
    expect(screen.getByTestId('station-report-rewards')).toHaveTextContent(
      'Of the 2 recent readings further down this page: 1 paid and settled on chain, 1 waiting.',
    );
    expect(screen.getByTestId('station-report-neighbours')).toBeInTheDocument();
    // It says what it cannot show instead of stretching the window into an uptime figure.
    expect(screen.getByTestId('station-report-limits')).toHaveTextContent(/7 or 30 days/);
    const all = screen.getByTestId('station-report-summary').textContent ?? '';
    expect(all).not.toMatch(/WRF|uptime \d|%|°/);
  });

  it('counts the same readings the trail card lists below (5), not the whole trail', () => {
    const many = normalizeStationRewardTrail({
      readings: Array.from({ length: 7 }, (_, i) => ({ commitId: H(100 + i), readingHeight: 500 + i, trail: {
        stage: 'in_wallet', unknown: false, submitted: done, accepted: { state: 'done', height: 500 + i },
        eligible: { ...done, amount: ONE }, settled: { state: 'done', height: 510 + i, amount: ONE }, inWallet: done } })),
      window: { readings: 7, complete: true, scope: 'recent-observations' },
      amountUnits: { denomination: 'WRF', baseUnitDecimals: 8 }, source: 'core4',
    });
    render(<StationReportSummaryCard stationId="st_0123456789ab" observations={[obs(5)]} observationsPending={false} rewardTrail={many} compareReferences={null} now={now} />);
    expect(screen.getByTestId('station-report-rewards')).toHaveTextContent('Of the 5 recent readings further down this page: 5 paid and settled on chain.');
  });

  it('names only the references the comparison really has', () => {
    const cases: Array<[{ nearby: boolean; nws: boolean } | null, string | null]> = [
      [{ nearby: true, nws: true }, 'Compared with nearby stations and the nearest National Weather Service observation: see further down this page.'],
      [{ nearby: true, nws: false }, 'Compared with nearby stations: see further down this page.'],
      [{ nearby: false, nws: true }, 'Compared with the nearest National Weather Service observation: see further down this page.'],
      [{ nearby: false, nws: false }, null],
      [null, null],
    ];
    for (const [refs, text] of cases) {
      const { unmount } = render(<StationReportSummaryCard stationId="st_0123456789ab" observations={[obs(5)]} observationsPending={false} rewardTrail={undefined} compareReferences={refs} now={now} />);
      if (text === null) expect(screen.queryByTestId('station-report-neighbours')).toBeNull();
      else expect(screen.getByTestId('station-report-neighbours')).toHaveTextContent(`Neighbours${text}`);
      unmount();
    }
  });

  it('counts the same readings the timeline offers in its selector (pending commit not counted)', () => {
    const view = normalizeStationRewardTrail({
      readings: Array.from({ length: 7 }, (_, i) => ({ commitId: H(200 + i), readingHeight: 600 + i,
        timeline: { observedAt: 1790000001, votes: { approvals: 2, rejections: 0, quorum: 2, reached: true } },
        trail: { stage: 'in_wallet', unknown: false, submitted: done, accepted: { state: 'done', height: 600 + i },
          eligible: { ...done, amount: ONE }, settled: { state: 'done', height: 610 + i, amount: ONE }, inWallet: done } })),
      window: { readings: 7, complete: true, scope: 'recent-observations' },
      pendingAvailable: true, pending: { committedAt: 700, expiresAt: 703 },
      amountUnits: { denomination: 'WRF', baseUnitDecimals: 8 }, source: 'core4',
    });
    render(<>
      <StationReportSummaryCard stationId="st_0123456789ab" observations={[obs(5)]} observationsPending={false} rewardTrail={view} compareReferences={null} now={now} />
      <StationRewardTrailCard view={view} unavailable={false} />
    </>);
    const readingChoices = Array.from(screen.getByRole('combobox', { name: 'Choose a reading' }).querySelectorAll('option'))
      .filter((o) => (o.textContent ?? '').startsWith('Reading #')).length;
    expect(readingChoices).toBe(5);
    expect(screen.getByTestId('station-report-rewards')).toHaveTextContent(`Of the ${readingChoices} recent readings further down this page: 5 paid and settled on chain.`);
  });

  it('promises no amount or block for readings that have none', () => {
    render(<StationReportSummaryCard stationId="st_0123456789ab" observations={[obs(5)]} observationsPending={false} rewardTrail={TRAIL} compareReferences={null} now={now} />);
    const line = screen.getByTestId('station-report-rewards');
    expect(line).toHaveTextContent('Of the 2 recent readings further down this page: 1 paid and settled on chain, 1 waiting. See each reading\'s status there.');
    expect(line.textContent).not.toMatch(/amount|block/i);
  });

  it('shows 7- and 30-day uptime when published, a waiting note for no_samples, and the old line otherwise', () => {
    const w = (days: number, sampled: number, seen: number) => ({ days, hoursSampled: sampled, hoursWithReading: seen, hoursWithoutReading: sampled - seen, hoursNotSampled: days * 24 - sampled });
    const base = { stationId: 'st_0123456789ab', observations: [obs(5)], observationsPending: false, rewardTrail: undefined, compareReferences: null, now };
    const { unmount } = render(<StationReportSummaryCard {...base} uptime={{ status: 'ok', windows: [w(7, 160, 150), w(30, 700, 650)] }} />);
    expect(screen.getByTestId('station-report-uptime')).toHaveTextContent('7 days: 150 of 160 checked hours had a reading (93%), 10 without.');
    expect(screen.getByTestId('station-report-uptime')).toHaveTextContent('30 days: 650 of 700 checked hours had a reading (92%), 50 without.');
    expect(screen.queryByTestId('station-report-limits')).toBeNull();
    unmount();
    const second = render(<StationReportSummaryCard {...base} uptime={{ status: 'no_samples' }} />);
    expect(screen.getByTestId('station-report-uptime')).toHaveTextContent('Not enough hourly checks of this station yet.');
    second.unmount();
    for (const uptime of [undefined, { status: 'not_available' as const }]) {
      const r = render(<StationReportSummaryCard {...base} uptime={uptime} />);
      expect(screen.queryByTestId('station-report-uptime')).toBeNull();
      expect(screen.getByTestId('station-report-limits')).toHaveTextContent('Uptime and missing hours over 7 or 30 days');
      r.unmount();
    }
  });

  it('counts as paid only what the timeline shows as paid: a settled step without amount or block is not', () => {
    const tl = { observedAt: 1790000001, votes: { approvals: 2, rejections: 0, quorum: 2, reached: true } };
    const row = (n: number, settled: Record<string, unknown>) => ({ commitId: H(300 + n), readingHeight: 700 + n, timeline: tl,
      trail: { stage: 'in_wallet', unknown: false, submitted: done, accepted: { state: 'done', height: 700 + n },
        eligible: { ...done, amount: ONE }, settled, inWallet: done } });
    const view = normalizeStationRewardTrail({
      readings: [
        row(1, { state: 'done', height: 710, amount: ONE }),   // full evidence: paid
        row(2, { state: 'done', height: 711 }),                // no amount
        row(3, { state: 'done', amount: ONE }),                 // no settlement height
        row(4, { state: 'done', height: 0, amount: ONE }),      // no usable height
      ],
      window: { readings: 4, complete: true, scope: 'recent-observations' }, pendingAvailable: true,
      amountUnits: { denomination: 'WRF', baseUnitDecimals: 8 }, source: 'core4',
    });
    render(<>
      <StationReportSummaryCard stationId="st_0123456789ab" observations={[obs(5)]} observationsPending={false} rewardTrail={view} compareReferences={null} now={now} />
      <StationRewardTrailCard view={view} unavailable={false} />
    </>);
    expect(screen.getByTestId('station-report-rewards')).toHaveTextContent('Of the 4 recent readings further down this page: 1 paid and settled on chain, 3 unknown.');
    // The timeline agrees reading by reading: only the first is "Done" with an amount and a block.
    const select = screen.getByRole('combobox', { name: 'Choose a reading' });
    const paid: boolean[] = [];
    for (const option of Array.from(select.querySelectorAll('option'))) {
      fireEvent.change(select, { target: { value: option.value } });
      paid.push(screen.queryByText(/WRF in block #/) !== null);
    }
    expect(paid).toEqual([true, false, false, false]);
  });

  it('says so when there is nothing to read, and hides the neighbours line when the compare card is off', () => {
    render(<StationReportSummaryCard stationId="st_0123456789ab" observations={[]} observationsPending={false} rewardTrail={undefined} compareReferences={null} now={now} />);
    expect(screen.getByTestId('station-report-reporting')).toHaveTextContent('No readings from this station in the recent blocks.');
    expect(screen.getByTestId('station-report-rewards')).toHaveTextContent('The reading trail is not available right now.');
    expect(screen.queryByTestId('station-report-neighbours')).toBeNull();
  });

  it('says when the readings had no readable time, and when they were all stamped in the future', () => {
    const { unmount } = render(<StationReportSummaryCard stationId="st_0123456789ab" observations={undefined} observationsPending={false} observationsUnreadable rewardTrail={undefined} compareReferences={null} now={now} />);
    expect(screen.getByTestId('station-report-reporting')).toHaveTextContent('came back without a readable time');
    unmount();
    render(<StationReportSummaryCard stationId="st_0123456789ab" observations={[obs(-60)]} observationsPending={false} rewardTrail={undefined} compareReferences={null} now={now} />);
    expect(screen.getByTestId('station-report-reporting')).toHaveTextContent('1 reading with a time in the future, so not counted. Check the station\'s clock.');
  });

  it('measures "in the last" from the oldest reading to now, even when the newest is a little ahead', () => {
    // 10 min old, and one 4 min ahead (inside the 5-min skew, so counted with age 0).
    render(<StationReportSummaryCard stationId="st_0123456789ab" observations={[obs(10), obs(-4)]} observationsPending={false} rewardTrail={undefined} compareReferences={null} now={now} />);
    // The longest gap ends at now too: 10 min, never the 14 min to the reading's own (future) stamp.
    expect(screen.getByTestId('station-report-reporting')).toHaveTextContent('2 readings on chain in the last 10 min; newest under 1 min ago; longest gap between readings 10 min.');
  });

  it('leaves a future-stamped reading out of a mixed window and says so', () => {
    render(<StationReportSummaryCard stationId="st_0123456789ab" observations={[obs(5), obs(20), obs(-60)]} observationsPending={false} rewardTrail={undefined} compareReferences={null} now={now} />);
    expect(screen.getByTestId('station-report-reporting')).toHaveTextContent(
      '2 readings on chain in the last 20 min; newest 5 min ago; longest gap between readings 15 min. 1 reading with a time in the future left out.',
    );
  });

  it('on a partial scan, counts what was found but never calls a reading the newest or gives an age', () => {
    const base = { stationId: 'st_0123456789ab', observationsPending: false, rewardTrail: undefined, compareReferences: null, now };
    const { unmount } = render(<StationReportSummaryCard {...base} observations={[obs(5), obs(20), obs(80)]} observationsPartial />);
    const line = screen.getByTestId('station-report-reporting');
    expect(line).toHaveTextContent('Partial scan of recent blocks: the newest readings may be missing. Found 3 readings on chain; longest gap between them 1 h.');
    expect(line.textContent).not.toMatch(/newest \d|ago|in the last/);
    unmount();
    render(<StationReportSummaryCard {...base} observations={[]} observationsPartial />);
    expect(screen.getByTestId('station-report-reporting')).toHaveTextContent('Partial scan of recent blocks: the newest readings may be missing. No readings found in the part that was scanned.');
    cleanup();
    // Found readings, but all stamped in the future: said as such, not "no readings found".
    render(<StationReportSummaryCard {...base} observations={[obs(-60), obs(-90)]} observationsPartial />);
    expect(screen.getByTestId('station-report-reporting')).toHaveTextContent('Partial scan of recent blocks: the newest readings may be missing. 2 readings found but stamped in the future, so not counted; check the station\'s clock.');
  });

  it('tells a failed read apart from an empty one', () => {
    render(<StationReportSummaryCard stationId="st_0123456789ab" observations={undefined} observationsPending={false} rewardTrail={undefined} compareReferences={null} now={now} />);
    expect(screen.getByTestId('station-report-reporting')).toHaveTextContent('Recent readings cannot be read right now.');
  });

  it('never says "on chain" for readings the backend read from its own database', () => {
    render(<StationReportSummaryCard stationId="st_0123456789ab" observations={[obs(5, 'database'), obs(20, 'database')]} observationsPending={false} rewardTrail={undefined} compareReferences={null} now={now} />);
    const line = screen.getByTestId('station-report-reporting');
    expect(line).toHaveTextContent('2 readings received by the site (not confirmed on chain) in the last 20 min');
    expect(line.textContent).not.toMatch(/readings on chain/);
  });

  it('keeps ageing the newest reading while the poll returns the same rows', () => {
    jest.useFakeTimers();
    try {
      let clock = NOW;
      const rows = [obs(5), obs(20)];
      render(<StationReportSummaryCard stationId="st_0123456789ab" observations={rows} observationsPending={false} rewardTrail={undefined} compareReferences={null} now={() => clock} />);
      expect(screen.getByTestId('station-report-reporting')).toHaveTextContent('newest 5 min ago');
      clock += 3 * 3_600_000;
      act(() => { jest.advanceTimersByTime(SUMMARY_CLOCK_MS); });
      expect(screen.getByTestId('station-report-reporting')).toHaveTextContent('newest 3 h 5 min ago');
    } finally {
      jest.useRealTimers();
    }
  });

  it('copies the page address, and says what to do when the clipboard is refused', async () => {
    window.history.replaceState({}, '', '/weather/station/st_0123456789ab?ref=private-note#wallet');
    const writeText = jest.fn<(s: string) => Promise<void>>().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<StationReportSummaryCard stationId="st_0123456789ab" observations={[obs(5)]} observationsPending={false} rewardTrail={TRAIL} compareReferences={null} now={now} />);
    await act(async () => { fireEvent.click(screen.getByTestId('station-report-copy-link')); });
    // The station's own page: no query string or fragment from the address bar.
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/weather/station/st_0123456789ab`);
    expect(screen.getByRole('status')).toHaveTextContent('Link copied');
    await act(async () => { fireEvent.click(screen.getByTestId('station-report-copy-link')); });
    // The fallback shows the same clean link to copy by hand, never the address bar.
    expect(screen.getByRole('status')).toHaveTextContent(`Copy this link: ${window.location.origin}/weather/station/st_0123456789ab`);
    expect(screen.getByRole('status').textContent).not.toMatch(/address bar|private-note|#wallet/);
  });
});
