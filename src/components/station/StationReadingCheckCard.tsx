import React from 'react';
import { Box, Chip, Stack, Typography } from '@mui/material';
import { Lock as LockIcon, Sensors as SensorsIcon } from '@mui/icons-material';
import {
  CERTAINTY_LABEL,
  checkedLine,
  describeFinding,
  notCheckedLines,
  type StationReadingCheckView,
} from '../../utils/stationReadingCheck';

/**
 * "Is my station reading right?" Private advice to the wallet that owns the station. It never says the
 * station is right: only that nothing looked wrong in the checks that could run, and which could not.
 */

const text = 'var(--wrf-ds-text-primary, #F8FAFC)';
const textSecondary = 'var(--wrf-ds-text-secondary, #94A3B8)';
const border = 'var(--wrf-ds-border, rgba(148,163,184,0.24))';

const timeOf = (s: number) => new Date(s * 1000).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function StationReadingCheckCard({ view }: { view: StationReadingCheckView | 'unavailable' }) {
  const ok = view !== 'unavailable' && view.status === 'ok' ? view : null;
  const headline = view === 'unavailable' ? 'This check is unavailable right now. Try again later.'
    : ok === null ? 'No reading from the last two hours, so there is nothing to check. See when your station last reported at the top of this page.'
      : ok.findings.length > 0 ? 'Something looks off. This is advice, not a verdict.'
        : ok.unreadFindings ? 'The check found something this page cannot show. Reload the page to get the newest version.'
          : ok.checked.length === 0 ? 'There is not enough data to check anything yet.'
            : 'Nothing looked wrong in the checks we could do.';
  const skipped = ok ? notCheckedLines(ok) : [];
  return (
    <Box data-testid="station-reading-check">
      <Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap" sx={{ mb: 1 }}>
        <SensorsIcon sx={{ color: '#38BDF8' }} />
        <Typography variant="h6" component="h2" sx={{ color: text, fontWeight: 700 }}>Is my station reading right?</Typography>
        <Chip
          size="small"
          icon={<LockIcon sx={{ fontSize: 14 }} />}
          label="Shown only to you"
          variant="outlined"
          sx={{ color: textSecondary, borderColor: border, '& .MuiChip-icon': { color: textSecondary } }}
        />
      </Stack>
      <Typography data-testid="station-reading-check-headline" sx={{ color: text, mb: ok ? 1.5 : 0 }}>{headline}</Typography>
      {ok && ok.findings.length > 0 && (
        <Stack spacing={1.5} sx={{ mb: 1.5 }}>
          {ok.findings.map((f) => {
            const { title, seen, tryThis } = describeFinding(f);
            return (
              <Box key={`${f.kind}-${title}`} data-testid={`station-reading-check-${f.kind}`} sx={{ p: 1.5, border: `1px solid ${border}`, borderRadius: 2 }}>
                <Typography component="h3" sx={{ color: text, fontWeight: 700 }}>{title}</Typography>
                <Typography variant="caption" sx={{ color: textSecondary, display: 'block', mb: 0.5 }}>
                  {CERTAINTY_LABEL[f.certainty]} · {timeOf(f.from)} to {timeOf(f.to)}
                </Typography>
                <Typography variant="body2" sx={{ color: text }}>{seen}</Typography>
                <Typography variant="body2" sx={{ color: text, mt: 0.5 }}><strong>Try this:</strong> {tryThis}</Typography>
              </Box>
            );
          })}
        </Stack>
      )}
      {ok && ok.checked.length > 0 && (
        <Typography variant="body2" sx={{ color: textSecondary }}>
          Checked: {checkedLine(ok.checked)}. Newest {ok.readings === 1 ? 'reading' : `${ok.readings} readings`}, up to {timeOf(ok.to)}.
        </Typography>
      )}
      {skipped.map(line => (
        <Typography key={line} variant="body2" sx={{ color: textSecondary }} data-testid="station-reading-check-skipped">Not checked: {line}.</Typography>
      ))}
      {ok && (
        <Typography variant="caption" sx={{ color: textSecondary, display: 'block', mt: 1.5 }}>
          This does not change your rewards. Unusual local weather can look like a sensor problem, and a small steady error would not show up here.
        </Typography>
      )}
    </Box>
  );
}
