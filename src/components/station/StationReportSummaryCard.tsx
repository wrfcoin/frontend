import React, { useMemo, useState } from 'react';
import { useAdvancingClock } from '../../hooks/useAdvancingClock';
import { Box, Button, Card, CardContent, Stack, Typography } from '@mui/material';
import { Assessment as ReportIcon, Link as LinkIcon } from '@mui/icons-material';
import type { StationObservation } from '../../services/apiClient';
import type { StationRewardTrailView } from '../../utils/stationRewardTrail';
import { REWARD_TRAIL_SHOWN } from './StationRewardTrailCard';
import { readingFreshness } from '../../utils/readingFreshness';
import type { ComparisonReferences } from '../../utils/stationCompare';
import { uptimeLine, type StationUptimeView } from '../../utils/stationUptime';
import {
  countRewardTrail,
  formatDuration,
  summarizeRecentReporting,
} from '../../utils/stationReportSummary';

/**
 * Station report summary (Epic 21 item 2): the top of a station's public page, in a few plain lines a
 * weather hobbyist can share. Everything comes from reads the page already makes: the newest chain
 * readings and the reading trail. It adds no location and no amount. It says plainly what it cannot
 * show yet (a 7- or 30-day uptime record), instead of stretching a recent window into one.
 */

const text = 'var(--wrf-ds-text-primary, #F8FAFC)';
const textSecondary = 'var(--wrf-ds-text-secondary, #94A3B8)';
const border = 'var(--wrf-ds-border, #334155)';
const card = 'var(--wrf-ds-bg-secondary, #1E293B)';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Row({ label, children, testId }: { label: string; children: React.ReactNode; testId: string }) {
  return (
    <Box
      data-testid={testId}
      sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '11rem 1fr' }, gap: { xs: 0.25, sm: 2 }, py: 1.25, borderTop: `1px solid ${border}` }}
    >
      <Typography variant="body2" sx={{ color: textSecondary, fontWeight: 600 }}>{label}</Typography>
      <Typography variant="body2" component="div" sx={{ color: text }}>{children}</Typography>
    </Box>
  );
}

export interface StationReportSummaryCardProps {
  /** The station id from the page's route: the copied link is built from it, never from the address bar. */
  stationId: string;
  /** Newest chain readings; undefined when the read failed or is not live. */
  observations: StationObservation[] | undefined;
  observationsPending: boolean;
  /** The read answered, but no row in it had a readable time (not the same as "no readings"). */
  observationsUnreadable?: boolean;
  /**
   * The backend's scan of recent blocks was cut short, so newer readings may be missing. The rows are still
   * counted, but no line then calls a reading the newest or gives an age.
   */
  observationsPartial?: boolean;
  /** Rows left out for an unreadable time: a newer reading may be among them (no "newest" then either). */
  observationsDropped?: number;
  /** The reading trail; undefined when it is off here or the read failed. */
  rewardTrail: StationRewardTrailView | undefined;
  /**
   * Which references the compare card further down really has (comparisonReferences), or null when it has none
   * (off, failed, no recent reading or nothing to compare). The neighbours line names only what is there.
   */
  compareReferences: ComparisonReferences | null;
  /** 7- and 30-day uptime counts; undefined when the read is off here (404), failed or not loaded. */
  uptime?: StationUptimeView;
  /**
   * The page's shared clock (useAdvancingClock). When given, it is the only time this card uses, so the card
   * and the rest of the page agree on which readings are in the future. Without it the card keeps its own.
   */
  clockMs?: number;
  /** Clock for tests (used only without clockMs). */
  now?: () => number;
}

/** How often the ages are worked out again when no new rows arrive. */
export const SUMMARY_CLOCK_MS = 30_000;

/** The station's page on this site: origin plus path, never the query string or fragment of the address bar. */
export function canonicalStationUrl(origin: string, stationId: string): string {
  return `${origin}/weather/station/${encodeURIComponent(stationId)}`;
}

export default function StationReportSummaryCard({
  stationId,
  observations,
  observationsPending,
  observationsUnreadable = false,
  observationsPartial = false,
  observationsDropped = 0,
  rewardTrail,
  compareReferences,
  uptime,
  clockMs,
  now = Date.now,
}: StationReportSummaryCardProps) {
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  // A poll that returns the same rows keeps the same array, so the clock ticks on its own: a station that
  // stopped reporting must not look fresh.
  const ownClockMs = useAdvancingClock(now, SUMMARY_CLOCK_MS);
  const nowMs = clockMs ?? ownClockMs;
  const reporting = useMemo(
    () => (observations ? summarizeRecentReporting(observations, nowMs) : null),
    [observations, nowMs],
  );
  const rewards = useMemo(() => countRewardTrail(rewardTrail, REWARD_TRAIL_SHOWN), [rewardTrail]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(canonicalStationUrl(window.location.origin, stationId));
      setCopied('done');
    } catch {
      setCopied('failed');
    }
  };

  let reportingText: React.ReactNode;
  const PARTIAL = 'Partial scan of recent blocks: the newest readings may be missing.';
  const DROPPED = observationsDropped === 1
    ? '1 reading with an unreadable time was left out.'
    : `${observationsDropped} readings with unreadable times were left out.`;
  const unsure = observationsPartial || observationsDropped > 0;
  // Each signal says what it is: a cut-short scan, rows left out, or both.
  const UNSURE = [observationsPartial ? PARTIAL : null, observationsDropped > 0 ? DROPPED : null].filter(Boolean).join(' ');
  if (observationsPending) reportingText = 'Loading recent readings…';
  else if (observationsUnreadable) reportingText = 'The recent readings came back without a readable time, so they are not counted.';
  else if (!reporting) reportingText = 'Recent readings cannot be read right now.';
  // The page's one freshness rule decides whether this line may name the newest reading and its age.
  else if (readingFreshness({ partial: unsure, future: false, source: reporting.status === 'ok' ? 'scan' : 'none' }) !== 'newest' && unsure) {
    // A cut-short scan or rows left out: counts and gaps of what was found, never "newest" or an age.
    reportingText = reporting.status === 'ok' ? (
      <>
        {UNSURE} Found {plural(reporting.readings, 'reading')} {reporting.onChain ? 'on chain' : 'received by the site (not confirmed on chain)'}
        {reporting.longestGapMs !== null && <>{'; longest gap between them '}{formatDuration(reporting.longestGapMs)}</>}.
        {reporting.futureSkipped > 0 && <>{` ${plural(reporting.futureSkipped, 'reading')} with a time in the future left out.`}</>}
      </>
    ) : reporting.status === 'future_only'
      ? `${UNSURE} ${plural(reporting.futureSkipped, 'reading')} found but stamped in the future, so not counted; check the station's clock.`
      : `${UNSURE} ${observationsPartial ? 'No readings found in the part that was scanned.' : 'No other readings found.'}`;
  } else if (reporting.status === 'none') reportingText = 'No readings from this station in the recent blocks.';
  else if (reporting.status === 'future_only') {
    reportingText = `${plural(reporting.futureSkipped, 'reading')} with a time in the future, so not counted. Check the station's clock.`;
  } else {
    reportingText = (
      <>
        {plural(reporting.readings, 'reading')} {reporting.onChain ? 'on chain' : 'received by the site (not confirmed on chain)'} in the last {formatDuration(reporting.windowMs)}
        {'; newest '}{formatDuration(reporting.sinceNewestMs)} ago
        {reporting.longestGapMs !== null && <>{'; longest gap between readings '}{formatDuration(reporting.longestGapMs)}</>}.
        {reporting.futureSkipped > 0 && <>{` ${plural(reporting.futureSkipped, 'reading')} with a time in the future left out.`}</>}
      </>
    );
  }

  const neighboursText = !compareReferences || !(compareReferences.nearby || compareReferences.nws) ? null
    : `Compared with ${compareReferences.nearby && compareReferences.nws
      ? 'nearby stations and the nearest National Weather Service observation'
      : compareReferences.nearby ? 'nearby stations' : 'the nearest National Weather Service observation'}: see further down this page.`;

  let rewardsText: React.ReactNode;
  if (!rewards) rewardsText = 'The reading trail is not available right now.';
  else {
    const parts = [`${rewards.settled} paid and settled on chain`];
    if (rewards.waiting > 0) parts.push(`${rewards.waiting} waiting`);
    if (rewards.notEligible > 0) parts.push(`${rewards.notEligible} not eligible`);
    if (rewards.unknown > 0) parts.push(`${rewards.unknown} unknown`);
    // The same readings the trail card lists, or offers one at a time in its timeline selector.
    rewardsText = `Of the ${plural(rewards.readings, 'recent reading')} further down this page: ${parts.join(', ')}. See each reading's status there.`;
  }

  return (
    <Card
      data-testid="station-report-summary"
      sx={{ bgcolor: card, border: `1px solid ${border}`, borderRadius: 3, color: text, mb: 3 }}
    >
      <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ xs: 'flex-start', sm: 'center' }} spacing={1.5} sx={{ mb: 1.5 }}>
          <Stack direction="row" spacing={1} alignItems="center">
            <ReportIcon sx={{ color: '#38BDF8' }} />
            <Typography variant="h6" component="h2" sx={{ color: text, fontWeight: 700 }}>
              Station report
            </Typography>
          </Stack>
          <Stack direction="row" spacing={1} alignItems="center">
            <Button size="small" variant="outlined" startIcon={<LinkIcon />} onClick={copyLink} data-testid="station-report-copy-link">
              Copy link
            </Button>
            <Typography role="status" variant="caption" sx={{ color: textSecondary }}>
              {copied === 'done' ? 'Link copied' : copied === 'failed' ? (
                <>Copy this link: <Box component="span" data-testid="station-report-link" sx={{ fontFamily: 'monospace', wordBreak: 'break-all' }}>{canonicalStationUrl(window.location.origin, stationId)}</Box></>
              ) : ''}
            </Typography>
          </Stack>
        </Stack>

        <Row label="Recent reporting" testId="station-report-reporting">{reportingText}</Row>
        <Row label="Rewards" testId="station-report-rewards">{rewardsText}</Row>
        {neighboursText && (
          <Row label="Neighbours" testId="station-report-neighbours">{neighboursText}</Row>
        )}
        {uptime?.status === 'ok' ? (
          <Row label="Uptime" testId="station-report-uptime">
            {uptime.windows.map((w) => <Box component="span" key={w.days} sx={{ display: 'block' }}>{uptimeLine(w)}.</Box>)}
            <Box component="span" sx={{ display: 'block', color: textSecondary, mt: 0.5 }}>
              Checked about once an hour: an hour counts when the newest chain reading was at most an hour old. Hours not checked are not counted either way.
            </Box>
          </Row>
        ) : uptime?.status === 'no_samples' ? (
          <Row label="Uptime" testId="station-report-uptime">
            Not enough hourly checks of this station yet. The 7- and 30-day record fills in over the coming days.
          </Row>
        ) : (
          <Row label="Not shown yet" testId="station-report-limits">
            Uptime and missing hours over 7 or 30 days: the network does not publish a per-station history of when it reported yet.
            This page shows only its recent readings.
          </Row>
        )}
      </CardContent>
    </Card>
  );
}
