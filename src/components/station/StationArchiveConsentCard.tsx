import React, { useState } from 'react';
import { Box, Button, Card, CardContent, Stack, TextField, Typography } from '@mui/material';
import { useStationArchiveConsent } from '../../hooks/api/useStationArchiveConsent';
import {
  ownerWalletIsHere,
  readForSigning,
  sendArchiveConsent,
  signArchiveConsent,
  type ArchiveConsentView,
  type ConsentAnswer,
} from '../../services/walletCrypto/stationArchiveConsent';
import ApiError from '../../utils/apiError';

/**
 * "Permanent public archive": the notice, and the owner's yes or no. Shown only to the station's owner, and only where
 * the backend has it on. Two equal buttons, nothing pre-selected. The full notice stays on screen until the answer is
 * signed, because the signature covers that exact text.
 */

const text = 'var(--wrf-ds-text-primary, #F8FAFC)';
const textSecondary = 'var(--wrf-ds-text-secondary, #94A3B8)';
const border = 'var(--wrf-ds-border, #334155)';
const card = 'var(--wrf-ds-bg-secondary, #1E293B)';

const dayOf = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString([], { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
const dateOf = (seconds: number) => new Date(seconds * 1000).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });

export const NEEDS_NEW_ID = 'This station needs a new ID before it can join the archive.';
export const NO_WALLET = 'To answer, open this page in the browser where the 12-word wallet that owns this station is saved.';
const YES_AGAIN = 'Nothing new is being archived. Say yes again if you want to continue.';

export function statusLine(view: ArchiveConsentView): string {
  if (view.answer === null) return 'Your answer: none yet. Nothing is archived.';
  const given = `Your answer: ${view.answer}, given ${dateOf(view.answeredAt ?? 0)}.`;
  if (view.answer === 'no') return `${given} No new days are archived.`;
  if (view.stoppedByHand) return `${given} We have stopped archiving this station since then. ${YES_AGAIN}`;
  if (view.stationChanged) return `${given} The station's ownership or settings changed on the chain after that, so this yes has ended. ${YES_AGAIN}`;
  if (view.firstArchivedDay === null) return `${given} The notice has changed since then. ${YES_AGAIN}`;
  if (!view.archiving) return `${given} No new days are archived. ${view.cannotJoinBecause ?? 'The station is not active or cannot be checked right now.'}`;
  return `${given} Archiving starts with ${dayOf(view.firstArchivedDay)} (UTC).`;
}

function errorText(error: unknown): string {
  if (error instanceof ApiError) {
    return error.status >= 400 && error.status < 500 && error.message
      ? error.message : 'Your answer could not be saved right now. Nothing was changed. Please try again later.';
  }
  return error instanceof Error && error.message ? error.message : 'Something went wrong. Nothing was changed.';
}

function Answer({ view, stationId, onSent }: { view: ArchiveConsentView; stationId: string; onSent: () => Promise<unknown> }) {
  const [choice, setChoice] = useState<ConsentAnswer | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const running = view.answer === 'yes' && !view.stoppedByHand && !view.stationChanged && view.firstArchivedDay !== null;
  const stopping = view.answer === 'yes' && choice === 'no';
  const offerYes = view.canSayYes && !running;
  const offerNo = view.answer !== 'no';

  const send = async () => {
    if (!choice || !password || busy) return;
    setBusy(true);
    setError(null);
    const typed = password;
    setPassword('');
    try {
      const current = await readForSigning(stationId, view);
      await sendArchiveConsent(stationId, await signArchiveConsent(current, choice, typed));
      setChoice(null);
      await onSent();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  // styles/theme.css turns the text of every hovered button white, which cannot be read on the light card.
  const button = {
    flex: '1 1 220px', minHeight: 48, textTransform: 'none', fontWeight: 700, color: text, borderColor: textSecondary, '&:hover': { color: text, borderColor: text },
  } as const;
  return (
    <>
      <Box
        data-testid="archive-notice"
        sx={{ borderLeft: `3px solid ${stopping ? '#F59E0B' : '#3B82F6'}`, pl: 2, mb: 2.5, '& p + p': { mt: 1.5 } }}
      >
        {stopping ? (
          <>
            <Typography sx={{ color: text, fontWeight: 700 }}>Stop archiving new days?</Typography>
            <Typography sx={{ color: text }}>
              No more days from this station will be archived after we receive your answer. If a day is being archived at that
              moment, it may still be added.
            </Typography>
            <Typography sx={{ color: text }}>Days already in the archive stay there. Nobody can take them back.</Typography>
          </>
        ) : view.notice.paragraphs.map((paragraph) => <Typography key={paragraph} sx={{ color: text }}>{paragraph}</Typography>)}
      </Box>
      {!ownerWalletIsHere(view) ? (
        <Typography sx={{ color: text }}>{NO_WALLET}</Typography>
      ) : choice === null ? (
        <>
          <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1.5}>
            {offerYes && <Button variant="outlined" sx={button} onClick={() => setChoice('yes')}>Yes, archive my readings</Button>}
            {offerNo && (
              <Button variant="outlined" sx={button} onClick={() => setChoice('no')}>
                {view.answer === 'yes' ? 'Stop archiving new days' : 'No, don\'t archive them'}
              </Button>
            )}
          </Stack>
          {!view.canSayYes && !running && (
            <Typography sx={{ color: text, mt: 1.5 }} data-testid="archive-cannot-join">
              {view.cannotJoinBecause ?? 'This station cannot join the archive right now.'}
            </Typography>
          )}
          <Typography variant="body2" sx={{ color: textSecondary, mt: 1.5 }}>
            {view.answer === 'yes'
              ? 'Stopping keeps out new days. Days already archived stay public.'
              : 'Your answer is signed on this device with the wallet that owns this station. It moves no coins and sends no name or email.'}
          </Typography>
        </>
      ) : (
        <form onSubmit={(event) => { event.preventDefault(); void send(); }}>
          <Typography sx={{ color: text, mb: 1.5 }} data-testid="archive-choice">
            {choice === 'yes' ? 'You chose: yes, archive my readings.' : stopping ? 'You chose: stop archiving new days.' : 'You chose: no, don\'t archive them.'}
          </Typography>
          <TextField
            label="Wallet password" type="password" autoComplete="current-password" size="small" fullWidth disabled={busy}
            value={password} onChange={(event) => setPassword(event.target.value)} sx={{ maxWidth: 420, mb: 1.5 }}
          />
          <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1.5}>
            <Button type="submit" variant="outlined" sx={button} disabled={busy || !password}>
              {busy ? 'Signing…' : stopping ? 'Sign and stop' : `Sign my ${choice}`}
            </Button>
            <Button variant="outlined" sx={button} disabled={busy} onClick={() => { setChoice(null); setPassword(''); setError(null); }}>
              {stopping ? 'Keep archiving' : 'Back'}
            </Button>
          </Stack>
        </form>
      )}
      {error && <Typography role="alert" sx={{ color: text, mt: 1.5 }}>{error}</Typography>}
    </>
  );
}

export default function StationArchiveConsentCard({ stationId, isOwner }: { stationId: string; isOwner: boolean }) {
  const { state, reload } = useStationArchiveConsent(stationId, isOwner);
  if (state === null) return null;
  const view = state !== 'unavailable' && !state.needsNewId ? state : null;
  return (
    <Card data-testid="station-archive-consent" sx={{ bgcolor: card, border: `1px solid ${border}`, borderRadius: 3, color: text, my: 3 }}>
      <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
        <Typography variant="h6" component="h2" sx={{ color: text, fontWeight: 700 }}>Permanent public archive</Typography>
        {state === 'unavailable' ? (
          <Typography sx={{ color: text, mt: 1 }}>Your archive answer cannot be shown right now. Nothing was changed. Please try again later.</Typography>
        ) : view === null ? (
          <Typography sx={{ color: text, mt: 1 }}>{NEEDS_NEW_ID}</Typography>
        ) : (
          <>
            <Typography role="status" sx={{ color: textSecondary, mt: 0.5, mb: 2 }}>{statusLine(view)}</Typography>
            <Answer key={view.sign.counter} view={view} stationId={stationId} onSent={reload} />
          </>
        )}
      </CardContent>
    </Card>
  );
}
